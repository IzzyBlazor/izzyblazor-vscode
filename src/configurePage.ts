// Project › Configure as one page: a tab each for Database, Sign-in, Policies, Email and App, every row in the side bar
// opening it on its own tab (the Configure design canvas, concept C). Each tab opens on what the app has, with its
// settings editable in place; Review Changes turns the tab into its review (the files, Apply, Discard), the diffs
// opening in VS Code's diff editor beside it.
//
// The page is meant to be shared with the Visual Studio and Rider extensions later: its own logic is in
// media/configure (plain script and styles, VS Code's theme variables only), and it talks to this file only
// through the messages below. This side runs izzy, opens files and diffs, and keeps nothing the page can work out.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ChangeSet, CliError, commandLine, jsonIn } from './cli';
import { copyText } from './copy';
import { appArgs, AppState, DbTables, policyArgs, PullChoice, pullArgs } from './configure';
import { AuthState, ConfigCheck, ConfigId, ConfigState, DatabaseState, EmailState, SettingsArea, SettingsAreaId, settingsAreas, settingsTabsHtml, SignInWay, signInView } from './configure';
import { elementsHead } from './elements';
import { tabIcon } from './icons';
import { PoliciesView, policiesViewOf } from './policies';
import { ProjectInfo } from './project';
import { PageReview, reviewChanges } from './review';

export type ConfigTab = ConfigId | 'policies';

/** The area the page shows changed (opened, a pick in its list, a link): remembered, to open on next time. */
const shown = new vscode.EventEmitter<{ project: ProjectInfo; tab: ConfigTab }>();
export const onDidShowArea = shown.event;
/** The Settings page: one editor tab, "Settings · SuperCRM", with its areas in a list beside the one shown. */
function showArea(c: { project: ProjectInfo; tab: ConfigTab }) {
  if (panel) { panel.title = `Settings · ${c.project.name}`; }
  shown.fire({ project: c.project, tab: c.tab });
}

/** What the page shows, sent whole: izzy's own answers, as it gave them. */
export interface ConfigureView {
  /** The app's project name. */
  name: string;
  email?: EmailState | null;
  database?: DatabaseState | null;
  auth?: AuthState | null;
  policies?: PoliciesView | null;
  app?: AppState | null;
  /** The App tab's pictures, by path from the app's folder: the site icons and the social image, as data: addresses. */
  images?: Record<string, string>;
  /** The Sign-in tab: every way, grouped, with its settings and state; the roles the policies ask for. */
  signIn?: { ways: SignInWay[]; roles: string[] } | null;
  /** The last check of each, while this window is open: when, and what izzy found. */
  checks: Partial<Record<'email' | 'database', { at: number; check?: ConfigCheck; error?: string }>>;
  /** The database's tables (`database tables --json`), once asked for or after a check that connected, while this window is open. */
  tables?: { at: number; result?: DbTables; error?: string };
  /** The person has Pro: Make Models says "Pro" only without it. */
  pro?: boolean;
  errors: Partial<Record<ConfigId, string>>;
  /** The list beside the area shown: every area with what the app has and izzy's warnings. */
  areas?: SettingsArea[];
}

/** What the page can ask for. */
export type PageMessage =
  | { type: 'ready' }
  | { type: 'tab'; tab: ConfigTab }
  /** `way`: on the Sign-in tab, the way of signing in the values are for (`auth add <way>`). */
  /** On Policies, the New Policy form's values (`policy add`). */
  | { type: 'command'; tab: ConfigTab; values: Record<string, unknown>; way?: string }
  | { type: 'copy'; tab: ConfigTab; values: Record<string, unknown>; way?: string }
  | { type: 'review'; tab: ConfigId; values: Record<string, unknown>; way?: string }
  | { type: 'decide'; apply: boolean }
  | { type: 'openDiff'; path: string }
  | { type: 'check'; tab: 'email' | 'database' }
  | { type: 'undo' }
  | { type: 'build' }
  | { type: 'openFile'; path: string; line?: number }
  | { type: 'addPolicy'; values: Record<string, unknown> }
  /** Give a User Roles from the Sign-in tab: izzy checks, the IDE asks once, the answer comes back as `rolesResult`. */
  | { type: 'giveRoles'; email: string; roles: string[]; confirmEmail: boolean }
  | { type: 'link'; url: string }
  /** A path field's Browse: the IDE's file picker, the answer relative to the app's folder. */
  /** `accept`: the file types it takes (`.png`). */
  /** `many`: a list's Browse (the site icons) takes several files at once. */
  | { type: 'browse'; tab: ConfigId; field: string; value?: string; accept?: string[]; many?: boolean }
  /** The App tab's pages on <PageTitle>, changed to <AppTitle> by the extension (Israel, Dec 4: no izzy command yet). */
  | { type: 'appTitles' }
  /** The App tab's pictures (site icons, link preview image): written at once, with Undo, no review (Israel: you either apply or not). `what` is the page's sentence for it. */
  | { type: 'image'; values: Record<string, unknown>; what: string }
  /** Shows a file or folder of the app in the IDE's file tree. */
  | { type: 'reveal'; path: string }
  /** Copies a command that isn't izzy's (dotnet ef database update). */
  | { type: 'copyText'; text: string }
  /** A warning's fix, by its id (`FIXES`): izzy's command, reviewed in the page. */
  | { type: 'fix'; id: keyof typeof FIXES }
  /** The database's tables, read (again). */
  | { type: 'tables' }
  /** Make Models / Bring Models Up to Date: `database pull`, reviewed in the page. `command`: only the command shown; `copy`: copied. */
  | { type: 'pull'; pull: PullChoice; command?: boolean; copy?: boolean };

/**
 * The warnings the page offers a fix for, and izzy's command for each. Until izzy's warnings carry their own
 * (hand-off 48), the extension knows them: forwarded headers from `auth --json`'s `forwardedHeaders: false`.
 */
const FIXES = {
  forwardedHeaders: { tab: 'auth' as ConfigId, args: ['auth', 'add', 'individual'], label: 'the forwarded headers' },
};

/** What the extension does for the page: izzy and the IDE. extension.ts fills it in. */
export interface ConfigureHost {
  read: (project: ProjectInfo, id: ConfigId) => Promise<ConfigState>;
  /** izzy's arguments for a tab's form values (the same as the form panel's), and the secret izzy reads on stdin. */
  args: (project: ProjectInfo, id: ConfigId, state: ConfigState, values: Record<string, unknown>, way?: string) => { args: string[]; input?: string; hide: string[]; label?: string };
  /** Preview, review in the page, apply. True when applied. */
  change: (project: ProjectInfo, args: string[], label: string, input: string | undefined, page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void }) => Promise<boolean>;
  /** Preview and write at once, with Undo Last Change; true when written. */
  write: (project: ProjectInfo, args: string[], label: string) => Promise<boolean>;
  check: (project: ProjectInfo, id: 'email' | 'database') => Promise<{ check?: ConfigCheck; error?: string }>;
  undo: () => Promise<void>;
  build: (project: ProjectInfo) => Promise<void>;
  /** `user set`: what changed ("jamie@… has Viewer"), izzy's refusal, or nothing when the person said no. */
  giveRoles: (project: ProjectInfo, values: { email: string; roles: string[]; confirmEmail: boolean }) => Promise<{ done?: string; error?: string } | undefined>;
  addPolicy: (project: ProjectInfo, values: Record<string, unknown>, page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void }) => Promise<boolean>;
  /** `database tables --json`; izzy's JSON when it exits 1 with it. */
  tables: (project: ProjectInfo) => Promise<DbTables>;
  /** `database pull` (Pro, asked before izzy runs), reviewed in the page with what CRUD pages are behind. */
  pull: (project: ProjectInfo, args: string[], page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void }) => Promise<boolean>;
  /** A Pro plan: no "Pro" labels (the preview opens Pro features but keeps them). */
  pro: () => boolean;
}

let panel: vscode.WebviewPanel | undefined;
let media: vscode.Uri | undefined;
let current: {
  project: ProjectInfo; host: ConfigureHost; view: ConfigureView; tab: ConfigTab; ready: boolean; queue: unknown[];
  review?: { tab: ConfigTab; open: (path: string) => void; decide: (apply: boolean) => void };
} | undefined;
const checks = new Map<string, ConfigureView['checks']>();
const tablesRead = new Map<string, ConfigureView['tables']>();

/** Every message posted to the page, for the tests. */
export const posted: unknown[] = [];
/** The page's last view, for the tests. */
export const configureView = () => current?.view;
/** Acts as the page would (the tests): the message goes where a click's would. */
export const fromPage = (m: PageMessage) => onMessage(m);
/** Closes the page (the tests). */
export const closeConfigure = () => panel?.dispose();

export function initConfigurePage(extensionUri: vscode.Uri) { media = vscode.Uri.joinPath(extensionUri, 'media'); }

export async function showConfigure(project: ProjectInfo, host: ConfigureHost, tab: ConfigTab = 'app', areas: SettingsArea[] = []) {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.configure', `Settings · ${project.name}`, vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: media ? [vscode.Uri.joinPath(media, 'vendor'), vscode.Uri.joinPath(media, 'configure')] : [],
    });
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { current?.review?.decide(false); panel = undefined; current = undefined; watcher?.dispose(); watcher = undefined; });
    panel.webview.onDidReceiveMessage((m: PageMessage) => void onMessage(m));
    panel.onDidChangeViewState((e) => { if (e.webviewPanel.active && current) { showArea(current); } });
  }
  const again = current?.project.root.fsPath === project.root.fsPath;
  if (!again) {
    current = { project, host, tab, ready: false, queue: [], view: { name: project.name, checks: checks.get(project.root.fsPath) ?? {}, tables: tablesRead.get(project.root.fsPath), errors: {} } };
    panel.webview.html = html(panel.webview, areas, tab);
    watch(project);
  } else {
    current!.tab = tab;
    post({ type: 'tab', tab });
  }
  showArea(current!);
  panel.reveal();
  await load();
}

function post(msg: unknown) {
  posted.push(msg);
  if (!current) { return; }
  if (!current.ready) { current.queue.push(msg); return; }
  void panel?.webview.postMessage(msg);
}

let watcher: vscode.Disposable | undefined;
/** The app's files changed (an edit, a change made elsewhere): read again a moment later. */
function watch(project: ProjectInfo) {
  watcher?.dispose();
  const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(project.root, '**/*.{cs,razor,json,csproj}'));
  let timer: NodeJS.Timeout | undefined;
  const again = (uri: vscode.Uri) => {
    if (/[\\/](bin|obj|\.izzy)[\\/]/.test(uri.fsPath) || current?.review) { return; }
    clearTimeout(timer);
    timer = setTimeout(() => void load(), 800);
  };
  w.onDidChange(again); w.onDidCreate(again); w.onDidDelete(again);
  watcher = w;
}

/** izzy's state of each, read side by side; a tab izzy couldn't read says why. */
async function load() {
  const c = current;
  if (!c) { return; }
  const read = async <T extends ConfigState>(id: ConfigId): Promise<T | null> => {
    try { const s = await c.host.read(c.project, id) as T; delete c.view.errors[id]; return s; } catch (e) { c.view.errors[id] = e instanceof Error ? e.message : String(e); return null; }
  };
  const [email, database, auth, app] = await Promise.all([read<EmailState>('email'), read<DatabaseState>('database'), read<AuthState>('auth'), read<AppState>('app')]);
  const images = app ? await appImages(c.project, app) : {};
  if (current !== c) { return; }
  c.view = { ...c.view, pro: c.host.pro(), email, database, auth, app, images, areas: settingsAreas({ email, database, auth, app }), policies: auth ? await policiesViewOf(c.project, auth).catch(() => null) : null, signIn: auth ? signInView(auth) : null };
  post({ type: 'state', view: c.view, tab: c.tab });
}

async function onMessage(m: PageMessage) {
  const c = current;
  if (!c) { return; }
  const state = (id: ConfigId) => ({ email: c.view.email, database: c.view.database, auth: c.view.auth, app: c.view.app }[id]) ?? undefined;
  switch (m.type) {
    case 'ready': {
      c.ready = true;
      for (const q of c.queue) { void panel?.webview.postMessage(q); }
      c.queue = [];
      return;
    }
    case 'tab': c.tab = m.tab; showArea(c); return;
    case 'command': case 'copy': {
      let a: { args: string[]; hide: string[] };
      if (m.tab === 'policies') {
        // No name yet: no command to show.
        if (!String(m.values.Name ?? '').trim()) { if (m.type === 'command') { post({ type: 'command', tab: m.tab, text: '' }); } return; }
        a = { args: policyArgs(m.values), hide: [] };
      } else {
        const s = state(m.tab);
        if (!s) { return; }
        a = c.host.args(c.project, m.tab, s, m.values, m.way);
      }
      const shown = a.args.map((x) => (a.hide.includes(x) ? '<hidden>' : x)).filter((x, i, all) => !(x === '--project' || all[i - 1] === '--project'));
      if (m.type === 'copy') { await copyText(commandLine(a.args.map((x) => (a.hide.includes(x) ? '<hidden>' : x)), c.project.root.fsPath)); return; }
      post({ type: 'command', tab: m.tab, text: commandLine(shown, c.project.root.fsPath) });
      return;
    }
    case 'review': {
      const s = state(m.tab);
      if (!s || c.review) { return; }
      const a = c.host.args(c.project, m.tab, s, m.values, m.way);
      const tab = m.tab;
      post({ type: 'preparing', tab });
      const applied = await c.host.change(c.project, a.args, a.label ?? LABELS[tab], a.input, pageReview(c, tab)).catch(() => false);
      c.review = undefined;
      if (!applied) { post({ type: 'reviewEnd', tab }); }
      await load();
      return;
    }
    case 'decide': c.review?.decide(m.apply); return;
    case 'openDiff': c.review?.open(m.path); return;
    case 'check': {
      post({ type: 'checking', tab: m.tab });
      const r = await c.host.check(c.project, m.tab);
      const all = checks.get(c.project.root.fsPath) ?? {};
      all[m.tab] = { at: Date.now(), ...r };
      checks.set(c.project.root.fsPath, all);
      c.view.checks = all;
      post({ type: 'state', view: c.view });
      // Connected: the tables are there to read.
      if (m.tab === 'database' && r.check?.ok && !c.view.tables) { await readTables(c); }
      return;
    }
    case 'tables': await readTables(c); return;
    case 'pull': {
      const t = c.view.tables?.result;
      if (!t) { return; }
      const args = [...pullArgs(t, m.pull), '--project', c.project.csproj.fsPath];
      if (m.copy) { await copyText(commandLine(args, c.project.root.fsPath)); return; }
      if (m.command) { post({ type: 'pullCommand', text: commandLine(args.slice(0, -2), c.project.root.fsPath) }); return; }
      if (c.review) { return; }
      post({ type: 'preparing', tab: 'database' });
      const applied = await c.host.pull(c.project, args, pageReview(c, 'database')).catch(() => false);
      c.review = undefined;
      if (!applied) { post({ type: 'reviewEnd', tab: 'database' }); }
      await load();
      if (applied) { await readTables(c); }
      return;
    }
    case 'undo': await c.host.undo(); await load(); if (c.view.tables?.result) { await readTables(c); } return;
    case 'build': await c.host.build(c.project); return;
    case 'openFile': {
      const uri = vscode.Uri.joinPath(c.project.root, ...m.path.split('/'));
      const line = Math.max(0, (m.line ?? 1) - 1);
      await vscode.window.showTextDocument(uri, { selection: new vscode.Range(line, 0, line, 0), viewColumn: vscode.ViewColumn.Beside });
      return;
    }
    case 'addPolicy': {
      if (c.review) { return; }
      post({ type: 'preparing', tab: 'policies' });
      const applied = await c.host.addPolicy(c.project, m.values, pageReview(c, 'policies')).catch(() => false);
      c.review = undefined;
      if (!applied) { post({ type: 'reviewEnd', tab: 'policies' }); }
      await load();
      if (applied) { post({ type: 'select', name: String(m.values.Name) }); }
      return;
    }
    case 'giveRoles': {
      const r = await c.host.giveRoles(c.project, { email: m.email, roles: m.roles, confirmEmail: m.confirmEmail });
      post({ type: 'rolesResult', ...(r ?? { cancelled: true }) });
      return;
    }
    case 'link': if (/^https:\/\//.test(m.url)) { void vscode.env.openExternal(vscode.Uri.parse(m.url)); } return;
    case 'browse': {
      const root = c.project.root;
      const start = m.value ? vscode.Uri.joinPath(root, ...m.value.split('/').slice(0, -1)) : root;
      const types = (m.accept ?? []).map((x) => x.replace(/^\./, ''));
      const picked = await vscode.window.showOpenDialog({ defaultUri: start, canSelectMany: !!m.many, openLabel: m.many ? 'Add' : 'Use This File',
        ...(types.length ? { filters: { [types.map((x) => x.toUpperCase()).join(', ')]: types } } : {}) });
      if (!picked?.length) { return; }
      // Each relative to the app when it's inside it; a picture shown before it's in the app.
      const files = await Promise.all(picked.map(async (u) => {
        const rel = path.relative(root.fsPath, u.fsPath).split(path.sep).join('/');
        return { value: rel.startsWith('..') ? u.fsPath : rel, image: types.length ? await imageData(u) : undefined };
      }));
      post({ type: 'browsed', tab: m.tab, field: m.field, value: files[0].value, image: files[0].image, files });
      return;
    }
    case 'appTitles': if (!c.review) { await appTitles(c); } return;
    case 'image': {
      const s = state('app');
      if (!s || c.review) { return; }
      const a = c.host.args(c.project, 'app', s, m.values);
      const ok = await c.host.write(c.project, a.args, LABELS.app).catch(() => false);
      post({ type: 'imageDone', tab: 'app', what: ok ? m.what : undefined, fields: Object.keys(m.values) });
      await load();
      return;
    }
    case 'reveal': await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.joinPath(c.project.root, ...m.path.split('/'))); return;
    case 'copyText': await copyText(m.text); return;
    case 'fix': {
      const fix = FIXES[m.id];
      if (!fix || c.review) { return; }
      post({ type: 'preparing', tab: fix.tab });
      const applied = await c.host.change(c.project, [...fix.args, '--project', c.project.csproj.fsPath], fix.label, undefined, pageReview(c, fix.tab)).catch(() => false);
      c.review = undefined;
      if (!applied) { post({ type: 'reviewEnd', tab: fix.tab }); }
      await load();
      return;
    }
  }
}

/** The tables Configure › Database has read for an app this session, if it has (the Add page's model list). */
export const tablesKnown = (root: string) => tablesRead.get(root)?.result;
/** Shows the open page's tables, reading them if it hasn't (Add › CRUD's Make Models from Tables…). */
export async function configureShowTables() { if (current && !current.view.tables?.result) { await readTables(current); } }

/** The database's tables from izzy, kept for the window; the page shows "Reading the tables…" meanwhile. */
async function readTables(c: NonNullable<typeof current>) {
  post({ type: 'readingTables' });
  let tables: ConfigureView['tables'];
  try {
    const r = await c.host.tables(c.project);
    tables = r.ok === false ? { at: Date.now(), error: typeof r.error === 'string' ? r.error : r.error?.message ?? 'izzy couldn’t read the tables.' } : { at: Date.now(), result: r };
  } catch (e) {
    const found = e instanceof CliError && e.stdout ? jsonIn(e.stdout)?.value as DbTables | undefined : undefined;
    const said = found?.error ? (typeof found.error === 'string' ? found.error : found.error.message) : undefined;
    tables = { at: Date.now(), error: said ?? (e instanceof Error ? e.message : String(e)) };
  }
  tablesRead.set(c.project.root.fsPath, tables);
  if (current !== c) { return; }
  c.view.tables = tables;
  post({ type: 'state', view: c.view });
}

const LABELS: Record<ConfigId, string> = { email: 'the email settings', database: 'the database settings', auth: 'sign-in', app: 'the app’s settings' };

/**
 * The app's pages from <PageTitle> to <AppTitle>, so their titles end with the app's name: only the tag names change,
 * the title inside stays. An exception to "izzy is the only source of changes" (Israel, Dec 4), until izzy has a
 * command (hand-off 50). Made as a change set and reviewed in the page like izzy's (the files, each diff beside it,
 * Apply or Discard, then Undo); Apply writes it, refusing a file that changed since the review.
 */
async function appTitles(c: NonNullable<typeof current>) {
  const found = await vscode.workspace.findFiles(new vscode.RelativePattern(c.project.root, '**/*.razor'), '**/{bin,obj,node_modules,wwwroot}/**');
  const cs: ChangeSet = { written: false, creates: [], inserts: [], packages: [], conflicts: [], warnings: [], settings: {} };
  const before = new Map<string, string>();
  for (const uri of found) {
    const text = (await vscode.workspace.openTextDocument(uri)).getText();
    const file = path.relative(c.project.root.fsPath, uri.fsPath).split(path.sep).join('/');
    for (const m of text.matchAll(/<(\/?)PageTitle\b/g)) {
      cs.inserts.push({ path: file, offset: m.index! + 1 + m[1].length, length: 'PageTitle'.length, text: 'AppTitle', originalHash: '' });
      before.set(file, text);
    }
  }
  if (!cs.inserts.length) { void vscode.window.showInformationMessage('No page uses <PageTitle> any more.'); return; }
  post({ type: 'preparing', tab: 'app' });
  const result = await reviewChanges(cs, {
    root: c.project.root, label: 'the page titles', build: false, page: pageReview(c, 'app'),
    rerunWithOverwrite: async () => cs,
    apply: async () => {
      const read = async (file: string) => {
        const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(c.project.root, ...file.split('/')));
        const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
        return { bom, text: Buffer.from(bom ? bytes.subarray(3) : bytes).toString('utf8') };
      };
      const now = await Promise.all([...before.keys()].map(async (f) => ({ f, ...(await read(f)) })));
      // A file edited since the review: nothing written, the review again.
      if (now.some((x) => x.text !== before.get(x.f))) { return 'stale'; }
      for (const x of now) {
        let text = x.text;
        for (const ins of cs.inserts.filter((i) => i.path === x.f).sort((a, b) => b.offset - a.offset)) {
          text = text.slice(0, ins.offset) + ins.text + text.slice(ins.offset + ins.length);
        }
        await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(c.project.root, ...x.f.split('/')), Buffer.concat([Buffer.from(x.bom ? [0xef, 0xbb, 0xbf] : []), Buffer.from(text, 'utf8')]));
      }
      return 'written';
    },
  }).catch(() => 'cancelled' as const);
  c.review = undefined;
  if (result !== 'applied') { post({ type: 'reviewEnd', tab: 'app' }); }
  await load();
}

const IMAGE_TYPES: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
/** A picture as a data: address (the page is shared with other IDEs, so no webview addresses), or none past 4 MB. */
async function imageData(uri: vscode.Uri): Promise<string | undefined> {
  const type = IMAGE_TYPES[path.extname(uri.fsPath).toLowerCase()];
  if (!type) { return undefined; }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return bytes.byteLength > 4_000_000 ? undefined : `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
  } catch { return undefined; }
}

/** The App tab's pictures: each site icon that exists and the social image, by their paths in izzy's answer. */
async function appImages(project: ProjectInfo, app: AppState): Promise<Record<string, string>> {
  const social = app.settings.properties.SocialImage?.default;
  // Both from the app's folder (izzy gives og:image as wwwroot/og-image.png too).
  const paths = new Set([...app.icons.filter((i) => i.exists).map((i) => i.path), ...(typeof social === 'string' && social ? [social] : [])]);
  const out: Record<string, string> = {};
  for (const p of paths) {
    const data = await imageData(vscode.Uri.joinPath(project.root, ...p.split('/')));
    if (data) { out[p] = data; }
  }
  return out;
}

/** The review in the page: izzy's files go to the page, its Apply or Discard comes back. */
function pageReview(c: NonNullable<typeof current>, tab: ConfigTab) {
  return {
    decide: (r: PageReview) => new Promise<boolean>((resolve) => {
      c.review = { tab, open: r.open, decide: (apply) => { c.review = undefined; resolve(apply); } };
      post({ type: 'review', tab, files: r.files, packages: r.packages, secret: r.secret, warnings: r.warnings });
    }),
    applied: (what: string) => post({ type: 'applied', tab, what }),
  };
}

/** izzy's sentence when a check exits 1 with its JSON on stdout. */
export function checkFrom(e: unknown): { check?: ConfigCheck; error?: string } {
  const found = e instanceof CliError && e.stdout ? jsonIn(e.stdout)?.value as { check?: ConfigCheck } | undefined : undefined;
  return { check: found?.check, error: found?.check ? undefined : e instanceof Error ? e.message : String(e) };
}

export type { ChangeSet };

/** The page as configure.js will draw it, the tab strip included, with izzy's answers still to come. */
function firstPaint(areas: SettingsArea[], tab: ConfigTab): string {
  const loading = '<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Reading your app’s settings…</span></div>';
  // The page's frame: the tabs and the area (#app, drawn by configure.js).
  return `<div class="settings" id="settings"><div role="tablist" class="stabs" id="areas" aria-label="Settings">${settingsTabsHtml(areas, tab as SettingsAreaId)}</div>`
    + `<div id="app" role="tabpanel" aria-labelledby="tab-${tab}" aria-busy="true"><main id="main" tabindex="-1">${loading}</main></div></div>`;
}

function html(webview: vscode.Webview, areas: SettingsArea[] = [], tab: ConfigTab = 'app'): string {
  const nonce = Math.random().toString(36).slice(2);
  const asset = (f: string) => (media ? webview.asWebviewUri(vscode.Uri.joinPath(media, 'configure', f)).toString() : f);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('configure.css')}">
</head><body>
${firstPaint(areas, tab)}
<script nonce="${nonce}" src="${asset('configure.js')}"></script>
</body></html>`;
}
