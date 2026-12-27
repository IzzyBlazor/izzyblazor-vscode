// Set Up IzzyBlazor in This App: its own page, "Set Up IzzyBlazor · <app>" (the Apps board's S1 and S2;
// docs/design/apps.md). What the app is (kind, framework, styles), izzy init's settings, the bar with izzy's preview
// sentence and its command, and the review in the page like an Add item: the files with their lines, each diff in
// the IDE's diff editor, Apply, then Undo and Build the App. Once it applies, the folder has an IzzyBlazor app and the
// side bar shows Project.
//
// Shared-ready like the Add page: the page is plain script in media/setup (on top of the Add and Apps pages' styles)
// and talks to this file only through the messages below.
import * as vscode from 'vscode';
import { AppFacts } from './appKind';
import { ChangeSet, CliError, SettingSchema } from './cli';
import { copyText } from './copy';
import { elementsHead } from './elements';
import { tabIcon } from './icons';
import { ProjectInfo } from './project';
import { PageReview, ReviewPage } from './review';

export interface SetupView {
  name: string;
  facts: AppFacts;
  /** izzy init's settings (`init --help --json`). */
  settings: Record<string, SettingSchema>;
  error?: string;
}

export type SetupMessage =
  | { type: 'ready' }
  /** The values as typed: the command back at once, and (`preview`) what izzy would change. */
  | { type: 'values'; values: Record<string, unknown>; preview: boolean }
  | { type: 'copy'; values: Record<string, unknown> }
  | { type: 'review'; values: Record<string, unknown> }
  | { type: 'decide'; apply: boolean }
  | { type: 'openDiff'; path: string }
  | { type: 'openFile'; path: string }
  | { type: 'undo' }
  | { type: 'build' }
  | { type: 'appearance' }
  | { type: 'newPage' }
  | { type: 'output' };

/** What the extension does for the page. extension.ts fills it in. */
export interface SetupHost {
  /** izzy init's settings and what it found in the app (`init --help --json`). */
  describe: (project: ProjectInfo) => Promise<{ settings: Record<string, SettingSchema>; facts: AppFacts }>;
  /** izzy's arguments for the values, `--project` last. */
  args: (project: ProjectInfo, settings: Record<string, SettingSchema>, values: Record<string, unknown>) => string[];
  dryRun: (project: ProjectInfo, args: string[], token: vscode.CancellationToken) => Promise<ChangeSet>;
  /** Preview, review in the page, apply. `refused`: izzy's own sentence when it wouldn't. True when applied. */
  change: (project: ProjectInfo, args: string[], page: ReviewPage, refused: (message: string) => void) => Promise<boolean>;
  undo: () => Promise<boolean>;
  build: (project: ProjectInfo) => Promise<void>;
  commandLine: (args: string[], cwd: string) => string;
  appearance: (project: ProjectInfo) => Promise<void>;
  newPage: (project: ProjectInfo) => Promise<void>;
  output: () => void;
}

let panel: vscode.WebviewPanel | undefined;
let media: vscode.Uri | undefined;
let current: {
  project: ProjectInfo; host: SetupHost; view?: SetupView; ready: boolean; queue: unknown[];
  review?: { open: (path: string) => void; decide: (apply: boolean) => void };
  preview?: vscode.CancellationTokenSource; timer?: NodeJS.Timeout;
} | undefined;

/** Every message posted to the page (the tests). */
export const setupPosted: unknown[] = [];
export const fromSetupPage = (m: SetupMessage) => onMessage(m);
export const setupView = () => current?.view;
export const setupTitle = () => panel?.title;
export const closeSetup = () => panel?.dispose();

export function initSetupPage(extensionUri: vscode.Uri) { media = vscode.Uri.joinPath(extensionUri, 'media'); }

/** Opens the page for an app without IzzyBlazor. */
export async function showSetup(project: ProjectInfo, host: SetupHost) {
  if (current && current.project.csproj.fsPath !== project.csproj.fsPath) { panel?.dispose(); }
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.setup', `Set Up IzzyBlazor · ${project.name}`, vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: media ? ['vendor', 'configure', 'fields', 'add', 'apps', 'setup'].map((d) => vscode.Uri.joinPath(media!, d)) : [],
    });
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { current?.review?.decide(false); current?.preview?.cancel(); panel = undefined; current = undefined; });
    panel.webview.onDidReceiveMessage((m: SetupMessage) => void onMessage(m));
    current = { project, host, ready: false, queue: [] };
    panel.webview.html = html(panel.webview);
    await load();
  }
  panel.reveal();
}

function post(msg: unknown) {
  setupPosted.push(msg);
  if (!current) { return; }
  if (!current.ready) { current.queue.push(msg); return; }
  void panel?.webview.postMessage(msg);
}

async function load() {
  const c = current;
  if (!c) { return; }
  try {
    const { settings, facts } = await c.host.describe(c.project);
    c.view = { name: c.project.name, facts, settings };
  } catch (e) {
    c.view = { name: c.project.name, facts: { kind: '.NET', framework: '', bootstrap: false, login: false }, settings: {}, error: e instanceof Error ? e.message : String(e) };
  }
  if (current === c) { post({ type: 'state', view: c.view }); }
}

/** The command as the person would type it in the app's folder: no `--project`. */
function shown(c: NonNullable<typeof current>, args: string[]) {
  return c.host.commandLine(args.filter((x, i, all) => !(x === '--project' || all[i - 1] === '--project')), c.project.root.fsPath);
}

const argsOf = (c: NonNullable<typeof current>, values: Record<string, unknown>) => c.host.args(c.project, c.view?.settings ?? {}, values);

async function onMessage(m: SetupMessage) {
  const c = current;
  if (!c) { return; }
  switch (m.type) {
    case 'ready': {
      c.ready = true;
      for (const q of c.queue) { void panel?.webview.postMessage(q); }
      c.queue = [];
      return;
    }
    case 'values': {
      const args = argsOf(c, m.values);
      const key = JSON.stringify(m.values);
      post({ type: 'command', key, text: shown(c, args) });
      clearTimeout(c.timer);
      c.preview?.cancel();
      if (!m.preview) { return; }
      c.timer = setTimeout(async () => {
        const mine = c.preview = new vscode.CancellationTokenSource();
        try {
          const cs = await c.host.dryRun(c.project, args, mine.token);
          if (mine.token.isCancellationRequested) { return; }
          post({ type: 'summary', key, created: cs.creates.map((f) => f.path), changed: [...new Set(cs.inserts.map((f) => f.path))],
            packages: cs.packages.map((p) => p.id), warnings: cs.warnings, conflicts: cs.conflicts });
        } catch (e) {
          if (mine.token.isCancellationRequested) { return; }
          post({ type: 'summary', key, error: e instanceof CliError ? e.message : String(e) });
        }
      }, 250);
      return;
    }
    case 'copy': await copyText(shown(c, argsOf(c, m.values))); return;
    case 'review': {
      let refusal: string | undefined;
      const applied = await c.host.change(c.project, argsOf(c, m.values), pageReview(c), (why) => { refusal = why; }).catch(() => false);
      if (current !== c) { return; }
      if (refusal !== undefined) { post({ type: 'refused', message: refusal }); } else if (!applied) { post({ type: 'reviewEnd' }); }
      return;
    }
    case 'decide': c.review?.decide(m.apply); return;
    case 'openDiff': c.review?.open(m.path); return;
    case 'openFile': await vscode.window.showTextDocument(vscode.Uri.joinPath(c.project.root, ...m.path.split('/')), { viewColumn: vscode.ViewColumn.Beside, preview: false }); return;
    case 'undo': post({ type: 'undone', done: await c.host.undo() }); return;
    case 'build': await c.host.build(c.project); return;
    case 'appearance': await c.host.appearance(c.project); return;
    case 'newPage': await c.host.newPage(c.project); return;
    case 'output': c.host.output(); return;
  }
}

/** The review in the page: izzy's files go to the page, its Apply or Discard comes back. */
function pageReview(c: NonNullable<typeof current>): ReviewPage {
  let stale = false;
  return {
    decide: (r: PageReview) => new Promise<boolean>((resolve) => {
      c.review = { open: r.open, decide: (apply) => { c.review = undefined; resolve(apply); } };
      post({ type: 'review', files: r.files, packages: r.packages, warnings: r.warnings, stale });
      stale = false;
    }),
    applied: (what, created, changed) => post({ type: 'applied', what, created, changed }),
    stale: () => { stale = true; },
  };
}

function html(webview: vscode.Webview): string {
  const nonce = Math.random().toString(36).slice(2);
  const asset = (f: string, dir: string) => (media ? webview.asWebviewUri(vscode.Uri.joinPath(media, dir, f)).toString() : f);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('configure.css', 'configure')}">
<link rel="stylesheet" href="${asset('add.css', 'add')}">
<link rel="stylesheet" href="${asset('fields.css', 'fields')}">
<link rel="stylesheet" href="${asset('apps.css', 'apps')}">
<link rel="stylesheet" href="${asset('setup.css', 'setup')}">
</head><body>
<div id="app" aria-busy="true"><div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy for its settings…</span></div></div>
<script nonce="${nonce}" src="${asset('fields.js', 'fields')}"></script>
<script nonce="${nonce}" src="${asset('setup.js', 'setup')}"></script>
</body></html>`;
}
