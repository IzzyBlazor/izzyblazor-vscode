// Project › Configure as one page: a tab each for Database, Sign-in, Policies, Email and App, every row in the side bar
// opening it on its own tab (the Configure design canvas, concept C). Each tab opens on what the app has, with its
// settings editable in place; Review Changes turns the tab into its review (the files, Apply, Discard), the diffs
// opening in VS Code's diff editor beside it.
//
// The page is meant to be shared with the Visual Studio and Rider extensions later: its own logic is in
// media/configure (plain script and styles, VS Code's theme variables only), and it talks to this file only
// through the messages below. This side runs izzy, opens files and diffs, and keeps nothing the page can work out.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ChangeSet, CliError, commandLine, ItemDescription, jsonIn, PreviewInfo } from './cli';
import { copyText } from './copy';
import { appArgs, AppState, DbTables, personaArgs, PersonaValues, policyChangeArgs, PolicyOp, PolicyUse, PullChoice, pullArgs, UserChange, UserList } from './configure';
import { AuthState, ConfigCheck, ConfigId, ConfigState, DatabaseState, EmailState, SettingsArea, SettingsAreaId, settingsAreas, settingsTabsHtml, SignInWay, signInView } from './configure';
import { elementsHead } from './elements';
import { tabIcon } from './icons';
import { PoliciesView, policiesViewOf } from './policies';
import { ProjectInfo } from './project';
import { PageReview } from './review';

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
  /**
   * The app's database isn't made yet: an SQLite file that isn't there (seen before any check), or a server's database
   * izzy's check calls `database-missing`. `migratesOnStart`: the app makes it itself the first time it runs.
   */
  dbMissing?: { file?: string; host?: string; name?: string; migratesOnStart: boolean } | null;
  /** When the database appeared while the page was open (Run the App, Make It Now): the tab says so once. */
  dbMade?: number;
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
  /** A database that isn't made yet: Run the App (the Preview), or Make It Now (`izzy database update`, at once). */
  | { type: 'runApp' }
  | { type: 'dbUpdate' }
  | { type: 'tab'; tab: ConfigTab }
  /** `way`: on the Sign-in tab, the way of signing in the values are for (`auth add <way>`). */
  /** On Policies, the values carry `op` (`add`, `set`, `rename`, `remove`; New Policy's when left out). */
  | { type: 'command'; tab: ConfigTab; values: Record<string, unknown>; way?: string }
  | { type: 'copy'; tab: ConfigTab; values: Record<string, unknown>; way?: string }
  | { type: 'review'; tab: ConfigId; values: Record<string, unknown>; way?: string }
  | { type: 'decide'; apply: boolean }
  | { type: 'openDiff'; path: string }
  | { type: 'check'; tab: 'email' | 'database' }
  | { type: 'undo' }
  | { type: 'build' }
  | { type: 'openFile'; path: string; line?: number }
  /** A change to a policy, reviewed in the page; izzy's refusal (remove, while it's used) comes back as `policyRefused`. */
  | { type: 'policy'; op: PolicyOp; values: Record<string, unknown> }
  /** Removes a way to sign in (`auth remove`), reviewed in the page. `then`: the way a Switch adds next. */
  | { type: 'removeWay'; way: string; then?: string }
  /** A permissions app's Roles page, in the Preview. */
  | { type: 'rolesPage' }
  /** Accounts on the Sign-in tab: izzy's `user --json`, answered with `users`. */
  | { type: 'users' }
  /** `user set|add`, confirmed in the page (a database change, no Undo); izzy's JSON or refusal comes back as `userDone`. */
  | { type: 'user'; op: 'set' | 'add'; email: string; roles: string[]; removeRoles?: string[]; confirmEmail: boolean }
  /** izzy's link to choose a password, after Add a Person: in the Preview or the browser. */
  | { type: 'passwordLink'; url: string; where: 'preview' | 'browser' }
  /** People to preview as (Sign-in): izzy's `preview --json`, answered with `personas`. */
  | { type: 'personas' }
  /**
   * A person of your own: `add` reviewed in the page, `remove` written at once with Undo (`personaDone` back).
   * `command`: only the command shown (answered `personaCommand`); `copy`: copied.
   */
  | { type: 'persona'; op: 'add' | 'remove'; values: PersonaValues; command?: boolean; copy?: boolean }
  /** Shows the app in the Preview as one of izzy's people (`as`: izzy's header value); `path`: the page to open (a policy's). */
  | { type: 'previewAs'; as: string; path?: string }
  /** izzy's preview piece in Program.cs (`preview add`), reviewed in the page, for an app made before it. */
  | { type: 'previewPiece' }
  | { type: 'link'; url: string }
  /** A path field's Browse: the IDE's file picker, the answer relative to the app's folder. */
  /** `accept`: the file types it takes (`.png`). */
  /** `many`: a list's Browse (the site icons) takes several files at once. */
  | { type: 'browse'; tab: ConfigId; field: string; value?: string; accept?: string[]; many?: boolean }
  /** The App tab's pictures (site icons, link preview image): written at once, with Undo, no review (Israel: you either apply or not). `what` is the page's sentence for it. */
  | { type: 'image'; values: Record<string, unknown>; what: string }
  /** Shows a file or folder of the app in the IDE's file tree. */
  | { type: 'reveal'; path: string }
  /** izzy's icons for the picker (App's Header icon), answered with `icons`. */
  | { type: 'icons' }
  /** Copies a command the page shows as text (izzy database update, a migration command). */
  | { type: 'copyText'; text: string }
  /** A warning's fix, by izzy's id for the warning (`warningsDetail`): izzy's command, reviewed in the page. */
  | { type: 'fix'; tab: ConfigTab; id: string }
  /** The database's tables, read (again). */
  | { type: 'tables' }
  /** Make Models / Bring Models Up to Date: `database pull`, reviewed in the page. `command`: only the command shown; `copy`: copied. */
  | { type: 'pull'; pull: PullChoice; command?: boolean; copy?: boolean };

/** What a fix changes, for Undo Last Change and the page's "Changed …" line; else izzy's own label. */
const FIX_LABELS: Record<string, string> = { 'forwarded-headers': 'the forwarded headers', 'authentication-order': 'the sign-in order', 'page-titles': 'the page titles', 'migrations-other-provider': 'the new migration' };

/** What the extension does for the page: izzy and the IDE. extension.ts fills it in. */
export interface ConfigureHost {
  /** izzy's icons and how often the app uses each, for the icon picker. */
  icons: (project: ProjectInfo) => Promise<unknown>;
  read: (project: ProjectInfo, id: ConfigId) => Promise<ConfigState>;
  /** izzy's arguments for a tab's form values (the same as the form panel's), and the secret izzy reads on stdin. */
  args: (project: ProjectInfo, id: ConfigId, state: ConfigState, values: Record<string, unknown>, way?: string) => { args: string[]; input?: string; hide: string[]; label?: string };
  /** Preview, review in the page, apply. True when applied. */
  change: (project: ProjectInfo, args: string[], label: string, input: string | undefined, page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void },
    refused: (message: string) => void) => Promise<boolean>;
  /** Preview and write at once, with Undo Last Change; true when written. */
  write: (project: ProjectInfo, args: string[], label: string) => Promise<boolean>;
  check: (project: ProjectInfo, id: 'email' | 'database') => Promise<{ check?: ConfigCheck; error?: string }>;
  undo: () => Promise<void>;
  build: (project: ProjectInfo) => Promise<void>;
  /** `user --json`: the app's accounts and the roles izzy offers, or why izzy can't read them. */
  users: (project: ProjectInfo) => Promise<UserList | { error: string }>;
  /** `user set|add … --json`, run at once (the page asked first): izzy's JSON, or its refusal. */
  user: (project: ProjectInfo, op: 'set' | 'add', values: { email: string; roles: string[]; removeRoles?: string[]; confirmEmail: boolean }) => Promise<{ result?: UserChange; error?: string }>;
  /** Opens izzy's password link: the running app's page in the Preview, or the browser. */
  passwordLink: (project: ProjectInfo, url: string, where: 'preview' | 'browser') => Promise<void>;
  /** izzy's `policy add --help --json` for the app (kept). */
  policyDesc: (project: ProjectInfo) => Promise<ItemDescription>;
  /** `policy add|set|rename|remove`, reviewed in the page; true when applied. `refused`: izzy said no, with its sentence and the uses in the way. */
  policy: (project: ProjectInfo, args: string[], label: string, page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void },
    refused: (r: { message: string; uses?: PolicyUse[] }) => void) => Promise<boolean>;
  /** `database tables --json`; izzy's JSON when it exits 1 with it. */
  tables: (project: ProjectInfo) => Promise<DbTables>;
  /** `database pull` (Pro, asked before izzy runs), reviewed in the page with what CRUD pages are behind. */
  pull: (project: ProjectInfo, args: string[], page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void }) => Promise<boolean>;
  /** `auth remove <way>`, written at once with Undo (the page's applied line): izzy's notes, or izzy's refusal. */
  removeWay: (project: ProjectInfo, way: string, label: string, page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void },
    refused: (message: string) => void) => Promise<{ applied: boolean; notes: string[] }>;
  /** Shows the app's Roles page (where a permissions app sets who gets in) in the Preview. */
  rolesPage: (project: ProjectInfo) => Promise<void>;
  /** `preview --json`: who the app can be shown as, your own people with them; or why izzy couldn't say. */
  personas: (project: ProjectInfo) => Promise<PreviewInfo | { error: string }>;
  /** `preview persona add|remove`: reviewed in the page, or written at once (`direct`) with Undo; true when written. */
  persona: (project: ProjectInfo, args: string[], label: string, page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void }, direct: boolean) => Promise<boolean>;
  /** Runs the app in the Preview (the Project view's ▶). */
  runApp: (project: ProjectInfo) => Promise<void>;
  /** `izzy database update`: makes the database with its tables, at once (a database change, not the app's files). */
  dbUpdate: (project: ProjectInfo) => Promise<{ ok: boolean; database?: string; applied?: string[]; error?: string }>;
  /** The Preview, showing the app as `as`, on `path` when given. */
  previewAs: (project: ProjectInfo, as: string, path?: string) => Promise<void>;
  /** izzy's preview piece was added: the app the extension runs starts again, since Program.cs runs once. */
  pieceAdded: (project: ProjectInfo) => void;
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

/** `way`: on Sign-in, the item shown (`people`: People to preview as). */
export async function showConfigure(project: ProjectInfo, host: ConfigureHost, tab: ConfigTab = 'app', areas: SettingsArea[] = [], way?: string) {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.configure', `Settings · ${project.name}`, vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: media ? [vscode.Uri.joinPath(media, 'vendor'), vscode.Uri.joinPath(media, 'configure'), vscode.Uri.joinPath(media, 'fields'), vscode.Uri.joinPath(media, 'icons')] : [],
    });
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { current?.review?.decide(false); panel = undefined; current = undefined; watcher?.dispose(); watcher = undefined; dbWatch?.dispose(); dbWatch = undefined; });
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
  if (way) { post({ type: 'way', way }); }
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

/** izzy's word on a missing SQLite file (`migratesOnStart`), asked once per file: load runs again on every file change. */
const missingChecks = new Map<string, boolean>();
/**
 * Whether the app's database is made yet. SQLite: the file, seen at once, with izzy's check asked once for whether the
 * app makes it on start (offline). A server: only izzy's last check can say (`database-missing`).
 */
async function missingOf(c: NonNullable<typeof current>, d: DatabaseState | null): Promise<ConfigureView['dbMissing']> {
  if (!d?.provider) { return null; }
  const fields = d.connection?.fields ?? {};
  if (d.provider === 'sqlite') {
    const file = typeof fields.File === 'string' ? fields.File : undefined;
    if (!file || fs.existsSync(path.resolve(c.project.root.fsPath, file))) { return null; }
    const key = path.resolve(c.project.root.fsPath, file);
    if (!missingChecks.has(key)) {
      const e = (await c.host.check(c.project, 'database').catch(() => ({ check: undefined }))).check?.error;
      missingChecks.set(key, e?.kind === 'database-missing' && !!e.migratesOnStart);
    }
    return { file, migratesOnStart: missingChecks.get(key)! };
  }
  const e = c.view.checks.database?.check?.error;
  return e?.kind === 'database-missing' ? { host: typeof fields.Host === 'string' ? fields.Host : undefined, name: typeof fields.Name === 'string' ? fields.Name : undefined, migratesOnStart: !!e.migratesOnStart } : null;
}

let dbWatch: vscode.Disposable | undefined;
let dbWatched = '';
/** A missing SQLite file is watched: when it appears (the app ran, Make It Now), izzy checks it and the tab says so. */
function watchDatabase(c: NonNullable<typeof current>, missing: ConfigureView['dbMissing']) {
  const file = missing?.file ? path.resolve(c.project.root.fsPath, missing.file) : '';
  if (file === dbWatched) { return; }
  dbWatch?.dispose(); dbWatch = undefined; dbWatched = file;
  if (!file) { return; }
  const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(path.dirname(file), path.basename(file)));
  w.onDidCreate(() => void databaseMade(c));
  dbWatch = w;
}

/** The database is there now: izzy checks it, and the tab goes back to normal with one line saying it was just made. */
async function databaseMade(c: NonNullable<typeof current>) {
  if (current !== c || !c.view.dbMissing) { return; }
  for (const k of [...missingChecks.keys()]) { if (k.startsWith(c.project.root.fsPath)) { missingChecks.delete(k); } }
  c.view.dbMade = Date.now();
  post({ type: 'checking', tab: 'database' });
  const r = await c.host.check(c.project, 'database');
  const all = checks.get(c.project.root.fsPath) ?? {};
  all.database = { at: Date.now(), ...r };
  checks.set(c.project.root.fsPath, all);
  c.view.checks = all;
  await load();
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
  const dbMissing = await missingOf(c, database);
  if (current !== c) { return; }
  // A check that connected before the file went away isn't true any more.
  if (dbMissing?.file && c.view.checks.database?.check?.ok) {
    const rest = { ...c.view.checks };
    delete rest.database;
    checks.set(c.project.root.fsPath, rest);
    c.view.checks = rest;
  }
  watchDatabase(c, dbMissing);
  c.view = { ...c.view, pro: c.host.pro(), email, database, auth, app, images, dbMissing, areas: settingsAreas({ email, database, auth, app }), policies: auth ? policiesViewOf(c.project, auth, auth.providers.length ? await c.host.policyDesc(c.project).catch(() => undefined) : undefined) : null, signIn: auth ? signInView(auth) : null };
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
        a = { args: policyChangeArgs(c.view.policies?.desc, (m.values.op as PolicyOp | undefined) ?? 'add', m.values), hide: [] };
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
      const applied = await c.host.change(c.project, a.args, a.label ?? LABELS[tab], a.input, pageReview(c, tab), (message) => post({ type: 'refused', tab, message })).catch(() => false);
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
    case 'runApp': post({ type: 'appStarting' }); await c.host.runApp(c.project); return;
    case 'dbUpdate': {
      post({ type: 'dbMaking' });
      const r = await c.host.dbUpdate(c.project);
      if (!r.ok) { post({ type: 'dbUpdateFailed', error: r.error ?? '' }); return; }
      // A server's database, or a file the watcher hasn't seen yet: checked here.
      if (c.view.dbMissing) { await databaseMade(c); }
      return;
    }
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
    case 'policy': {
      if (c.review) { return; }
      const name = String(m.values.Name ?? '');
      const args = [...policyChangeArgs(c.view.policies?.desc, m.op, m.values), '--project', c.project.csproj.fsPath];
      const label = m.op === 'rename' ? `the ${name} policy’s name` : `the ${name} policy`;
      post({ type: 'preparing', tab: 'policies' });
      let refusal: { message: string; uses?: PolicyUse[] } | undefined;
      const applied = await c.host.policy(c.project, args, label, pageReview(c, 'policies'), (r) => { refusal = r; }).catch(() => false);
      c.review = undefined;
      if (!applied) { post({ type: 'reviewEnd', tab: 'policies' }); }
      if (refusal) { post({ type: 'policyRefused', op: m.op, name, ...refusal }); }
      await load();
      if (applied && m.op !== 'remove') { post({ type: 'select', name: m.op === 'rename' ? String(m.values.To) : name }); }
      return;
    }
    case 'rolesPage': await c.host.rolesPage(c.project); return;
    case 'removeWay': {
      if (c.review) { return; }
      const title = c.view.signIn?.ways.find((w) => w.id === m.way)?.title ?? m.way;
      post({ type: 'preparing', tab: 'auth' });
      let refusal: string | undefined;
      const r = await c.host.removeWay(c.project, m.way, title, pageReview(c, 'auth'), (msg) => { refusal = msg; }).catch(() => ({ applied: false, notes: [] }));
      c.review = undefined;
      if (!r.applied) { post({ type: 'reviewEnd', tab: 'auth' }); }
      if (refusal) { post({ type: 'wayRefused', way: m.way, message: refusal }); }
      if (r.applied) { post({ type: 'wayRemoved', way: m.way, then: m.then, notes: r.notes }); }
      await load();
      return;
    }
    case 'users': post({ type: 'users', ...await c.host.users(c.project) }); return;
    case 'user': {
      const r = await c.host.user(c.project, m.op, { email: m.email, roles: m.roles, removeRoles: m.removeRoles ?? [], confirmEmail: m.confirmEmail });
      post({ type: 'userDone', op: m.op, email: m.email, ...r });
      return;
    }
    case 'passwordLink': if (/^https?:\/\//.test(m.url ?? '')) { await c.host.passwordLink(c.project, m.url, m.where); } return;
    case 'personas': post({ type: 'personas', ...await c.host.personas(c.project).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })) }); return;
    case 'persona': {
      const args = [...personaArgs(m.op, m.values), '--project', c.project.csproj.fsPath];
      if (m.copy) { await copyText(commandLine(args, c.project.root.fsPath)); return; }
      if (m.command) { post({ type: 'personaCommand', text: commandLine(args.slice(0, -2), c.project.root.fsPath) }); return; }
      if (c.review) { return; }
      const name = m.values.name.trim();
      if (m.op === 'add') { post({ type: 'preparing', tab: 'auth' }); }
      // The page's line after: what happened to the Preview's list, with Undo; no Build the App (a file of izzy's, not the app's code).
      const page = pageReview(c, 'auth');
      const said = m.op === 'add' ? `Added ${name} to the Preview’s list` : `Removed ${name} from the Preview’s list`;
      const applied = await c.host.persona(c.project, args, `${name} in the Preview’s list`, { decide: page.decide, applied: () => post({ type: 'applied', tab: 'auth', what: said, noBuild: true }) }, m.op === 'remove').catch(() => false);
      c.review = undefined;
      if (!applied && m.op === 'add') { post({ type: 'reviewEnd', tab: 'auth' }); }
      post({ type: 'personaDone', op: m.op, name, applied });
      post({ type: 'personas', ...await c.host.personas(c.project).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })) });
      return;
    }
    case 'previewAs': await c.host.previewAs(c.project, m.as, typeof m.path === 'string' && m.path.startsWith('/') ? m.path : undefined); return;
    case 'previewPiece': {
      if (c.review) { return; }
      post({ type: 'preparing', tab: 'auth' });
      const page = pageReview(c, 'auth');
      const applied = await c.host.persona(c.project, ['preview', 'add', '--project', c.project.csproj.fsPath], 'izzy’s preview piece',
        { decide: page.decide, applied: () => post({ type: 'applied', tab: 'auth', what: 'Added the preview lines to Program.cs' }) }, false).catch(() => false);
      c.review = undefined;
      if (!applied) { post({ type: 'reviewEnd', tab: 'auth' }); } else { c.host.pieceAdded(c.project); }
      post({ type: 'personas', ...await c.host.personas(c.project).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })) });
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
        return { value: rel.startsWith('..') ? u.fsPath : rel, image: types.length ? await imageData(u) : undefined, kind: await iconKind(u) };
      }));
      post({ type: 'browsed', tab: m.tab, field: m.field, value: files[0].value, image: files[0].image, files });
      return;
    }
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
    case 'icons': { const icons = await c.host.icons(c.project); if (current === c) { post(icons); } return; }
    case 'copyText': await copyText(m.text); return;
    case 'fix': {
      // izzy's command for the warning, from the tab's state (the Policies tab's warnings are Sign-in's).
      const s = state(m.tab === 'policies' ? 'auth' : m.tab);
      const fix = s?.warningsDetail?.find((d) => d.id === m.id)?.fix;
      if (!fix || c.review) { return; }
      post({ type: 'preparing', tab: m.tab });
      const label = FIX_LABELS[m.id] ?? fix.label;
      const applied = await c.host.change(c.project, [...fix.args, '--project', c.project.csproj.fsPath], label, undefined, pageReview(c, m.tab), (message) => post({ type: 'refused', tab: m.tab, message })).catch(() => false);
      c.review = undefined;
      if (!applied) { post({ type: 'reviewEnd', tab: m.tab }); }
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

const IMAGE_TYPES: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
/** A picture as a data: address (the page is shared with other IDEs, so no webview addresses), or none past 4 MB. */
/** What izzy takes one of as a site icon: `svg`, `ico`, or a PNG by its size (`png 192x192`). */
export async function iconKind(uri: vscode.Uri): Promise<string | undefined> {
  const ext = path.extname(uri.fsPath).toLowerCase().slice(1);
  if (ext !== 'png') { return ext === 'svg' || ext === 'ico' ? ext : undefined; }
  try {
    const b = Buffer.from(await vscode.workspace.fs.readFile(uri));
    return b.length > 24 ? `png ${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : undefined;
  } catch { return undefined; }
}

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
  const asset = (f: string, dir = 'configure') => (media ? webview.asWebviewUri(vscode.Uri.joinPath(media, dir, f)).toString() : f);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('configure.css')}">
<link rel="stylesheet" href="${asset('icons.css', 'icons')}">
<link rel="stylesheet" href="${asset('fields.css', 'fields')}">
</head><body>
${firstPaint(areas, tab)}
<script nonce="${nonce}" src="${asset('icons.js', 'icons')}"></script>
<script nonce="${nonce}" src="${asset('fields.js', 'fields')}"></script>
<script nonce="${nonce}" src="${asset('configure.js')}"></script>
</body></html>`;
}
