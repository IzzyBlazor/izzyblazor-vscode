// Live preview: the app running with hot reload (`dotnet watch`), and the page under the cursor shown in a
// panel beside the editor, at phone, tablet or desktop width. Edits (typed, or made in Properties) reload
// the page as dotnet watch applies them. Like Flutter's edit-and-see loop, for Blazor.
import { ChildProcess, execFile, execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Persona, PreviewInfo, resolveEnv } from './cli';
import { ACCOUNT, accountPersona } from './people';
import { tabIcon } from './icons';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { fillRoute, findRoutes, matchRoute, Route, routesIn } from './audit';
import { pageFile } from './pages';
import { PageAnswer, Relay, startRelay } from './framing';
import { pickProject, ProjectInfo } from './project';
import { setRunning } from './sidebar';

/** Theme values shown on a page before they're saved: data-ib-* attributes and --ib-* variables for <html>. */
export interface LiveTheme { attrs: Record<string, string>; vars: Record<string, string> }

/** What Preview as needs from izzy (filled in by the extension). */
export interface PreviewHost {
  /** `izzy preview --json` for the app. */
  info(project: ProjectInfo): Promise<PreviewInfo>;
  /** izzy's preview piece in Program.cs (`izzy preview add`), through the usual review: true once applied. */
  install(project: ProjectInfo): Promise<boolean>;
  /** The app has no sign-in: Settings › Sign-in. */
  addSignIn(project: ProjectInfo): void;
  /** Preview As an Account…: one of the app's accounts, picked from izzy's list of them. */
  pickAccount(project: ProjectInfo, current?: string): Promise<Persona | undefined>;
  /** Add a Person to Preview As…: Settings › Sign-in › People to preview as. */
  addPersona(project: ProjectInfo): void;
  /** Check Accessibility as Each Role: the accessibility audit of the page shown, once as each role. */
  checkEveryone(project: ProjectInfo, page: string): void;
}

/** The token a run the extension starts gets (the app reads IZZY_PREVIEW_TOKEN; an app started elsewhere writes its own file). */
const RUN_TOKEN = randomBytes(24).toString('hex');

/** The person last picked in each app's Preview (by the app's folder), shown again when the Preview next shows that app. */
const LAST_AS = 'izzy.preview.as';
/** An address that is a login page: /Account/Login, /login, /signin. */
const isLoginPath = (p: string) => /(^|\/)(log-?in|sign-?in)(\/|$)/i.test(p.split(/[?#]/)[0]);

/** A persona's short name: a policy's own name (its izzy name is its description), else izzy's name. */
export const personaShort = (p: Persona) => p.source === 'policy' ? p.as.replace(/^policy:/, '') : p.name;

/** Device sizes in CSS pixels, portrait (width × height). Desktop fills the panel. */
const SIZES: Record<string, [number, number] | undefined> = { phone: [390, 844], tablet: [768, 1024], desktop: undefined };

/** The app, run by `dotnet watch` in a terminal the extension drives, so its address can be read. */
class AppRun implements vscode.Disposable {
  private child: ChildProcess | undefined;
  private terminal: vscode.Terminal | undefined;
  private readonly write = new vscode.EventEmitter<string>();
  private readonly closed = new vscode.EventEmitter<number | void>();
  private readonly urlFound = new vscode.EventEmitter<string>();
  readonly onUrl = this.urlFound.event;
  /** dotnet watch applied a change, or restarted the app after one it couldn't apply: the page should reload. */
  private readonly changed = new vscode.EventEmitter<string>();
  readonly onChanged = this.changed.event;
  url: string | undefined;
  private seen: string[] = [];
  private pick: NodeJS.Timeout | undefined;

  constructor(readonly project: ProjectInfo, private readonly onExit: () => void) {}

  /** Started and not yet stopped: from the moment start() is called (the process spawns when the terminal opens). */
  private ended = false;
  private began = false;
  get running() { return this.began && !this.ended && (!this.child || this.child.exitCode === null); }

  start() {
    this.began = true;
    const pty: vscode.Pseudoterminal = {
      onDidWrite: this.write.event,
      onDidClose: this.closed.event,
      open: () => void this.spawn(),
      close: () => this.stop(),
      handleInput: (data) => { if (data === '\x03') { this.stop(); } },
    };
    this.terminal = vscode.window.createTerminal({ name: `${this.project.name} (hot reload)`, pty, iconPath: new vscode.ThemeIcon('flame') });
  }

  showTerminal() { this.terminal?.show(true); }

  private async spawn() {
    // IZZYBLAZOR_PREVIEW lets IzzyBlazor (in Development) drop X-Frame-Options, which antiforgery adds and
    // which would keep pages with forms out of the preview panel.
    // IZZY_PREVIEW_TOKEN: Preview as's token (izzy preview), so the extension knows it without waiting for the app's file.
    const env = { ...(await resolveEnv()), DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER: '1', DOTNET_WATCH_RESTART_ON_RUDE_EDIT: 'true', IZZYBLAZOR_PREVIEW: '1', IZZY_PREVIEW_TOKEN: RUN_TOKEN };
    this.write.fire(`\x1b[2mdotnet watch --project ${this.project.csproj.fsPath}\x1b[0m\r\n`);
    const child = spawn('dotnet', ['watch', '--project', this.project.csproj.fsPath, '--non-interactive'],
      { cwd: this.project.root.fsPath, env, detached: process.platform !== 'win32' });
    this.child = child;
    const onData = (d: Buffer) => {
      const text = String(d);
      this.write.fire(text.replace(/\r?\n/g, '\r\n'));
      // Strip color codes first: they can sit right after the address.
      const plain = text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
      for (const m of plain.matchAll(/Now listening on:\s*(https?:\/\/[^\s\x1b]+)/g)) { this.found(m[1]); }
      // .NET 10: "C# and Razor changes applied in 1467ms." (and the CSS and static asset kinds of "… changes
      // applied"). Earlier: "Hot reload succeeded.", "Hot reload of changes succeeded.", "Hot reload of scoped css
      // succeeded." A partial success still changed something. "No C# changes to apply" doesn't match.
      const applied = /(?:[\w#,/ ]+ )?changes applied\b|Hot reload (?:of [\w ]+ )?(?:partially )?succeeded/i.exec(plain);
      if (applied) { this.changed.fire(applied[0]); }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', (e) => {
      this.write.fire(`\r\n${e.message}\r\n`);
      // dotnet didn't start at all: no exit event follows.
      if (child.pid === undefined && !this.ended) { this.ended = true; this.child = undefined; this.url = undefined; this.onExit(); }
    });
    child.on('exit', (code) => {
      this.ended = true;
      this.write.fire(`\r\n\x1b[2mThe app stopped${code ? ` (exit code ${code})` : ''}.\x1b[0m\r\n`);
      this.child = undefined;
      this.url = undefined;
      this.onExit();
    });
  }

  /** The app's address. With both http and https, prefer https (the dev certificate is trusted locally). */
  private found(raw: string) {
    // A second "Now listening" means dotnet watch restarted the app (a change hot reload couldn't apply).
    if (this.url) { this.seen = []; }
    const restarted = !!this.url;
    this.seen.push(raw.replace(/\/\/(\[::\]|0\.0\.0\.0|\+|\*)/, '//localhost'));
    clearTimeout(this.pick);
    this.pick = setTimeout(() => {
      this.url = this.seen.find((u) => u.startsWith('https:')) ?? this.seen[0];
      this.urlFound.fire(this.url);
      if (restarted) { this.changed.fire('The app restarted'); }
    }, 400);
  }

  /** Ends dotnet watch and the app under it. `sync` when the window is closing: Windows doesn't end a child with its parent. */
  stop(sync = false) {
    const child = this.child;
    if (!child?.pid) { return; }
    if (process.platform === 'win32') {
      const args = ['/pid', String(child.pid), '/T', '/F'];
      if (sync) { try { execFileSync('taskkill', args, { stdio: 'ignore', timeout: 5000 }); } catch { /* already gone */ } }
      else { execFile('taskkill', args, () => undefined); }
    } else { try { process.kill(-child.pid, 'SIGINT'); } catch { child.kill('SIGINT'); } }
  }

  dispose(sync = false) { this.ended = true; this.stop(sync); this.terminal?.dispose(); }
}

/**
 * Stops an app the Preview didn't start (found answering at its address, often a dotnet watch left by a window
 * reloaded on Windows): the process listening on the address's port, when it's the app (its own name or dotnet),
 * and the dotnet processes above it (dotnet watch). False when nothing was stopped.
 */
export async function stopListening(url: string, appName: string): Promise<boolean> {
  const port = Number(new URL(url).port || (url.startsWith('https') ? 443 : 80));
  if (process.platform === 'win32') {
    const script = `$ErrorActionPreference='SilentlyContinue'
$c = Get-NetTCPConnection -LocalPort ${port} -State Listen | Select-Object -First 1
if (-not $c) { exit 3 }
$p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"
$n = [IO.Path]::GetFileNameWithoutExtension($p.Name)
if ($n -ne '${appName.replace(/'/g, "''")}' -and $n -ne 'dotnet') { exit 4 }
$top = $p
while ($true) { $up = Get-CimInstance Win32_Process -Filter "ProcessId=$($top.ParentProcessId)"; if ($up -and $up.Name -eq 'dotnet.exe') { $top = $up } else { break } }
taskkill /pid $top.ProcessId /T /F | Out-Null
exit 0`;
    return new Promise((resolve) => execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 15000 }, (e) => resolve(!e)));
  }
  return new Promise((resolve) => execFile('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], (e, out) => {
    const pid = Number(String(out).trim().split('\n')[0]);
    if (e || !pid) { resolve(false); return; }
    execFile('ps', ['-o', 'ppid=,command=', '-p', String(pid)], (_e2, ps) => {
      const ppid = Number(String(ps).trim().split(/\s+/)[0]);
      try { process.kill(pid, 'SIGINT'); } catch { /* gone */ }
      execFile('ps', ['-o', 'command=', '-p', String(ppid)], (_e3, cmd) => {
        if (/dotnet.*watch/.test(String(cmd))) { try { process.kill(ppid, 'SIGINT'); } catch { /* gone */ } }
        resolve(true);
      });
    });
  }));
}

/** Where the Preview opens next to the page being edited (`izzyblazor.preview.position`). */
type Place = 'beside' | 'above' | 'below';
const PLACES: { id: Place; label: string; detail: string }[] = [
  { id: 'beside', label: 'Beside the Editor', detail: 'To the right of the page you’re editing' },
  { id: 'above', label: 'Above the Editor', detail: 'The page on top, its code underneath' },
  { id: 'below', label: 'Below the Editor', detail: 'The code on top, the page underneath' },
];
/** The editor group the person last had the Preview in, so it opens there again. */
const COLUMN_KEY = 'izzy.preview.column';
const place = (): Place => {
  const v = vscode.workspace.getConfiguration('izzyblazor').get<string>('preview.position');
  return PLACES.some((p) => p.id === v) ? v as Place : 'beside';
};

export class Preview implements vscode.Disposable {
  private run: AppRun | undefined;
  private panel: vscode.WebviewPanel | undefined;
  private path = '/';
  private width: keyof typeof SIZES = 'desktop';
  private landscape = false;
  private follow = true;
  /** The last text editor that had focus: the Preview opens next to it. */
  private editor: vscode.TextEditor | undefined = vscode.window.activeTextEditor;
  private readonly subs: vscode.Disposable[] = [];
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);

  /** The preview loads the app through this, so headers that forbid framing don't blank the panel. */
  private relay: { target: string; relay: Relay } | undefined;

  /** An app already running outside the extension (F5, a terminal), shown as it is: no hot reload events. */
  private attached: { project: ProjectInfo; url: string } | undefined;

  /** Theme edits not yet saved, shown on the page (from the Theme page). */
  private theme: LiveTheme | undefined;

  /** Set by the extension: izzy's side of Preview as. */
  host: PreviewHost | undefined;
  /** Preview as: who was asked for (none: Me), what the app said it showed the last page as, or its refusal. */
  private who: { want?: Persona; said?: 'ok' | 'unknown'; refused?: string } = {};
  /** Someone picked in an app without izzy's preview piece: a card in place of the page. */
  private needs: Persona | undefined;
  /** izzy's answer for the app shown: its headers, token file and who it can be. */
  private info: { root: string; info: PreviewInfo } | undefined;
  /** The app started or stopped, or the page changed: the Theme page shows the same page. */
  private readonly changedState = new vscode.EventEmitter<void>();
  readonly onDidChangeState = this.changedState.event;
  /** dotnet watch applied a change: pages showing the app should load again. */
  private readonly reloaded = new vscode.EventEmitter<void>();
  readonly onDidReload = this.reloaded.event;
  /** A click in the Preview went to another page (the Site Map selects it). */
  private readonly navigatedTo = new vscode.EventEmitter<string>();
  readonly onDidNavigate = this.navigatedTo.event;

  constructor(private readonly context: vscode.ExtensionContext, private readonly log: (line: string) => void = () => undefined) {
    this.status.command = 'izzy.preview';
    this.subs.push(this.status, vscode.window.onDidChangeActiveTextEditor((e) => { if (e) { this.editor = e; } this.followEditor(e); }));
    // The app's routes, for the page's file on the toolbar: read again when a .razor file comes, goes or is saved.
    const razor = vscode.workspace.createFileSystemWatcher('**/*.razor', false, true, false);
    const stale = () => { this.routes = undefined; void this.sendFile(); };
    this.subs.push(razor, razor.onDidCreate(stale), razor.onDidDelete(stale),
      vscode.workspace.onDidSaveTextDocument((d) => { if (d.fileName.endsWith('.razor')) { stale(); } }));
  }

  dispose() { this.run?.dispose(true); this.panel?.dispose(); this.relay?.relay.close(); this.subs.forEach((d) => d.dispose()); }

  private async frameBase(target: string): Promise<string | undefined> {
    if (this.relay?.target !== target) {
      this.relay?.relay.close();
      try {
        this.relay = { target, relay: await startRelay(target, this.log, (a) => this.answered(a)) };
        this.relay.relay.setPersona(this.headers());
        this.log(`Preview: showing ${target} (served at ${this.relay.relay.url}).`);
      } catch (e) {
        this.log(`Preview: couldn’t start its local server (${String(e)}). Loading the app directly, so some pages may stay blank.`);
        this.relay = undefined;
        return target;
      }
    }
    return this.relay.relay.url;
  }

  /** Preview the page in the editor (or the app's home page), starting the app if it isn't running. */
  async show(uri?: vscode.Uri) {
    if (await this.start(uri)) { await this.openPanel(); this.update(); void this.restoreWho(); }
  }

  /** Preview one page (the Pages group's button): its address, asking for a {parameter} with no value yet. */
  async showPage(route: Route) {
    const address = await fillRoute(this.context.workspaceState, route.template, `Preview ${route.template}`, 'missing');
    if (address === undefined) { return; }
    if (await this.start(route.uri)) { this.path = address; await this.openPanel(); this.update(); void this.restoreWho(); }
  }

  private routes: { root: string; list: Promise<Route[]> } | undefined;
  private routesOf(project: ProjectInfo): Promise<Route[]> {
    if (this.routes?.root !== project.root.fsPath) { this.routes = { root: project.root.fsPath, list: findRoutes(project) }; }
    return this.routes.list;
  }

  /** The page's file for the toolbar's chip and ⋯ menu: short ("Deals/Detail.razor"), and in full for its tooltip. */
  private async sendFile() {
    if (!this.panel) { return; }
    const project = this.project;
    const route = project ? matchRoute(this.path, await this.routesOf(project)) : undefined;
    void this.panel?.webview.postMessage({ type: 'file',
      file: route && project ? pageFile(route.uri.fsPath, project.root.fsPath) : undefined,
      full: route ? vscode.workspace.asRelativePath(route.uri) : undefined });
  }

  /** Open the .razor file of the page the Preview shows (the toolbar's button), in the editor, not the Preview's group. */
  private async openPageFile() {
    const project = this.project;
    const route = project ? matchRoute(this.path, await this.routesOf(project)) : undefined;
    if (!route) {
      void vscode.window.showInformationMessage(`None of your app’s .razor files has the address ${this.path}. The page may come from a package or a library.`);
      return;
    }
    await this.openFile(route);
  }

  /**
   * Open a page's file at its @page line in the code's editor group, never over the Preview (the Pages group's
   * rows, Open This Page's File): the last text editor's group, else a group without the Preview, else beside it.
   */
  async openFile(route: Route) {
    const isPreview = (t: vscode.Tab) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('izzy.preview');
    // The last editor, if its group is still there and isn't the Preview's: just after a group closes, its editor
    // can still be listed as visible, with a column that now names another group.
    const editor = this.editor && vscode.window.visibleTextEditors.includes(this.editor)
      && vscode.window.tabGroups.all.some((g) => g.viewColumn === this.editor!.viewColumn && !g.tabs.some(isPreview)) ? this.editor : undefined;
    let column = editor?.viewColumn
      ?? vscode.window.tabGroups.all.find((g) => g.isActive && !g.tabs.some(isPreview))?.viewColumn
      ?? vscode.window.tabGroups.all.find((g) => !g.tabs.some(isPreview))?.viewColumn;
    if (!column && this.panel) {
      // Only the Preview's group is left (the code's closed with its last file): a new one on the code's side of
      // it, opposite where the Preview goes (left of it beside, under it above, over it below).
      this.panel.reveal(undefined, false);
      const where = place();
      await vscode.commands.executeCommand(where === 'above' ? 'workbench.action.newGroupBelow'
        : where === 'below' ? 'workbench.action.newGroupAbove' : 'workbench.action.newGroupLeft');
      // The new group by its own column: Active can still name the Preview's group a moment after.
      column = vscode.window.tabGroups.all.find((g) => !g.tabs.some(isPreview))?.viewColumn ?? vscode.ViewColumn.Active;
    }
    const at = new vscode.Position(route.line, 0);
    await vscode.window.showTextDocument(route.uri, { viewColumn: column ?? vscode.ViewColumn.Beside, selection: new vscode.Range(at, at), preview: true });
  }

  /**
   * Run the app with hot reload (the page in `uri`, or the editor's, becomes the one shown), without opening
   * the Preview: the Theme page shows the app itself. False when no app was picked.
   */
  async start(uri?: vscode.Uri): Promise<boolean> {
    const doc = uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
    const project = await pickProject({ requireIzzy: true, uri: doc?.uri });
    if (!project) { return false; }
    const route = doc ? this.routeOf(doc) : undefined;
    if (route) { this.path = route; }

    if (this.attached?.project.root.fsPath === project.root.fsPath && !this.run?.running) { this.update(); return true; }
    this.attached = undefined;
    if (this.run && this.run.project.root.fsPath !== project.root.fsPath) { this.run.dispose(); this.run = undefined; }
    if (!this.run?.running) { this.launch(project); }
    this.update();
    return true;
  }

  private launch(project: ProjectInfo) {
    this.run?.dispose();
    if (this.info && this.info.root !== project.root.fsPath) { this.info = undefined; this.who = {}; this.needs = undefined; }
    this.run = new AppRun(project, () => this.update());
    this.run.onUrl(() => this.update());
    this.run.onChanged((why) => this.reload(why));
    this.run.start();
  }

  // ── Preview as (izzy preview) ──

  /** Who `as` is: one of izzy's people, or an account when the app takes them (the app refuses one it doesn't have). */
  private person(as: string): Persona | undefined {
    const info = this.info?.info;
    return info?.personas.find((x) => x.as === as) ?? (info?.accounts && as.startsWith(ACCOUNT) ? accountPersona(as.slice(ACCOUNT.length)) : undefined);
  }

  /** The person menu's Preview As an Account…. */
  private async pickAccount() {
    const project = this.project;
    if (!project || !this.host) { return; }
    const p = await this.host.pickAccount(project, this.who.want?.as);
    if (p && this.project === project) { await this.previewAs(p.as, p); }
  }

  /** The headers the relay sends the app: none as Me, or after the app refused the persona (the page is shown as Me). */
  private headers() {
    const p = this.who.want, info = this.info?.info;
    if (!p || this.who.refused || !info) { return undefined; }
    return { header: info.header, tokenHeader: info.tokenHeader, as: p.as, token: this.token(info) };
  }

  /** The token: the run's own when the extension started the app, else the one the app wrote (read again each time). */
  private token(info: PreviewInfo): string {
    if (this.run?.running) { return RUN_TOKEN; }
    const server = info.project.server;
    const folder = server ? path.resolve(info.project.folder, /\.csproj$/i.test(server) ? path.dirname(server) : server) : info.project.folder;
    try { return fs.readFileSync(path.join(folder, info.tokenFile), 'utf8').trim(); } catch { return ''; }
  }

  /** The person picked last for the app shown, as Me's stand-in: kept per app, so the Preview opens as them again. */
  private remember(as: string | undefined) {
    const project = this.project;
    if (!project) { return; }
    const all = { ...this.context.workspaceState.get<Record<string, string>>(LAST_AS, {}) };
    if (as) { all[project.root.fsPath] = as; } else { delete all[project.root.fsPath]; }
    void this.context.workspaceState.update(LAST_AS, all);
  }

  /** Showing the app again as the person picked last in it, once izzy's list says they're still there and the app has izzy's lines. */
  private async restoreWho() {
    const project = this.project;
    if (!project || !this.host || this.who.want || this.needs) { return; }
    const as = this.context.workspaceState.get<Record<string, string>>(LAST_AS, {})[project.root.fsPath];
    if (!as) { return; }
    try { if (this.info?.root !== project.root.fsPath) { this.info = { root: project.root.fsPath, info: await this.host.info(project) }; } } catch { return; }
    const p = this.person(as);
    if (!p || !this.info.info.installed || this.who.want || this.project !== project) { return; }
    this.who = { want: p };
    this.log(`Preview: showing the app as ${personaShort(p)} again, the person picked last.`);
    this.applyWho(true);
  }

  /** Me on a login page: the Preview is its own browser, where nobody has signed in. izzy's first role person is offered. */
  private async meOnLogin() {
    const project = this.project;
    if (this.who.want || !project || !isLoginPath(this.path)) { this.postWho(); return; }
    if (this.host && this.info?.root !== project.root.fsPath) {
      try { this.info = { root: project.root.fsPath, info: await this.host.info(project) }; } catch { /* the band says it without a person */ }
    }
    this.postWho();
  }

  /** Only who the page is shown as (a click in the page moved it): the toolbar's button and band, without the frame. */
  private postWho() {
    void this.panel?.webview.postMessage({ type: 'who', who: this.whoView(), current: this.who.refused ? 'me' : this.who.want?.as ?? 'me' });
  }

  /** What the toolbar's person button and the band under it say. */
  private whoView() {
    const p = this.who.want;
    if (!p && isLoginPath(this.path)) {
      // Not signed in here, so Me is a visitor: say so, and offer the app's first role (izzy's, nothing to set up).
      const first = this.info?.root === this.project?.root.fsPath && this.info?.info.installed ? this.info?.info.personas.find((x) => x.source === 'derived') : undefined;
      return { kind: 'signin', label: 'Me', text: [`${this.project?.name ?? 'Your app'} shows its login page because nobody is signed in to the Preview. Sign in below${first ? ', or preview the page as someone else' : ''}.`],
        as: first?.as, asLabel: first ? `Preview As ${personaShort(first)}` : undefined };
    }
    if (!p) { return { kind: 'me', label: 'Me' }; }
    const short = personaShort(p);
    if (this.who.refused) { return { kind: 'refused', label: 'Me', text: [`${this.who.refused.replace(/\.?$/, '.')} The page is shown as Me.`] }; }
    if (this.who.said === 'unknown') {
      return { kind: 'unknown', label: 'Unknown', text: [this.external
        ? 'The Preview can’t tell who this page is shown as. The app didn’t say. If izzy just added its preview piece, restart the app. Otherwise, the app may not be running in Development, or its IzzyBlazor is older than alpha.34.'
        : 'The Preview can’t tell who this page is shown as. The app didn’t say. It may not be running in Development, or its IzzyBlazor is older than alpha.34.'] };
    }
    if (p.as === 'signed-out') { return { kind: 'as', label: short, text: ['Previewing as ', 'a visitor who isn’t signed in', '. Your own account isn’t used.'] }; }
    if (p.source === 'account') { return { kind: 'as', label: short, text: ['Previewing as ', short, '. Your own account isn’t used.'] }; }
    return { kind: 'as', label: short, text: [`Previewing as ${p.source === 'policy' ? 'someone with ' : ''}`, short,
      `${p.user ? ` (acts as ${p.user})` : ' (a made-up person)'}. Your own account isn’t used.`] };
  }

  /** The relay's word on a page: who the app showed it as, or its refusal. Answers to an older ask are left out. */
  private answered(a: PageAnswer) {
    const want = this.who.want;
    if (!want || this.who.refused || a.asked !== want.as) { return; }
    if (a.refused) {
      this.who.refused = a.refused;
      this.log(`Preview: the app refused ${want.as}: ${a.refused}`);
      this.applyWho(true);
      return;
    }
    const said = a.as === want.as ? 'ok' : 'unknown';
    if (said === this.who.said) { return; }
    this.who.said = said;
    if (said === 'unknown') { this.log(`Preview: asked for ${want.as}, but the app didn’t say who it showed the page as (no X-Izzy-Preview).`); }
    void this.update();
  }

  /**
   * The relay's headers follow `who`, and the toolbar shows it; `reload` loads the page again with them. On a login page
   * the page the login was for is loaded instead (its ReturnUrl, else the home page): the person needs no login.
   */
  private applyWho(reload: boolean) {
    this.relay?.relay.setPersona(this.headers());
    if (reload && this.who.want && isLoginPath(this.path)) {
      const back = new URLSearchParams(this.path.split('?')[1] ?? '').get('ReturnUrl') ?? new URLSearchParams(this.path.split('?')[1] ?? '').get('returnUrl');
      this.path = back && back.startsWith('/') && !back.startsWith('//') ? back : '/';
      // Loaded even when the frame's address is already this one (the app redirected from it to the login page).
      void this.update().then(() => this.panel?.webview.postMessage({ type: 'go' }));
      return;
    }
    void this.update();
    if (reload) { void this.panel?.webview.postMessage({ type: 'reload' }); }
  }

  /** izzy's list of who the app can be, for the person menu: what's known at once, then izzy's fresh answer. */
  private async loadPersonas() {
    const project = this.project;
    if (!project || !this.host) { return; }
    if (this.info?.root === project.root.fsPath) { this.postPersonas(); }
    try {
      this.info = { root: project.root.fsPath, info: await this.host.info(project) };
      this.relay?.relay.setPersona(this.headers());
      this.postPersonas();
    } catch (e) {
      this.log(`Preview: izzy couldn’t say who the app can be shown as: ${e instanceof Error ? e.message : String(e)}`);
      void this.panel?.webview.postMessage({ type: 'personas', error: 'izzy couldn’t read who the app can be shown as. The IzzyBlazor log has the details.' });
    }
  }

  private postPersonas() {
    const info = this.info?.info;
    if (!info) { return; }
    // The account shown is in the menu while it's the one picked; the others are behind Preview As an Account….
    const want = this.who.want, list = want?.source === 'account' ? [...info.personas, want] : info.personas;
    void this.panel?.webview.postMessage({ type: 'personas', accounts: !!info.accounts, app: this.project?.name ?? info.project.name, current: this.who.refused ? 'me' : this.who.want?.as ?? 'me',
      noLogin: !!info.warningsDetail?.some((w) => w.id === 'preview-no-login'),
      list: list.map((p) => ({ as: p.as, short: personaShort(p), name: p.name, user: p.user, roles: p.roles, claims: p.claims, source: p.source })) });
  }

  /**
   * The Preview showing `project` as `as` (Settings › Sign-in's Preview As): the app started and the Preview opened if
   * they aren't, izzy's list read fresh (the person may be new), then the person; on `path` when given (a policy's page).
   */
  async showAs(project: ProjectInfo, as: string, path?: string) {
    if (!(await this.start(project.csproj))) { return; }
    if (path) { this.path = path; }
    await this.openPanel();
    void this.update();
    if (!this.host) { return; }
    try { this.info = { root: project.root.fsPath, info: await this.host.info(project) }; } catch (e) {
      this.log(`Preview: izzy couldn’t say who the app can be shown as: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    await this.previewAs(as);
  }

  /** izzy's preview piece was added elsewhere (Settings › Sign-in): izzy's list read again, and the app this runs started again. */
  pieceAdded(project: ProjectInfo) {
    if (this.info?.root === project.root.fsPath) { this.info = undefined; }
    if (this.run?.running && this.run.project.root.fsPath === project.root.fsPath) {
      // Program.cs runs once: hot reload can't add the middleware to an app that's already up.
      this.log(`Preview: restarting ${project.name} so izzy’s preview piece runs.`);
      this.launch(project);
    }
  }

  /** Show the app as `as` (izzy's header value). In an app without izzy's preview piece, the card asking to add it. */
  async previewAs(as: string, picked?: Persona) {
    if (as === 'me') { this.backToMe(); return; }
    const p = picked ?? this.person(as);
    if (!p) { return; }
    if (!this.info!.info.installed) { this.needs = p; void this.update(); return; }
    this.needs = undefined;
    this.who = { want: p };
    this.remember(p.as);
    this.log(`Preview: showing the app as ${personaShort(p)} (${p.as}).`);
    this.applyWho(true);
  }

  private backToMe() {
    const was = !!this.who.want || !!this.needs;
    this.who = {};
    this.needs = undefined;
    if (was) { this.remember(undefined); this.log('Preview: back to showing the app as you.'); }
    this.applyWho(was);
  }

  /** The first-use card's Review the Change: izzy's piece reviewed, then the app restarted and shown as the person picked. */
  private async installPiece() {
    const p = this.needs, project = this.project;
    if (!p || !project || !this.host) { return; }
    if (!(await this.host.install(project))) { return; }
    this.needs = undefined;
    try { this.info = { root: project.root.fsPath, info: await this.host.info(project) }; } catch { /* the headers' names stay izzy's */ }
    this.who = { want: p };
    if (this.run?.running) {
      // Program.cs runs once: hot reload can't add the middleware to an app that's already up.
      this.log(`Preview: restarting ${project.name} so izzy’s preview piece runs.`);
      this.launch(project);
    }
    this.applyWho(true);
  }

  /** The running app's project, if any. */
  /** The address shown while the Preview is open. */
  get shownPath(): string | undefined { return this.panel ? this.path : undefined; }

  get project(): ProjectInfo | undefined { return this.run?.running ? this.run.project : this.attached?.project; }

  /** The app's output (dotnet watch), when the extension started it. */
  showOutput() { this.run?.showTerminal(); }

  /** Whether the app shown was started outside the extension (so changes show only when it reloads them). */
  get external(): boolean { return !this.run?.running && !!this.attached; }

  /** Show an app that's already running (found at its launchSettings address) instead of starting one. */
  attach(project: ProjectInfo, url: string) {
    if (this.run?.running) { return; }
    this.attached = { project, url: url.replace(/\/$/, '') };
    this.log(`Preview: ${project.name} is already running at ${url}; showing it.`);
    this.update();
  }

  /** Whether the app is starting (running, address not known yet). */
  get starting(): boolean { return !!this.run?.running && !this.run.url; }

  /** The page shown in the preview, through the relay (for frames in other web views), or undefined. */
  async pageUrl(): Promise<string | undefined> {
    const direct = this.run?.running && this.run.url ? this.run.url.replace(/\/$/, '') : this.attached?.url;
    if (!direct) { return undefined; }
    const relayed = await this.frameBase(direct);
    if (!relayed) { return undefined; }
    return (await vscode.env.asExternalUri(vscode.Uri.parse(relayed))).toString(true).replace(/\/$/, '') + this.path;
  }

  /** Show theme values on the page before they're saved; undefined goes back to what the app has. */
  applyTheme(theme: LiveTheme | undefined) {
    this.theme = theme;
    void this.panel?.webview.postMessage({ type: 'theme', theme: theme ?? null });
  }

  /** Stop: the app this started, or one it found already running (often one a reloaded window left behind). */
  async stop() {
    const outside = !this.run?.running ? this.attached : undefined;
    this.run?.dispose();
    this.run = undefined;
    this.attached = undefined;
    void this.update();
    if (outside) {
      const name = path.basename(outside.project.csproj.fsPath, '.csproj');
      const stopped = await stopListening(outside.url, name);
      this.log(stopped ? `Preview: stopped ${outside.project.name}, which was running at ${outside.url}.` : `Preview: couldn’t stop ${outside.project.name} at ${outside.url}.`);
      if (!stopped) {
        void vscode.window.showWarningMessage(`${outside.project.name} was started outside the Preview, and the Preview couldn’t stop it. Stop it where it was started, such as its terminal or the debugger.`);
      }
    }
  }

  /** The page's address from its @page, with remembered values for any {parameters}; undefined when it has none. */
  private routeOf(doc: vscode.TextDocument): string | undefined {
    if (!doc.fileName.endsWith('.razor')) { return undefined; }
    const route = routesIn(doc.uri, doc.getText())[0];
    if (!route) { return undefined; }
    let missing = false;
    const filled = route.template.replace(/\{\*{0,2}([A-Za-z_]\w*)[^}]*\}/g, (_m, name: string) => {
      const v = this.context.workspaceState.get<string>(`izzy.audit.param:${route.template}:${name}`);
      if (v === undefined || v === '') { missing = true; return ''; }
      return encodeURIComponent(v);
    });
    return missing ? undefined : (filled.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1') || '/');
  }

  private followEditor(e: vscode.TextEditor | undefined) {
    if (!this.follow || !this.panel || !e) { return; }
    // Already on one of this file's pages (a /companies/7 clicked to): stay there.
    if (e.document.fileName.endsWith('.razor') && matchRoute(this.path, routesIn(e.document.uri, e.document.getText()))) { return; }
    const route = this.routeOf(e.document);
    if (route && route !== this.path) { this.path = route; this.update(); }
  }

  /**
   * The group a new Preview goes in: where the person last moved it, if that group is still open and isn't the
   * editor's; else beside the editor, or a new group above or below it (`back` returns focus to the editor).
   */
  private async column(): Promise<{ column: vscode.ViewColumn; back?: string }> {
    const editor = this.editor && vscode.window.visibleTextEditors.includes(this.editor) ? this.editor : vscode.window.activeTextEditor;
    const left = this.context.workspaceState.get<number>(COLUMN_KEY);
    if (left && left !== editor?.viewColumn && vscode.window.tabGroups.all.some((g) => g.viewColumn === left)) { return { column: left }; }
    if (editor) { await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false }); }
    const where = place();
    if (where === 'beside' || !editor) { return { column: vscode.ViewColumn.Beside }; }
    // The new group becomes the active one.
    await vscode.commands.executeCommand(where === 'above' ? 'workbench.action.newGroupAbove' : 'workbench.action.newGroupBelow');
    return { column: vscode.ViewColumn.Active, back: where === 'above' ? 'workbench.action.focusBelowGroup' : 'workbench.action.focusAboveGroup' };
  }

  /** Where the Preview opens: the toolbar's layout button. Moves an open Preview there. */
  private async choosePlace() {
    const now = place();
    this.log(`Preview: asking where it opens (now ${now}).`);
    // Opened from a click in the Preview, which takes the focus back: without ignoreFocusOut the list closes at once.
    const pick = await vscode.window.showQuickPick(PLACES.map((p) => ({ ...p, description: p.id === now ? 'Current' : undefined })),
      { title: 'Where the Preview Opens', placeHolder: 'Next to the page you’re editing', ignoreFocusOut: true });
    if (!pick) { return; }
    this.log(`Preview: opens ${pick.id} the editor from now on.`);
    // Written where it's set now (a workspace's value would hide a user one), else in the user's settings.
    const config = vscode.workspace.getConfiguration('izzyblazor'), set = config.inspect('preview.position');
    const target = set?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder
      : set?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    await config.update('preview.position', pick.id, target);
    await this.context.workspaceState.update(COLUMN_KEY, undefined);
    if (this.panel) { this.panel.dispose(); await this.openPanel(); void this.update(); }
  }

  private async openPanel() {
    if (this.panel) { this.panel.reveal(undefined, true); return; }
    const { column, back } = await this.column();
    this.panel = vscode.window.createWebviewPanel('izzy.preview', 'Preview', { viewColumn: column, preserveFocus: true },
      { ...elementsOptions(), retainContextWhenHidden: true });
    if (back) { await vscode.commands.executeCommand(back); }
    this.panel.iconPath = tabIcon();
    // A group the person moves it to is where it opens next time, unless that group closes with it.
    const groups = () => vscode.window.tabGroups.all.length;
    let opened = this.panel.viewColumn, count = groups();
    this.panel.onDidChangeViewState(({ webviewPanel }) => {
      const now = webviewPanel.viewColumn;
      count = groups();
      if (!opened) { opened = now; return; }
      if (now && now !== opened) { opened = now; void this.context.workspaceState.update(COLUMN_KEY, now); }
    });
    this.panel.onDidDispose(() => {
      this.panel = undefined;
      setTimeout(() => { if (groups() < count) { void this.context.workspaceState.update(COLUMN_KEY, undefined); } }, 100);
    });
    this.panel.webview.onDidReceiveMessage(async (m: { type: string; value?: string | boolean }) => {
      if (m.type === 'path' && typeof m.value === 'string') { this.path = m.value.startsWith('/') ? m.value : `/${m.value}`; this.update(); }
      // The page in the frame changed because of a click in it: remember it, without loading it again.
      if (m.type === 'navigated' && typeof m.value === 'string') {
        const moved = this.path !== m.value;
        this.path = m.value;
        this.panel!.title = `Preview ${this.path}`;
        if (moved) { this.changedState.fire(); this.navigatedTo.fire(this.path); void this.sendFile(); void this.meOnLogin(); }
      }
      if (m.type === 'width' && typeof m.value === 'string' && m.value in SIZES) { this.width = m.value as keyof typeof SIZES; this.update(); }
      if (m.type === 'rotate') { this.landscape = !this.landscape; this.update(); }
      if (m.type === 'follow') { this.follow = !!m.value; }
      const url = this.run?.url ?? this.attached?.url;
      if (m.type === 'browser' && url) { void vscode.env.openExternal(vscode.Uri.parse(url + this.path)); }
      if (m.type === 'external' && typeof m.value === 'string') { openOutside(m.value); }
      if (m.type === 'terminal') { this.run?.showTerminal(); }
      if (m.type === 'start') { void this.show(); }
      if (m.type === 'stop') { this.stop(); }
      if (m.type === 'place') { void this.choosePlace(); }
      if (m.type === 'openFile') { void this.openPageFile(); }
      if (m.type === 'personas') { void this.loadPersonas(); }
      if (m.type === 'persona' && typeof m.value === 'string') { void this.previewAs(m.value); }
      if (m.type === 'retry') { this.who = { want: this.who.want }; this.applyWho(true); }
      if (m.type === 'backToMe') { this.backToMe(); }
      if (m.type === 'install') { void this.installPiece(); }
      if (m.type === 'notNow') { this.needs = undefined; void this.update(); }
      if (m.type === 'addSignIn' && this.project) { this.host?.addSignIn(this.project); }
      if (m.type === 'pickAccount') { void this.pickAccount(); }
      if (m.type === 'addPersona' && this.project) { this.host?.addPersona(this.project); }
      if (m.type === 'checkEveryone' && this.project) { this.host?.checkEveryone(this.project, this.path.split('#')[0] || '/'); }
    });
    this.panel.webview.html = this.html(this.panel.webview);
    if (this.theme) { void this.panel.webview.postMessage({ type: 'theme', theme: this.theme }); }
  }

  private reloadTimer: NodeJS.Timeout | undefined;
  /** Reload the page once dotnet watch has a change in (several lines can arrive together). */
  private reload(why: string) {
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      this.reloaded.fire();
      if (!this.panel) { return; }
      this.log(`Preview: ${why.replace(/\.$/, '')}; reloading ${this.path}.`);
      void this.panel?.webview.postMessage({ type: 'reload' });
    }, 250);
  }

  private async update() {
    const own = !!this.run?.running;
    const running = own || !!this.attached;
    const name = own ? this.run!.project.name : this.attached?.project.name;
    this.status.text = running ? `$(${own ? 'flame' : 'globe'}) ${name}` : '';
    this.status.tooltip = own ? `${name} is running with hot reload${this.run!.url ? ` at ${this.run!.url}` : ''}. Click to show the Preview.`
      : this.attached ? `${name} is already running at ${this.attached.url}. Click to show the Preview.` : undefined;
    if (running) { this.status.show(); } else { this.status.hide(); }
    setRunning(own ? this.run!.project.root.fsPath : this.attached?.project.root.fsPath, own ? this.run!.url : this.attached?.url);
    if (!this.panel) { this.changedState.fire(); return; }
    if (!running && this.relay) { this.relay.relay.close(); this.relay = undefined; }
    const direct = this.run?.url ? this.run.url.replace(/\/$/, '') : this.attached?.url;
    const relayed = direct ? await this.frameBase(direct) : undefined;
    const base = relayed ? (await vscode.env.asExternalUri(vscode.Uri.parse(relayed))).toString(true).replace(/\/$/, '') : undefined;
    void this.panel.webview.postMessage({
      type: 'state', running, starting: running && !base, src: base ? base + this.path : undefined,
      path: this.path, width: this.width, follow: this.follow, landscape: this.landscape,
      who: this.whoView(), needs: this.needs ? personaShort(this.needs) : undefined, external: this.external, current: this.who.refused ? 'me' : this.who.want?.as ?? 'me',
      liveTip: own ? `Your app is running with hot reload${this.run!.url ? ` at ${this.run!.url}` : ''}. Changes show when you save.`
        : this.attached ? `Your app was started outside VS Code and is running at ${this.attached.url}. Changes show when the app reloads them.` : undefined,
      size: (() => { const d = SIZES[this.width]; return d ? (this.landscape ? [d[1], d[0]] : d) : null; })(),
    });
    this.panel.title = `Preview ${this.path}`;
    void this.sendFile();
    this.changedState.fire();
  }

  private html(webview: vscode.Webview): string {
    const nonce = Math.random().toString(36).slice(2);
    // Device icons (codicons have no tablet), drawn as the codicons are: a 16px box, 1.3px strokes.
    const svg = (d: string) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const PHONE = svg('<rect x="4.5" y="1.5" width="7" height="13" rx="1.5"/><path d="M7 12.5h2"/>');
    const TABLET = svg('<rect x="2.5" y="1.5" width="11" height="13" rx="1.5"/><path d="M7 12.5h2"/>');
    const DESKTOP = svg('<rect x="1.5" y="2.5" width="13" height="9" rx="1"/><path d="M5.5 14.5h5M8 11.5v3"/>');
    return `<!DOCTYPE html><html><head><meta charset="utf-8">
${elementsHead(webview, nonce, { frame: 'http: https:' })}
<style>
  ${BASE_CSS}
  html, body { height: 100%; margin: 0; padding: 0; }
  body { display: flex; flex-direction: column; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  /* One row: the page (the address field, with Reload, the page's file and Follow Editor in it) | its size | the
     preview's tools | the app (Live and Stop). A narrow panel puts the tools and the file in a ⋯ menu. */
  .bar { container-type: inline-size; border-bottom: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
  .row { display: flex; align-items: center; gap: 4px; padding: 6px 8px; }
  .ib { display: inline-flex; align-items: center; justify-content: center; gap: 1px; min-width: 26px; height: 26px; padding: 0 3px; box-sizing: border-box;
    border: 1px solid transparent; border-radius: 4px; background: none; color: var(--vscode-icon-foreground, var(--vscode-foreground)); font: inherit; cursor: pointer; flex: none; }
  .ib.sm { min-width: 22px; height: 22px; padding: 0; border-radius: 3px; }
  .ib:hover { background: var(--vscode-toolbar-hoverBackground); }
  .ib .codicon-chevron-down { font-size: 12px; }
  .ib:focus-visible, .chip:focus-visible, .seg button:focus-visible, .stopbtn:focus-visible, .menu button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .field { flex: 1 1 0; min-width: 120px; display: flex; align-items: center; gap: 2px; height: 28px; box-sizing: border-box; padding: 0 2px;
    background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, var(--vscode-widget-border, transparent)); border-radius: 4px; }
  .field:focus-within { border-color: var(--vscode-focusBorder); }
  .path { flex: 1; min-width: 0; width: 0; height: 22px; border: 0; outline: none; background: transparent; color: inherit; font: inherit; padding: 0 4px; }
  /* The page's file: a link-colored chip that opens it. */
  .chip { flex: 0 1 auto; min-width: 0; max-width: 45%; display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 8px; box-sizing: border-box; border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: 10px;
    background: color-mix(in srgb, var(--vscode-textLink-foreground) 12%, transparent); color: var(--vscode-textLink-foreground); font: inherit; font-size: 12px; cursor: pointer; }
  .chip:hover { background: color-mix(in srgb, var(--vscode-textLink-foreground) 22%, transparent); }
  .chip .codicon { font-size: 14px; }
  .chip .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Follow Editor: a toggle in the field, lit while on, as the find widget's options are. */
  .follow.on { background: var(--vscode-inputOption-activeBackground); border-color: var(--vscode-inputOption-activeBorder); color: var(--vscode-inputOption-activeForeground); }
  .sep { width: 1px; height: 18px; margin: 0 4px; background: var(--vscode-widget-border, var(--vscode-panel-border, #8884)); flex: none; }
  /* Devices: a segmented control; the chosen one raised. */
  .seg { display: flex; gap: 2px; padding: 2px; border-radius: 5px; background: var(--vscode-toolbar-hoverBackground); flex: none; }
  .seg button { width: 26px; height: 22px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 1px solid transparent; border-radius: 3px; background: none; color: var(--vscode-icon-foreground, var(--vscode-foreground)); cursor: pointer; }
  .seg button:hover { background: var(--vscode-toolbar-hoverBackground); }
  .seg button[aria-pressed="true"] { background: var(--vscode-editor-background); color: var(--vscode-textLink-foreground); box-shadow: 0 1px 2px var(--vscode-widget-shadow, #0003); border-color: var(--vscode-contrastActiveBorder, transparent); }
  .dims { color: var(--vscode-descriptionForeground); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; padding: 0 2px; flex: none; }
  .tools { display: flex; align-items: center; gap: 2px; flex: none; }
  .more { display: none; }
  /* The app: Live (or Starting) and Stop, one pill. Codicons have no filled square, so Stop's is drawn. */
  .live { display: inline-flex; align-items: center; height: 26px; box-sizing: border-box; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); border-radius: 13px; overflow: hidden; flex: none; }
  .live .state { display: inline-flex; align-items: center; gap: 6px; padding: 0 8px 0 10px; font-size: 12px; }
  .live .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--vscode-testing-iconPassed, #388a34); }
  .live.starting .dot { background: var(--vscode-editorWarning-foreground, #cca700); }
  .stopbtn { width: 28px; height: 100%; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-left: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); background: none; cursor: pointer; }
  .stopbtn:hover { background: var(--vscode-toolbar-hoverBackground); }
  .stopbtn .sq { width: 10px; height: 10px; border-radius: 2px; background: var(--vscode-debugIcon-stopForeground, #f48771); }
  .menu { position: fixed; z-index: 10; min-width: 220px; padding: 4px; display: flex; flex-direction: column; box-sizing: border-box;
    background: var(--vscode-menu-background, var(--vscode-editorWidget-background)); color: var(--vscode-menu-foreground, var(--vscode-foreground));
    border: 1px solid var(--vscode-menu-border, var(--vscode-widget-border, transparent)); border-radius: 6px; box-shadow: 0 4px 16px var(--vscode-widget-shadow, #0004); }
  .menu button { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .menu button:hover:not([disabled]), .menu button:focus { background: var(--vscode-menu-selectionBackground, var(--vscode-list-activeSelectionBackground)); color: var(--vscode-menu-selectionForeground, var(--vscode-list-activeSelectionForeground)); outline: none; }
  .menu button[disabled] { opacity: 0.5; cursor: default; }
  .msep { height: 1px; margin: 4px 0; background: var(--vscode-menu-separatorBackground, var(--vscode-widget-border, #8884)); }
  @container (max-width: 620px) {
    .wide, .chip, .dims { display: none !important; }
    .more { display: inline-flex; }
    .live .t { display: none; }
    .asbtn .codicon-chevron-down { display: none; }
    .asbtn .t { max-width: 90px; }
    .live .state { padding: 0 7px; }
  }
  /* Preview as: quiet as Me; as anyone else loud on purpose, like a private window (one theme colour, the same in
     every theme): the button, a band under the toolbar, and a frame round the page. */
  .asbtn { padding: 0 6px; gap: 4px; color: var(--vscode-descriptionForeground); }
  .asbtn .t { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .asbtn .wi { color: var(--vscode-editorWarning-foreground); }
  .asbtn.on { background: var(--vscode-statusBarItem-warningBackground); color: var(--vscode-statusBarItem-warningForeground); font-weight: 600; border-color: var(--vscode-contrastBorder, transparent); }
  .asbtn.on:hover { background: var(--vscode-statusBarItem-warningHoverBackground, var(--vscode-statusBarItem-warningBackground)); }
  .asbtn.on .wi { color: inherit; }
  .band { display: flex; align-items: center; gap: 8px; padding: 4px 10px; font-size: 12px; line-height: 1.4;
    background: var(--vscode-statusBarItem-warningBackground); color: var(--vscode-statusBarItem-warningForeground); border-top: 1px solid var(--vscode-contrastBorder, transparent); }
  .band .bt { flex: 1; min-width: 0; }
  .band button { flex: none; padding: 0 2px; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
  .band button:focus-visible { outline: 1px solid currentColor; outline-offset: 1px; }
  /* Me on a login page: a note, not the warning colour, since nobody else's view is shown. */
  .band.quiet { background: var(--vscode-editorWidget-background); color: var(--vscode-foreground); border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); }
  .band.quiet button { color: var(--vscode-textLink-foreground); }
  .stage.as::after { content: ''; position: absolute; inset: 0; border: 3px solid var(--vscode-statusBarItem-warningBackground); pointer-events: none; }
  .pmenu { width: 340px; max-height: calc(100vh - 60px); overflow-y: auto; padding: 0 0 4px; }
  .pmenu .grp { padding: 8px 12px 2px; font-size: 11px; font-weight: 600; color: var(--vscode-descriptionForeground); }
  .pmenu button { height: auto; min-height: 26px; align-items: flex-start; padding: 4px 8px 4px 8px; }
  .pmenu button .ck { width: 16px; flex: none; padding-top: 1px; }
  .pmenu button .lines { flex: 1; min-width: 0; }
  .pmenu button .n, .pmenu button .d { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pmenu button .d { font-size: 12px; opacity: .8; }
  .pmenu button .d.split { display: flex; }
  .pmenu button .dl { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pmenu button .dr { flex: none; white-space: nowrap; }
  .pmenu .note { padding: 8px 12px; color: var(--vscode-descriptionForeground); line-height: 1.4; }
  .pmenu .note.none { color: var(--vscode-foreground); display: flex; gap: 8px; }
  .card { margin: auto; max-width: 480px; padding: 20px 24px; line-height: 1.5; text-align: left;
    background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); border-radius: 6px; }
  .card h2 { margin: 0 0 8px; font-size: 1.1em; font-weight: 600; }
  .card p { margin: 0; color: var(--vscode-descriptionForeground); }
  .card { color: var(--vscode-foreground); }
  .card p + p, .card .btns + p { margin-top: 10px; }
  .card .btns { display: flex; gap: 8px; margin: 14px 0 0; }
  .stage { position: relative; flex: 1; overflow: hidden; display: flex; justify-content: center; align-items: flex-start; background: var(--vscode-editorWidget-background, var(--vscode-editor-background)); }
  iframe { border: 0; background: white; height: 100%; width: 100%; display: block; }
  .fit { overflow: hidden; flex: none; }
  .device { transform-origin: top left; }
  .framed { padding: 12px; box-sizing: border-box; }
  .framed .device { box-shadow: 0 0 0 1px var(--vscode-widget-border, #8884), 0 4px 16px #0004; border-radius: 6px; overflow: hidden; }
  .msg { margin: auto; text-align: center; color: var(--vscode-descriptionForeground); max-width: 420px; line-height: 1.5; padding: 24px; }
  .msg vscode-button { margin-top: 10px; }
  .msg.wide { max-width: 528px; }
  .card vscode-button { margin-top: 0; }
  [hidden] { display: none !important; }
</style></head><body>
<div class="bar"><div class="row">
  <div class="field" role="group" aria-label="The page">
    <button type="button" class="ib sm" data-local="reload" aria-label="Reload" title="Reload the page"><i class="codicon codicon-refresh" aria-hidden="true"></i></button>
    <label class="sr" for="path">Page address</label>
    <input id="path" class="path" value="/" spellcheck="false" autocomplete="off">
    <button type="button" class="chip" data-msg="openFile" hidden><i class="codicon codicon-file-code" aria-hidden="true"></i><span class="t"></span></button>
    <button type="button" class="ib sm follow on" role="switch" aria-checked="true" aria-label="Follow Editor"><i class="codicon codicon-link" aria-hidden="true"></i></button>
  </div>
  <button type="button" class="ib asbtn" aria-haspopup="menu" aria-expanded="false" aria-label="Preview as: Me" title="Preview as someone else" hidden><i class="codicon codicon-person pi" aria-hidden="true"></i><i class="codicon codicon-warning wi" aria-hidden="true" hidden></i><span class="t">Me</span><i class="codicon codicon-chevron-down" aria-hidden="true"></i></button>
  <span class="sep" aria-hidden="true"></span>
  <div class="seg" role="group" aria-label="Size">
    <button type="button" data-width="phone" aria-pressed="false" aria-label="Phone" title="Phone · 390 × 844">${PHONE}</button>
    <button type="button" data-width="tablet" aria-pressed="false" aria-label="Tablet" title="Tablet · 768 × 1024">${TABLET}</button>
    <button type="button" data-width="desktop" aria-pressed="true" aria-label="Desktop" title="Desktop · the Preview’s full size">${DESKTOP}</button>
  </div>
  <button type="button" class="ib rotate" data-msg="rotate" aria-label="Rotate" title="Turn to landscape" hidden><i class="codicon codicon-sync" aria-hidden="true"></i></button>
  <span class="dims" aria-live="polite"></span>
  <span class="sep wide" aria-hidden="true"></span>
  <div class="tools wide">
    <button type="button" class="ib" data-msg="browser" aria-label="Open in Browser" title="Open in Browser. Use this if the Preview stays blank."><i class="codicon codicon-link-external" aria-hidden="true"></i></button>
    <button type="button" class="ib" data-msg="place" aria-label="Choose Where the Preview Opens…" title="Where the Preview opens: beside, above or below the editor"><i class="codicon codicon-editor-layout" aria-hidden="true"></i><i class="codicon codicon-chevron-down" aria-hidden="true"></i></button>
    <button type="button" class="ib" data-msg="terminal" aria-label="Show the App’s Output" title="Show the app’s output"><i class="codicon codicon-output" aria-hidden="true"></i></button>
  </div>
  <button type="button" class="ib more" aria-label="More Actions" aria-haspopup="menu" aria-expanded="false" title="More actions"><i class="codicon codicon-ellipsis" aria-hidden="true"></i></button>
  <span class="sep wide live-sep" aria-hidden="true" hidden></span>
  <div class="live" role="group" aria-label="The app" hidden>
    <span class="state"><span class="dot" aria-hidden="true"></span><span class="t">Live</span></span>
    <button type="button" class="stopbtn stop" data-msg="stop" aria-label="Stop the App" title="Stop the app"><span class="sq" aria-hidden="true"></span></button>
  </div>
</div>
<div class="band" role="status" hidden><i class="codicon codicon-person bi" aria-hidden="true"></i><span class="bt"></span><button type="button" data-msg="retry" class="retry">Retry</button><button type="button" class="asone" hidden></button><button type="button" data-msg="backToMe" class="tome">Back to Me</button></div>
</div>
<div class="menu pmenu" role="menu" aria-label="Preview as" hidden></div>
<div class="menu mmenu" role="menu" aria-label="More actions" hidden>
  <button type="button" role="menuitem" class="mfile" data-msg="openFile"><i class="codicon codicon-file-code" aria-hidden="true"></i><span>Open This Page’s File</span></button>
  <button type="button" role="menuitem" data-msg="browser"><i class="codicon codicon-link-external" aria-hidden="true"></i><span>Open in Browser</span></button>
  <div class="msep" role="separator"></div>
  <button type="button" role="menuitem" data-msg="place"><i class="codicon codicon-editor-layout" aria-hidden="true"></i><span>Choose Where the Preview Opens…</span></button>
  <button type="button" role="menuitem" data-msg="terminal"><i class="codicon codicon-output" aria-hidden="true"></i><span>Show the App’s Output</span></button>
</div>
<div class="stage"><div class="msg" hidden></div><div class="fit" hidden><div class="device"><iframe title="Page preview"></iframe></div></div></div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const $ = (s) => document.querySelector(s);
  const frame = $('iframe'), msg = $('.msg'), stage = $('.stage'), fit = $('.fit'), device = $('.device'), dims = $('.dims');
  const path = $('.path'), follow = $('.follow'), rotate = $('.rotate'), chip = $('.chip'), live = $('.live'), liveSep = $('.live-sep');
  const more = $('.more'), menu = $('.mmenu'), mfile = $('.mfile');
  const asbtn = $('.asbtn'), pmenu = $('.pmenu'), band = $('.band');
  let size = null;
  // The page renders at the device's real size (so its breakpoints apply), scaled down to fit the panel.
  const layout = () => {
    if (!size) { fit.style.width = fit.style.height = '100%'; device.style.width = device.style.height = '100%'; device.style.transform = ''; dims.textContent = ''; return; }
    const [w, h] = size;
    const availW = stage.clientWidth - 24, availH = stage.clientHeight - 24;
    const scale = Math.min(1, availW / w, availH / h);
    device.style.width = w + 'px'; device.style.height = h + 'px';
    device.style.transform = 'scale(' + scale + ')';
    fit.style.width = Math.round(w * scale) + 'px'; fit.style.height = Math.round(h * scale) + 'px';
    dims.textContent = w + ' × ' + h + (scale < 1 ? ' · ' + Math.round(scale * 100) + '%' : '');
  };
  new ResizeObserver(layout).observe(stage);
  const setFollow = (on) => {
    follow.classList.toggle('on', on); follow.setAttribute('aria-checked', String(on));
    follow.title = on ? 'Follow Editor is on: the Preview shows the page you’re editing.' : 'Follow Editor is off: the Preview stays on this page.';
  };
  // The ⋯ menu (narrow panels): under its button, closed by a choice, Escape or a click elsewhere.
  const closeMenu = (refocus) => { if (menu.hidden) return; menu.hidden = true; more.setAttribute('aria-expanded', 'false'); if (refocus) more.focus(); };
  const openMenu = () => {
    const r = more.getBoundingClientRect();
    menu.hidden = false; more.setAttribute('aria-expanded', 'true');
    menu.style.top = (r.bottom + 4) + 'px';
    menu.style.left = Math.max(4, Math.min(r.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 4)) + 'px';
    const first = menu.querySelector('button:not([disabled])'); if (first) first.focus();
  };
  // Preview as: the person menu, izzy's people in its groups. Drawn from what's known, then izzy's fresh answer.
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let personas = null;
  const personaLine = (p) => {
    if (p.as === 'me') return 'As you’re signed in now';
    if (p.as === 'signed-out') return 'A visitor';
    if (p.source === 'derived') return p.user ? 'Acts as ' + p.user : 'A made-up person';
    if (p.source === 'account') return p.roles.join(', ') || 'One of your app’s accounts';
    if (p.source === 'policy') return [p.name !== p.short ? p.name : '', p.roles.join(', ')].filter(Boolean).join(' · ');
    const claims = Object.entries(p.claims || {}).map(([k, v]) => 'claim ' + k + '=' + v);
    return [p.roles.join(', '), ...claims].filter(Boolean).join(' + ') + (p.user ? ' · ' + p.user : '') || 'A made-up person';
  };
  // A policy's description is cut, its roles never are.
  const lineHtml = (p, line) => p.source === 'policy' && p.name !== p.short && p.roles.length
    ? '<span class="d split"><span class="dl">' + esc(p.name) + '</span><span class="dr">&nbsp;· ' + esc(p.roles.join(', ')) + '</span></span>'
    : '<span class="d">' + esc(line) + '</span>';
  const GROUPS = [['builtin', 'Built-in'], ['derived', 'Roles'], ['policy', 'Policies · someone who has it'], ['custom', 'Your own'], ['account', 'Account']];
  const drawPersonas = () => {
    const had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.as : undefined;
    if (!personas) { pmenu.innerHTML = '<div class="note">Reading who you can preview as…</div>'; return; }
    if (personas.error) { pmenu.innerHTML = '<div class="note">' + esc(personas.error) + '</div>'; return; }
    if (personas.noLogin) {
      pmenu.innerHTML = '<div class="note none"><i class="codicon codicon-info" aria-hidden="true"></i><span>' + esc(personas.app)
        + ' has no sign-in, so there’s no one else to preview as: every visitor sees the same pages.</span></div>'
        + '<button type="button" role="menuitem" data-msg="addSignIn"><span class="ck"></span><span class="lines"><span class="n">Add Individual Accounts…</span></span></button>';
    } else {
      let h = '';
      for (const [source, title] of GROUPS) {
        const list = personas.list.filter((p) => p.source === source);
        if (!list.length) continue;
        h += '<div class="grp" role="presentation">' + esc(title) + '</div>';
        for (const p of list) {
          const on = p.as === personas.current, line = personaLine(p);
          h += '<button type="button" role="menuitemradio" aria-checked="' + on + '" data-as="' + esc(p.as) + '" title="' + esc(p.short + ': ' + line) + '">'
            + '<span class="ck">' + (on ? '<i class="codicon codicon-check" aria-hidden="true"></i>' : '') + '</span>'
            + '<span class="lines"><span class="n">' + esc(p.short) + '</span>' + lineHtml(p, line) + '</span></button>';
        }
      }
      // Your own people are made on Settings › Sign-in (the board's A10).
      h += '<div class="msep" role="separator"></div>'
        + (personas.accounts ? '<button type="button" role="menuitem" data-msg="pickAccount"><span class="ck"></span><span class="lines"><span class="n">Preview As an Account…</span></span></button>' : '')
        + '<button type="button" role="menuitem" data-msg="addPersona"><span class="ck"></span><span class="lines"><span class="n">Add a Person to Preview As…</span></span></button>'
        + '<button type="button" role="menuitem" data-msg="checkEveryone" title="Check this page’s accessibility once as each role."><span class="ck"></span><span class="lines"><span class="n">Check Accessibility as Each Role</span></span></button>';
      pmenu.innerHTML = h;
    }
    // Drawn again under the person's focus: keep it on the same row.
    if (!pmenu.hidden && (had !== undefined || document.activeElement === document.body || pmenu.contains(document.activeElement))) {
      const again = had && [...pmenu.querySelectorAll('[data-as]')].find((b) => b.dataset.as === had);
      (again || pmenu.querySelector('[aria-checked="true"]') || pmenu.querySelector('button') || pmenu).focus();
    }
  };
  // Who the page is shown as: the button, the band under the toolbar and the frame round the page. 'signin': Me on a
  // login page, which says why, quietly, with izzy's first role person to preview as instead.
  let running = false, lastSrc = '';
  const drawWho = (who, isRunning, current) => {
    who = who || { kind: 'me', label: 'Me' };
    const away = who.kind === 'as' || who.kind === 'unknown', warned = who.kind === 'unknown' || who.kind === 'refused';
    asbtn.classList.toggle('on', away);
    asbtn.querySelector('.t').textContent = who.label;
    asbtn.querySelector('.pi').hidden = warned; asbtn.querySelector('.wi').hidden = !warned;
    asbtn.setAttribute('aria-label', 'Preview as: ' + who.label);
    asbtn.title = who.kind === 'me' || who.kind === 'signin' ? 'Preview as someone else' : who.kind === 'refused' ? 'The app refused the person you chose: the page is shown as you.' : who.kind === 'unknown' ? 'The app didn’t say who it showed this page as.' : 'Previewing as ' + who.label + '. Choose someone else, or Me.';
    band.hidden = who.kind === 'me' || !isRunning;
    band.classList.toggle('quiet', who.kind === 'signin');
    if (!band.hidden) {
      const t = who.text || [];
      band.querySelector('.bt').innerHTML = esc(t[0]) + (t[1] ? '<b>' + esc(t[1]) + '</b>' + esc(t[2]) : '');
      band.querySelector('.retry').hidden = !warned;
      band.querySelector('.tome').hidden = who.kind === 'signin';
      const one = band.querySelector('.asone');
      one.hidden = !who.as; one.textContent = who.asLabel || ''; if (who.as) { one.dataset.as = who.as; } else { delete one.dataset.as; }
      band.querySelector('.bi').className = 'codicon bi codicon-' + (warned ? 'warning' : who.kind === 'signin' ? 'info' : 'person');
    }
    stage.classList.toggle('as', away && !!isRunning);
    if (personas && !personas.error) personas.current = current;
  };
  const closePersonas = (refocus) => { if (pmenu.hidden) return; pmenu.hidden = true; asbtn.setAttribute('aria-expanded', 'false'); if (refocus) asbtn.focus(); };
  const openPersonas = () => {
    vscode.postMessage({ type: 'personas' });
    pmenu.hidden = false; asbtn.setAttribute('aria-expanded', 'true');
    drawPersonas();
    const r = asbtn.getBoundingClientRect();
    pmenu.style.top = (r.bottom + 4) + 'px';
    pmenu.style.left = Math.max(4, Math.min(r.left, window.innerWidth - pmenu.offsetWidth - 4)) + 'px';
    (pmenu.querySelector('[aria-checked="true"]') || pmenu.querySelector('button') || pmenu).focus();
  };
  pmenu.tabIndex = -1;
  document.addEventListener('click', (e) => {
    if (e.target.closest('.asbtn')) { closeMenu(false); if (pmenu.hidden) openPersonas(); else closePersonas(false); return; }
    if (!e.target.closest('.pmenu')) closePersonas(false);
    const pa = e.target.closest('[data-as]');
    if (pa) { closePersonas(true); vscode.postMessage({ type: 'persona', value: pa.dataset.as }); return; }
    if (e.target.closest('.more')) { if (menu.hidden) openMenu(); else closeMenu(false); return; }
    if (!e.target.closest('.menu')) closeMenu(false);
    if (e.target.closest('.follow')) { const on = !follow.classList.contains('on'); setFollow(on); vscode.postMessage({ type: 'follow', value: on }); return; }
    if (e.target.closest('[data-local="reload"]')) { reloadFrame(); return; }
    const b = e.target.closest('[data-width], [data-msg]'); if (!b || b.disabled) return;
    if (b.closest('.menu')) { closeMenu(false); closePersonas(false); }
    if (b.dataset.width) vscode.postMessage({ type: 'width', value: b.dataset.width });
    if (b.dataset.msg) vscode.postMessage({ type: b.dataset.msg });
  });
  const menuKeys = (m, close) => m.addEventListener('keydown', (e) => {
    const items = [...m.querySelectorAll('button:not([disabled])')], at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (!items.length) return;
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Tab') { close(false); }
  });
  menuKeys(menu, closeMenu);
  menuKeys(pmenu, closePersonas);
  window.addEventListener('blur', () => { closeMenu(false); closePersonas(false); });
  path.addEventListener('keydown', (e) => { if (e.key === 'Enter') vscode.postMessage({ type: 'path', value: String(path.value || '').trim() || '/' }); });
  // The frame's own page reports where it is and answers reload requests (the relay adds that script).
  let frameAt = '', answered = false, theme = null;
  const sendTheme = () => { if (theme && frame.contentWindow) frame.contentWindow.postMessage({ izzy: 'theme', theme }, '*'); };
  const frameOrigin = () => { try { return new URL(frame.getAttribute('src')).origin; } catch { return ''; } };
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data || !e.data.izzy) return;
    if (e.data.izzy === 'reloading') answered = true;
    if (e.data.izzy === 'external') vscode.postMessage({ type: 'external', value: e.data.url });
    if (e.data.izzy === 'location') {
      frameAt = frameOrigin() + e.data.path;
      sendTheme();
      if (document.activeElement !== path) path.value = e.data.path;
      vscode.postMessage({ type: 'navigated', value: e.data.path });
    }
  });
  // Reload in place (the page script keeps the scroll); with no answer (an error page, a page the relay didn't
  // serve), load the frame again.
  const reloadFrame = () => {
    if (!frame.getAttribute('src')) return;
    answered = false;
    frame.contentWindow.postMessage({ izzy: 'reload' }, '*');
    setTimeout(() => { if (!answered) frame.setAttribute('src', frameAt || frame.getAttribute('src')); }, 400);
  };
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'theme') {
      theme = data.theme;
      if (frame.contentWindow) frame.contentWindow.postMessage({ izzy: 'theme', theme: theme }, '*');
      return;
    }
    if (data.type === 'reload') { reloadFrame(); return; }
    // The page's file, for the chip and the menu (none: a page the app's .razor files don't have).
    if (data.type === 'file') {
      chip.hidden = !data.file; mfile.disabled = !data.file;
      chip.querySelector('.t').textContent = data.file || '';
      chip.title = data.full ? 'Open ' + data.full : '';
      chip.setAttribute('aria-label', data.full ? 'Open ' + data.full : 'Open This Page’s File');
      return;
    }
    if (data.type === 'personas') { personas = data; if (!pmenu.hidden) drawPersonas(); return; }
    if (data.type === 'who') { drawWho(data.who, running, data.current); return; }
    if (data.type === 'go') { if (lastSrc) { frameAt = ''; frame.setAttribute('src', lastSrc); } return; }
    if (data.type !== 'state') return;
    running = !!data.running; lastSrc = data.src || '';
    asbtn.hidden = !data.running;
    drawWho(data.who, !!data.running, data.current);
    if (document.activeElement !== path) path.value = data.path;
    setFollow(!!data.follow);
    live.hidden = liveSep.hidden = !data.running;
    live.classList.toggle('starting', !!data.starting);
    live.querySelector('.t').textContent = data.starting ? 'Starting' : 'Live';
    live.querySelector('.state').title = data.liveTip || '';
    // Rotate is for Phone and Tablet only.
    rotate.hidden = !data.size;
    rotate.title = data.landscape ? 'Turn to portrait' : 'Turn to landscape';
    document.querySelectorAll('[data-width]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.width === data.width)));
    stage.classList.toggle('framed', !!data.size);
    size = data.size;
    msg.classList.toggle('wide', !!(data.needs && data.src));
    if (data.needs && data.src) {
      // Someone picked in an app without izzy's preview piece: the card in place of the page (the page stays loaded).
      fit.hidden = true; msg.hidden = false;
      const n = esc(data.needs);
      msg.innerHTML = '<div class="card"><h2>Preview as ' + n + ' needs izzy’s preview piece in Program.cs</h2>'
        + '<p>izzy adds two lines, AddIzzyPreview and UseIzzyPreview. They do nothing outside Development and only answer requests from this computer. Apps made with alpha.34 or later have them.</p>'
        + '<div class="btns"><vscode-button data-msg="install">Review the Change</vscode-button><vscode-button secondary data-msg="notNow">Not Now</vscode-button></div>'
        + '<p>' + (data.external ? 'After you apply it, restart your app. The Preview then opens as ' + n + '.' : 'After you apply it, the app restarts and the Preview opens as ' + n + '.') + '</p></div>';
    } else if (data.src) {
      msg.hidden = true; fit.hidden = false;
      if (frame.getAttribute('src') !== data.src && frameAt !== data.src) { frameAt = ''; frame.setAttribute('src', data.src); }
    } else {
      fit.hidden = true; frame.removeAttribute('src'); msg.hidden = false;
      msg.innerHTML = data.starting
        ? 'Starting your app with hot reload…<br>The first build can take a little while.'
        : 'Your app isn’t running.<br><vscode-button data-msg="start" icon="flame">Start with Hot Reload</vscode-button>';
    }
    layout();
  });
</script></body></html>`;
  }
}

/** A link in a framed page that leaves the app: web, mail and phone addresses open outside VS Code, nothing else does. */
export function openOutside(url: string) {
  if (/^(https?|mailto|tel):/i.test(url)) { void vscode.env.openExternal(vscode.Uri.parse(url)); }
}
