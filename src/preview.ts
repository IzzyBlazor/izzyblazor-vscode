// Live preview: the app running with hot reload (`dotnet watch`), and the page under the cursor shown in a
// panel beside the editor, at phone, tablet or desktop width. Edits (typed, or made in Properties) reload
// the page as dotnet watch applies them. Like Flutter's edit-and-see loop, for Blazor.
import { ChildProcess, execFile, spawn } from 'node:child_process';
import * as vscode from 'vscode';
import { resolveEnv } from './cli';
import { tabIcon } from './icons';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { routesIn } from './audit';
import { Relay, startRelay } from './framing';
import { pickProject, ProjectInfo } from './project';
import { setRunning } from './sidebar';

/** Theme values shown on a page before they're saved: data-ib-* attributes and --ib-* variables for <html>. */
export interface LiveTheme { attrs: Record<string, string>; vars: Record<string, string> }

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
    const env = { ...(await resolveEnv()), DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER: '1', DOTNET_WATCH_RESTART_ON_RUDE_EDIT: 'true', IZZYBLAZOR_PREVIEW: '1' };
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

  stop() {
    const child = this.child;
    if (!child?.pid) { return; }
    if (process.platform === 'win32') { execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => undefined); }
    else { try { process.kill(-child.pid, 'SIGINT'); } catch { child.kill('SIGINT'); } }
  }

  dispose() { this.ended = true; this.stop(); this.terminal?.dispose(); }
}

export class Preview implements vscode.Disposable {
  private run: AppRun | undefined;
  private panel: vscode.WebviewPanel | undefined;
  private path = '/';
  private width: keyof typeof SIZES = 'desktop';
  private landscape = false;
  private follow = true;
  private readonly subs: vscode.Disposable[] = [];
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);

  /** The preview loads the app through this, so headers that forbid framing don't blank the panel. */
  private relay: { target: string; relay: Relay } | undefined;

  /** An app already running outside the extension (F5, a terminal), shown as it is: no hot reload events. */
  private attached: { project: ProjectInfo; url: string } | undefined;

  /** Theme edits not yet saved, shown on the page (from the Theme page). */
  private theme: LiveTheme | undefined;
  /** The app started or stopped, or the page changed: the Theme page shows the same page. */
  private readonly changedState = new vscode.EventEmitter<void>();
  readonly onDidChangeState = this.changedState.event;
  /** dotnet watch applied a change: pages showing the app should load again. */
  private readonly reloaded = new vscode.EventEmitter<void>();
  readonly onDidReload = this.reloaded.event;

  constructor(private readonly context: vscode.ExtensionContext, private readonly log: (line: string) => void = () => undefined) {
    this.status.command = 'izzy.preview';
    this.subs.push(this.status, vscode.window.onDidChangeActiveTextEditor((e) => this.followEditor(e)));
  }

  dispose() { this.run?.dispose(); this.panel?.dispose(); this.relay?.relay.close(); this.subs.forEach((d) => d.dispose()); }

  private async frameBase(target: string): Promise<string | undefined> {
    if (this.relay?.target !== target) {
      this.relay?.relay.close();
      try {
        this.relay = { target, relay: await startRelay(target, this.log) };
        this.log(`Preview: showing ${target} through ${this.relay.relay.url}.`);
      } catch (e) {
        this.log(`Preview: couldn't start the relay (${String(e)}); loading the app directly.`);
        this.relay = undefined;
        return target;
      }
    }
    return this.relay.relay.url;
  }

  /** Preview the page in the editor (or the app's home page), starting the app if it isn't running. */
  async show(uri?: vscode.Uri) {
    if (await this.start(uri)) { this.openPanel(); this.update(); }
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
    if (!this.run?.running) {
      this.run?.dispose();
      this.run = new AppRun(project, () => this.update());
      this.run.onUrl(() => this.update());
      this.run.onChanged((why) => this.reload(why));
      this.run.start();
    }
    this.update();
    return true;
  }

  /** The running app's project, if any. */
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

  stop() {
    this.run?.dispose();
    this.run = undefined;
    this.attached = undefined;
    this.update();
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
    const route = this.routeOf(e.document);
    if (route && route !== this.path) { this.path = route; this.update(); }
  }

  private openPanel() {
    if (this.panel) { this.panel.reveal(vscode.ViewColumn.Beside, true); return; }
    this.panel = vscode.window.createWebviewPanel('izzy.preview', 'Preview', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { ...elementsOptions(), retainContextWhenHidden: true });
    this.panel.iconPath = tabIcon();
    this.panel.onDidDispose(() => { this.panel = undefined; });
    this.panel.webview.onDidReceiveMessage(async (m: { type: string; value?: string | boolean }) => {
      if (m.type === 'path' && typeof m.value === 'string') { this.path = m.value.startsWith('/') ? m.value : `/${m.value}`; this.update(); }
      // The page in the frame changed because of a click in it: remember it, without loading it again.
      if (m.type === 'navigated' && typeof m.value === 'string') {
        const moved = this.path !== m.value;
        this.path = m.value;
        this.panel!.title = `Preview ${this.path}`;
        if (moved) { this.changedState.fire(); }
      }
      if (m.type === 'width' && typeof m.value === 'string' && m.value in SIZES) { this.width = m.value as keyof typeof SIZES; this.update(); }
      if (m.type === 'rotate') { this.landscape = !this.landscape; this.update(); }
      if (m.type === 'follow') { this.follow = !!m.value; }
      const url = this.run?.url ?? this.attached?.url;
      if (m.type === 'browser' && url) { void vscode.env.openExternal(vscode.Uri.parse(url + this.path)); }
      if (m.type === 'terminal') { this.run?.showTerminal(); }
      if (m.type === 'start') { void this.show(); }
      if (m.type === 'stop') { this.stop(); }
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
    this.status.tooltip = own ? `Running with hot reload${this.run!.url ? ` at ${this.run!.url}` : ''}. Click to show the preview.`
      : this.attached ? `Showing ${name}, already running at ${this.attached.url}. Click to show the preview.` : undefined;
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
      size: (() => { const d = SIZES[this.width]; return d ? (this.landscape ? [d[1], d[0]] : d) : null; })(),
    });
    this.panel.title = `Preview ${this.path}`;
    this.changedState.fire();
  }

  private html(webview: vscode.Webview): string {
    const nonce = Math.random().toString(36).slice(2);
    return `<!DOCTYPE html><html><head><meta charset="utf-8">
${elementsHead(webview, nonce, { frame: 'http: https:' })}
<style>
  ${BASE_CSS}
  html, body { height: 100%; margin: 0; padding: 0; }
  body { display: flex; flex-direction: column; }
  .bar { display: flex; gap: 6px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); flex-wrap: wrap; }
  .path { flex: 1; min-width: 120px; }
  .sep { width: 1px; align-self: stretch; margin: 2px 2px; background: var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
  .stage { flex: 1; overflow: hidden; display: flex; justify-content: center; align-items: flex-start; background: var(--vscode-editorWidget-background, var(--vscode-editor-background)); }
  iframe { border: 0; background: white; height: 100%; width: 100%; display: block; }
  .fit { overflow: hidden; flex: none; }
  .device { transform-origin: top left; }
  .framed { padding: 12px; box-sizing: border-box; }
  .framed .device { box-shadow: 0 0 0 1px var(--vscode-widget-border, #8884), 0 4px 16px #0004; border-radius: 6px; overflow: hidden; }
  .dims { color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .msg { margin: auto; text-align: center; color: var(--vscode-descriptionForeground); max-width: 420px; line-height: 1.5; padding: 24px; }
  .msg vscode-button { margin-top: 10px; }
  [hidden] { display: none !important; }
</style></head><body>
<div class="bar">
  <vscode-textfield class="path" aria-label="Page address" value="/"><vscode-icon slot="content-before" name="globe"></vscode-icon></vscode-textfield>
  <vscode-button-group aria-label="Device">
    <vscode-button secondary data-width="phone" icon="device-mobile" title="390 × 844">Phone</vscode-button><vscode-button secondary data-width="tablet" title="768 × 1024">Tablet</vscode-button><vscode-button secondary data-width="desktop" icon="device-desktop" title="The panel's full size">Desktop</vscode-button>
  </vscode-button-group>
  <vscode-button secondary data-msg="rotate" class="rotate" icon="sync" title="Switch between portrait and landscape">Rotate</vscode-button>
  <span class="dims" aria-live="polite"></span>
  <span class="sep" aria-hidden="true"></span>
  <vscode-checkbox class="follow" checked label="Follow editor" title="Show the page you're editing"></vscode-checkbox>
  <vscode-icon name="link-external" action-icon data-msg="browser" label="Open in Browser" title="Open this page in your browser. Use this if the preview stays blank."></vscode-icon>
  <vscode-icon name="output" action-icon data-msg="terminal" label="Show the app's output" title="Show the app's output"></vscode-icon>
  <vscode-icon name="debug-stop" action-icon data-msg="stop" class="stop" label="Stop the app" title="Stop the app"></vscode-icon>
</div>
<div class="stage"><div class="msg" hidden></div><div class="fit" hidden><div class="device"><iframe title="Page preview"></iframe></div></div></div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const frame = document.querySelector('iframe'), msg = document.querySelector('.msg'), stage = document.querySelector('.stage');
  const fit = document.querySelector('.fit'), device = document.querySelector('.device'), dims = document.querySelector('.dims');
  const path = document.querySelector('.path'), follow = document.querySelector('.follow'), stop = document.querySelector('.stop'), rotate = document.querySelector('.rotate');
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
    dims.textContent = w + ' \u00d7 ' + h + (scale < 1 ? ' \u00b7 ' + Math.round(scale * 100) + '%' : '');
  };
  new ResizeObserver(layout).observe(stage);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-width], [data-msg]'); if (!b || b.disabled) return;
    if (b.dataset.width) vscode.postMessage({ type: 'width', value: b.dataset.width });
    if (b.dataset.msg) vscode.postMessage({ type: b.dataset.msg });
  });
  path.addEventListener('keydown', (e) => { if (e.key === 'Enter') vscode.postMessage({ type: 'path', value: String(path.value || '').trim() || '/' }); });
  document.addEventListener('keydown', (e) => { const t = e.target.closest && e.target.closest('vscode-icon[data-msg]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); } });
  follow.addEventListener('change', () => vscode.postMessage({ type: 'follow', value: follow.checked }));
  // The frame's own page reports where it is and answers reload requests (the relay adds that script).
  let frameAt = '', answered = false, theme = null;
  const sendTheme = () => { if (theme && frame.contentWindow) frame.contentWindow.postMessage({ izzy: 'theme', theme }, '*'); };
  const frameOrigin = () => { try { return new URL(frame.getAttribute('src')).origin; } catch { return ''; } };
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data || !e.data.izzy) return;
    if (e.data.izzy === 'reloading') answered = true;
    if (e.data.izzy === 'location') {
      frameAt = frameOrigin() + e.data.path;
      sendTheme();
      if (document.activeElement !== path) path.value = e.data.path;
      vscode.postMessage({ type: 'navigated', value: e.data.path });
    }
  });
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'theme') {
      theme = data.theme;
      if (frame.contentWindow) frame.contentWindow.postMessage({ izzy: 'theme', theme: theme }, '*');
      return;
    }
    if (data.type === 'reload' && frame.getAttribute('src')) {
      answered = false;
      frame.contentWindow.postMessage({ izzy: 'reload' }, '*');
      // No answer: an error page, or a page the relay didn't serve. Load the frame again.
      setTimeout(() => { if (!answered) frame.setAttribute('src', frameAt || frame.getAttribute('src')); }, 400);
      return;
    }
    if (data.type !== 'state') return;
    if (document.activeElement !== path) path.value = data.path;
    follow.checked = data.follow;
    stop.hidden = !data.running;
    rotate.disabled = !data.size;
    rotate.title = data.size ? (data.landscape ? 'Turn to portrait' : 'Turn to landscape') : 'Rotate applies to Phone and Tablet';
    // The chosen device is the filled button, as in VS Code's own button groups.
    document.querySelectorAll('[data-width]').forEach((b) => { b.toggleAttribute('secondary', b.dataset.width !== data.width); b.setAttribute('aria-pressed', String(b.dataset.width === data.width)); });
    stage.classList.toggle('framed', !!data.size);
    size = data.size;
    if (data.src) {
      msg.hidden = true; fit.hidden = false;
      if (frame.getAttribute('src') !== data.src && frameAt !== data.src) { frameAt = ''; frame.setAttribute('src', data.src); }
    } else {
      fit.hidden = true; frame.removeAttribute('src'); msg.hidden = false;
      msg.innerHTML = data.starting
        ? 'Starting the app with hot reload\u2026<br>The first build can take a little while.'
        : 'The app isn\u2019t running.<br><vscode-button data-msg="start" icon="flame">Start with Hot Reload</vscode-button>';
    }
    layout();
  });
</script></body></html>`;
  }
}
