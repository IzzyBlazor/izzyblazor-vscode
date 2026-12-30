// Project › Add as one page: every way of adding something opens "Add · <app>" on its item (the Add design canvas,
// concept B). The item's settings come from izzy (`add page --help --json`, `add razor --help --json`), the bar under
// them says what izzy will make and shows its command; its Add Page… (Add Component…, …) turns the page into its review (the files,
// Apply, Back to Settings, Discard; the diffs open in VS Code's diff editor beside it); after Apply the page says
// what changed with Undo, Build the App and the next useful steps.
//
// Like the Configure page it is meant to be shared with the Visual Studio and Rider extensions: its own logic is in
// media/add (plain script and styles, VS Code's theme variables only), and it talks to this file only through the
// messages below. This side runs izzy, opens files and diffs, and keeps nothing the page can work out.
import * as vscode from 'vscode';
import { ChangeSet, CliError, commandLine, componentAt, CrudModel, Picture, SettingSchema } from './cli';
import { copyText } from './copy';
import { elementsHead } from './elements';
import { tabIcon } from './icons';
import { ProjectInfo } from './project';
import { ComponentPlace } from './components';
import { PageReview, ReviewPage } from './review';

/** The items the page adds, in the order of its list. Each of izzy's page templates is an item of its own,
 *  `tpl:<id>` (Users and roles, Audit log, Legal page…), each of its page layouts `lay:<id>` (Dashboard overview, Record
 *  tabs…; New Blank Page's settings), both listed by Catalog › Pages; each block too,
 *  `blk:<id>` (Hero, Pricing, Footer…), under Blocks at the end. The library's components are `cmp:<id>`: Catalog ›
 *  Components lists them itself (`AddView.components`), by izzy's categories. */
export type AddItemId = 'page' | 'razor' | 'crudGrid' | 'crudPages' | `tpl:${string}` | `lay:${string}` | `blk:${string}` | `cmp:${string}`;
export const isCrud = (id: AddItemId) => id === 'crudGrid' || id === 'crudPages';
export const isTpl = (id: string): id is `tpl:${string}` => id.startsWith('tpl:');
export const isLay = (id: string): id is `lay:${string}` => id.startsWith('lay:');
export const isBlk = (id: string): id is `blk:${string}` => id.startsWith('blk:');
export const isCmp = (id: string): id is `cmp:${string}` => id.startsWith('cmp:');

/** A component as the Components page lists it (`show component --all`, without its parts). */
export interface ComponentSummary { id: string; name: string; tag: string; category: string; summary: string; tier: string }
/** One component as its page shows it: the summary and izzy's description of its API. */
export interface ComponentInfo extends ComponentSummary {
  docs?: string | null;
  picture?: Picture | null;
  /** `static`/`interactive`: izzy's "full", "partial" or "none"; `notes`: what differs between them. */
  modes?: Record<string, string>;
  typeParameters: string[];
  parameters: { properties: Record<string, SettingSchema>; required?: string[] };
  bindable: unknown[];
  slots: { name: string; type?: string; summary?: string }[];
  events: { name: string; type?: string; summary?: string }[];
  parts: { name: string; type?: string; summary?: string }[];
}
/** What izzy would write at a place: `text` its tag; else why nothing is asked (`past`, `missing`) or izzy's error (its refusal of a line in @code). */
export interface ComponentPreview { key: string; line: number; text?: string; past?: number; missing?: boolean; movedOut?: string; error?: string; command: string }

/** `tier`: what it needs, labeled in the list while the person hasn't it. `tags`: izzy's, for the list's tag filter. */
export interface AddItem { id: AddItemId; title: string; summary: string; group: string; icon: string; tier?: 'account' | 'pro'; tags?: string[] }

export const ADD_ITEMS: AddItem[] = [
  { id: 'page', title: 'New Blank Page', summary: 'A .razor page with an address.', group: 'Pages', icon: 'new-file' },
  { id: 'razor', title: 'New Component', summary: 'A .razor component used by tag.', group: 'Components', icon: 'extensions' },
  // One form for both: Mode switches between them, and the item follows.
  { id: 'crudGrid', title: 'CRUD Data Grid', summary: 'Pages that list, add, edit and delete a model’s records.', group: 'CRUD', icon: 'table', tier: 'account' },
  { id: 'crudPages', title: 'CRUD Pages', summary: 'Pages that list, add, edit and delete a model’s records.', group: 'CRUD', icon: 'table', tier: 'pro' },
];

/** A codicon for each template izzy has today; another one gets a page's. */
const TPL_ICONS: Record<string, string> = { users: 'organization', roles: 'shield', 'access-denied': 'lock', 'audit-log': 'history', maintenance: 'tools', legal: 'law', notifications: 'bell', notes: 'note', 'contact-form': 'mail', reports: 'graph', 'help-center': 'question' };

/** The blocks by name (Israel, Dec 5: there will be hundreds, and a name you know is quickest to find). */
export const blockOrder = (blocks: PageTemplate[]) => [...blocks].sort((a, b) => a.name.localeCompare(b.name));

const tierOf = (t: PageTemplate) => (t.tier === 'pro' ? 'pro' as const : t.tier === 'account' ? 'account' as const : undefined);

/** The list: New Blank Page, then izzy's templates and page layouts, then the rest, then izzy's blocks. */
export function addItems(templates: PageTemplate[] = [], blocks: PageTemplate[] = [], layouts: PageTemplate[] = []): AddItem[] {
  const tpl = templates.map((t): AddItem => ({ id: `tpl:${t.id}`, title: t.name, summary: t.summary, group: 'Page templates', icon: TPL_ICONS[t.id] ?? 'file', tier: tierOf(t), tags: t.tags }));
  const lay = layouts.map((t): AddItem => ({ id: `lay:${t.id}`, title: t.name, summary: t.summary, group: 'Page layouts', icon: 'layout', tier: tierOf(t), tags: t.tags }));
  const blk = blockOrder(blocks).map((b): AddItem => ({ id: `blk:${b.id}`, title: b.name, summary: b.summary, group: 'Blocks', icon: 'layout', tier: tierOf(b), tags: b.tags }));
  return [ADD_ITEMS[0], ...tpl, ...lay, ...ADD_ITEMS.slice(1), ...blk];
}

/** CRUD: izzy's models (`add crud --help --json`'s `models`, with their columns) and its settings for no model in particular. */
export interface AddCrud { models: CrudModelInfo[]; settings: Record<string, SettingSchema>; considerations: string[] }
/** A model as izzy lists it for CRUD, with the columns it can show, search and filter. */
export interface CrudModelInfo extends CrudModel {
  key?: string;
  contexts?: string[];
  /** `values`: a choice's, in its order; `view`: what a view can ask of it (and, with `canBeEmpty`, whether it's empty);
   *  `bulk`, `board`, `boardNone` (its board has a Not set column), `boardReason`, `boardCard`, `importKey`: what the
   *  list's settings can use it for (hand-off 70). */
  columns?: { name: string; property?: string; label: string; kind: string; type?: string; shown: boolean; required: boolean; readOnly?: boolean; neededFor: string[]; searchable: boolean; searchDefault: boolean; filter: string | null; filterDefault: boolean;
    values?: { name: string; label: string }[]; view?: 'choice' | 'yesNo' | 'account' | null; canBeEmpty?: boolean; bulk?: boolean; board?: boolean; boardNone?: boolean; boardReason?: boolean; boardCard?: boolean; importKey?: boolean; unique?: boolean }[];
  /** People type the key, so an import can find a record by it. */
  keyImport?: boolean;
  /** The settings izzy made this model's pages with, by their names with a small first letter; null when it hasn't. */
  made?: Record<string, string | string[]> | null;
  /** What it links to: the column a linked record is shown by (`display`) and the ones it could be. */
  references?: { name: string; property: string; target: string; display: string | null; displayChoices: string[] }[];
}

/** What a report counts by, adds up or breaks down by: the model's fields for it, and izzy's pick (`none` for none). */
export interface ReportChoice { choices: { name: string; label: string }[]; default: string }

/** A page template or a block as izzy describes it (`show page|block <id> --json`): what it is, needs and asks. */
export interface PageTemplate {
  id: string; name: string; summary: string; tags: string[]; tier: string; docs?: string | null;
  /** izzy's picture, light and dark at 1× and 2× with the size to show it at, and its screens (each with a thumbnail). */
  picture?: Picture | null;
  screens: (Picture & { thumb: string; thumbDark: string; caption: string })[];
  requires: string[]; considerations: string[];
  settings: Record<string, SettingSchema>;
  /** A page template in an app (hand-off 52, 53): whether izzy would add it (`reason` when not), what the app lacks for
   *  it (`individual-accounts`, `sign-in`, `ef-database`, `email`), each copy the app has (the login starter's own Access denied
   *  as `starter`), and who may open it (the policy and the roles that have it). Left out outside an app. */
  fits?: boolean; reason?: string | null; missing?: string[];
  has?: { files: string[]; route?: string; mode?: string; starter?: boolean }[] | null;
  access?: { policy: string; roles: string[] } | null;
  /** Where the page goes with its default settings; null when it has no address of its own (hand-off 69). */
  route?: string | null;
  /** The migration its tables need, by the name izzy suggests; null with no tables, or when the app has them. */
  migration?: string | null;
  /** Reports, in an app: the models a report can be made for, with izzy's pick for each choice; `note` says why one can't. */
  models?: { name: string; note?: string | null; contexts?: string[]; route: string; date: ReportChoice; amount: ReportChoice; by: ReportChoice }[];
}

/** What the page needs to know about the app to check settings before izzy runs, and to offer its choices. */
export interface AddApp {
  /** Every page's address and file, so a route that's taken is said under the field. */
  routes: { address: string; file: string }[];
  /** The app's layouts (MainLayout, EmptyLayout): a choice only when there's more than one. */
  layouts: string[];
  /** Their files, relative to the app: where a block can go besides a page. */
  layoutFiles?: string[];
  /** The layout the app's router uses when a page names none (Routes.razor's DefaultLayout). */
  defaultLayout?: string;
  /** The app has a navigation menu (an AppShell or NavMenu) for a page's link. */
  nav: boolean;
  /** Sign-in is set up: who may open a page is a choice, with the app's policies. */
  signIn: boolean;
  policies: string[];
  /** The app's database as `database --json` has it: for Where the data lives and Connection and context. */
  db?: { provider?: string; context?: string; connection?: string };
  /** For Page Templates: individual accounts and email set up (the admin pages' order). Whether a template fits and
   *  whether the app has it are izzy's, on each template. */
  individual?: boolean;
  email?: boolean;
}

/** What the page shows, sent whole. */
export interface AddView {
  name: string;
  items: AddItem[];
  /** izzy's settings for each item, as it gives them (`parameters.properties`), with the app's models as types. */
  settings: Partial<Record<AddItemId, Record<string, SettingSchema>>>;
  /** `templates`, `layouts`, `blocks`: izzy couldn't list its page templates, page layouts or blocks. */
  errors: Partial<Record<AddItemId | 'templates' | 'layouts' | 'blocks' | 'components', string>>;
  app?: AddApp;
  crud?: AddCrud;
  templates?: PageTemplate[];
  layouts?: PageTemplate[];
  blocks?: PageTemplate[];
  /** Signed in (CRUD needs a free account) and Pro: what the gates say. */
  /** pro: Pro features open (a Pro plan or the preview); label: they're labeled "Pro" (anything but a Pro plan); preview: the Pro preview. */
  account: { signedIn: boolean; pro: boolean; label: boolean; preview: boolean };
  /** The database's tables that have no model yet, when Configure › Database has read them this session. */
  tables?: { provider: string; count: number; noModel: string[] };
  /** Catalog › Components: the library's components, the ones last inserted (ids, newest first), and the last .razor
   *  page's cursor, which fills Where it goes. */
  components?: ComponentSummary[];
  recent?: string[];
  target?: { file: string; line: number };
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
  /** The first of the files with this text in it, at the text: a block's method that's the app's to finish (SaveAsync). */
  | { type: 'openFind'; paths: string[]; find: string }
  /** Next steps after a page is added: the Preview on its address, the Site Map on its row. */
  | { type: 'preview'; path: string; address: string }
  | { type: 'siteMap'; path: string }
  | { type: 'output' }
  /** A folder field's Browse: the IDE's folder picker, the answer relative to the app. */
  | { type: 'browse'; item: AddItemId; field: string; value?: string }
  /** A model's own settings for CRUD (its plural, address and store), answered with `crudModel`. */
  | { type: 'crudModel'; model: string }
  | { type: 'openModel'; path: string; line: number }
  /** A model class written for the person (New Model Class…), then the list again. */
  | { type: 'newModel' }
  /** Configure › Database, where Make Models from Tables is (`tables`: with its tables read). */
  | { type: 'database'; tables?: boolean }
  | { type: 'signIn' }
  /** Create a Free Account…: the account site in the browser. */
  | { type: 'signUp' }
  | { type: 'getPro' }
  /** The app's IzzyBlazor to the version izzy's `package-older` warning names, reviewed; then `updated`. */
  | { type: 'update'; to: string }
  /** Configure on a tab (Set Up Email…, Set Up Sign-in…, the database). */
  | { type: 'configure'; tab: 'email' | 'auth' | 'database' }
  /** A command to run by hand, such as the audit log's migration. */
  /** izzy's icons for the picker, answered with `icons`. */
  | { type: 'icons' }
  | { type: 'copyText'; text: string }
  /** A template's documentation on izzyblazor.com. */
  | { type: 'docs'; url: string }
  /** A component's page: its API (`component` back). */
  | { type: 'component'; id: string }
  /** What izzy would write for a component at a place (`cmpPreview` back); Insert writes it into the page's buffer. */
  | { type: 'cmpPreview'; id: string; file: string; line: number }
  | { type: 'cmpInsert'; id: string; file: string; line: number }
  /** The Properties view on the component just inserted. */
  | { type: 'properties' };

/** What the extension does for the page: izzy and the IDE. extension.ts fills it in. */
export interface AddHost {
  /** izzy's icons and how often the app uses each, for the icon picker. */
  icons: (project: ProjectInfo) => Promise<unknown>;
  /** izzy's settings for an item (`add <id> --help --json`), kept between opens. */
  describe: (project: ProjectInfo, id: AddItemId) => Promise<Record<string, SettingSchema>>;
  /** `add crud --help --json`: the models and the settings for none in particular. */
  crud: (project: ProjectInfo) => Promise<AddCrud>;
  /** `add crud <Model> --help --json`: that model's settings, its defaults in them. */
  crudModel: (project: ProjectInfo, model: string) => Promise<Record<string, SettingSchema>>;
  /** izzy's page templates (`list --json`'s pages but page, razor and crud), each described. */
  templates: (project: ProjectInfo, again?: boolean) => Promise<PageTemplate[]>;
  /** izzy's page layouts, each described (`show layout <id> --json`). */
  layouts: (project: ProjectInfo) => Promise<PageTemplate[]>;
  /** izzy's blocks (`list --json`'s blocks), each described (`show block <id> --json`). */
  blocks: (project: ProjectInfo) => Promise<PageTemplate[]>;
  configure: (project: ProjectInfo, tab: 'email' | 'auth' | 'database') => Promise<void>;
  newModel: (project: ProjectInfo, taken: string[]) => Promise<string | undefined>;
  database: (project: ProjectInfo, tables?: boolean) => Promise<void>;
  /** The database's tables as Configure last read them, if it has this session. */
  tables: (project: ProjectInfo) => AddView['tables'];
  account: () => { signedIn: boolean; pro: boolean; label: boolean; preview: boolean };
  signIn: () => Promise<void>;
  signUp: () => Promise<void>;
  getPro: () => Promise<void>;
  /** Moves the app's IzzyBlazor package, reviewed like any change. */
  update: (project: ProjectInfo, to: string) => Promise<void>;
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
  /** The library's components (`show component --all`), and the ones last inserted. */
  components: (project: ProjectInfo) => Promise<ComponentInfo[]>;
  recent: () => string[];
  /** izzy's change for a component above a line of a page, worked out against the page's text in the editor. */
  place: (project: ProjectInfo, id: string, file: string, line: number, token: vscode.CancellationToken) => Promise<ComponentPlace>;
  /** Writes a place's change; the component goes first in Recent. */
  insert: (project: ProjectInfo, id: string, place: ComponentPlace) => Promise<boolean>;
  cursor: (project: ProjectInfo) => AddView['target'];
  properties: () => Promise<void>;
}

let panel: vscode.WebviewPanel | undefined;
let media: vscode.Uri | undefined;
let current: {
  project: ProjectInfo; host: AddHost; view: AddView; item: AddItemId; ready: boolean; queue: unknown[];
  review?: { open: (path: string) => void; decide: (apply: boolean) => void };
  preview?: vscode.CancellationTokenSource; timer?: NodeJS.Timeout;
  /** Catalog › Components: every component as izzy describes it, and the place last worked out. */
  library?: ComponentInfo[]; place?: { key: string; at: ComponentPlace }; cmp?: vscode.CancellationTokenSource;
} | undefined;

/** Every message posted to the page, for the tests. */
export const addPosted: unknown[] = [];
/** The page's last view, for the tests. */
export const addView = () => current?.view;
/** Acts as the page would (the tests): the message goes where a click's would. */
export const fromAddPage = (m: AddMessage) => onMessage(m);
/** The tab's title (the tests). */
export const addPanelTitle = () => panel?.title;
/** Closes the page (the tests). */
export const closeAdd = () => panel?.dispose();

export function initAddPage(extensionUri: vscode.Uri) { media = vscode.Uri.joinPath(extensionUri, 'media'); }

/** The last .razor page's cursor moved: Where it goes follows it until the person changes the place. */
export function cursorMoved() {
  const c = current;
  if (!c) { return; }
  const target = c.host.cursor(c.project);
  if (JSON.stringify(target) === JSON.stringify(c.view.target)) { return; }
  c.view.target = target;
  post({ type: 'target', target });
}

/** The item the page was last on: Project › Add… opens it there (New Blank Page the first time). */
let lastItem: AddItemId = 'page';
export const lastAddItem = () => lastItem;
/** Each kind's last item: Project › Add › CRUD… opens on the CRUD item last used. */
const lastOfKind: Record<string, AddItemId> = {};
export const kindOf = (i: AddItemId) => (i === 'page' ? 'page' : isTpl(i) || isLay(i) ? 'template' : i === 'razor' ? 'component' : isBlk(i) ? 'block' : isCmp(i) ? 'library' : 'crud');
/** `tpl:` alone is the first page template, once izzy has listed them. */
export const lastAddItemOf = (kind: 'page' | 'component' | 'crud' | 'block' | 'template' | 'library'): AddItemId => lastOfKind[kind] ?? ({ page: 'page', component: 'razor', crud: 'crudGrid', block: 'blk:hero', template: 'tpl:', library: 'cmp:button' } as const)[kind];
/**
 * Which items the page lists beside the one shown (Israel, Dec 5): your own (New Blank Page, New Component, CRUD) open
 * with no list, since the Project row is the list; Catalog › Pages lists the page templates and layouts, Catalog › Blocks the blocks,
 * Catalog › Components the library's components.
 */
export const scopeOf = (i: AddItemId): 'own' | 'pages' | 'blocks' | 'components' => (isTpl(i) || isLay(i) ? 'pages' : isBlk(i) ? 'blocks' : isCmp(i) ? 'components' : 'own');
/** The tab's title: "Add · SuperCRM", "Catalog · Pages", "Catalog · Blocks", "Catalog · Components". */
export const addTitle = (i: AddItemId, app: string) => ({ own: `Add · ${app}`, pages: 'Catalog · Pages', blocks: 'Catalog · Blocks', components: 'Catalog · Components' })[scopeOf(i)];

/** Opens the page on an item; `initial` fills settings in (a folder right-clicked in the Explorer). */
export async function showAdd(project: ProjectInfo, host: AddHost, item: AddItemId = 'page', initial?: Record<string, unknown>) {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.add', 'Add', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: media ? [vscode.Uri.joinPath(media, 'vendor'), vscode.Uri.joinPath(media, 'configure'), vscode.Uri.joinPath(media, 'fields'), vscode.Uri.joinPath(media, 'icons'), vscode.Uri.joinPath(media, 'add')] : [],
    });
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { current?.review?.decide(false); current?.preview?.cancel(); panel = undefined; current = undefined; });
    panel.webview.onDidReceiveMessage((m: AddMessage) => void onMessage(m));
  }
  const again = current?.project.root.fsPath === project.root.fsPath;
  if (!again) {
    current = { project, host, item, ready: false, queue: [], view: { name: project.name, items: ADD_ITEMS, settings: {}, errors: {}, account: host.account() } };
    panel.webview.html = html(panel.webview);
  }
  panel.title = addTitle(item, project.name);
  current!.item = item;
  lastItem = item;
  lastOfKind[kindOf(item)] = item;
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
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
  let crud: AddCrud | undefined;
  let templates: PageTemplate[] | undefined;
  let layouts: PageTemplate[] | undefined;
  let blocks: PageTemplate[] | undefined;
  let library: ComponentInfo[] | undefined;
  const [app] = await Promise.all([
    c.host.app(c.project).catch(() => undefined),
    c.host.components(c.project).then((x) => { library = x; }, (e) => { errors.components = why(e); }),
    c.host.templates(c.project).then((x) => { templates = x; for (const t of x) { settings[`tpl:${t.id}`] = t.settings; } }, (e) => { errors.templates = why(e); }),
    c.host.layouts(c.project).then((x) => { layouts = x; for (const t of x) { settings[`lay:${t.id}`] = t.settings; } }, (e) => { errors.layouts = why(e); }),
    c.host.blocks(c.project).then((x) => { blocks = blockOrder(x); for (const b of x) { settings[`blk:${b.id}`] = b.settings; } }, (e) => { errors.blocks = why(e); }),
    ...ADD_ITEMS.filter((i) => !isCrud(i.id)).map(async (i) => {
      try { settings[i.id] = await c.host.describe(c.project, i.id); } catch (e) { errors[i.id] = why(e); }
    }),
    c.host.crud(c.project).then((x) => { crud = x; }, (e) => { errors.crudGrid = errors.crudPages = why(e); }),
  ]);
  if (current !== c) { return; }
  if (crud) { settings.crudGrid = settings.crudPages = crud.settings; }
  c.library = library;
  c.view = { ...c.view, items: addItems(templates, blocks, layouts), settings, errors, app, crud, templates, layouts, blocks, account: c.host.account(), tables: c.host.tables(c.project),
    components: library?.map(({ id, name, tag, category, summary, tier }) => ({ id, name, tag, category, summary, tier })), recent: c.host.recent(), target: c.host.cursor(c.project) };
  post({ type: 'state', view: c.view });
  // Catalog › Pages the first time: izzy's first page template.
  if (c.item === 'tpl:' && templates?.length) {
    c.item = lastItem = lastOfKind.template = `tpl:${templates[0].id}`;
    post({ type: 'item', item: c.item });
  }
}

/** After Apply or Undo: the app's addresses for the next checks, and what izzy says each page template now fits and
 *  has (asked again: its kept answers are from before the change). */
async function appChanged(c: NonNullable<typeof current>) {
  const [app, templates] = await Promise.all([c.host.app(c.project).catch(() => undefined), c.host.templates(c.project, true).catch(() => undefined)]);
  // The models too: what izzy made a model's pages with is where the next run starts.
  const crud = await c.host.crud(c.project).catch(() => undefined);
  if (current !== c) { return; }
  if (app) { c.view.app = app; }
  if (templates) { c.view.templates = templates; }
  if (crud) { c.view.crud = crud; }
  post({ type: 'app', app: c.view.app, templates: c.view.templates, crud: c.view.crud });
}

/** "the page Invoices", "the component ContactCard": what the review and Undo call it. */
export const addLabel = (id: AddItemId, values: Record<string, unknown>, templates?: PageTemplate[], blocks?: PageTemplate[]) => (isCrud(id) ? `CRUD for ${values.Sample ? 'sample customers' : Array.isArray(values.Models) ? values.Models.join(', ') : String(values.Model ?? '')}`
  : isTpl(id) ? (templates?.find((t) => `tpl:${t.id}` === id)?.name ?? id.slice(4))
  : isBlk(id) ? (blocks?.find((b) => `blk:${b.id}` === id)?.name ?? id.slice(4))
  : `the ${id === 'page' || isLay(id) ? 'page' : 'component'} ${String(values.Name ?? '').trim()}`);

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
    case 'item': c.item = m.item; lastItem = m.item; lastOfKind[kindOf(m.item)] = m.item; if (panel) { panel.title = addTitle(m.item, c.project.name); } return;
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
            packages: cs.packages.map((p) => p.id), conflicts: cs.conflicts, warnings: cs.warnings, details: cs.warningsDetail, settings: cs.settings });
        } catch (e) {
          if (mine.token.isCancellationRequested) { return; }
          const tier = e instanceof CliError && (e.needsPro || e.needsAccount);
          post({ type: 'summary', item: m.item, key, error: tier ? undefined : e instanceof Error ? e.message : String(e), details: e instanceof CliError ? e.details : [] });
        }
      }, 300);
      return;
    }
    case 'copy': await copyText(commandLine(c.host.args(c.project, m.item, m.values), c.project.root.fsPath)); return;
    case 'review': {
      if (c.review) { return; }
      clearTimeout(c.timer);
      c.preview?.cancel();
      const label = addLabel(m.item, m.values, c.view.templates, c.view.blocks);
      post({ type: 'preparing', item: m.item });
      let refusal: string | undefined;
      const applied = await c.host.change(c.project, c.host.args(c.project, m.item, m.values), label, pageReview(c, m.item), (why) => { refusal = why; }).catch(() => false);
      c.review = undefined;
      if (refusal !== undefined) { post({ type: 'refused', item: m.item, message: refusal }); } else if (!applied) { post({ type: 'reviewEnd', item: m.item }); }
      // A new page's address, for the next one's check.
      if (applied) { await appChanged(c); }
      return;
    }
    case 'decide': c.review?.decide(m.apply); return;
    case 'openDiff': c.review?.open(m.path); return;
    case 'undo': {
      const done = await c.host.undo();
      post({ type: 'undone', done });
      await appChanged(c);
      return;
    }
    case 'update': await c.host.update(c.project, m.to); post({ type: 'updated' }); return;
    case 'build': await c.host.build(c.project); return;
    case 'openFile': await vscode.window.showTextDocument(fileOf(c, m.path), { viewColumn: vscode.ViewColumn.Beside }); return;
    case 'openFind': {
      for (const p of m.paths) {
        const doc = await vscode.workspace.openTextDocument(fileOf(c, p)).then((d) => d, () => undefined);
        const at = doc ? doc.getText().indexOf(m.find) : -1;
        if (!doc || at < 0) { continue; }
        const range = new vscode.Range(doc.positionAt(at), doc.positionAt(at + m.find.length));
        await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, selection: range });
        return;
      }
      if (m.paths[0]) { await vscode.window.showTextDocument(fileOf(c, m.paths[0]), { viewColumn: vscode.ViewColumn.Beside }); }
      return;
    }
    case 'preview': await c.host.preview(c.project, fileOf(c, m.path), m.address); return;
    case 'siteMap': await c.host.siteMap(fileOf(c, m.path)); return;
    case 'output': c.host.output(); return;
    case 'crudModel': {
      try { post({ type: 'crudModel', model: m.model, settings: await c.host.crudModel(c.project, m.model) }); } catch (e) { post({ type: 'crudModel', model: m.model, error: e instanceof Error ? e.message : String(e) }); }
      return;
    }
    case 'openModel': {
      const line = Math.max(0, m.line - 1);
      await vscode.window.showTextDocument(fileOf(c, m.path), { viewColumn: vscode.ViewColumn.Beside, selection: new vscode.Range(line, 0, line, 0) });
      return;
    }
    case 'newModel': {
      const made = await c.host.newModel(c.project, c.view.crud?.models.map((x) => x.name) ?? []);
      if (made) { await load(); post({ type: 'pickModel', model: made }); }
      return;
    }
    case 'database': await c.host.database(c.project, m.tables); return;
    case 'signIn': await c.host.signIn(); c.view.account = c.host.account(); await load(); return;
    case 'signUp': await c.host.signUp(); return;
    case 'getPro': await c.host.getPro(); return;
    case 'configure': await c.host.configure(c.project, m.tab); return;
    case 'icons': { const icons = await c.host.icons(c.project); if (current === c) { post(icons); } return; }
    case 'copyText': await copyText(m.text); return;
    case 'docs': if (/^https:\/\//.test(m.url)) { await vscode.env.openExternal(vscode.Uri.parse(m.url)); } return;
    case 'component': { const x = c.library?.find((k) => k.id === m.id); if (x) { post({ type: 'component', component: x }); } return; }
    case 'cmpPreview': {
      c.cmp?.cancel();
      const mine = c.cmp = new vscode.CancellationTokenSource();
      const key = `${m.id}|${m.file}|${m.line}`;
      // No place yet: the command alone, as far as it goes.
      if (!m.file || !m.line) { post({ type: 'cmpPreview', preview: { key, line: m.line, command: shown(c, ['add', 'component', m.id]) } satisfies ComponentPreview }); return; }
      const command = shown(c, ['add', 'component', m.id, ...componentAt(m.file, m.line)]);
      try {
        const at = await c.host.place(c.project, m.id, m.file, m.line, mine.token);
        if (mine.token.isCancellationRequested) { return; }
        c.place = { key, at };
        const text = at.cs?.inserts.map((x) => x.text).join('').trim();
        post({ type: 'cmpPreview', preview: { key, line: at.line, text, past: at.past, missing: at.missing, movedOut: at.movedOut,
          command: at.line !== m.line ? shown(c, ['add', 'component', m.id, ...componentAt(m.file, at.line)]) : command } satisfies ComponentPreview });
      } catch (e) {
        if (mine.token.isCancellationRequested) { return; }
        post({ type: 'cmpPreview', preview: { key, line: m.line, error: e instanceof Error ? e.message : String(e), command } satisfies ComponentPreview });
      }
      return;
    }
    case 'cmpInsert': {
      const key = `${m.id}|${m.file}|${m.line}`;
      // The change previewed, if it's for this place and the page hasn't changed since; else worked out again.
      let at = c.place?.key === key && c.place.at.doc?.version === c.place.at.version ? c.place.at : undefined;
      try { at ??= await c.host.place(c.project, m.id, m.file, m.line, new vscode.CancellationTokenSource().token); } catch (e) {
        post({ type: 'cmpInserted', id: m.id, error: e instanceof Error ? e.message : String(e) }); return;
      }
      const done = !at.past && !at.missing && (await c.host.insert(c.project, m.id, at));
      c.place = undefined;
      post({ type: 'cmpInserted', id: m.id, file: m.file, line: at.line, done, recent: c.host.recent(),
        error: done ? undefined : 'The page changed while izzy was working. Try again.' });
      return;
    }
    case 'properties': await c.host.properties(); return;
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
    applied: (what, created, changed) => {
      post({ type: 'applied', item, what, created, changed });
      // The new page or component opens beside the Add page, which keeps the focus for its next steps; for a block,
      // the page or layout it went into (Hero's only new file is its placeholder picture).
      const razor = (f: string) => /\.razor$/i.test(f) && !/_Imports\.razor$/i.test(f);
      const main = isBlk(item) ? changed.find(razor) ?? created.find(razor) : created.find((f) => /\.razor$/i.test(f)) ?? created[0];
      if (main) { void vscode.window.showTextDocument(fileOf(c, main), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true, preview: false }); }
    },
    stale: () => { stale = true; },
  };
}

function html(webview: vscode.Webview): string {
  // The templates' pictures come from izzyblazor.com, like the catalog's.
  const nonce = Math.random().toString(36).slice(2);
  const asset = (f: string, dir = 'add') => (media ? webview.asWebviewUri(vscode.Uri.joinPath(media, dir, f)).toString() : f);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce, { img: 'https:' })}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('configure.css', 'configure')}">
<link rel="stylesheet" href="${asset('icons.css', 'icons')}">
<link rel="stylesheet" href="${asset('add.css')}">
<link rel="stylesheet" href="${asset('fields.css', 'fields')}">
</head><body>
<div id="app" aria-busy="true"><div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy for the settings…</span></div></div>
<script nonce="${nonce}" src="${asset('icons.js', 'icons')}"></script>
<script nonce="${nonce}" src="${asset('fields.js', 'fields')}"></script>
<script nonce="${nonce}" src="${asset('add.js')}"></script>
</body></html>`;
}
