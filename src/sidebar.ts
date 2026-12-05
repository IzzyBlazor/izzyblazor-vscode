// Three sidebar sections beside the catalog: Get started (a checklist until it's done), Your app (the
// open IzzyBlazor app and what to do with it) and Help and Feedback.
import { release } from 'node:os';
import * as vscode from 'vscode';
import { AuthState, CONFIG_IDS, CONFIG_NAMES, ConfigId, ConfigState, isSetUp, policyRule, summary } from './configure';
import { tierLabel } from './catalog';
import { isOlder, ListItem } from './cli';
import { splitParameter } from './form';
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

/** The Preview started or stopped an app: the Project view shows it on Preview with Hot Reload. */
export function setRunning(root: string | undefined, url: string | undefined) {
  if (status.running === root && status.runningUrl === url) { return; }
  status.running = root;
  status.runningUrl = url;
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
      { id: 'cli', label: 'Install izzy', detail: status.cli === 'outdated' ? 'Update to a newer izzy' : 'The command-line tool the extension runs',
        done: status.cli === 'ok', command: { command: 'izzy.installCli', title: 'Install izzy' } },
      { id: 'app', label: 'Create an app or set one up', detail: 'Start from a starter, or add IzzyBlazor to your app',
        done: status.hasProject, command: { command: 'izzy.newApp', title: 'New App' } },
      { id: 'signin', label: 'Sign in (free)', detail: 'Adds six shell starters, 15 blocks and the Izzy CRM kit',
        done: status.signedIn, command: { command: 'izzy.signIn', title: 'Sign In' } },
      { id: 'added', label: 'Add a block or component', detail: 'Pick one from the catalog, or right-click in a .razor page',
        done: done('added'), command: { command: 'izzy.search', title: 'Search Catalog' } },
      { id: 'agent', label: 'Let your coding agent use izzy', detail: 'Writes the IzzyBlazor skill and MCP settings',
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

const CONFIG_ICONS: Record<ConfigId, string> = { email: 'mail', database: 'database', auth: 'account', app: 'browser' };

type AppNode =
  | { type: 'app'; project: ProjectInfo; single: boolean }
  | { type: 'group'; label: string; icon: string; project: ProjectInfo; description?: string; tooltip?: string }
  | { type: 'action'; label: string; icon: string; command: vscode.Command; description?: string; tooltip?: string | vscode.MarkdownString; context?: string }
  | { type: 'fact'; label: string; value: string; icon: string; tooltip?: string }
  | { type: 'generatedList'; project: ProjectInfo; items: GeneratedItem[] }
  | { type: 'generated'; project: ProjectInfo; item: GeneratedItem; catalog?: ListItem; file?: vscode.Uri };

export class AppProvider implements vscode.TreeDataProvider<AppNode> {
  private readonly emitter = new vscode.EventEmitter<AppNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private projects: Promise<ProjectInfo[]> | undefined;
  /** `catalog` is izzy's list, for the names of generated items. */
  constructor(private readonly catalog: () => Promise<ListItem[]> = async () => [],
    /** izzy's state of the app's email or database (Configure's rows). */
    private readonly config?: (project: ProjectInfo, id: ConfigId) => Promise<ConfigState>) {
    sidebarChanged(() => this.refresh());
    const watcher = vscode.workspace.createFileSystemWatcher('**/{*.csproj,.izzy/items.json,.izzy/audit/*/results.json}');
    watcher.onDidChange(() => this.refresh());
    watcher.onDidCreate(() => this.refresh());
    watcher.onDidDelete(() => this.refresh());
  }

  refresh() {
    this.projects = undefined;
    this.emitter.fire(undefined);
  }

  /** izzy's warnings about the app's database, sign-in and email, last read; Configure's row counts them. */
  private readonly configWarnings = new Map<string, string[]>();
  private readonly configAsking = new Set<string>();
  /**
   * The warnings as last read, asked again in the background (izzy's answers are kept, so it's cheap) and the view
   * drawn again only when they changed. Never waits: the row's count shows a moment after the first draw.
   */
  private warningsOf(project: ProjectInfo): string[] | undefined {
    const key = project.csproj.fsPath;
    if (this.config && !this.configAsking.has(key)) {
      this.configAsking.add(key);
      void Promise.all(CONFIG_IDS.map((id) => this.config!(project, id).then((s) => (s.warnings ?? []).map((w) => `${CONFIG_NAMES[id]}: ${w}`), () => [] as string[])))
        .then((all) => {
          const lines = all.flat();
          const old = this.configWarnings.get(key);
          this.configWarnings.set(key, lines);
          if (old?.join('\n') !== lines.join('\n')) { this.emitter.fire(undefined); }
        })
        .finally(() => this.configAsking.delete(key));
    }
    return this.configWarnings.get(key);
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
    if (node.type === 'generatedList') { return this.generated(node.project, node.items); }
    return [];
  }

  /** One row per item in .izzy/items.json, named as the catalog names it, each opening its page (`generatedPage.ts`). */
  private async generated(project: ProjectInfo, items: GeneratedItem[]): Promise<AppNode[]> {
    const catalog = await this.catalog().catch(() => [] as ListItem[]);
    return Promise.all(items.map(async (item): Promise<AppNode> => ({
      type: 'generated', project, item,
      catalog: catalog.find((c) => c.id === item.id),
      file: await mainFile(project, item),
    })));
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
          act('New Blank Page…', 'new-file', 'izzy.newPage', [arg], undefined, 'Makes a .razor page with an address. Opens the Add page.'),
          act('New Component…', 'symbol-class', 'izzy.newComponent', [arg], undefined, 'Makes a .razor component that you use as a tag, with no address. Opens the Add page.'),
          act('CRUD Data Grid…', 'table', 'izzy.addCrudGrid', [arg], undefined, 'Makes one page with a grid that lists a model’s records. You add, edit and delete records in a dialog.'),
          act('CRUD Pages…', 'table', 'izzy.addCrudPages', [arg], tierLabel({ tier: 'pro', kind: 'page' }), 'Makes a list page, a page for each record and a form page. Use it for a model with many fields.'),
        ];
      }
      case 'Configure': {
        if (!this.config) { return []; }
        // One row each, with izzy's state; a row izzy couldn't read still opens its form, which says why.
        const states = await Promise.all(CONFIG_IDS.map((id) => this.config!(project, id).catch(() => undefined)));
        const rows = CONFIG_IDS.map((id, n): AppNode => {
          const state = states[n];
          const s = state ? summary(id, state) : { label: CONFIG_NAMES[id], description: '', tooltip: [] as string[] };
          const tip = new vscode.MarkdownString(s.tooltip.join('\n\n'));
          // Email and database have a check; sign-in with accounts gives a user roles.
          const context = !state || !isSetUp(state) || id === 'app' ? undefined : id !== 'auth' ? 'configCheck'
            : (state as AuthState).individual ? 'signIn' : undefined;
          return { type: 'action', label: s.label, icon: CONFIG_ICONS[id], description: s.description,
            tooltip: tip, context, command: { command: 'izzy.configure', title: s.label, arguments: [{ id, project }] } };
        });
        // Policies right after sign-in, from the same state.
        rows.splice(CONFIG_IDS.indexOf('auth') + 1, 0, this.policiesRow(project, states[CONFIG_IDS.indexOf('auth')] as AuthState | undefined));
        return rows;
      }
      case 'Check': return [
        act('Check Accessibility\u2026', 'eye', 'izzy.audit', [arg], undefined, 'Check a page, or the whole app with Pro, for accessibility problems.'),
        act('Past Audits', 'history', 'izzy.audit.pastAudits', [], undefined, 'Earlier accessibility checks of this app: show one, open its reports or delete it.'),
      ];
      case 'Maintain': {
        const items = await readItems(project);
        return [
          act('Update IzzyBlazor…', 'versions', 'izzy.upgrade', [arg], status.pro ? undefined : 'Pro',
            'What moving the app to the newest IzzyBlazor takes: the versions, the .NET it needs, files that need you (global.json, Docker, CI) and the names to change. Then the update, reviewed before it’s written.'),
          act('Update izzy CLI', 'cloud-download', 'izzy.installCli', [], status.cli === 'outdated' ? `${status.cliVersion ?? ''} \u00b7 too old for this extension`.trim() : status.cliVersion,
            'Updates the izzy tool to its newest version: this app\u2019s own when it pins one in .config/dotnet-tools.json, else the global one.'),
          // The app's package behind izzy: move it to izzy's version (they ship together).
          ...(status.cliVersion && project.izzyVersion && /^\d/.test(project.izzyVersion) && isOlder(project.izzyVersion, status.cliVersion)
            ? [act('Update the App to izzy\u2019s Version', 'package', 'izzy.doctor.updatePackage', [project.csproj.fsPath, status.cliVersion],
              `${project.izzyVersion} \u2192 ${status.cliVersion}`, 'Moves the app\u2019s IzzyBlazor package, and its own izzy, to izzy\u2019s version. You review the change first. Names the releases in between renamed show in the Problems panel.')]
            : []),
          // Changed IzzyBlazor names aren't a row: izzy check runs on start and on save, its warnings are in the
          // Problems panel, and the group's description counts them. Check for Changed IzzyBlazor Names is in the palette.
          act('Agent Files', 'hubot', 'izzy.agent', [], undefined, 'Writes the IzzyBlazor skill and MCP settings for coding agents.'),
          act('Check Setup', 'pulse', 'izzy.checkSetup', [], undefined, '.NET, izzy, the app\u2019s versions, your account and the audit\u2019s browser.'),
          // What izzy made here (.izzy/items.json). Update on each item waits for izzy (hand-off item 30).
          { type: 'generatedList', project, items },
        ];
      }
    }
    return [];
  }

  private async details(project: ProjectInfo): Promise<AppNode[]> {
    const version = project.izzyVersion === 'source' ? 'Project reference (source)' : project.izzyVersion === 'unknown' ? 'Version not found' : project.izzyVersion!;
    const nodes: AppNode[] = [
      { type: 'fact', label: 'IzzyBlazor', value: version, icon: 'package', tooltip: vscode.workspace.asRelativePath(project.csproj) },
    ];
    if (status.cliVersion && project.izzyVersion && /^\d/.test(project.izzyVersion) && status.cliVersion !== project.izzyVersion) {
      nodes.push({ type: 'fact', label: 'izzy', value: `${status.cliVersion} (the app uses ${project.izzyVersion})`, icon: 'warning',
        tooltip: 'izzy and the app use different IzzyBlazor versions. Options and examples follow the app when it has been restored.' });
    }
    // The everyday ones at the top, without a group of their own.
    const running = status.running === project.root.fsPath;
    nodes.push({ type: 'action', label: 'Preview with Hot Reload', icon: 'flame', context: running ? 'previewRunning' : undefined,
      description: running ? (status.runningUrl ? 'Running' : 'Starting\u2026') : undefined,
      tooltip: running ? `Running with hot reload${status.runningUrl ? ` at ${status.runningUrl}` : ''}. Click to show the page; the stop button ends the app.`
        : 'Runs the app with dotnet watch and shows the page you\u2019re editing beside the code, at phone, tablet or desktop width.',
      command: { command: 'izzy.preview', title: 'Preview with Hot Reload' } });
    nodes.push({ type: 'action', label: 'Appearance', icon: 'symbol-color',
      tooltip: 'How the app looks: its theme (brand color, grays, shape, density and fonts, shown in light and dark with contrast checked), its own colors, and its icons.',
      command: { command: 'izzy.editTheme', title: 'Appearance' } });
    if (status.undo) {
      nodes.push({ type: 'action', label: 'Undo Last Change', icon: 'discard', description: status.undo,
        tooltip: `Takes back ${status.undo}: removes the files it made and puts back the files it changed. Files you edited since are kept unless you say otherwise.`,
        command: { command: 'izzy.undoLastChange', title: 'Undo Last Change' } });
    }
    // What the app is (Appearance above, Configure), then what goes in it, then checking and upkeep. Add sits
    // under the closed Configure so the groups opened less often never push it down.
    // Closed, so it says when something in it needs a look (the proxy warning, a password missing here).
    const warns = this.warningsOf(project) ?? [];
    nodes.push({ type: 'group', label: 'Configure', icon: 'settings', project,
      description: warns.length ? `${warns.length} ${warns.length === 1 ? 'thing' : 'things'} to look at` : undefined,
      tooltip: warns.length ? warns.join('\n\n') : 'What the app is set up with: its email, its database, how people sign in and who may open each page.' });
    // Your own things to add; izzy's designs are in the Catalog view (Israel, Dec 5).
    nodes.push({ type: 'group', label: 'Add', icon: 'add', project, tooltip: 'Add new pages, components and CRUD pages to your app.' });
    // Closed groups say why to open them.
    const audit = await latestAudit(project);
    nodes.push({ type: 'group', label: 'Check', icon: 'checklist', project,
      description: audit ? `${audit.problems ? `${audit.problems} ${audit.problems === 1 ? 'problem' : 'problems'}` : 'No problems'} \u00b7 ${audit.at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : undefined,
      tooltip: audit ? `The last accessibility check found ${audit.problems || 'no'} ${audit.problems === 1 ? 'problem' : 'problems'} (${audit.at.toLocaleString()}).` : undefined });
    const behind = status.cli === 'outdated'
      || (!!status.cliVersion && !!project.izzyVersion && /^\d/.test(project.izzyVersion) && isOlder(project.izzyVersion, status.cliVersion));
    nodes.push({ type: 'group', label: 'Maintain', icon: 'tools', project,
      description: behind ? 'Update available' : status.renames ? `${status.renames} changed IzzyBlazor ${status.renames === 1 ? 'name' : 'names'}` : undefined,
      tooltip: behind ? (status.cli === 'outdated' ? 'izzy is older than this extension needs.' : `The app uses IzzyBlazor ${project.izzyVersion}; izzy is ${status.cliVersion}.`)
        : status.renames ? 'The app uses names IzzyBlazor renamed or removed. They’re in the Problems panel.' : undefined });
    return nodes;
  }

  /** Policies: how many, opening the Policies page (or sign-in, when the app has none). */
  private policiesRow(project: ProjectInfo, auth?: AuthState): AppNode {
    const all = auth?.policies ?? [];
    const signIn = !!auth?.providers.length;
    const tip = new vscode.MarkdownString(['Named rules for who may open a page: a role, a claim or being signed in.',
      ...all.map((p) => `**${p.name}**: ${policyRule(p)}`), auth?.policiesFile ? `In ${auth.policiesFile.path}.` : '',
      auth && !signIn ? 'Set up sign-in first.' : ''].filter(Boolean).join('\n\n'));
    return { type: 'action', label: 'Policies', icon: 'shield', tooltip: tip, context: signIn ? 'policies' : undefined,
      description: !auth ? '' : !signIn ? 'Needs sign-in' : all.length ? `${all.length} ${all.length === 1 ? 'policy' : 'policies'}` : 'None',
      command: auth && !signIn ? { command: 'izzy.configure', title: 'Sign-in', arguments: [{ id: 'auth', project }] }
        : { command: 'izzy.policies', title: 'Policies', arguments: [{ project }] } };
  }

  getTreeItem(node: AppNode): vscode.TreeItem {
    switch (node.type) {
      case 'app': {
        const t = new vscode.TreeItem(node.project.name, vscode.TreeItemCollapsibleState.Expanded);
        t.description = node.project.izzyVersion;
        t.iconPath = new vscode.ThemeIcon('folder');
        t.contextValue = 'app';
        return t;
      }
      case 'group': {
        // Add is the everyday one; the others start closed and say when they need a look.
        const open = node.label === 'Add';
        const t = new vscode.TreeItem(node.label, open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
        t.id = `${node.project.root.fsPath}#${node.label}#5`;
        t.description = node.description;
        t.tooltip = node.tooltip;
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
        return t;
      }
      case 'fact': {
        const t = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
        t.description = node.value;
        t.tooltip = node.tooltip;
        t.iconPath = new vscode.ThemeIcon(node.icon, new vscode.ThemeColor('icon.foreground'));
        return t;
      }
      case 'generatedList': {
        const n = node.items.length;
        const t = new vscode.TreeItem('Generated', n ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        t.id = `${node.project.root.fsPath}#Generated`;
        t.description = n ? `${n} ${n === 1 ? 'item' : 'items'}` : 'Nothing yet';
        t.tooltip = 'The app, pages, components and blocks izzy made in this app, with the version and settings each was made with.';
        t.iconPath = new vscode.ThemeIcon('history', new vscode.ThemeColor('icon.foreground'));
        return t;
      }
      case 'generated': {
        const row = generatedRow(node.item, node.catalog);
        const t = new vscode.TreeItem(row.label, vscode.TreeItemCollapsibleState.None);
        t.description = row.description;
        const md = new vscode.MarkdownString();
        md.appendMarkdown('**').appendText(row.label).appendMarkdown('**');
        if (node.catalog && node.catalog.name !== row.label) { md.appendText(` \u00b7 ${node.catalog.name}`); }
        const facts = [
          node.item.version ? `Made with IzzyBlazor ${node.item.version}.` : '',
          node.file ? `Main file: ${vscode.workspace.asRelativePath(node.file)}` : '',
        ].filter(Boolean);
        if (facts.length) { md.appendMarkdown('\n\n').appendText(facts.join(' ')); }
        if (row.settings.length) { md.appendMarkdown('\n'); }
        for (const [k, v] of row.settings) { md.appendMarkdown('\n- ').appendText(`${k}: ${v}`); }
        t.tooltip = md;
        t.iconPath = new vscode.ThemeIcon(KIND_ICON[node.catalog?.kind ?? ''] ?? 'symbol-misc', new vscode.ThemeColor('icon.foreground'));
        // Every row opens its page: what it was made with, and what can be done with it.
        t.command = { command: 'izzy.showGenerated', title: 'Show Details', arguments: [node] };
        return t;
      }
    }
  }
}

// ---------------------------------------------------------------- Generated (.izzy/items.json)

/** One item izzy recorded in .izzy/items.json: which catalog item, at which version, with which settings. */
export interface GeneratedItem {
  id: string; version?: string; settings: Record<string, unknown>;
  /** From alpha.32 (not on a whole app's entry, nor older ones): what izzy created, main .razor first, and what it edited. */
  files?: string[]; changed?: string[];
}

const KIND_ICON: Record<string, string> = { kit: 'package', starter: 'rocket', block: 'layout', page: 'file', component: 'symbol-class' };
const KIND_WORD: Record<string, string> = { kit: 'App kit', starter: 'Starter', block: 'Block', page: 'Page', component: 'Component' };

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

/** One entry of a list setting as people read it: a component parameter ("Age:int", or "Name" for a string) as "Age (int)", "Name (string)". */
export function entryText(setting: string, entry: unknown): string {
  if (setting !== 'Parameters') { return String(entry); }
  const p = splitParameter(String(entry));
  return `${p.name} (${p.type})`;
}

/** Settings izzy picks itself (ports, GUIDs) or that only matter while making the item: not shown. */
const HIDDEN = /(Port|Guid|Secret)s?$|^(NoRestore|ExcludeLaunchSettings|LocalhostTld)$/i;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * How a generated item reads in the list: its own Name when it has one ("RuleItem", then "Component"), else the
 * catalog's name ("Izzy CRM", then "App kit"); and the settings worth showing, as text.
 */
export function generatedRow(item: GeneratedItem, catalog?: ListItem): { label: string; what?: string; description: string; settings: [string, string][] } {
  const name = typeof item.settings.Name === 'string' && item.settings.Name.trim() ? item.settings.Name.trim() : undefined;
  const label = name ?? catalog?.name ?? item.id;
  const what = name ? (catalog?.name ?? item.id) : catalog ? (KIND_WORD[catalog.kind] ?? catalog.kind) : undefined;
  const settings: [string, string][] = [];
  for (const [k, v] of Object.entries(item.settings)) {
    const text = Array.isArray(v) ? v.map((x) => entryText(k, x)).join(', ') : v === null || v === undefined ? '' : String(v);
    if (!text.trim() || HIDDEN.test(k) || GUID.test(text)) { continue; }
    settings.push([k, text]);
  }
  // The row says what it is; the version is on its page.
  return { label, what, description: what ?? '', settings };
}

const paths = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);

/**
 * The item's main file. From the files izzy records: the first .razor it made (a page, a component), else the first
 * .razor it edited (the page a block went on), else the first file it made. An older entry without files: for an
 * item with a Name, the one <Name>.razor in the app; anything else, or a name found more than once, has none.
 */
async function mainFile(project: ProjectInfo, item: GeneratedItem): Promise<vscode.Uri | undefined> {
  if (item.files) {
    const razor = (l?: string[]) => l?.find((f) => /\.razor$/i.test(f));
    const rel = razor(item.files) ?? razor(item.changed) ?? item.files[0];
    if (!rel) { return undefined; }
    const uri = vscode.Uri.joinPath(project.root, ...rel.split(/[\\/]/));
    try { await vscode.workspace.fs.stat(uri); return uri; } catch { return undefined; }
  }
  const name = item.settings.Name;
  if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { return undefined; }
  const found = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, `**/${name}.razor`), '**/{bin,obj,node_modules,.git}/**', 2);
  return found.length === 1 ? found[0] : undefined;
}

/** The newest saved accessibility check (.izzy/audit/<time>/results.json): when, and how many problems. */
async function latestAudit(project: ProjectInfo): Promise<{ at: Date; problems: number } | undefined> {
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
    { label: 'Pages', icon: 'file', kind: 'pages', tooltip: 'izzy’s page templates. These are pages an app needs only once, such as Users and roles, Access denied or a Legal page.' },
    { label: 'Blocks', icon: 'layout', kind: 'blocks', tooltip: 'Ready-made sections you can put in a page, such as a hero, pricing or a sign-up form.' },
    { label: 'Components', icon: 'symbol-class', kind: 'components', tooltip: 'Browse IzzyBlazor’s components and their options, and insert one into a page at a line.' },
    { label: 'Apps', icon: 'rocket', kind: 'apps', tooltip: 'Starters and app kits. Use one to make a new app.' },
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
      { label: 'Send feedback', icon: 'feedback', command: { command: 'izzy.feedback', title: 'Send Feedback' } },
      { label: 'Report a bug', icon: 'bug', command: { command: 'izzy.reportBug', title: 'Report a Bug' } },
      { label: 'Suggest a feature', icon: 'lightbulb', command: open(LINKS.suggestFeature) },
      { label: 'Documentation', icon: 'book', command: open(LINKS.docs) },
      { label: "What's new", icon: 'megaphone', command: open(LINKS.whatsNew) },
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
