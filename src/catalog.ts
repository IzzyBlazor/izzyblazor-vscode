// izzy's catalog: starters, app kits, pages and blocks by category, for Search Catalog, the item pages and the
// Components view (the Catalog view itself is gone: Project › Catalog opens each kind's page). Every item is listed
// whatever the person's tier; gated items are marked, never hidden.
import * as vscode from 'vscode';
import { Izzy, Kind, ListItem } from './cli';

const KIND_GROUPS: { label: string; kinds: Kind[]; icon: string }[] = [
  { label: 'Starters', kinds: ['starter'], icon: 'rocket' },
  { label: 'App kits', kinds: ['kit'], icon: 'package' },
  { label: 'Pages', kinds: ['page'], icon: 'file' },
  { label: 'Blocks', kinds: ['block', 'section'], icon: 'layout' },
  { label: 'Components', kinds: ['component'], icon: 'code' },
];
// No Recipes group: izzy's one recipe, Email (SMTP), is `izzy email add smtp` now, set up in Project › Configure.
// Search Catalog still finds it, and its page's Set Up… opens Configure (hand-off 43).

/** izzy's blank page (`page`) and component (`razor`): in Project › Add, so not in the Catalog view. */
const GENERIC = new Set(['page', 'razor']);

/** "Page", "Pages" and "pages" name the same thing. */
function sameName(a: string, b: string): boolean {
  const n = (x: string) => x.trim().toLowerCase().replace(/s$/, '');
  return n(a) === n(b);
}

/** Whether this machine has Pro (or its preview): set from the account, so Pro items stop saying "Pro". */
let havePro = false;
export function setHavePro(on: boolean) { havePro = on; }

/**
 * Tier labels: "Pro" on Pro items only while you don't have Pro (the one rule everywhere: a label says what you'd
 * need, so with Pro it's noise), "No account" on open starters, none on free-account items.
 */
export function tierLabel(item: Pick<ListItem, 'tier' | 'kind'>): string | undefined {
  if (item.tier === 'pro') { return havePro ? undefined : 'Pro'; }
  if (item.tier === 'free' && item.kind === 'starter') { return 'No account'; }
  return undefined;
}

type Node =
  | { type: 'newApps'; groups: { label: string; kinds: Kind[]; icon: string }[] }
  | { type: 'group'; label: string; kinds: Kind[]; icon: string }
  | { type: 'category'; label: string; kinds: Kind[] }
  | { type: 'item'; item: ListItem };

export class CatalogProvider implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private items: ListItem[] | undefined;
  private loading: Promise<ListItem[]> | undefined;

  constructor(private readonly izzy: Izzy) {}

  /**
   * With an app open, what goes into it comes first (Pages, Blocks, Recipes) and Starters and App kits wait in
   * one closed "New apps" section at the bottom. With no app, starting one is the first thing, so they lead.
   */
  private hasProject = false;
  setHasProject(on: boolean) {
    if (on === this.hasProject) { return; }
    this.hasProject = on;
    this.changed.fire(undefined);
  }

  /** Draws the rows again (the plan changed: Pro labels come and go). */
  redraw() { this.changed.fire(undefined); }

  refresh() {
    this.items = undefined;
    this.loading = undefined;
    this.changed.fire(undefined);
  }

  /** The whole catalog. `izzy list` reads local files only, so this is fast and works offline. */
  all(): Promise<ListItem[]> {
    if (this.items) { return Promise.resolve(this.items); }
    this.loading ??= this.izzy.list().then((items) => (this.items = items));
    return this.loading;
  }

  async getChildren(node?: Node): Promise<Node[]> {
    // The blank page and component are Project › Add's New Page and New Component, not catalog items to browse.
    const items = (await this.all().catch(() => [] as ListItem[])).filter((i) => !GENERIC.has(i.id));
    if (!node) {
      const groups = KIND_GROUPS.filter((g) => !g.kinds.includes('component') && items.some((i) => g.kinds.includes(i.kind)));
      const isNew = (g: (typeof groups)[number]) => g.kinds.includes('starter') || g.kinds.includes('kit');
      const forApp = groups.filter((g) => !isNew(g)).map((g): Node => ({ type: 'group', ...g }));
      const newApps = groups.filter(isNew);
      if (!this.hasProject) { return [...newApps.map((g): Node => ({ type: 'group', ...g })), ...forApp]; }
      return [...forApp, ...(newApps.length ? [{ type: 'newApps', groups: newApps } as Node] : [])];
    }
    if (node.type === 'newApps') { return node.groups.map((g): Node => ({ type: 'group', ...g })); }
    if (node.type === 'group') {
      const inGroup = items.filter((i) => node.kinds.includes(i.kind));
      // A category named like its section ("Pages" under Pages), or none, adds no level: those items sit
      // directly in the section. A section with a single category lists its items directly too.
      const own = (i: ListItem) => !i.category || sameName(i.category, node.label);
      const categories = [...new Set(inGroup.filter((i) => !own(i)).map((i) => i.category!))];
      if (categories.length <= 1) { return inGroup.map((item) => ({ type: 'item', item })); }
      // A category with one item adds a level for nothing (Contact › Contact): show the item in its place.
      const count = (c: string) => inGroup.filter((i) => i.category === c).length;
      const entries: { sort: string; node: Node }[] = [
        ...categories.map((label) => (count(label) === 1
          ? { sort: label, node: { type: 'item', item: inGroup.find((i) => i.category === label)! } as Node }
          : { sort: label, node: { type: 'category', label, kinds: node.kinds } as Node })),
        ...inGroup.filter(own).map((item) => ({ sort: item.name, node: { type: 'item', item } as Node })),
      ];
      return entries.sort((a, b) => a.sort.localeCompare(b.sort)).map((e) => e.node);
    }
    if (node.type === 'category') {
      return items
        .filter((i) => node.kinds.includes(i.kind) && i.category === node.label)
        .map((item) => ({ type: 'item', item }));
    }
    return [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.type === 'newApps') {
      const t = new vscode.TreeItem('New apps', vscode.TreeItemCollapsibleState.Collapsed);
      t.id = 'catalog:newApps';
      t.iconPath = new vscode.ThemeIcon('rocket', new vscode.ThemeColor('icon.foreground'));
      t.tooltip = 'Starters and app kits, for making a new app.';
      return t;
    }
    if (node.type === 'group') {
      const t = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Collapsed); // closed to start: the catalog is long
      // Same id whether a section sits at the top or under New apps, so VS Code keeps it open or closed.
      t.id = `catalog:${node.label}`;
      // Plain theme icon color: VS Code colors symbol-* icons by kind (classes orange), which stood out.
      t.iconPath = new vscode.ThemeIcon(node.icon, new vscode.ThemeColor('icon.foreground'));
      return t;
    }
    if (node.type === 'category') {
      return new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Collapsed);
    }
    return itemTreeItem(node.item);
  }
}

/** A catalog item's row: its name, tier, summary as the tooltip, and opening its page on click. */
function itemTreeItem(item: ListItem, id = item.id): vscode.TreeItem {
  const t = new vscode.TreeItem(item.name, vscode.TreeItemCollapsibleState.None);
  t.id = id;
  t.description = tierLabel(item);
  // No icon per item: the group already says what kind it is, and a column of identical icons is noise.
  t.tooltip = new vscode.MarkdownString(`**${item.name}**${t.description ? ` · ${t.description}` : ''}\n\n${item.summary}`);
  // contextValue drives the inline buttons in package.json (item:block:pro, item:starter:free, ...).
  t.contextValue = `item:${item.kind}:${item.tier}`;
  t.command = { command: 'izzy.openItem', title: 'Open Item', arguments: [item] };
  return t;
}

// ---------------------------------------------------------------- Components

/** Components inserted lately, newest first, kept across sessions. */
export class RecentComponents {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  constructor(private readonly memento: vscode.Memento) {}
  ids(): string[] { return this.memento.get<string[]>('izzy.recentComponents', []); }
  add(id: string) {
    void this.memento.update('izzy.recentComponents', [id, ...this.ids().filter((x) => x !== id)].slice(0, 8));
    this.changed.fire();
  }
  clear() { void this.memento.update('izzy.recentComponents', []); this.changed.fire(); }
}

type ComponentNode =
  | { type: 'heading'; label: string; recent: boolean }
  | { type: 'item'; item: ListItem; recent: boolean };

/**
 * The Components view: what people reach for constantly, so it's shallow. Recent first, then the
 * categories open (they read as headings), with the components in each. Like Android Studio's palette
 * and Visual Studio's Toolbox: one level of grouping, and the view's filter to search.
 */
export class ComponentsProvider implements vscode.TreeDataProvider<ComponentNode> {
  private readonly changed = new vscode.EventEmitter<ComponentNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly catalog: CatalogProvider, private readonly recent: RecentComponents) {
    recent.onDidChange(() => this.changed.fire(undefined));
  }

  refresh() { this.changed.fire(undefined); }

  async getChildren(node?: ComponentNode): Promise<ComponentNode[]> {
    const items = (await this.catalog.all().catch(() => [] as ListItem[])).filter((i) => i.kind === 'component');
    if (!node) {
      const out: ComponentNode[] = [];
      if (this.recentItems(items).length) { out.push({ type: 'heading', label: 'Recent', recent: true }); }
      const categories = [...new Set(items.map((i) => i.category || 'Other'))].sort((a, b) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)));
      if (categories.length <= 1) { return [...out, ...items.sort(byName).map((item) => ({ type: 'item' as const, item, recent: false }))]; }
      return [...out, ...categories.map((label) => ({ type: 'heading' as const, label, recent: false }))];
    }
    if (node.type === 'heading') {
      if (node.recent) { return this.recentItems(items).map((item) => ({ type: 'item', item, recent: true })); }
      return items.filter((i) => (i.category || 'Other') === node.label).sort(byName).map((item) => ({ type: 'item', item, recent: false }));
    }
    return [];
  }

  private recentItems(items: ListItem[]): ListItem[] {
    return this.recent.ids().map((id) => items.find((i) => i.id === id)).filter((i): i is ListItem => !!i);
  }

  getTreeItem(node: ComponentNode): vscode.TreeItem {
    if (node.type === 'heading') {
      // Recent open; categories closed to start, so the view isn't a wall of every component. VS Code keeps
      // whatever the person opens or closes after that.
      const t = new vscode.TreeItem(node.label, node.recent ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
      t.id = `heading2:${node.label}:${node.recent}`;
      if (node.recent) { t.iconPath = new vscode.ThemeIcon('history', new vscode.ThemeColor('icon.foreground')); t.contextValue = 'recent'; }
      return t;
    }
    // The same component can show under Recent and its category: tree ids must differ.
    return itemTreeItem(node.item, node.recent ? `recent:${node.item.id}` : node.item.id);
  }
}

const byName = (a: ListItem, b: ListItem) => a.name.localeCompare(b.name);

/** Search the catalog from the Command Palette: one Quick Pick over every item, with per-item buttons. */
/** Search Catalog; `kinds` limits it to some kinds (Project › Add › Block… lists blocks). */
export async function searchCatalog(catalog: CatalogProvider, kinds?: string[]): Promise<ListItem | undefined> {
  const qp = vscode.window.createQuickPick<vscode.QuickPickItem & { item?: ListItem }>();
  qp.title = 'IzzyBlazor catalog';
  qp.placeholder = 'Search starters, app kits, blocks and components';
  qp.matchOnDescription = true;
  qp.matchOnDetail = true;
  qp.busy = true;
  qp.show();
  const items = await catalog.all();
  const picks: (vscode.QuickPickItem & { item?: ListItem })[] = [];
  if (kinds) { qp.title = 'Add a block'; qp.placeholder = 'Search the blocks'; }
  for (const group of KIND_GROUPS) {
    const inGroup = items.filter((i) => group.kinds.includes(i.kind) && (!kinds || kinds.includes(i.kind)));
    if (!inGroup.length) { continue; }
    picks.push({ label: group.label, kind: vscode.QuickPickItemKind.Separator });
    for (const item of inGroup) {
      picks.push({
        label: item.name,
        description: [item.category, tierLabel(item)].filter(Boolean).join(' · '),
        // Other words people search for it by (CRUD, admin pages) match too.
        detail: item.keywords?.length ? `${item.summary}  (${item.keywords.join(', ')})` : item.summary,
        item,
      });
    }
  }
  qp.items = picks;
  qp.busy = false;
  return new Promise((resolve) => {
    qp.onDidAccept(() => { resolve(qp.selectedItems[0]?.item); qp.hide(); });
    qp.onDidHide(() => { resolve(undefined); qp.dispose(); });
  });
}
