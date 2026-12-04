// Project › Configure as one page: a tab each for Email, Database, Sign-in and Policies, every row in the side bar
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
import { policyArgs } from './configure';
import { AuthState, ConfigCheck, ConfigId, ConfigState, DatabaseState, EmailState, SignInWay, signInView } from './configure';
import { elementsHead } from './elements';
import { tabIcon } from './icons';
import { PoliciesView, policiesViewOf } from './policies';
import { ProjectInfo } from './project';
import { PageReview } from './review';

export type ConfigTab = ConfigId | 'policies';

/** What the page shows, sent whole: izzy's own answers, as it gave them. */
export interface ConfigureView {
  app: string;
  email?: EmailState | null;
  database?: DatabaseState | null;
  auth?: AuthState | null;
  policies?: PoliciesView | null;
  /** The Sign-in tab: every way, grouped, with its settings and state; the roles the policies ask for. */
  signIn?: { ways: SignInWay[]; roles: string[] } | null;
  /** The last check of each, while this window is open: when, and what izzy found. */
  checks: Partial<Record<'email' | 'database', { at: number; check?: ConfigCheck; error?: string }>>;
  errors: Partial<Record<ConfigId, string>>;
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
  | { type: 'browse'; tab: ConfigId; field: string; value?: string }
  /** Shows a file or folder of the app in the IDE's file tree. */
  | { type: 'reveal'; path: string }
  /** Copies a command that isn't izzy's (dotnet ef database update). */
  | { type: 'copyText'; text: string }
  /** A warning's fix, by its id (`FIXES`): izzy's command, reviewed in the page. */
  | { type: 'fix'; id: keyof typeof FIXES };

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
  check: (project: ProjectInfo, id: 'email' | 'database') => Promise<{ check?: ConfigCheck; error?: string }>;
  undo: () => Promise<void>;
  build: (project: ProjectInfo) => Promise<void>;
  /** `user set`: what changed ("jamie@… has Viewer"), izzy's refusal, or nothing when the person said no. */
  giveRoles: (project: ProjectInfo, values: { email: string; roles: string[]; confirmEmail: boolean }) => Promise<{ done?: string; error?: string } | undefined>;
  addPolicy: (project: ProjectInfo, values: Record<string, unknown>, page: { decide: (r: PageReview) => Promise<boolean>; applied: (what: string) => void }) => Promise<boolean>;
}

let panel: vscode.WebviewPanel | undefined;
let media: vscode.Uri | undefined;
let current: {
  project: ProjectInfo; host: ConfigureHost; view: ConfigureView; tab: ConfigTab; ready: boolean; queue: unknown[];
  review?: { tab: ConfigTab; open: (path: string) => void; decide: (apply: boolean) => void };
} | undefined;
const checks = new Map<string, ConfigureView['checks']>();

/** Every message posted to the page, for the tests. */
export const posted: unknown[] = [];
/** The page's last view, for the tests. */
export const configureView = () => current?.view;
/** Acts as the page would (the tests): the message goes where a click's would. */
export const fromPage = (m: PageMessage) => onMessage(m);
/** Closes the page (the tests). */
export const closeConfigure = () => panel?.dispose();

export function initConfigurePage(extensionUri: vscode.Uri) { media = vscode.Uri.joinPath(extensionUri, 'media'); }

export async function showConfigure(project: ProjectInfo, host: ConfigureHost, tab: ConfigTab = 'database') {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.configure', 'Configure', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: media ? [vscode.Uri.joinPath(media, 'vendor'), vscode.Uri.joinPath(media, 'configure')] : [],
    });
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { current?.review?.decide(false); panel = undefined; current = undefined; watcher?.dispose(); watcher = undefined; });
    panel.webview.onDidReceiveMessage((m: PageMessage) => void onMessage(m));
  }
  const again = current?.project.root.fsPath === project.root.fsPath;
  if (!again) {
    current = { project, host, tab, ready: false, queue: [], view: { app: project.name, checks: checks.get(project.root.fsPath) ?? {}, errors: {} } };
    panel.title = `Configure · ${project.name}`;
    panel.webview.html = html(panel.webview);
    watch(project);
  } else {
    current!.tab = tab;
    post({ type: 'tab', tab });
  }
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

/** izzy's state of all four, read side by side; a tab izzy couldn't read says why. */
async function load() {
  const c = current;
  if (!c) { return; }
  const read = async <T extends ConfigState>(id: ConfigId): Promise<T | null> => {
    try { const s = await c.host.read(c.project, id) as T; delete c.view.errors[id]; return s; } catch (e) { c.view.errors[id] = e instanceof Error ? e.message : String(e); return null; }
  };
  const [email, database, auth] = await Promise.all([read<EmailState>('email'), read<DatabaseState>('database'), read<AuthState>('auth')]);
  if (current !== c) { return; }
  c.view = { ...c.view, email, database, auth, policies: auth ? await policiesViewOf(c.project, auth).catch(() => null) : null, signIn: auth ? signInView(auth) : null };
  post({ type: 'state', view: c.view, tab: c.tab });
}

async function onMessage(m: PageMessage) {
  const c = current;
  if (!c) { return; }
  const state = (id: ConfigId) => (id === 'email' ? c.view.email : id === 'database' ? c.view.database : c.view.auth) ?? undefined;
  switch (m.type) {
    case 'ready': {
      c.ready = true;
      for (const q of c.queue) { void panel?.webview.postMessage(q); }
      c.queue = [];
      return;
    }
    case 'tab': c.tab = m.tab; return;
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
      return;
    }
    case 'undo': await c.host.undo(); await load(); return;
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
      const picked = await vscode.window.showOpenDialog({ defaultUri: start, canSelectMany: false, openLabel: 'Use This File' });
      if (!picked?.[0]) { return; }
      const rel = path.relative(root.fsPath, picked[0].fsPath).split(path.sep).join('/');
      post({ type: 'browsed', tab: m.tab, field: m.field, value: rel.startsWith('..') ? picked[0].fsPath : rel });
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

const LABELS: Record<ConfigId, string> = { email: 'the email settings', database: 'the database settings', auth: 'sign-in' };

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

function html(webview: vscode.Webview): string {
  const nonce = Math.random().toString(36).slice(2);
  const asset = (f: string) => (media ? webview.asWebviewUri(vscode.Uri.joinPath(media, 'configure', f)).toString() : f);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('configure.css')}">
</head><body>
<div id="app" aria-busy="true"><header class="top"><h1>Configure</h1></header><div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Reading your app’s settings…</span></div></div>
<script nonce="${nonce}" src="${asset('configure.js')}"></script>
</body></html>`;
}
