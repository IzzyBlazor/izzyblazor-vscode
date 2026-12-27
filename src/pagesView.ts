// The Site Map view (izzy.pages): the app's routed pages named by their titles, arranged by address, with a lock on the ones that
// need sign-in. A row opens its file (izzy.openPage); its button previews it (izzy.previewPage), and its right-click menu
// has everything else, the button's too (Israel, Dec 26). The row of the
// page you're on is selected as you switch files or click through the Preview, as the Explorer does for files.
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { findRoutes, matchRoute, Route } from './audit';
import { accessText, folderTitle, PageAccess, pageAccess, pageFile, PageNode, pageTitle, pageTree, plainAddress, shortAddress } from './pages';
import { findProjects, ProjectInfo } from './project';

/** What's known about an app's pages: who may see each one, and its title, by file and line. */
interface Pages { project: ProjectInfo; routes: Route[]; locked: Set<string>; access: Map<string, PageAccess>; titles: Map<string, string>; key: string; rows: PageRow[]; byRoute: Map<string, PageRow>; app: PageRow }

/** A row: an app (with several in the workspace), a folder (an address with no page of its own) or a page. */
export type PageRow =
  | { type: 'app'; pages: Pages; kids: PageRow[]; parent?: undefined }
  | { type: 'dir'; pages: Pages; node: PageNode<Route>; at?: string; kids: PageRow[]; parent?: PageRow }
  | { type: 'page'; pages: Pages; route: Route; at?: string; kids: PageRow[]; parent?: PageRow };

const routeKey = (r: Route) => `${r.uri.fsPath}:${r.line}`;
const readText = (file: string) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

export class PagesProvider implements vscode.TreeDataProvider<PageRow>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<PageRow | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private projects: Promise<ProjectInfo[]> | undefined;
  /** Each app's pages, read once, and again when a .razor file is added, removed or saved with other routes. */
  private readonly cache = new Map<string, Promise<Pages>>();
  private view: vscode.TreeView<PageRow> | undefined;
  private readonly subs: vscode.Disposable[] = [];

  /** `previewPath`: the address the Preview shows while it's open, which picks among a file's routes. */
  constructor(private readonly previewPath: () => string | undefined = () => undefined) {
    const razor = vscode.workspace.createFileSystemWatcher('**/*.razor', false, true, false);
    const recheck = () => { void this.recheck(); };
    this.subs.push(razor, razor.onDidCreate(recheck), razor.onDidDelete(recheck),
      vscode.workspace.onDidSaveTextDocument((d) => { if (d.fileName.endsWith('.razor')) { recheck(); } }));
  }

  dispose() { this.subs.forEach((d) => d.dispose()); }

  /** The view, for its count and for selecting the page you're on. */
  attach(view: vscode.TreeView<PageRow>) {
    this.view = view;
    this.subs.push(
      vscode.window.onDidChangeActiveTextEditor((e) => { if (e) { void this.revealFile(e.document.uri); } }),
      view.onDidChangeVisibility((v) => { if (v.visible) { void this.revealCurrent(); } }),
    );
  }

  refresh() {
    this.projects = undefined;
    this.cache.clear();
    this.emitter.fire(undefined);
  }

  private apps(): Promise<ProjectInfo[]> {
    this.projects ??= findProjects().then((all) => all.filter((p) => p.izzyVersion));
    return this.projects;
  }

  private async read(project: ProjectInfo): Promise<Pages> {
    const routes = await findRoutes(project);
    const imports = new Map<string, PageAccess | null>();
    const locked = new Set<string>(), titles = new Map<string, string>(), access = new Map<string, PageAccess>();
    for (const r of routes) {
      const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath === r.uri.fsPath);
      const text = open ? open.getText() : readText(r.uri.fsPath);
      const a = pageAccess(r.uri.fsPath, text, project.root.fsPath, imports);
      access.set(routeKey(r), a);
      if (a.kind !== 'everyone') { locked.add(routeKey(r)); }
      titles.set(routeKey(r), pageTitle(r.uri.fsPath, text));
    }
    const key = routes.map((r) => `${r.template}@${routeKey(r)}!${accessText(access.get(routeKey(r))!)}=${titles.get(routeKey(r))}`).join('|');
    const pages = { project, routes, locked, access, titles, key, rows: [], byRoute: new Map() } as unknown as Pages;
    // A folder for an address with no page of its own, else a row per page there; the first one holds the pages under it.
    const build = (nodes: PageNode<Route>[], parent: PageRow | undefined, at?: string): PageRow[] => nodes.flatMap((node): PageRow[] => {
      if (!node.routes.length) {
        const dir: PageRow = { type: 'dir', pages, node, at, kids: [], parent };
        dir.kids = build(node.children, dir, node.address);
        return [dir];
      }
      return node.routes.map((route, i) => {
        const row: PageRow = { type: 'page', pages, route, at, kids: [], parent };
        if (i === 0) { row.kids = build(node.children, row, node.address); }
        pages.byRoute.set(routeKey(route), row);
        return row;
      });
    });
    pages.rows = build(pageTree(routes), undefined);
    pages.app = { type: 'app', pages, kids: pages.rows };
    return pages;
  }

  private pagesOf(project: ProjectInfo): Promise<Pages> {
    let p = this.cache.get(project.root.fsPath);
    if (!p) { p = this.read(project); this.cache.set(project.root.fsPath, p); }
    return p;
  }

  /** Read the pages again; redraw only when a route, a title or a lock changed. */
  private async recheck() {
    let moved = false;
    for (const [root, before] of [...this.cache]) {
      const project = (await this.apps()).find((a) => a.root.fsPath === root);
      if (!project) { this.cache.delete(root); continue; }
      const now = await this.read(project);
      if (now.key !== (await before).key) { this.cache.set(root, Promise.resolve(now)); moved = true; }
    }
    if (moved) { this.emitter.fire(undefined); }
  }

  async getChildren(row?: PageRow): Promise<PageRow[]> {
    if (row) { return row.kids; }
    const apps = await this.apps();
    const all = await Promise.all(apps.map((a) => this.pagesOf(a)));
    const count = all.reduce((n, p) => n + p.routes.length, 0);
    if (this.view) { this.view.description = count ? `${count} ${count === 1 ? 'page' : 'pages'}` : undefined; }
    // One app: its pages at the top. Several: a row per app, which is then its top rows' parent (for reveal).
    for (const p of all) { for (const r of p.rows) { r.parent = all.length > 1 ? p.app : undefined; } }
    if (all.length === 1) { return all[0].rows; }
    return all.map((p) => p.app);
  }

  getParent(row: PageRow): PageRow | undefined { return row.parent; }

  /** The row of the page in `uri` (the one the Preview shows, when the file has several routes). */
  async rowForFile(uri: vscode.Uri): Promise<PageRow | undefined> {
    if (!uri.fsPath.endsWith('.razor')) { return undefined; }
    for (const app of await this.apps()) {
      const pages = await this.pagesOf(app);
      const mine = pages.routes.filter((r) => r.uri.fsPath === uri.fsPath);
      if (!mine.length) { continue; }
      const at = this.previewPath();
      const route = (at && matchRoute(at, mine)) || mine[0];
      return pages.byRoute.get(routeKey(route));
    }
    return undefined;
  }

  /** The row of the page at an address (the Preview's). */
  async rowForAddress(address: string): Promise<PageRow | undefined> {
    for (const app of await this.apps()) {
      const pages = await this.pagesOf(app);
      const route = matchRoute(address, pages.routes);
      if (route) { return pages.byRoute.get(routeKey(route)); }
    }
    return undefined;
  }

  private async select(row: PageRow | undefined) {
    if (!row || !this.view?.visible) { return; }
    // The rows' objects come from the cache, so a stale one (read again since) can't be revealed: look it up again.
    try { await this.view.reveal(row, { select: true, focus: false }); } catch { /* the tree was redrawn meanwhile */ }
  }

  /** Select the page in this file (the editor switched to it). */
  async revealFile(uri: vscode.Uri) { await this.select(await this.rowForFile(uri)); }

  /** Select the page at this address (the Preview went there). */
  async revealAddress(address: string) { await this.select(await this.rowForAddress(address)); }

  /** Select the page you're on: the editor's, else the Preview's. */
  async revealCurrent() {
    const editor = vscode.window.activeTextEditor;
    const row = (editor && await this.rowForFile(editor.document.uri)) || (this.previewPath() && await this.rowForAddress(this.previewPath()!));
    await this.select(row || undefined);
  }

  /** Every row under these, parents before their children. */
  private async allRows(): Promise<PageRow[]> {
    const out: PageRow[] = [];
    const walk = (rows: PageRow[]) => { for (const r of rows) { out.push(r); walk(r.kids); } };
    walk(await this.getChildren());
    return out;
  }

  /**
   * Expand All, beside VS Code's Collapse All (which has no Expand All of its own): opens every row that has
   * pages under it, then goes back to the page you're on, else the top.
   */
  async expandAll() {
    if (!this.view) { return; }
    const rows = await this.allRows();
    for (const row of rows.filter((r) => r.kids.length)) {
      try { await this.view.reveal(row, { expand: true, select: false, focus: false }); } catch { /* redrawn meanwhile */ }
    }
    const editor = vscode.window.activeTextEditor;
    const current = editor && await this.rowForFile(editor.document.uri);
    try { await this.view.reveal(current || rows[0], { select: !!current, focus: false }); } catch { /* redrawn meanwhile */ }
  }

  /**
   * Find a Page…: every page by title, address and file, closed groups included (VS Code's find in a tree
   * only sees the rows it has drawn). The one picked opens, which selects it here; its button previews it.
   */
  /** Find a Page…'s entries: every page, closed groups included. */
  async pagePicks(): Promise<(vscode.QuickPickItem & { row: Extract<PageRow, { type: 'page' }> })[]> {
    const rows = (await this.allRows()).filter((r): r is Extract<PageRow, { type: 'page' }> => r.type === 'page');
    const many = (await this.apps()).length > 1;
    const preview: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('open-preview'), tooltip: 'Show in the Preview' };
    return rows.map((row) => {
      const locked = row.pages.locked.has(routeKey(row.route));
      return {
        row,
        label: `$(${locked ? 'lock' : 'file'}) ${row.pages.titles.get(routeKey(row.route)) ?? row.route.template}`,
        description: plainAddress(row.route.template || '/'),
        detail: `${many ? `${row.pages.project.name} · ` : ''}${pageFile(row.route.uri.fsPath, row.pages.project.root.fsPath)}`,
        buttons: [preview],
      };
    });
  }

  async findPage() {
    const qp = vscode.window.createQuickPick<Awaited<ReturnType<PagesProvider['pagePicks']>>[number]>();
    qp.title = 'Find a Page';
    qp.placeholder = 'Type a page’s title, address or file';
    qp.matchOnDescription = true;
    qp.matchOnDetail = true;
    qp.items = await this.pagePicks();
    qp.onDidTriggerItemButton((e) => { qp.hide(); void vscode.commands.executeCommand('izzy.previewPage', { route: e.item.row.route }); });
    qp.onDidAccept(() => {
      const picked = qp.selectedItems[0];
      qp.hide();
      if (picked) { void vscode.commands.executeCommand('izzy.openPage', { route: picked.row.route }); }
    });
    qp.onDidHide(() => qp.dispose());
    qp.show();
  }

  getTreeItem(row: PageRow): vscode.TreeItem {
    const root = row.pages.project.root.fsPath;
    if (row.type === 'app') {
      const t = new vscode.TreeItem(row.pages.project.name, vscode.TreeItemCollapsibleState.Expanded);
      t.id = `${root}#Pages`;
      t.description = `${row.pages.routes.length} ${row.pages.routes.length === 1 ? 'page' : 'pages'}`;
      t.iconPath = new vscode.ThemeIcon('folder');
      return t;
    }
    if (row.type === 'dir') {
      const t = new vscode.TreeItem(folderTitle(row.node.address), vscode.TreeItemCollapsibleState.Collapsed);
      t.id = `${root}#Pages#${row.node.address.toLowerCase()}`;
      t.description = `${plainAddress(shortAddress(row.node.address, row.at))} · ${row.node.count}`;
      t.tooltip = `Pages under ${row.node.address}. There’s no page at ${row.node.address} itself.`;
      t.iconPath = new vscode.ThemeIcon('folder', new vscode.ThemeColor('icon.foreground'));
      return t;
    }
    const { route } = row;
    // Named by its title, its address part beside it. Pages under it start closed, so the top reads as the app's sections.
    const title = row.pages.titles.get(routeKey(route)) ?? route.template;
    const t = new vscode.TreeItem(title, row.kids.length ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    t.id = `${root}#Pages#${route.template.toLowerCase()}#${routeKey(route)}`;
    const file = pageFile(route.uri.fsPath, root);
    t.description = plainAddress(shortAddress(route.template || '/', row.at));
    const locked = row.pages.locked.has(routeKey(route));
    const md = new vscode.MarkdownString();
    md.appendMarkdown('**');
    md.appendText(title);
    md.appendMarkdown('**\n\n');
    md.appendText(`${route.template || '/'}\n\n${vscode.workspace.asRelativePath(route.uri)}, line ${route.line + 1}`);
    const access = row.pages.access.get(routeKey(route)) ?? { kind: 'everyone' };
    md.appendText(`\n\nWho may open it: ${accessText(access)}${'from' in access && access.from ? ` (set for every page in ${vscode.workspace.asRelativePath(access.from).replace(/\/?_Imports\.razor$/, '/')})` : ''}.`);
    md.appendMarkdown('\n\nClick to open the file. Right-click to preview the page, check its accessibility, choose who may open it, and more.');
    t.tooltip = md;
    t.iconPath = new vscode.ThemeIcon(locked ? 'lock' : 'file', new vscode.ThemeColor('icon.foreground'));
    // One whose address ends in a part that can be left out or takes the rest has no New Page Under This One…: nothing can follow it.
    t.contextValue = /\{(\*[^{}]*|[^{}]*\?)\}\/*$/.test(route.template) ? 'page:last' : 'page';
    // Opened in the code's group, not over the Preview (izzy.openPage).
    t.command = { command: 'izzy.openPage', title: 'Open', arguments: [{ route }] };
    t.accessibilityInformation = { label: `${title}, ${route.template || '/'}, ${file}${locked ? ', needs sign-in' : ''}` };
    return t;
  }
}
