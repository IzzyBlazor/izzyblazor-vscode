// Catalog › Apps: making a new app from a starter or an app kit, all in one page (the Apps board, concept C;
// docs/design/apps.md). The list down the side (Starters, then App kits), the item's picture and screens, izzy's
// settings in four numbered sections, the bar with izzy's preview sentence, its command and Create App. Then, in the
// page: writing the files, restoring packages and building as steps with their output, Cancel after the current step,
// and the ways to open the new app. There's no app to add to, so the tab is "Catalog · Apps" and nothing here needs one.
//
// Shared-ready like the Add page: the page is plain script in media/apps (on top of the Add page's styles) and talks
// to this file only through the messages below.
import * as path from 'path';
import * as fs from 'fs';
import { spawn } from 'child_process';
import * as vscode from 'vscode';
import { ChangeSet, CliError, EXIT_STALE, ItemDescription, ListItem, Picture, resolveEnv, SettingSchema } from './cli';
import { copyText } from './copy';
import { elementsHead } from './elements';
import { tabIcon } from './icons';

/** A starter or kit as the list shows it (`izzy list --json`). */
export interface AppItem { id: string; kind: 'starter' | 'kit'; name: string; summary: string; tier: string; tags: string[]; proChoices: Record<string, string[]> }

/** One starter or kit as its page shows it (`izzy show starter|kit <id> --json`). */
export interface AppDetail {
  docs?: string | null;
  picture?: Picture | null;
  screens: (Picture & { thumb: string; thumbDark: string; caption: string })[];
  settings: Record<string, SettingSchema>;
  requires: string[];
  considerations: string[];
}

export interface AppsView {
  items: AppItem[];
  error?: string;
  /** pro: Pro features open; label: they're labeled "Pro"; preview: the Pro preview. */
  account: { signedIn: boolean; pro: boolean; label: boolean; preview: boolean };
  /** Where the last app went (else beside the open folder, else home). */
  location: string;
  /** The folder open in this window, if any: what Open Here would close. */
  open: string | null;
  /** The path separator, for the folder the page says it creates. */
  sep: string;
  /** The open folder's app that has no IzzyBlazor yet: the list's foot offers Set Up for it. */
  setup?: string;
}

/** The steps of making an app. */
export type AppStep = 'write' | 'restore' | 'build' | 'database';

/** `izzy database update --json`: what it made and applied (hand-off 64). */
export interface DbUpdate { ok: boolean; provider?: string; database?: string; applied: string[]; created: boolean; written: boolean; notes: string[]; error?: { kind?: string; message?: string } }

export type AppsMessage =
  | { type: 'ready' }
  | { type: 'item'; id: string }
  /** The values as typed: the command back at once, the folder's state, and (`preview`) what izzy would make. */
  | { type: 'values'; id: string; name: string; location: string; settings: Record<string, unknown>; preview: boolean }
  | { type: 'copy'; id: string; name: string; location: string; settings: Record<string, unknown> }
  | { type: 'browse'; value: string }
  | { type: 'create'; id: string; name: string; location: string; settings: Record<string, unknown> }
  | { type: 'cancel' }
  | { type: 'restoreAgain' }
  /** The database step again, after it failed or was skipped. */
  | { type: 'databaseAgain' }
  | { type: 'open'; how: 'here' | 'window' | 'workspace' }
  | { type: 'reveal'; path: string }
  | { type: 'output' }
  | { type: 'docs'; url: string }
  | { type: 'signIn' }
  | { type: 'signUp' }
  | { type: 'getPro'; id: string }
  | { type: 'setup' };

/** What the extension does for the page. extension.ts fills it in. */
export interface AppsHost {
  list: () => Promise<ListItem[]>;
  describe: (item: ListItem) => Promise<ItemDescription>;
  account: () => AppsView['account'];
  signIn: () => Promise<void>;
  signUp: () => Promise<void>;
  getPro: (item: ListItem) => Promise<void>;
  dryRun: (args: string[], cwd: string, token: vscode.CancellationToken) => Promise<ChangeSet>;
  /** izzy writing the files: its lines as they come, its exit code and what it said on stderr. */
  write: (args: string[], cwd: string, token: vscode.CancellationToken, onLine: (line: string) => void) => Promise<{ code: number; stderr: string }>;
  /** `izzy database update --json` in the new app: izzy's answer, or why it failed in izzy's words. */
  databaseUpdate: (cwd: string, token: vscode.CancellationToken, onLine: (line: string) => void) => Promise<{ result?: DbUpdate; error?: string; cancelled?: boolean }>;
  /** The command a person would type, quoted for their shell. */
  commandLine: (args: string[], cwd: string) => string;
  settingFlags: (desc: ItemDescription, values: Record<string, unknown>) => string[];
  log: (line: string) => void;
  output: () => void;
  defaultLocation: () => string;
  remember: (location: string) => void;
  /** The open folder's app without IzzyBlazor, if there's one. */
  setupApp: () => string | undefined;
  /** izzy wrote the app (before the restore): Get Started's progress and the start view's Recent. */
  created: (target: string, name: string) => void;
}

/**
 * A migration izzy leaves to the person: a kit whose tables aren't in the migrations it writes (Admin, Help desk,
 * Requests) says "dotnet ef migrations add <name> --output-dir <dir>" at the end, and the app stops as it starts
 * without them. Read from that line until izzy gives it as data or writes the migration itself (IzzyBlazor/izzyblazor issue 8).
 */
export interface KitMigration { name: string; dir: string }
export function migrationIn(line: string): KitMigration | undefined {
  const m = /\bdotnet ef migrations add (\w+) --output-dir (\w[\w./-]*)/.exec(line);
  return m ? { name: m[1], dir: m[2] } : undefined;
}
const migrationArgs = (m: KitMigration) => ['ef', 'migrations', 'add', m.name, '--output-dir', m.dir];
/** The command still to run in the new app, or undefined once its migration is there. */
function stillToMigrate(target: string, m: KitMigration | undefined): string | undefined {
  if (!m) { return undefined; }
  let files: string[] = [];
  try { files = fs.readdirSync(path.join(target, m.dir)); } catch { /* no folder yet */ }
  return files.some((f) => f.endsWith(`_${m.name}.cs`)) ? undefined : `dotnet ${migrationArgs(m).join(' ')}`;
}

let panel: vscode.WebviewPanel | undefined;
let media: vscode.Uri | undefined;
let current: {
  host: AppsHost; view: AppsView; id: string; ready: boolean; queue: unknown[];
  list: ListItem[]; details: Map<string, ItemDescription>;
  timer?: NodeJS.Timeout; preview?: vscode.CancellationTokenSource;
  /** The last preview, for writing exactly what it showed: its key (the values), its arguments and izzy's answer. */
  last?: { key: string; args: string[]; cs: ChangeSet };
  /** Making an app: Cancel stops after the current step. */
  making?: { target: string; name: string; cancel: boolean; migration?: KitMigration; token: vscode.CancellationTokenSource; files: number; database: boolean; step?: AppStep };
  /** The app made, for Open it, Restore Again and the database step again. `database`: it has one (migrations in izzy's preview). */
  made?: { target: string; name: string; files: number; database: boolean; migration?: KitMigration };
} | undefined;

/** Every message posted to the page (the tests). */
export const appsPosted: unknown[] = [];
export const fromAppsPage = (m: AppsMessage) => onMessage(m);
export const appsView = () => current?.view;
export const closeApps = () => panel?.dispose();
/** The item last open: Catalog › Apps opens there (IzzyBlazor App the first time). */
let lastItem = 'blazor';
export const lastAppItem = () => lastItem;

export function initAppsPage(extensionUri: vscode.Uri) { media = vscode.Uri.joinPath(extensionUri, 'media'); }

const toItem = (i: ListItem): AppItem => ({
  id: i.id, kind: i.kind as 'starter' | 'kit', name: i.name, summary: i.summary, tier: i.tier,
  tags: (i as ListItem & { tags?: string[] }).tags ?? [], proChoices: i.proChoices ?? {},
});

const toDetail = (d: ItemDescription): AppDetail => ({
  docs: d.docs, picture: d.picture,
  screens: (d.screens ?? []).map((s) => ({ ...s, thumb: s.thumbnail, thumbDark: s.thumbnailDark })),
  settings: d.parameters.properties,
  requires: (d as ItemDescription & { requires?: string[] }).requires ?? [],
  considerations: (d as ItemDescription & { considerations?: string[] }).considerations ?? [],
});

/** Opens Catalog › Apps on an item (the last one, IzzyBlazor App the first time). */
export async function showApps(host: AppsHost, id?: string) {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.apps', 'Catalog · Apps', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: media ? [vscode.Uri.joinPath(media, 'vendor'), vscode.Uri.joinPath(media, 'configure'), vscode.Uri.joinPath(media, 'fields'), vscode.Uri.joinPath(media, 'add'), vscode.Uri.joinPath(media, 'apps')] : [],
    });
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { current?.preview?.cancel(); current?.making?.token.cancel(); panel = undefined; current = undefined; });
    panel.webview.onDidReceiveMessage((m: AppsMessage) => void onMessage(m));
    const open = vscode.workspace.workspaceFolders?.[0];
    current = {
      host, id: id ?? lastItem, ready: false, queue: [], list: [], details: new Map(),
      view: { items: [], account: host.account(), location: host.defaultLocation(), open: open ? open.name : null, sep: path.sep, setup: host.setupApp() },
    };
    panel.webview.html = html(panel.webview);
  }
  if (id && current) { current.id = lastItem = id; post({ type: 'item', id }); }
  panel.reveal();
  await load();
}

function post(msg: unknown) {
  appsPosted.push(msg);
  if (!current) { return; }
  if (!current.ready) { current.queue.push(msg); return; }
  void panel?.webview.postMessage(msg);
}

async function load() {
  const c = current;
  if (!c) { return; }
  try {
    c.list = (await c.host.list()).filter((i) => i.kind === 'starter' || i.kind === 'kit');
    c.view = { ...c.view, items: c.list.map(toItem), error: undefined, account: c.host.account() };
  } catch (e) {
    c.view = { ...c.view, error: e instanceof Error ? e.message : String(e) };
  }
  if (current !== c) { return; }
  post({ type: 'state', view: c.view });
  await detail(c, c.id);
  // The others in the background, one at a time, so a pick shows at once with its picture ready (the page fetches them).
  for (const i of c.list) {
    if (current !== c) { return; }
    if (!c.details.has(i.id)) { await detail(c, i.id); }
  }
}

/** izzy's description of one starter or kit, asked once. */
async function detail(c: NonNullable<typeof current>, id: string) {
  const item = c.list.find((i) => i.id === id);
  if (!item) { return; }
  try {
    let d = c.details.get(id);
    if (!d) { d = await c.host.describe(item); c.details.set(id, d); }
    post({ type: 'detail', id, detail: toDetail(d) });
  } catch (e) {
    const gate = e instanceof CliError && (e.needsAccount || e.needsPro);
    post({ type: 'detail', id, error: gate ? undefined : e instanceof Error ? e.message : String(e), gated: gate || undefined });
  }
}

/** izzy's arguments: `new <kind> <id> -n <Name> -o <Location>\<Name>` and the settings that differ. */
function argsOf(c: NonNullable<typeof current>, id: string, name: string, location: string, settings: Record<string, unknown>) {
  const item = c.list.find((i) => i.id === id);
  const d = c.details.get(id);
  const kind = item?.kind ?? 'starter';
  const flags = d ? c.host.settingFlags(d, settings) : [];
  return ['new', kind, id, '-n', name || '<Name>', '-o', name ? path.join(location, name) : '<Location>', ...flags];
}

/** The folder the app would go in: how many files are in it already (0 when it doesn't exist). */
function filesIn(folder: string): number {
  try { return fs.readdirSync(folder).length; } catch { return 0; }
}

/** A folder izzy can run in: the location if it's there, else the nearest folder above it that is. */
function cwdFor(location: string) {
  let at = location;
  while (at && !fs.existsSync(at)) { const up = path.dirname(at); if (up === at) { break; } at = up; }
  return at && fs.existsSync(at) ? at : process.cwd();
}

async function onMessage(m: AppsMessage) {
  const c = current;
  if (!c) { return; }
  switch (m.type) {
    case 'ready': {
      c.ready = true;
      for (const q of c.queue) { void panel?.webview.postMessage(q); }
      c.queue = [];
      return;
    }
    case 'item': c.id = lastItem = m.id; await detail(c, m.id); return;
    case 'values': {
      const args = argsOf(c, m.id, m.name, m.location, m.settings);
      const cwd = cwdFor(m.location);
      const key = JSON.stringify([m.id, m.name, m.location, m.settings]);
      const target = m.name && m.location ? path.join(m.location, m.name) : '';
      post({ type: 'command', id: m.id, key, text: c.host.commandLine(args, cwd), target, files: target ? filesIn(target) : 0 });
      clearTimeout(c.timer);
      c.preview?.cancel();
      if (!m.preview) { return; }
      c.timer = setTimeout(async () => {
        const mine = c.preview = new vscode.CancellationTokenSource();
        // The files are written without restoring: the page restores and builds as steps of their own.
        const run = [...args, '--no-restore'];
        try {
          const cs = await c.host.dryRun([...run, '--json'], cwd, mine.token);
          if (mine.token.isCancellationRequested) { return; }
          c.last = { key, args: run, cs };
          post({ type: 'summary', id: m.id, key, files: cs.creates.length, warnings: cs.warnings, conflicts: cs.conflicts.length });
        } catch (e) {
          if (mine.token.isCancellationRequested) { return; }
          const gate = e instanceof CliError && (e.needsPro || e.needsAccount);
          post({ type: 'summary', id: m.id, key, error: gate ? undefined : e instanceof Error ? e.message : String(e), gated: gate || undefined });
        }
      }, 250);
      return;
    }
    case 'copy': await copyText(c.host.commandLine(argsOf(c, m.id, m.name, m.location, m.settings), cwdFor(m.location))); return;
    case 'browse': {
      const start = m.value && fs.existsSync(m.value) ? vscode.Uri.file(m.value) : undefined;
      const picked = await vscode.window.showOpenDialog({ defaultUri: start, canSelectFolders: true, canSelectFiles: false, openLabel: 'Choose Location', title: 'Where the app goes' });
      if (picked?.[0]) { post({ type: 'browsed', value: picked[0].fsPath }); }
      return;
    }
    case 'create': await create(c, m); return;
    case 'cancel': {
      if (!c.making) { return; }
      c.making.cancel = true;
      // Restore and build finish their step; izzy's database update is stopped at once.
      if (c.making.step === 'database') { c.making.token.cancel(); }
      post({ type: 'cancelling' });
      return;
    }
    case 'restoreAgain': if (c.made) { await afterWrite(c, c.made.target, c.made.name, c.made.files, c.made.database, undefined, c.made.migration); } return;
    case 'databaseAgain': if (c.made && !c.making) { await afterWrite(c, c.made.target, c.made.name, c.made.files, true, ['database'], c.made.migration); } return;
    case 'open': {
      if (!c.made) { return; }
      const uri = vscode.Uri.file(c.made.target);
      if (m.how === 'workspace') { vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, { uri }); return; }
      await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: m.how === 'window' });
      return;
    }
    case 'reveal': await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(m.path)); return;
    case 'output': c.host.output(); return;
    case 'docs': if (/^https:\/\//.test(m.url)) { await vscode.env.openExternal(vscode.Uri.parse(m.url)); } return;
    case 'signIn': await c.host.signIn(); c.details.clear(); await load(); return;
    case 'signUp': await c.host.signUp(); return;
    case 'setup': await vscode.commands.executeCommand('izzy.init'); return;
    case 'getPro': { const item = c.list.find((i) => i.id === m.id); if (item) { await c.host.getPro(item); c.view.account = c.host.account(); post({ type: 'account', account: c.view.account }); } return; }
  }
}

/** Writes the files exactly as the last preview showed them, then restores and builds as steps. */
async function create(c: NonNullable<typeof current>, m: Extract<AppsMessage, { type: 'create' }>) {
  if (c.making) { return; }
  const key = JSON.stringify([m.id, m.name, m.location, m.settings]);
  const target = path.join(m.location, m.name);
  const cwd = cwdFor(m.location);
  const token = new vscode.CancellationTokenSource();
  c.making = { target, name: m.name, cancel: false, token, files: 0, database: false };
  c.host.remember(m.location);
  post({ type: 'creating', name: m.name, target });
  try {
    // The preview of these values, or a new one if the values changed since.
    let last = c.last?.key === key ? c.last : undefined;
    if (!last) {
      const run = [...argsOf(c, m.id, m.name, m.location, m.settings), '--no-restore'];
      last = { key, args: run, cs: await c.host.dryRun([...run, '--json'], cwd, token.token) };
    }
    const files = last.cs.creates.length;
    c.making.files = files;
    // An app with migrations has a database to make: a step after the build.
    const database = c.making.database = last.cs.creates.some((f) => /(^|\/)Migrations\//.test(f.path));
    post({ type: 'steps', database });
    post({ type: 'step', step: 'write', state: 'running' });
    const started = Date.now();
    // The same ports and ids as the preview, and izzy refuses if anything differs from it.
    const write = [...last.args.filter((a) => a !== '--json')];
    for (const [k, v] of Object.entries(last.cs.generated ?? {})) { write.push(`--${k}`, String(v)); }
    if (last.cs.hash) { write.push('--expect', last.cs.hash); }
    const r = await c.host.write(write, cwd, token.token, (line) => {
      if (c.making) { c.making.migration ??= migrationIn(line); }
      post({ type: 'line', step: 'write', text: line });
    });
    if (r.code === EXIT_STALE) {
      c.making = undefined; c.last = undefined;
      post({ type: 'stale', target, files: filesIn(target) });
      return;
    }
    if (r.code !== 0) {
      c.making = undefined;
      const said = r.stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      post({ type: 'refused', message: said[said.length - 1] ?? '', written: filesIn(target) > 0, target });
      return;
    }
    post({ type: 'step', step: 'write', state: 'done', ms: Date.now() - started, files });
    c.host.created(target, m.name);
    await afterWrite(c, target, m.name, files, database, undefined, c.making.migration);
  } catch (e) {
    c.making = undefined;
    post({ type: 'refused', message: e instanceof Error ? e.message : String(e), written: false, target });
  }
}

/**
 * Restore, then build, then (an app with a database) the migration izzy asks for, if any, and `izzy database update`; each a step with its lines. Cancel stops
 * after the step that's running, or stops izzy's update. A failed database step leaves the app ready: only its database isn't made.
 */
async function afterWrite(c: NonNullable<typeof current>, target: string, name: string, files: number, database: boolean, only?: AppStep[], migration?: KitMigration) {
  const token = c.making?.token && !c.making.token.token.isCancellationRequested ? c.making.token : new vscode.CancellationTokenSource();
  c.making ??= { target, name, cancel: false, token, files, database };
  c.made = { target, name, files, database, migration };
  const migrate = () => stillToMigrate(target, migration);
  const steps: [AppStep, string[]][] = ([['restore', ['restore']], ['build', ['build', '--no-restore']], ...(database ? [['database', []]] : [])] as [AppStep, string[]][])
    .filter(([s]) => !only || only.includes(s));
  for (const [step, args] of steps) {
    if (c.making?.cancel) {
      c.making = undefined;
      post({ type: 'cancelled', target, name, files, skipped: step, migrate: migrate() });
      return;
    }
    post({ type: 'step', step, state: 'running' });
    if (c.making) { c.making.step = step; }
    const started = Date.now();
    if (step === 'database') {
      if (migration && migrate()) {
        const lines: string[] = [];
        const onLine = (text: string) => { lines.push(text.trim()); post({ type: 'line', step, text }); };
        // dotnet ef is in the app's tool manifest; without a manifest, the computer's own is used.
        await dotnet(['tool', 'restore'], target, token.token, onLine, c.host.log);
        if (!token.token.isCancellationRequested) { onLine(migrate()!); }
        const r = token.token.isCancellationRequested ? { code: -1, error: undefined } : await dotnet(migrationArgs(migration), target, token.token, onLine, c.host.log);
        if (token.token.isCancellationRequested || c.making?.cancel) {
          c.making = undefined;
          post({ type: 'cancelled', target, name, files, skipped: 'database', migrate: migrate() });
          return;
        }
        if (r.code !== 0) {
          c.making = undefined;
          const error = r.error ?? lines[lines.length - 1] ?? '';
          post({ type: 'step', step, state: 'failed', ms: Date.now() - started, error });
          post({ type: 'created', target, name, files, dbFailed: error, dbFrom: 'dotnet ef', migrate: migrate(), open: c.view.open });
          return;
        }
      }
      const r = await c.host.databaseUpdate(target, token.token, (text) => post({ type: 'line', step, text }));
      if (r.cancelled || c.making?.cancel) {
        c.making = undefined;
        post({ type: 'cancelled', target, name, files, skipped: 'database', migrate: migrate() });
        return;
      }
      c.making = undefined;
      if (!r.result?.ok) {
        post({ type: 'step', step, state: 'failed', ms: Date.now() - started, error: r.error ?? r.result?.error?.message });
        post({ type: 'created', target, name, files, dbFailed: r.error ?? r.result?.error?.message ?? '', dbKind: r.result?.error?.kind, open: c.view.open });
        return;
      }
      post({ type: 'step', step, state: 'done', ms: Date.now() - started, db: r.result });
      post({ type: 'created', target, name, files, db: r.result, open: c.view.open });
      return;
    }
    const r = await dotnet(args, target, token.token, (text) => post({ type: 'line', step, text }), c.host.log);
    if (r.code !== 0) {
      c.making = undefined;
      post({ type: 'step', step, state: 'failed', ms: Date.now() - started, error: r.error });
      post({ type: 'created', target, name, files, failed: step, error: r.error, migrate: migrate(), open: c.view.open });
      return;
    }
    post({ type: 'step', step, state: 'done', ms: Date.now() - started });
  }
  c.making = undefined;
  post({ type: 'created', target, name, files, open: c.view.open });
}

/** `dotnet <args>` in the new app's folder, its lines as they come; `error`: the first line that says what failed. */
async function dotnet(args: string[], cwd: string, token: vscode.CancellationToken, onLine: (l: string) => void, log: (l: string) => void): Promise<{ code: number; error?: string }> {
  log(`dotnet ${args.join(' ')} (in ${cwd})`);
  const env = await resolveEnv();
  return new Promise((resolve) => {
    let partial = '', error: string | undefined;
    const child = spawn('dotnet', args, { cwd, env: { ...env, DOTNET_NOLOGO: '1', DOTNET_CLI_TELEMETRY_OPTOUT: '1' } });
    const take = (d: Buffer) => {
      const lines = (partial + String(d)).split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const l of lines.map((x) => x.trimEnd()).filter((x) => x.trim())) {
        log(l); onLine(l);
        if (!error && /\berror\b|NU1\d{3}/i.test(l)) { error = l.trim().replace(/\s*\[[^\]]+\]$/, ''); }
      }
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('close', (code) => { if (partial.trim()) { log(partial); onLine(partial); } resolve({ code: code ?? -1, error }); });
    child.on('error', (e: NodeJS.ErrnoException) => resolve({ code: -1, error: e.code === 'ENOENT' ? 'dotnet isn’t installed or isn’t on your PATH. Install the .NET SDK, then try again.' : String(e) }));
    token.onCancellationRequested(() => child.kill());
  });
}

function html(webview: vscode.Webview): string {
  const nonce = Math.random().toString(36).slice(2);
  const asset = (f: string, dir: string) => (media ? webview.asWebviewUri(vscode.Uri.joinPath(media, dir, f)).toString() : f);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce, { img: 'https:' })}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('configure.css', 'configure')}">
<link rel="stylesheet" href="${asset('add.css', 'add')}">
<link rel="stylesheet" href="${asset('fields.css', 'fields')}">
<link rel="stylesheet" href="${asset('apps.css', 'apps')}">
</head><body>
<div id="app" aria-busy="true"><div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy for its starters and app kits…</span></div></div>
<script nonce="${nonce}" src="${asset('fields.js', 'fields')}"></script>
<script nonce="${nonce}" src="${asset('apps.js', 'apps')}"></script>
</body></html>`;
}
