// Three sidebar sections beside the catalog: Get started (a checklist until it's done), Your app (the
// open IzzyBlazor app and what was generated into it) and Help and Feedback.
import * as vscode from 'vscode';
import { isOlder, Izzy } from './cli';
import { findProjects, ProjectInfo } from './project';

// ---------------------------------------------------------------- shared state

/** What the checklist needs to know. The extension updates it and calls `changed`. */
export const status = {
  cli: 'unknown' as 'unknown' | 'missing' | 'outdated' | 'ok',
  cliVersion: undefined as string | undefined,
  hasProject: false,
  signedIn: false,
  /** The app running with hot reload (its folder), and its address. */
  running: undefined as string | undefined,
  runningUrl: undefined as string | undefined,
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

/** One generated item from .izzy/items.json: which catalog item, at which version, with which settings. */
interface GeneratedItem { id: string; kind?: string; version?: string; settings?: Record<string, unknown>; at?: string }

type AppNode =
  | { type: 'app'; project: ProjectInfo; single: boolean }
  | { type: 'group'; label: string; icon: string; project: ProjectInfo; description?: string; tooltip?: string }
  | { type: 'action'; label: string; icon: string; command: vscode.Command; description?: string; tooltip?: string; context?: string }
  | { type: 'fact'; label: string; value: string; icon: string; tooltip?: string }
  | { type: 'items'; project: ProjectInfo; items: GeneratedItem[] }
  | { type: 'item'; item: GeneratedItem; project: ProjectInfo };

export class AppProvider implements vscode.TreeDataProvider<AppNode> {
  private readonly emitter = new vscode.EventEmitter<AppNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private projects: Promise<ProjectInfo[]> | undefined;

  constructor() {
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
    if (node.type === 'items') { return node.items.map((item) => ({ type: 'item', item, project: node.project })); }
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
      case 'Add': return [
        act('New Page\u2026', 'file-add', 'izzy.newPage', [arg], undefined, 'A .razor page with a route, render mode and layout, optionally added to the app\u2019s navigation.'),
        act('New Component\u2026', 'symbol-class', 'izzy.newComponent', [arg], undefined, 'A .razor component without a route.'),
        act('Pages for a Model\u2026', 'table', 'izzy.addCrud', [], undefined, 'Pages that list and edit a model class\u2019s records.'),
        act('Block as a Page\u2026', 'layout', 'izzy.addBlockAsPage', [arg], undefined, 'A block from the catalog, as its own page.'),
      ];
      case 'Check': return [
        act('Check Accessibility\u2026', 'eye', 'izzy.audit', [arg], undefined, 'Check a page, or the whole app with Pro, for accessibility problems.'),
        act('Past Audits', 'history', 'izzy.audit.pastAudits', [], undefined, 'Earlier accessibility checks of this app: show one, open its reports or delete it.'),
      ];
      case 'Maintain': {
        const items = await readItems(project);
        return [
          act('Update izzy', 'cloud-download', 'izzy.installCli', [], status.cli === 'outdated' ? `${status.cliVersion ?? ''} \u00b7 too old for this extension`.trim() : status.cliVersion,
            'Updates the izzy tool to its newest version: this app\u2019s own when it pins one in .config/dotnet-tools.json, else the global one.'),
          // The app's package behind izzy: move it to izzy's version (they ship together).
          ...(status.cliVersion && project.izzyVersion && /^\d/.test(project.izzyVersion) && isOlder(project.izzyVersion, status.cliVersion)
            ? [act('Update the App to izzy\u2019s Version', 'package', 'izzy.doctor.updatePackage', [project.csproj.fsPath, status.cliVersion],
              `${project.izzyVersion} \u2192 ${status.cliVersion}`, 'Updates the app\u2019s IzzyBlazor package to match izzy. Build afterwards: renamed APIs show as errors until izzy upgrade can rewrite them.')]
            : []),
          act('Agent Files', 'hubot', 'izzy.agent', [], undefined, 'Writes the IzzyBlazor skill and MCP settings for coding agents.'),
          act('Check Setup', 'pulse', 'izzy.checkSetup', [], undefined, '.NET, izzy, the app\u2019s versions, your account and the audit\u2019s browser.'),
          { type: 'items', project, items },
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
    nodes.push({ type: 'action', label: 'Edit Theme', icon: 'symbol-color',
      tooltip: 'The app\u2019s brand color, grays, shape, density and fonts, with the app shown in light and dark and its contrast checked.',
      command: { command: 'izzy.editTheme', title: 'Edit Theme' } });
    nodes.push({ type: 'group', label: 'Add', icon: 'add', project });
    // Closed groups say why to open them.
    const audit = await latestAudit(project);
    nodes.push({ type: 'group', label: 'Check', icon: 'checklist', project,
      description: audit ? `${audit.problems ? `${audit.problems} ${audit.problems === 1 ? 'problem' : 'problems'}` : 'No problems'} \u00b7 ${audit.at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : undefined,
      tooltip: audit ? `The last accessibility check found ${audit.problems || 'no'} ${audit.problems === 1 ? 'problem' : 'problems'} (${audit.at.toLocaleString()}).` : undefined });
    const behind = status.cli === 'outdated'
      || (!!status.cliVersion && !!project.izzyVersion && /^\d/.test(project.izzyVersion) && isOlder(project.izzyVersion, status.cliVersion));
    nodes.push({ type: 'group', label: 'Maintain', icon: 'tools', project,
      description: behind ? 'Update available' : undefined,
      tooltip: behind ? (status.cli === 'outdated' ? 'izzy is older than this extension needs.' : `The app uses IzzyBlazor ${project.izzyVersion}; izzy is ${status.cliVersion}.`) : undefined });
    return nodes;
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
        // Add is the everyday one; Check and Maintain start closed and say when they need a look.
        const open = node.label === 'Add';
        const t = new vscode.TreeItem(node.label, open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
        t.id = `${node.project.root.fsPath}#${node.label}#3`;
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
        t.iconPath = new vscode.ThemeIcon(node.icon);
        return t;
      }
      case 'items': {
        const n = node.items.length;
        const t = new vscode.TreeItem('Generated', n ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        t.description = n ? `${n} ${n === 1 ? 'item' : 'items'}` : 'Nothing yet';
        t.tooltip = 'Starters, blocks and pages izzy generated into this app, from .izzy/items.json. Upgrades use this list.';
        t.iconPath = new vscode.ThemeIcon('history');
        return t;
      }
      case 'item': {
        const t = new vscode.TreeItem(node.item.id, vscode.TreeItemCollapsibleState.None);
        t.description = [node.item.kind, node.item.version].filter(Boolean).join(' · ');
        const settings = Object.entries(node.item.settings ?? {});
        t.tooltip = new vscode.MarkdownString(settings.length
          ? `**${node.item.id}**\n\n${settings.map(([k, v]) => `- ${k}: \`${String(v)}\``).join('\n')}`
          : `**${node.item.id}**`);
        t.iconPath = new vscode.ThemeIcon('symbol-structure');
        if (node.item.at) {
          t.command = { command: 'vscode.open', title: 'Open', arguments: [vscode.Uri.joinPath(node.project.root, node.item.at)] };
        }
        return t;
      }
    }
  }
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

/** .izzy/items.json, whatever its exact shape: an array, { items: [...] }, or a map keyed by id. */
async function readItems(project: ProjectInfo): Promise<GeneratedItem[]> {
  try {
    const raw = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(project.root, '.izzy', 'items.json'))).toString('utf8').replace(/^\uFEFF/, ''));
    const list: unknown[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items
      : Object.entries(raw ?? {}).map(([id, v]) => ({ id, ...(v as object) }));
    return list.map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      return {
        id: String(o.id ?? o.item ?? o.name ?? '?'),
        kind: o.kind as string | undefined,
        version: (o.version ?? o.itemVersion) as string | undefined,
        settings: (o.settings ?? o.values) as Record<string, unknown> | undefined,
        at: (o.path ?? o.file ?? o.at) as string | undefined,
      };
    });
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- Help and Feedback

/** Addresses for the Help section. To confirm: the docs' extension page and the changelog's address. */
export const LINKS = {
  docs: 'https://izzyblazor.com/docs',
  extensionDocs: 'https://izzyblazor.com/docs/tools/vs-code',
  whatsNew: 'https://github.com/IzzyBlazor/izzyblazor/releases',
  issues: 'https://github.com/IzzyBlazor/izzyblazor/issues/new',
  discussions: 'https://github.com/IzzyBlazor/izzyblazor/discussions',
  suggestFeature: 'https://github.com/IzzyBlazor/izzyblazor/discussions/new?category=ideas',
  previewFeedback: 'https://github.com/IzzyBlazor/izzyblazor/discussions/categories/pro-preview-feedback',
};

interface HelpItem { label: string; icon: string; command: vscode.Command }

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

/** Opens a new issue with the versions filled in, so a report says what it ran on. */
export function reportBug(extensionVersion: string, setup?: string) {
  const body = [
    '**What happened**', '', '', '**What you expected**', '', '', '**Steps**', '1. ', '',
    '---',
    `- Extension: ${extensionVersion}`,
    `- izzy: ${status.cliVersion ?? 'not found'}`,
    `- VS Code: ${vscode.version}`,
    `- OS: ${process.platform} ${process.arch}`,
    ...(setup ? ['', '<details><summary>Setup check</summary>', '', '```', setup, '```', '</details>'] : []),
  ].join('\n');
  const url = `${LINKS.issues}?labels=${encodeURIComponent('vscode')}&body=${encodeURIComponent(body)}`;
  void vscode.env.openExternal(vscode.Uri.parse(url));
}
