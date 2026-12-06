// Three sidebar sections beside the catalog: Get started (a checklist until it's done), Your app (the
// open IzzyBlazor app and what to do with it) and Help and Feedback.
import { release } from 'node:os';
import * as vscode from 'vscode';
import { contrastChecks, failingChecks, failText } from './contrast';
import { CONFIG_IDS, ConfigId, ConfigState, settingsAreas, settingsNote } from './configure';
import { PRO, tierLabel } from './catalog';
import { isOlder } from './cli';
import { findProjects, ProjectInfo } from './project';

// ---------------------------------------------------------------- shared state

/** What the checklist needs to know. The extension updates it and calls `changed`. */
export const status = {
  cli: 'unknown' as 'unknown' | 'missing' | 'outdated' | 'ok',
  cliVersion: undefined as string | undefined,
  hasProject: false,
  signedIn: false,
  /** On Pro (or its preview). The one rule for labels: Pro items say "Pro" only until then (`tierLabel` too). */
  pro: false,
  /** The app running with hot reload (its folder), and its address. */
  running: undefined as string | undefined,
  runningUrl: undefined as string | undefined,
  /** The last change Undo Last Change would take back ("Note pages"), if any. */
  undo: undefined as string | undefined,
  /** Uses of renamed or removed IzzyBlazor names izzy upgrade --json found (undefined until it has looked). */
  renames: undefined as number | undefined,
};

/** The Preview started or stopped an app: the Project view's title bar shows Stop, and its description says so. */
export function setRunning(root: string | undefined, url: string | undefined) {
  if (status.running === root && status.runningUrl === url) { return; }
  status.running = root;
  status.runningUrl = url;
  void vscode.commands.executeCommand('setContext', 'izzy.previewRunning', !!root);
  changed();
}

const onChange = new vscode.EventEmitter<void>();
export const sidebarChanged = onChange.event;
export function changed() { onChange.fire(); }

let memento: vscode.Memento | undefined;
let globalMemento: vscode.Memento | undefined;
export function initSidebarState(context: vscode.ExtensionContext) {
  memento = context.workspaceState;
  globalMemento = context.globalState;
}

/** Records a step done in this folder (added something, wrote agent files). */
export async function markDone(step: 'added' | 'agent') {
  if (memento?.get<boolean>(`izzy.done.${step}`)) { return; }
  await memento?.update(`izzy.done.${step}`, true);
  changed();
}

// ---------------------------------------------------------------- Get started

interface Step { id: string; label: string; detail: string; done: boolean; command: vscode.Command }

export class GetStartedProvider implements vscode.TreeDataProvider<Step> {
  readonly onDidChangeTreeData = sidebarChanged as vscode.Event<Step | undefined | void>;

  steps(): Step[] {
    const done = (k: string) => !!memento?.get<boolean>(`izzy.done.${k}`);
    return [
      { id: 'cli', label: 'Install izzy', detail: status.cli === 'outdated' ? 'Update to a newer izzy' : 'izzy is the command-line tool this extension runs.',
        done: status.cli === 'ok', command: { command: 'izzy.installCli', title: 'Install izzy' } },
      { id: 'app', label: 'Create an app or set one up', detail: 'Start from a starter, or add IzzyBlazor to your app',
        done: status.hasProject, command: { command: 'izzy.newApp', title: 'New App' } },
      { id: 'signin', label: 'Sign in (free)', detail: 'Signing in adds six shell starters, 12 blocks and the Izzy CRM kit.',
        done: status.signedIn, command: { command: 'izzy.signIn', title: 'Sign In' } },
      { id: 'added', label: 'Add a block or component', detail: 'Pick one from the catalog, or right-click in a .razor page',
        done: done('added'), command: { command: 'izzy.search', title: 'Search Catalog' } },
      { id: 'agent', label: 'Let your coding agent use izzy', detail: 'Write the IzzyBlazor skill and MCP settings for your coding agent.',
        done: done('agent'), command: { command: 'izzy.agent', title: 'Write Agent Files' } },
    ];
  }

  /**
   * Every step done, the person dismissed the list, or setup is done (izzy works and an app is open): the
   * rest of the steps are things people find in the Project view anyway. IzzyBlazor: Get Started brings it back.
   */
  finished(): boolean {
    if (globalMemento?.get<boolean>('izzy.getStartedShown')) { return false; }
    return !!globalMemento?.get<boolean>('izzy.getStartedDismissed') || this.steps().every((s) => s.done)
      || (status.cli === 'ok' && status.hasProject);
  }

  getChildren(): Step[] {
    return this.steps();
  }

  getTreeItem(step: Step): vscode.TreeItem {
    const t = new vscode.TreeItem(step.label, vscode.TreeItemCollapsibleState.None);
    t.id = `step.${step.id}`;
    t.iconPath = step.done
      ? new vscode.ThemeIcon('pass-filled', new vscode.ThemeColor('testing.iconPassed'))
      : new vscode.ThemeIcon('circle-large-outline');
    t.description = step.done ? 'Done' : undefined;
    t.tooltip = step.detail;
    t.command = step.done ? undefined : step.command;
    t.accessibilityInformation = { label: `${step.label}, ${step.done ? 'done' : 'not done'}` };
    return t;
  }
}

/** Shows the checklist's progress in its title ("2 of 5") and hides the section once it's finished. */
export function bindGetStarted(view: vscode.TreeView<Step>, provider: GetStartedProvider) {
  const update = () => {
    const steps = provider.steps();
    const n = steps.filter((s) => s.done).length;
    view.description = `${n} of ${steps.length}`;
    void vscode.commands.executeCommand('setContext', 'izzy.getStartedFinished', provider.finished());
  };
  update();
  return sidebarChanged(update);
}

export async function dismissGetStarted() {
  await globalMemento?.update('izzy.getStartedDismissed', true);
  await globalMemento?.update('izzy.getStartedShown', false);
  changed();
}

export async function showGetStartedAgain() {
  await globalMemento?.update('izzy.getStartedDismissed', false);
  await globalMemento?.update('izzy.getStartedShown', true);
  changed();
}

// ---------------------------------------------------------------- Project (was Your App)

/**
 * A row's state as a small badge on its right ("3", "↑"), as the Explorer marks a file with problems (the side bar
 * doc, Dec 5: rows carry names, not messages; the details are in the tooltip). VS Code draws a badge only for a
 * file decoration, so each row with one gets an address of its own (`izzy-row:`) and this provider answers for it.
 */
export class RowBadges implements vscode.FileDecorationProvider {
  static readonly scheme = 'izzy-row';
  private readonly emitter = new vscode.EventEmitter<vscode.Uri[]>();
  readonly onDidChangeFileDecorations = this.emitter.event;
  private readonly badges = new Map<string, vscode.FileDecoration>();
  static uri(project: ProjectInfo, row: string) { return vscode.Uri.from({ scheme: RowBadges.scheme, path: `/${row}`, query: project.csproj.fsPath }); }
  set(uri: vscode.Uri, badge: RowBadge | undefined) {
    const key = uri.toString();
    const old = this.badges.get(key);
    if (!badge ? !old : old && old.badge === badge.text && old.tooltip === badge.tip && !!old.color === !!badge.warn) { return; }
    if (badge) {
      this.badges.set(key, new vscode.FileDecoration(badge.text, badge.tip, badge.warn ? new vscode.ThemeColor('list.warningForeground') : undefined));
    } else { this.badges.delete(key); }
    this.emitter.fire([uri]);
  }
  get(uri: vscode.Uri | undefined) { return uri && this.badges.get(uri.toString()); }
  provideFileDecoration(uri: vscode.Uri) { return uri.scheme === RowBadges.scheme ? this.badges.get(uri.toString()) : undefined; }
}
export const rowBadges = new RowBadges();
/** A badge: at most two characters ("3", "9+", "↑"), what it means on hover, and the warning color for a count of things to look at. */
interface RowBadge { text: string; tip: string; warn?: boolean }
const count = (n: number) => (n > 9 ? '9+' : String(n));

type AppNode =
  | { type: 'app'; project: ProjectInfo; single: boolean }
  | { type: 'group'; label: string; icon: string; project: ProjectInfo; tooltip?: string; badge?: RowBadge }
  | { type: 'action'; label: string; icon: string; command: vscode.Command; description?: string; tooltip?: string | vscode.MarkdownString; context?: string; project?: ProjectInfo; badge?: RowBadge };


export class AppProvider implements vscode.TreeDataProvider<AppNode> {
  private readonly emitter = new vscode.EventEmitter<AppNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private projects: Promise<ProjectInfo[]> | undefined;
  constructor(
    /** izzy's state of each area (the area rows). */
    private readonly config?: (project: ProjectInfo, id: ConfigId) => Promise<ConfigState>) {
    sidebarChanged(() => this.refresh());
    contrastChecks.onDidChange(() => this.appearanceChanged());
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.csproj');
    watcher.onDidChange(() => this.refresh());
    watcher.onDidCreate(() => this.refresh());
    watcher.onDidDelete(() => this.refresh());
  }

  refresh() {
    this.projects = undefined;
    this.emitter.fire(undefined);
  }

  /**
   * izzy's state of each area (App, Database, Sign-in, Email), as last read. The rows draw from it at once and ask
   * again in the background (izzy's answers are kept, so it's cheap), drawing again only when something changed:
   * the top level never waits for izzy.
   */
  private readonly configStates = new Map<string, (ConfigState | undefined)[]>();
  private readonly configAsking = new Set<string>();
  private statesOf(project: ProjectInfo): (ConfigState | undefined)[] | undefined {
    const key = project.csproj.fsPath;
    if (this.config && !this.configAsking.has(key)) {
      this.configAsking.add(key);
      void Promise.all(CONFIG_IDS.map((id) => this.config!(project, id).catch(() => undefined)))
        .then((all) => {
          const old = this.configStates.get(key);
          this.configStates.set(key, all);
          if (JSON.stringify(old) === JSON.stringify(all)) { return; }
          // Only the Settings row draws from it: redraw that row alone. Redrawing the whole tree here raced VS Code
          // opening Add, which then lost its rows ("No tree item with id …#Add#6").
          const row = this.settingsNodes.get(key);
          if (row) { Object.assign(row, this.settingsFields(project, all)); this.emitter.fire(row); } else { this.emitter.fire(undefined); }
        })
        .finally(() => this.configAsking.delete(key));
    }
    return this.configStates.get(key);
  }

  private apps(): Promise<ProjectInfo[]> {
    this.projects ??= findProjects().then((all) => all.filter((p) => p.izzyVersion));
    return this.projects;
  }

  async getChildren(node?: AppNode): Promise<AppNode[]> {
    if (!node) {
      const apps = await this.apps();
      // One app: its details at the top level. Several: one row per app.
      if (apps.length === 1) { return this.details(apps[0]); }
      return apps.map((project) => ({ type: 'app', project, single: false }));
    }
    if (node.type === 'app') { return this.details(node.project); }
    if (node.type === 'group') { return this.actions(node.label, node.project); }
    return [];
  }

  /**
   * The project's commands, grouped like Nx Console's common commands: short lists, open from the start,
   * so they read as a menu rather than a tree. Browsing (Components, Catalog) and editing (Properties)
   * live in their own views.
   */
  private async actions(group: string, project: ProjectInfo): Promise<AppNode[]> {
    const act = (label: string, icon: string, command: string, args: unknown[] = [], description?: string, tooltip?: string): AppNode =>
      ({ type: 'action', label, icon, description, tooltip, command: { command, title: label, arguments: args } });
    const arg = { project };
    switch (group) {
      case 'Add': {
        // Your own things, made from the app; each opens its page directly, with no list (the row is the list).
        // No descriptions (Israel, Dec 5: noise) but Pro's label; the tooltip says what each makes.
        return [
          act('New Blank Page…', 'new-file', 'izzy.newPage', [arg], undefined, 'Make a .razor page with its own address, on the Add page.'),
          act('New Component…', 'extensions', 'izzy.newComponent', [arg], undefined, 'Make a .razor component that pages use as a tag, on the Add page.'),
          act('CRUD Data Grid…', 'table', 'izzy.addCrudGrid', [arg], undefined, 'Make one page with a grid of a model’s records. People add, edit and delete records in a dialog.'),
          act('CRUD Pages…', 'table', 'izzy.addCrudPages', [arg], tierLabel({ tier: 'pro', kind: 'page' }), 'Make a list page, a page for each record and a form page. CRUD Pages suit a model with many fields.'),
        ];
      }
      case 'Tools': {
        // The tooling, not the app: its versions, updates and setup.
        return [
          act('Update IzzyBlazor…', 'versions', 'izzy.upgrade', [arg], status.pro ? undefined : PRO,
            'See what moving the app to the newest IzzyBlazor takes: the versions, the .NET it needs, the files that need you (global.json, Docker, CI) and the names to change. Then update it. You review the change before it’s written.'),
          act('Update izzy', 'cloud-download', 'izzy.installCli', [], undefined,
            [status.cliVersion ? `izzy is ${status.cliVersion}${status.cli === 'outdated' ? ', which is too old for this extension' : ''}.` : '',
              'This updates izzy to its newest version: the app\u2019s own copy when the app pins one in .config/dotnet-tools.json, otherwise the global one.'].filter(Boolean).join(' ')),
          // The app's package behind izzy: move it to izzy's version (they ship together).
          ...(status.cliVersion && project.izzyVersion && /^\d/.test(project.izzyVersion) && isOlder(project.izzyVersion, status.cliVersion)
            ? [act('Update the App to izzy\u2019s Version', 'package', 'izzy.doctor.updatePackage', [project.csproj.fsPath, status.cliVersion],
              undefined, `This moves the app\u2019s IzzyBlazor package, and its own izzy, from ${project.izzyVersion} to ${status.cliVersion}, izzy\u2019s version. You review the change first. Any names the releases in between renamed show in the Problems panel.`)]
            : []),
          // Changed IzzyBlazor names aren't a row: izzy check runs on start and on save, its warnings are in the
          // Problems panel, and Tools' badge counts them. Check for Changed IzzyBlazor Names is in the palette.
          act('Check Setup', 'pulse', 'izzy.checkSetup', [], undefined, 'Check .NET, izzy, the app\u2019s versions, your account and the browser the audit uses.'),
          act('Write Agent Files', 'hubot', 'izzy.agent', [], undefined, 'Write the IzzyBlazor skill and MCP settings so coding agents can use izzy.'),
        ];
      }
    }
    return [];
  }

  /**
   * Four rows (Israel, Dec 5, the side bar doc): Settings, opening the Settings page; Appearance, its own page; Tools,
   * closed; Add. Names only: state is a badge, the details are in the tooltip. Preview with Hot Reload is the view's
   * title bar button; accessibility is its own view.
   */
  private async details(project: ProjectInfo): Promise<AppNode[]> {
    const version = project.izzyVersion === 'source' ? 'Project reference (source)' : project.izzyVersion === 'unknown' ? 'Version not found' : project.izzyVersion!;
    const behind = status.cli === 'outdated'
      || (!!status.cliVersion && !!project.izzyVersion && /^\d/.test(project.izzyVersion) && isOlder(project.izzyVersion, status.cliVersion));
    const differ = !!status.cliVersion && !!project.izzyVersion && /^\d/.test(project.izzyVersion) && status.cliVersion !== project.izzyVersion;
    const tools: AppNode = {
      type: 'group', label: 'Tools', icon: 'tools', project,
      // The app's renamed names first (they're in the Problems panel), else ↑ when there's an update.
      badge: status.renames ? { text: count(status.renames), warn: true, tip: `${status.renames} ${status.renames === 1 ? 'use' : 'uses'} of renamed IzzyBlazor names` }
        : behind ? { text: '\u2191', tip: 'An update is available' } : undefined,
      tooltip: [
        `IzzyBlazor ${version} (${vscode.workspace.asRelativePath(project.csproj)}).`,
        behind && status.cli !== 'outdated' ? `izzy is ${status.cliVersion}, so an update is available. Update the App to izzy\u2019s Version moves the app to that version.` : '',
        status.cli === 'outdated' ? 'izzy is older than this extension needs. Update it with Update izzy.'
          : differ ? `izzy is ${status.cliVersion}. Once the app’s packages are restored, options follow the app’s version.` : '',
        status.renames ? 'The app uses names IzzyBlazor renamed or removed. They’re in the Problems panel.' : '',
      ].filter(Boolean).join('\n\n'),
    };
    const nodes: AppNode[] = [];
    // Appearance is its own page, not a Settings tab: its Theme, Colors and Icons tabs would be tabs in tabs (Israel, Dec 5).
    nodes.push(this.settingsRow(project), this.appearanceRow(project), tools);
    if (status.undo) {
      nodes.push({ type: 'action', label: 'Undo Last Change', icon: 'discard',
        tooltip: `Take back ${status.undo}. The files it made are removed and the files it changed are put back. Files you edited since are kept unless you say otherwise.`,
        command: { command: 'izzy.undoLastChange', title: 'Undo Last Change' } });
    }
    // Your own things to add; izzy's designs are in the Catalog view (Israel, Dec 5).
    nodes.push({ type: 'group', label: 'Add', icon: 'add', project, tooltip: 'Add a page, a component, or a CRUD Data Grid or CRUD Pages for a model.' });
    return nodes;
  }

  /**
   * Settings: one row opening the Settings page (App, Database, Sign-in, Policies and Email as its tabs).
   * Its badge counts what needs a look (an area not set up, each warning), from izzy's state as last read; the tooltip says what.
   */
  private readonly settingsNodes = new Map<string, AppNode>();
  private settingsRow(project: ProjectInfo): AppNode {
    const row = this.settingsFields(project, this.statesOf(project));
    this.settingsNodes.set(project.csproj.fsPath, row);
    return row;
  }
  private settingsFields(project: ProjectInfo, states: (ConfigState | undefined)[] | undefined): AppNode {
    const areas = states ? settingsAreas(Object.fromEntries(CONFIG_IDS.map((id, n) => [id, states[n]]))) : [];
    const looks = areas.reduce((n, a) => n + a.warnings + (a.notSetUp ? 1 : 0), 0);
    const tip = new vscode.MarkdownString(['Set your app’s name and icons, database, sign-in, policies and email.',
      ...areas.filter((a) => a.state || a.warnings).map((a) => `**${a.label}**: ${[a.state, a.warnings ? `${a.warnings} ${a.warnings === 1 ? 'warning' : 'warnings'}` : ''].filter(Boolean).join(' · ')}`)].join('\n\n'));
    return { type: 'action', label: 'Settings', icon: 'settings-gear', tooltip: tip, project,
      badge: looks ? { text: count(looks), warn: true, tip: settingsNote(areas) } : undefined,
      command: { command: 'izzy.settings', title: 'Settings', arguments: [{ project }] } };
  }

  /**
   * Appearance: its own page. Its badge counts the theme's failing contrast checks, as the page last measured them
   * on the theme as written (`contrastChecks`); none before the page has measured, or after the theme changed.
   */
  private readonly appearanceNodes = new Map<string, AppNode>();
  private appearanceRow(project: ProjectInfo): AppNode {
    const row = this.appearanceFields(project);
    this.appearanceNodes.set(project.csproj.fsPath, row);
    return row;
  }
  private appearanceFields(project: ProjectInfo): AppNode {
    const r = contrastChecks.of(project.csproj.fsPath);
    const n = r ? failingChecks(r) : 0;
    const what = n === 1 ? 'A contrast check fails' : `${n} contrast checks fail`;
    return {
      type: 'action', label: 'Appearance', icon: 'symbol-color', project,
      tooltip: ['Choose how your app looks: the theme, your own colors and the icons.',
        r && n ? `${what} in the theme. ${failText(r.fails[0])} The Theme tab lists them under Gray.` : ''].filter(Boolean).join('\n\n'),
      badge: n ? { text: count(n), warn: true, tip: `${what} in the theme` } : undefined,
      command: { command: 'izzy.editTheme', title: 'Appearance', arguments: [{ project, tab: n ? 'theme' : undefined }] },
    };
  }
  private appearanceChanged() {
    for (const row of this.appearanceNodes.values()) {
      if (row.type === 'action' && row.project) { Object.assign(row, this.appearanceFields(row.project)); this.emitter.fire(row); }
    }
  }

  getTreeItem(node: AppNode): vscode.TreeItem {
    switch (node.type) {
      case 'app': {
        const t = new vscode.TreeItem(node.project.name, vscode.TreeItemCollapsibleState.Expanded);
        t.id = `${node.project.root.fsPath}#app`;
        t.tooltip = `IzzyBlazor ${node.project.izzyVersion}`;
        t.iconPath = new vscode.ThemeIcon('folder');
        t.contextValue = 'app';
        return t;
      }
      case 'group': {
        // Add is the everyday one; Tools starts closed and says when it needs a look.
        const open = node.label === 'Add';
        const t = new vscode.TreeItem(node.label, open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
        t.id = `${node.project.root.fsPath}#${node.label}#6`;
        t.tooltip = node.tooltip;
        badgeOf(t, node.project, node.label, node.badge);
        t.iconPath = new vscode.ThemeIcon(node.icon, new vscode.ThemeColor('icon.foreground'));
        return t;
      }
      case 'action': {
        const t = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
        t.iconPath = new vscode.ThemeIcon(node.icon, new vscode.ThemeColor('icon.foreground'));
        t.command = node.command;
        t.description = node.description;
        t.tooltip = node.tooltip;
        t.contextValue = node.context;
        if (node.project) { badgeOf(t, node.project, node.label, node.badge); }
        return t;
      }
    }
  }
}

/** The row's badge, through its `izzy-row:` address (none: the badge is taken off). */
function badgeOf(t: vscode.TreeItem, project: ProjectInfo, row: string, badge: RowBadge | undefined) {
  t.resourceUri = RowBadges.uri(project, row);
  rowBadges.set(t.resourceUri, badge);
}

// ---------------------------------------------------------------- What izzy made (.izzy/items.json), for the Add page

/** One item izzy recorded in .izzy/items.json: which catalog item, at which version, with which settings. */
export interface GeneratedItem {
  id: string; version?: string; settings: Record<string, unknown>;
  /** From alpha.32 (not on a whole app's entry, nor older ones): what izzy created, main .razor first, and what it edited. */
  files?: string[]; changed?: string[];
}

const paths = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);

/** .izzy/items.json: `{ items: [{ id, version, settings }] }`. Missing or unreadable is an empty list. */
export async function readItems(project: ProjectInfo): Promise<GeneratedItem[]> {
  try {
    const text = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(project.root, '.izzy', 'items.json'))).toString('utf8').replace(/^\uFEFF/, '');
    const raw = JSON.parse(text) as { items?: unknown };
    const list = Array.isArray(raw?.items) ? raw.items as Record<string, unknown>[] : [];
    return list.filter((o) => typeof o?.id === 'string').map((o) => ({
      id: o.id as string,
      version: typeof o.version === 'string' ? o.version : undefined,
      settings: o.settings && typeof o.settings === 'object' ? o.settings as Record<string, unknown> : {},
      files: paths(o.files), changed: paths(o.changed),
    }));
  } catch {
    return [];
  }
}

/** The newest saved accessibility check (.izzy/audit/<time>/results.json): when, and how many problems. */
export async function latestAudit(project: ProjectInfo): Promise<{ at: Date; problems: number } | undefined> {
  const root = vscode.Uri.joinPath(project.root, '.izzy', 'audit');
  let names: string[];
  try { names = (await vscode.workspace.fs.readDirectory(root)).filter(([, t]) => t === vscode.FileType.Directory).map(([n]) => n).sort().reverse(); }
  catch { return undefined; }
  for (const name of names) {
    try {
      const text = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, name, 'results.json'))).toString('utf8').replace(/^\uFEFF/, '');
      const r = JSON.parse(text.slice(text.indexOf('{'))) as { at?: string; pages?: { violations?: unknown[] }[] };
      if (!r.pages) { continue; }
      const stamp = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(name);
      const at = r.at ? new Date(r.at) : stamp ? new Date(`${stamp[1]}T${stamp[2]}:${stamp[3]}:${stamp[4]}Z`) : new Date();
      return { at, problems: r.pages.reduce((n, p) => n + (p.violations?.length ?? 0), 0) };
    } catch { continue; }
  }
  return undefined;
}

// ---------------------------------------------------------------- Help and Feedback

/** Addresses for the Help section. To confirm: the docs' extension page and the changelog's address. */
export const LINKS = {
  docs: 'https://izzyblazor.com/docs',
  extensionDocs: 'https://izzyblazor.com/docs/tools/vs-code',
  whatsNew: 'https://github.com/IzzyBlazor/izzyblazor/releases',
  issues: 'https://github.com/IzzyBlazor/izzyblazor-vscode/issues/new',
  discussions: 'https://github.com/IzzyBlazor/izzyblazor/discussions',
  suggestFeature: 'https://github.com/IzzyBlazor/izzyblazor/discussions/new?category=ideas',
  previewFeedback: 'https://github.com/IzzyBlazor/izzyblazor/discussions/categories/pro-preview-feedback',
};

interface HelpItem { label: string; icon: string; command: vscode.Command }

/**
 * The Catalog view: izzy's designs, one row per kind, each opening its page with its list (Pages, Blocks, Components),
 * or New App's picker (Apps). No descriptions (Israel, Dec 5); the tooltip says what each is.
 */
export class CatalogViewProvider implements vscode.TreeDataProvider<{ label: string; icon: string; kind: string; tooltip: string }> {
  private readonly rows = [
    { label: 'Pages', icon: 'file', kind: 'pages', tooltip: 'Add a page an app needs only once, such as Users and roles, Access denied or a Legal page.' },
    { label: 'Blocks', icon: 'layout', kind: 'blocks', tooltip: 'Put a ready-made section in a page, such as a hero, pricing or a sign-up form.' },
    { label: 'Components', icon: 'extensions', kind: 'components', tooltip: 'Browse IzzyBlazor’s components and their options, and insert one into a page at a line.' },
    { label: 'Apps', icon: 'rocket', kind: 'apps', tooltip: 'Make a new app from a starter or an app kit.' },
  ];
  getChildren() { return this.rows; }
  getTreeItem(row: { label: string; icon: string; kind: string; tooltip: string }): vscode.TreeItem {
    const t = new vscode.TreeItem(row.label);
    t.iconPath = new vscode.ThemeIcon(row.icon, new vscode.ThemeColor('icon.foreground'));
    t.tooltip = row.tooltip;
    t.command = { command: 'izzy.catalog', title: row.label, arguments: [{ kind: row.kind }] };
    return t;
  }
}

export class HelpProvider implements vscode.TreeDataProvider<HelpItem> {
  getChildren(): HelpItem[] {
    const open = (url: string) => ({ command: 'vscode.open', title: 'Open', arguments: [vscode.Uri.parse(url)] });
    // Five links; Get Started, Check Setup and the log are in the Command Palette and the view's ... menu.
    return [
      { label: 'Send Feedback', icon: 'feedback', command: { command: 'izzy.feedback', title: 'Send Feedback' } },
      { label: 'Report a Bug', icon: 'bug', command: { command: 'izzy.reportBug', title: 'Report a Bug' } },
      { label: 'Suggest a Feature', icon: 'lightbulb', command: open(LINKS.suggestFeature) },
      { label: 'Documentation', icon: 'book', command: open(LINKS.docs) },
      { label: 'What’s New', icon: 'megaphone', command: open(LINKS.whatsNew) },
    ];
  }

  getTreeItem(item: HelpItem): vscode.TreeItem {
    const t = new vscode.TreeItem(item.label, vscode.TreeItemCollapsibleState.None);
    t.iconPath = new vscode.ThemeIcon(item.icon);
    t.command = item.command;
    return t;
  }
}

/** GitHub's longest address is about 8 KB; the setup check is cut to stay under it. */
const MAX_URL = 7500;

/**
 * Opens the extension repository's bug form (`.github/ISSUE_TEMPLATE/1-extension.yml`) with the versions and the
 * setup check filled in, so a report says what it ran on. A form takes its fields by id; the repository has no blank
 * issues, and the form sets the labels.
 */
export function reportBugUrl(extensionVersion: string, setup?: string): string {
  // A text box, not a list: GitHub fills only a form's text boxes from the address.
  const name = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
  const os = `${name} ${release()} ${process.arch}`;
  const fields: [string, string][] = [
    ['template', '1-extension.yml'],
    ['extension', extensionVersion],
    ['izzy', status.cliVersion ?? 'not found'],
    ['vscode', vscode.version],
    ['os', os],
  ];
  const query = (more: [string, string][]) => [...fields, ...more].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  let url = `${LINKS.issues}?${query([])}`;
  if (setup) {
    // Whole lines from the top while they fit, then a line saying the rest was left out.
    const lines = [...setup.split('\n'), `(${process.platform} ${process.arch})`];
    const fits = (t: string) => `${url}&setup=${encodeURIComponent(t)}`.length <= MAX_URL;
    let n = lines.length;
    while (n > 0 && !fits(lines.slice(0, n).join('\n') + (n < lines.length ? '\n…' : ''))) { n--; }
    if (n > 0) { url += `&setup=${encodeURIComponent(lines.slice(0, n).join('\n') + (n < lines.length ? '\n…' : ''))}`; }
  }
  return url;
}

export function reportBug(extensionVersion: string, setup?: string) {
  void vscode.env.openExternal(vscode.Uri.parse(reportBugUrl(extensionVersion, setup)));
}
