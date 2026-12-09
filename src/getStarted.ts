// Get Started, the person's first steps (the Apps board's Get Started frames 1 to 4): a small page in the side bar,
// since a tree's rows can't hold buttons. The steps with their state; the one to do now opens with one line and only
// the buttons that fit the folder, one of them primary. With no IzzyBlazor app it's the side bar's only view but Help;
// once the app exists it moves to a second view that starts folded, with its count. Once every step is done or the
// person hides it, an empty window shows the start view instead (frames 5 and 6): a view named Project with no
// progress, worded for the folder, and the recent apps. Never both.
//
// Shared-ready: the page is plain script in media/start and talks to this file only through `state` and `run`.
import * as vscode from 'vscode';
import { elementsHead } from './elements';
import { GetStartedProvider, Step, StartView, sidebarChanged } from './sidebar';

/** The two views: open while there's no app, folded once there is (VS Code can't fold a view on its own); then the start view. */
export const START_VIEWS = ['izzy.getStartedView', 'izzy.getStartedFolded', 'izzy.startView'] as const;

/** Every state posted to a Get Started page or the start view (the tests). */
export const startPosted: ({ type: 'state'; steps: Step[] } | { type: 'home'; home: StartView })[] = [];

export class GetStartedPages implements vscode.WebviewViewProvider {
  private readonly views = new Set<vscode.WebviewView>();
  /** The start view, if VS Code has drawn it. */
  private home: vscode.WebviewView | undefined;
  constructor(private readonly media: vscode.Uri, private readonly provider: GetStartedProvider) {}

  /** Keeps the count in the views' titles and whether the second view shows. */
  bind(): vscode.Disposable {
    const update = () => {
      const steps = this.provider.steps();
      const text = `${steps.filter((x) => x.done).length} of ${steps.length}`;
      for (const v of this.views) { v.description = text; }
      // on: Get Started shows (open or folded); off: the start view shows where there's no IzzyBlazor app.
      void vscode.commands.executeCommand('setContext', 'izzy.getStarted', this.provider.finished() ? 'off' : 'on');
      // A window with no IzzyBlazor app: the steps (first time) or the start view.
      void vscode.commands.executeCommand('setContext', 'izzy.emptyView', this.provider.emptyView());
      this.post();
    };
    update();
    return sidebarChanged(update);
  }

  resolveWebviewView(view: vscode.WebviewView) {
    const home = view.viewType === 'izzy.startView';
    if (home) { this.home = view; } else { this.views.add(view); }
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.media, 'vendor'), vscode.Uri.joinPath(this.media, 'start')] };
    if (!home) {
      const steps = this.provider.steps();
      view.description = `${steps.filter((x) => x.done).length} of ${steps.length}`;
    }
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((m: { type: 'ready' } | { type: 'run'; command: string } | { type: 'open'; path: string }) => {
      if (m.type === 'ready') { this.post(view); return; }
      // Only the commands the page offers, and only the recent apps it lists.
      if (m.type === 'run' && this.commands(home).includes(m.command)) { void vscode.commands.executeCommand(m.command); }
      if (m.type === 'open' && home && this.provider.start().recent.some((r) => r.path === m.path)) {
        void vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(m.path));
      }
    });
    view.onDidDispose(() => { if (home) { this.home = undefined; } else { this.views.delete(view); } });
  }

  private commands(home: boolean): string[] {
    const shown = home ? [this.provider.start()] : this.provider.steps();
    return shown.flatMap((x) => [...x.buttons, ...(x.foot ? [x.foot.link] : [])].map((b) => b.command));
  }

  private post(only?: vscode.WebviewView) {
    const steps = { type: 'state' as const, steps: this.provider.steps() };
    const home = { type: 'home' as const, home: this.provider.start() };
    for (const v of only ? [only] : [...this.views, ...(this.home ? [this.home] : [])]) {
      const msg = v === this.home ? home : steps;
      startPosted.push(msg);
      void v.webview.postMessage(msg);
    }
  }

  private html(webview: vscode.Webview): string {
    const nonce = Math.random().toString(36).slice(2);
    const asset = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.media, 'start', f)).toString();
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('start.css')}">
</head><body><ol id="steps" class="steps" aria-label="Get Started"></ol><div id="home" class="home" hidden></div>
<script nonce="${nonce}" src="${asset('start.js')}"></script>
</body></html>`;
  }
}
