// Get Started, the one place to start (the Apps board's Get Started frames): a small page in the side bar, since a
// tree's rows can't hold buttons. The steps with their state; the one to do now opens with one line and only the
// buttons that fit the folder, one of them primary. With no IzzyBlazor app it's the side bar's only view but Help
// (Project would only repeat step 2); once the app exists it moves to a second view that starts folded, with its count.
//
// Shared-ready: the page is plain script in media/start and talks to this file only through `state` and `run`.
import * as vscode from 'vscode';
import { elementsHead } from './elements';
import { GetStartedProvider, Step, sidebarChanged } from './sidebar';

/** The two views: open while there's no app, folded once there is (VS Code can't fold a view on its own). */
export const START_VIEWS = ['izzy.getStartedView', 'izzy.getStartedFolded'] as const;

/** Every state posted to a Get Started page (the tests). */
export const startPosted: { steps: Step[] }[] = [];

export class GetStartedPages implements vscode.WebviewViewProvider {
  private readonly views = new Set<vscode.WebviewView>();
  constructor(private readonly media: vscode.Uri, private readonly provider: GetStartedProvider) {}

  /** Keeps the count in the views' titles and whether the second view shows. */
  bind(): vscode.Disposable {
    const update = () => {
      const steps = this.provider.steps();
      const text = `${steps.filter((x) => x.done).length} of ${steps.length}`;
      for (const v of this.views) { v.description = text; }
      void vscode.commands.executeCommand('setContext', 'izzy.getStartedFinished', this.provider.finished());
      this.post();
    };
    update();
    return sidebarChanged(update);
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.views.add(view);
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.media, 'vendor'), vscode.Uri.joinPath(this.media, 'start')] };
    const steps = this.provider.steps();
    view.description = `${steps.filter((x) => x.done).length} of ${steps.length}`;
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((m: { type: 'ready' } | { type: 'run'; command: string }) => {
      if (m.type === 'ready') { this.post(view); return; }
      // Only the commands the steps offer.
      if (m.type === 'run' && this.provider.steps().some((x) => [...x.buttons, ...(x.foot ? [x.foot.link] : [])].some((b) => b.command === m.command))) {
        void vscode.commands.executeCommand(m.command);
      }
    });
    view.onDidDispose(() => this.views.delete(view));
  }

  private post(only?: vscode.WebviewView) {
    const msg = { type: 'state', steps: this.provider.steps() };
    startPosted.push(msg);
    for (const v of only ? [only] : this.views) { void v.webview.postMessage(msg); }
  }

  private html(webview: vscode.Webview): string {
    const nonce = Math.random().toString(36).slice(2);
    const asset = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.media, 'start', f)).toString();
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('start.css')}">
</head><body><ol id="steps" class="steps" aria-label="Get Started"></ol>
<script nonce="${nonce}" src="${asset('start.js')}"></script>
</body></html>`;
  }
}
