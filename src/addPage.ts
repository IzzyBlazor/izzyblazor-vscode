// Project › Add as one page: every way of adding something opens "Add · <app>" on its item (the Add design canvas,
// concept B). The item's settings come from izzy (`add page --help --json`, `add razor --help --json`), the bar under
// them says what izzy will make and shows its command; Review Changes turns the page into its review (the files,
// Apply, Back to Settings, Discard; the diffs open in VS Code's diff editor beside it); after Apply the page says
// what changed with Undo, Build the App and the next useful steps.
//
// Like the Configure page it is meant to be shared with the Visual Studio and Rider extensions: its own logic is in
// media/add (plain script and styles, VS Code's theme variables only), and it talks to this file only through the
// messages below. This side runs izzy, opens files and diffs, and keeps nothing the page can work out.
import * as vscode from 'vscode';
import { ChangeSet, CliError, commandLine, SettingSchema } from './cli';
import { copyText } from './copy';
import { elementsHead } from './elements';
import { tabIcon } from './icons';
import { ProjectInfo } from './project';
import { PageReview, ReviewPage } from './review';

/** The items the page adds, in the order of its list. Later builds add CRUD, Page Templates and Blocks. */
export type AddItemId = 'page' | 'razor';

export interface AddItem { id: AddItemId; title: string; summary: string; group: string; icon: string }

export const ADD_ITEMS: AddItem[] = [
  { id: 'page', title: 'New Blank Page', summary: 'A .razor page with an address.', group: 'Pages and components', icon: 'file-add' },
  { id: 'razor', title: 'New Component', summary: 'A .razor component, used by its tag. No address.', group: 'Pages and components', icon: 'symbol-class' },
];

/** What the page needs to know about the app to check settings before izzy runs, and to offer its choices. */
export interface AddApp {
  /** Every page's address and file, so a route that's taken is said under the field. */
  routes: { address: string; file: string }[];
  /** The app's layouts (MainLayout, EmptyLayout): a choice only when there's more than one. */
  layouts: string[];
  /** The app has a navigation menu (an AppShell or NavMenu) for a page's link. */
  nav: boolean;
  /** Sign-in is set up: who may open a page is a choice, with the app's policies. */
  signIn: boolean;
  policies: string[];
}

/** What the page shows, sent whole. */
export interface AddView {
  name: string;
  items: AddItem[];
  /** izzy's settings for each item, as it gives them (`parameters.properties`), with the app's models as types. */
  settings: Partial<Record<AddItemId, Record<string, SettingSchema>>>;
  errors: Partial<Record<AddItemId, string>>;
  app?: AddApp;
}

/** What the page can ask for. */
export type AddMessage =
  | { type: 'ready' }
  | { type: 'item'; item: AddItemId }
  /** The values as typed: izzy's command comes back, and (`preview`) what izzy would make. */
  | { type: 'values'; item: AddItemId; values: Record<string, unknown>; preview: boolean }
  | { type: 'copy'; item: AddItemId; values: Record<string, unknown> }
  | { type: 'review'; item: AddItemId; values: Record<string, unknown> }
  | { type: 'decide'; apply: boolean }
  | { type: 'openDiff'; path: string }
  | { type: 'undo' }
  | { type: 'build' }
  | { type: 'openFile'; path: string }
  /** Next steps after a page is added: the Preview on its address, the Site Map on its row. */
  | { type: 'preview'; path: string; address: string }
  | { type: 'siteMap'; path: string }
  | { type: 'output' }
  /** A folder field's Browse: the IDE's folder picker, the answer relative to the app. */
  | { type: 'browse'; item: AddItemId; field: string; value?: string };

/** What the extension does for the page: izzy and the IDE. extension.ts fills it in. */
export interface AddHost {
  /** izzy's settings for an item (`add <id> --help --json`), kept between opens. */
  describe: (project: ProjectInfo, id: AddItemId) => Promise<Record<string, SettingSchema>>;
  app: (project: ProjectInfo) => Promise<AddApp>;
  /** izzy's arguments for an item's values, `--project` last. */
  args: (project: ProjectInfo, id: AddItemId, values: Record<string, unknown>) => string[];
  dryRun: (project: ProjectInfo, args: string[], token: vscode.CancellationToken) => Promise<ChangeSet>;
  /** Preview, review in the page, apply. `refused`: izzy's own sentence when it wouldn't. True when applied. */
  change: (project: ProjectInfo, args: string[], label: string, page: ReviewPage, refused: (message: string) => void) => Promise<boolean>;
  undo: () => Promise<boolean>;
  build: (project: ProjectInfo) => Promise<void>;
  preview: (project: ProjectInfo, uri: vscode.Uri, address: string) => Promise<void>;
  siteMap: (uri: vscode.Uri) => Promise<void>;
  output: () => void;
}

let panel: vscode.WebviewPanel | undefined;
let media: vscode.Uri | undefined;
let current: {
  project: ProjectInfo; host: AddHost; view: AddView; item: AddItemId; ready: boolean; queue: unknown[];
  review?: { open: (path: string) => void; decide: (apply: boolean) => void };
  preview?: vscode.CancellationTokenSource; timer?: NodeJS.Timeout;
} | undefined;

/** Every message posted to the page, for the tests. */
export const addPosted: unknown[] = [];
/** The page's last view, for the tests. */
export const addView = () => current?.view;
/** Acts as the page would (the tests): the message goes where a click's would. */
export const fromAddPage = (m: AddMessage) => onMessage(m);
/** Closes the page (the tests). */
export const closeAdd = () => panel?.dispose();

export function initAddPage(extensionUri: vscode.Uri) { media = vscode.Uri.joinPath(extensionUri, 'media'); }

/** Opens the page on an item; `initial` fills settings in (a folder right-clicked in the Explorer). */
export async function showAdd(project: ProjectInfo, host: AddHost, item: AddItemId = 'page', initial?: Record<string, unknown>) {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.add', 'Add', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: media ? [vscode.Uri.joinPath(media, 'vendor'), vscode.Uri.joinPath(media, 'configure'), vscode.Uri.joinPath(media, 'add')] : [],
    });
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { current?.review?.decide(false); current?.preview?.cancel(); panel = undefined; current = undefined; });
    panel.webview.onDidReceiveMessage((m: AddMessage) => void onMessage(m));
  }
  const again = current?.project.root.fsPath === project.root.fsPath;
  if (!again) {
    current = { project, host, item, ready: false, queue: [], view: { name: project.name, items: ADD_ITEMS, settings: {}, errors: {} } };
    panel.title = `Add · ${project.name}`;
    panel.webview.html = html(panel.webview);
  }
  current!.item = item;
  // The page opens on the item; what was typed for it stays unless something is filled in.
  post({ type: 'item', item, initial });
  panel.reveal();
  await load();
}

function post(msg: unknown) {
  addPosted.push(msg);
  if (!current) { return; }
  if (!current.ready) { current.queue.push(msg); return; }
  void panel?.webview.postMessage(msg);
}

/** izzy's settings for every item and what the page checks against, read side by side. */
async function load() {
  const c = current;
  if (!c) { return; }
  const settings: AddView['settings'] = {};
  const errors: AddView['errors'] = {};
  const [app] = await Promise.all([
    c.host.app(c.project).catch(() => undefined),
    ...c.view.items.map(async (i) => {
      try { settings[i.id] = await c.host.describe(c.project, i.id); } catch (e) { errors[i.id] = e instanceof Error ? e.message : String(e); }
    }),
  ]);
  if (current !== c) { return; }
  c.view = { ...c.view, settings, errors, app };
  post({ type: 'state', view: c.view });
}

/** "the page Invoices", "the component ContactCard": what the review and Undo call it. */
export const addLabel = (id: AddItemId, values: Record<string, unknown>) => `the ${id === 'page' ? 'page' : 'component'} ${String(values.Name ?? '').trim()}`;

async function onMessage(m: AddMessage) {
  const c = current;
  if (!c) { return; }
  switch (m.type) {
    case 'ready': {
      c.ready = true;
      for (const q of c.queue) { void panel?.webview.postMessage(q); }
      c.queue = [];
      return;
    }
    case 'item': c.item = m.item; return;
    case 'values': {
      const args = c.host.args(c.project, m.item, m.values);
      post({ type: 'command', item: m.item, text: shown(c, args) });
      // What izzy would make, a moment after typing stops; only the last one counts.
      clearTimeout(c.timer);
      c.preview?.cancel();
      if (!m.preview) { return; }
      const key = JSON.stringify(m.values);
      c.timer = setTimeout(async () => {
        const mine = c.preview = new vscode.CancellationTokenSource();
        try {
          const cs = await c.host.dryRun(c.project, args, mine.token);
          if (mine.token.isCancellationRequested) { return; }
          post({ type: 'summary', item: m.item, key, created: cs.creates.map((x) => x.path), changed: [...new Set(cs.inserts.map((x) => x.path))],
            packages: cs.packages.map((p) => p.id), conflicts: cs.conflicts });
        } catch (e) {
          if (mine.token.isCancellationRequested) { return; }
          const tier = e instanceof CliError && (e.needsPro || e.needsAccount);
          post({ type: 'summary', item: m.item, key, error: tier ? undefined : e instanceof Error ? e.message : String(e) });
        }
      }, 300);
      return;
    }
    case 'copy': await copyText(commandLine(c.host.args(c.project, m.item, m.values), c.project.root.fsPath)); return;
    case 'review': {
      if (c.review) { return; }
      clearTimeout(c.timer);
      c.preview?.cancel();
      const label = addLabel(m.item, m.values);
      post({ type: 'preparing', item: m.item });
      let refusal: string | undefined;
      const applied = await c.host.change(c.project, c.host.args(c.project, m.item, m.values), label, pageReview(c, m.item), (why) => { refusal = why; }).catch(() => false);
      c.review = undefined;
      if (refusal !== undefined) { post({ type: 'refused', item: m.item, message: refusal }); } else if (!applied) { post({ type: 'reviewEnd', item: m.item }); }
      // A new page's address, for the next one's check.
      if (applied) { const app = await c.host.app(c.project).catch(() => undefined); if (app && current === c) { c.view.app = app; post({ type: 'app', app }); } }
      return;
    }
    case 'decide': c.review?.decide(m.apply); return;
    case 'openDiff': c.review?.open(m.path); return;
    case 'undo': {
      const done = await c.host.undo();
      post({ type: 'undone', done });
      const app = await c.host.app(c.project).catch(() => undefined);
      if (app && current === c) { c.view.app = app; post({ type: 'app', app }); }
      return;
    }
    case 'build': await c.host.build(c.project); return;
    case 'openFile': await vscode.window.showTextDocument(fileOf(c, m.path), { viewColumn: vscode.ViewColumn.Beside }); return;
    case 'preview': await c.host.preview(c.project, fileOf(c, m.path), m.address); return;
    case 'siteMap': await c.host.siteMap(fileOf(c, m.path)); return;
    case 'output': c.host.output(); return;
    case 'browse': {
      const root = c.project.root;
      const start = m.value ? vscode.Uri.joinPath(root, ...m.value.split('/')) : root;
      const picked = await vscode.window.showOpenDialog({ defaultUri: start, canSelectFolders: true, canSelectFiles: false, openLabel: 'Choose' });
      if (!picked?.[0]) { return; }
      // Relative to the app when inside it; outside, the path as it is, which the page says can't be used.
      const inside = picked[0].fsPath.toLowerCase().startsWith(root.fsPath.toLowerCase());
      const value = inside ? picked[0].fsPath.slice(root.fsPath.length).replace(/^[\\/]+/, '').split(/[\\/]/).join('/') || '.' : picked[0].fsPath;
      post({ type: 'browsed', item: m.item, field: m.field, value });
      return;
    }
  }
}

const fileOf = (c: NonNullable<typeof current>, rel: string) => vscode.Uri.joinPath(c.project.root, ...rel.split('/'));

/** The command as the person would type it in the app's folder: no `--project`. */
function shown(c: NonNullable<typeof current>, args: string[]) {
  return commandLine(args.filter((x, i, all) => !(x === '--project' || all[i - 1] === '--project')), c.project.root.fsPath);
}

/** The review in the page: izzy's files go to the page, its Apply or Discard comes back. */
function pageReview(c: NonNullable<typeof current>, item: AddItemId): ReviewPage {
  let stale = false;
  return {
    decide: (r: PageReview) => new Promise<boolean>((resolve) => {
      c.review = { open: r.open, decide: (apply) => { c.review = undefined; resolve(apply); } };
      post({ type: 'review', item, files: r.files, packages: r.packages, warnings: r.warnings, stale });
      stale = false;
    }),
    applied: (what, created) => post({ type: 'applied', item, what, created }),
    stale: () => { stale = true; },
  };
}

function html(webview: vscode.Webview): string {
  const nonce = Math.random().toString(36).slice(2);
  const asset = (f: string, dir = 'add') => (media ? webview.asWebviewUri(vscode.Uri.joinPath(media, dir, f)).toString() : f);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('configure.css', 'configure')}">
<link rel="stylesheet" href="${asset('add.css')}">
</head><body>
<div id="app" aria-busy="true"><header class="top"><h1>Add</h1></header><div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy for the settings…</span></div></div>
<script nonce="${nonce}" src="${asset('add.js')}"></script>
</body></html>`;
}
