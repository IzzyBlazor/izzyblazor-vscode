import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Account, handleCliError, hasPro, isSignedIn, showGate } from './account';
import { CatalogProvider, ComponentsProvider, RecentComponents, searchCatalog, tierLabel } from './catalog';
import { F, has, loadCapabilities } from './capabilities';
import { applyArgs, ChangeSet, CliError, commandLine, EXIT_STALE, findToolManifest, setCommandPrefix, hasKindWords, isOlder, itemCommand, ItemDescription, itemWords, Izzy, KIND_WORDS_SINCE, ListItem, MIN_CLI, resolveEnv, setInstalledVersion, settingFlags, SettingSchema } from './cli';
import { choiceStep, collectWithQuickPick, Step, textStep, useQuickPick, Values } from './form';
import { collectWithPanel, formJustSubmitted, PanelOptions } from './formPanel';
import { ComponentData, insertComponent, noteMoved, pickExample, razorEditor, safeLine, trackRazorEditors } from './components';
import { setExtensionUri } from './icons';
import { Inspector, secondarySidebarSupported, viewId } from './inspector';
import { openFeedback } from './feedback';
import { AppProvider, bindGetStarted, changed, dismissGetStarted, GetStartedProvider, HelpProvider, initSidebarState, markDone, reportBug, showGetStartedAgain, status } from './sidebar';
import { keepPreview, refreshItemPages, showItemPage } from './itemPage';
import { findModelClasses, findProjects, inCodeBlock, pickProject, ProjectInfo } from './project';
import { registerReviewCommands, reviewChanges } from './review';
import { Audit } from './audit';
import { ItemDragController, ItemDropProvider, registerDrop } from './dragDrop';
import { reportText, runChecks, showSetupCheck } from './doctor';
import { Preview } from './preview';
import { ThemeEditor } from './theme';
import { copyText } from './copy';
import { initElements } from './elements';
import { setOption, TagActions, TagHover } from './setOption';
import { RefactorActions, Refactors } from './refactor';

let izzy: Izzy;
let account: Account;
let catalog: CatalogProvider;
let components: ComponentsProvider;
let recent: RecentComponents;
let extContext: vscode.ExtensionContext;

export async function activate(context: vscode.ExtensionContext) {
  extContext = context;
  registerReviewCommands(context);
  initElements(context.extensionUri);
  setExtensionUri(context.extensionUri);
  context.subscriptions.push(trackRazorEditors());
  const log = vscode.window.createOutputChannel('IzzyBlazor', { log: true });
  izzy = new Izzy(log);
  // Commands shown and copied start as izzy runs here: `dotnet izzy` where the app pins its own izzy.
  setCommandPrefix((cwd) => (izzy.invocation(cwd).local ? ['dotnet', 'izzy'] : ['izzy']));
  account = new Account(izzy);
  catalog = new CatalogProvider(izzy);

  context.subscriptions.push(account.onDidChange((state) => refreshItemPages(state.plan)));

  // Signing in or out outside the extension (izzy login / logout in a terminal) must show here too.
  // Three signals, since none is reliable everywhere: a change in ~/.izzy (file names reported vary by OS
  // and by how izzy writes the key), an izzy login/logout command ending in a VS Code terminal, and the
  // window getting focus back (for a terminal outside VS Code).
  let accountTimer: NodeJS.Timeout | undefined;
  let lastAccountCheck = Date.now();
  const recheckAccount = (delay = 500) => {
    clearTimeout(accountTimer);
    accountTimer = setTimeout(() => { lastAccountCheck = Date.now(); void account.refresh(); }, delay);
  };
  const izzyHome = process.env.IZZY_HOME || path.join(os.homedir(), '.izzy');
  try {
    fs.mkdirSync(izzyHome, { recursive: true });
    const watcher = fs.watch(izzyHome, (_e, file) => {
      if (!file || /^key/i.test(String(file)) || !/^catalog$/i.test(String(file))) { recheckAccount(); }
    });
    context.subscriptions.push({ dispose: () => watcher.close() });
  } catch { /* no watcher; the other two signals still work */ }
  context.subscriptions.push(
    vscode.window.onDidEndTerminalShellExecution((e) => {
      if (/\bizzy(\.exe)?\b.*\b(login|logout|account)\b/i.test(e.execution.commandLine.value)) { recheckAccount(200); }
    }),
    vscode.window.onDidChangeWindowState((w) => {
      if (w.focused && Date.now() - lastAccountCheck > 30_000) { recheckAccount(0); }
    }),
  );

  // Blocks and components can be dragged from these trees into a .razor page.
  const drag = new ItemDragController((line) => izzy.log.info(line));
  const tree = vscode.window.createTreeView('izzy.catalog', { treeDataProvider: catalog, showCollapseAll: true, dragAndDropController: drag });
  recent = new RecentComponents(context.globalState);
  components = new ComponentsProvider(catalog, recent);
  const componentsTree = vscode.window.createTreeView('izzy.components', { treeDataProvider: components, showCollapseAll: true, dragAndDropController: drag });
  context.subscriptions.push(componentsTree, registerDrop(new ItemDropProvider(
    (line) => izzy.log.info(line),
    izzy,
    (e, item) => void handleCliError(account, e, item as ListItem),
    (item) => { recent.add(item.id); void markDone('added'); },
    async (dragged) => {
      const item = (await catalog.all()).find((i) => i.id === dragged.id && i.kind === dragged.kind);
      if (item && (await reaches(item))) { await insertBlockAtCursor(item); }
    },
  )));
  context.subscriptions.push(log, account, tree);

  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  // Sidebar sections: Get started (until done), Your app, Help and Feedback.
  initSidebarState(context);
  const getStarted = new GetStartedProvider();
  const getStartedView = vscode.window.createTreeView('izzy.getStartedView', { treeDataProvider: getStarted });
  const appProvider = new AppProvider();
  context.subscriptions.push(
    getStartedView, bindGetStarted(getStartedView, getStarted),
    vscode.window.createTreeView('izzy.app', { treeDataProvider: appProvider }),
    vscode.window.createTreeView('izzy.help', { treeDataProvider: new HelpProvider() }),
    account.onDidChange((a) => { status.signedIn = isSignedIn(a.plan); changed(); }),
  );
  cmd('izzy.dismissGetStarted', () => dismissGetStarted());
  cmd('izzy.feedback', (about?: unknown) => openFeedback(izzy, account, typeof about === 'string' ? about : undefined));
  const extVersion = String(context.extension.packageJSON.version);
  cmd('izzy.reportBug', async () => reportBug(extVersion, reportText(await runChecks(izzy, account))));
  cmd('izzy.checkSetup', () => showSetupCheck(izzy, account, extVersion));
  cmd('izzy.doctor.updatePackage', (csproj: string, version: string) => {
    const t = vscode.window.createTerminal({ name: 'IzzyBlazor: update package', cwd: path.dirname(csproj) });
    t.show();
    t.sendText(`dotnet add "${csproj}" package IzzyBlazor --version ${version}`);
  });
  cmd('izzy.doctor.restoreTool', (dir: string) => {
    const t = vscode.window.createTerminal({ name: 'IzzyBlazor: restore tool', cwd: dir });
    t.show();
    t.sendText('dotnet tool restore');
  });
  cmd('izzy.doctor.runCommand', (command: string, dir?: string) => {
    const t = vscode.window.createTerminal({ name: 'IzzyBlazor: fix', cwd: dir });
    t.show();
    t.sendText(command);
  });
  cmd('izzy.refreshApp', () => appProvider.refresh());
  // The accessibility audit: the Accessibility view, Check Page Accessibility, and findings in the Problems panel.
  const audit = new Audit(context, izzy, account);
  context.subscriptions.push(audit);
  cmd('izzy.audit', (arg?: { project?: ProjectInfo }) => audit.pick(arg?.project));
  cmd('izzy.auditPage', (uri?: vscode.Uri) => audit.auditFile(uri instanceof vscode.Uri ? uri : undefined));
  cmd('izzy.audit.rerun', () => audit.rerun());
  cmd('izzy.audit.rerunPage', (node) => audit.rerunPage(node));
  cmd('izzy.audit.clear', () => audit.clear());
  cmd('izzy.audit.openReport', () => audit.openReport());
  cmd('izzy.audit.pastAudits', () => audit.pastAudits());
  cmd('izzy.audit.backToLatest', () => audit.backToLatest());
  cmd('izzy.audit.openHtml', () => audit.openReport('report.html'));
  cmd('izzy.audit.openJson', () => audit.openReport('results.json'));
  cmd('izzy.audit.revealFolder', () => audit.openReport('folder'));
  cmd('izzy.audit.openTasks', () => audit.openReport('tasks.md'));
  cmd('izzy.audit.openPageFile', (node) => audit.openPageFile(node));
  cmd('izzy.audit.copySelector', (node) => audit.copySelector(node));
  cmd('izzy.audit.showFinding', (key: string, element?: string) => audit.showFinding(key, element));

  const componentData = new ComponentData(izzy);
  const inspector = new Inspector(izzy, account, componentData);
  // Native ways into a component's options: Set Option… in the light bulb menu, and a hover on the tag.
  const razor: vscode.DocumentSelector = [{ language: 'aspnetcorerazor' }, { language: 'razor' }, { pattern: '**/*.razor' }];
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(razor, new TagActions(), { providedCodeActionKinds: TagActions.kinds }),
    vscode.languages.registerCodeActionsProvider(razor, new RefactorActions(), { providedCodeActionKinds: RefactorActions.kinds }),
    vscode.languages.registerHoverProvider(razor, new TagHover(componentData)),
  );
  cmd('izzy.setOption', (uri?: vscode.Uri | string, offset?: number) => setOption(izzy, account, componentData, uri, offset));
  const refactors = new Refactors(izzy, account, () => catalog.all());
  cmd('izzy.wrap', (uri?: vscode.Uri | string, range?: vscode.Range) => refactors.wrap(uri, range));
  cmd('izzy.unwrap', (uri?: vscode.Uri | string, range?: vscode.Range) => refactors.unwrap(uri, range));
  cmd('izzy.extract', (uri?: vscode.Uri | string, range?: vscode.Range) => refactors.extract(uri, range));
  // Properties sits in the secondary side bar (beside the editor) where VS Code lets extensions put it
  // (1.106 and later); elsewhere, such as older VS Code and some forks, it stays in the IzzyBlazor side bar.
  void vscode.commands.executeCommand('setContext', 'izzy.noSecondarySidebar', !secondarySidebarSupported());
  context.subscriptions.push(inspector,
    vscode.window.registerWebviewViewProvider('izzy.properties', inspector),
    vscode.window.registerWebviewViewProvider('izzy.inspectorLeft', inspector));
  cmd('izzy.properties.lock', () => inspector.setLocked(true));
  cmd('izzy.properties.unlock', () => inspector.setLocked(false));
  cmd('izzy.inspectorSettings', () => vscode.commands.executeCommand('workbench.action.openSettings', 'izzyblazor.inspector'));
  log.info(secondarySidebarSupported()
    ? `Properties view: in the secondary side bar (VS Code ${vscode.version}).`
    : `Properties view: in the IzzyBlazor side bar, because VS Code ${vscode.version} can't put extension views in the secondary side bar (1.106 or later can).`);
  // Once: show people where Properties went when it moved to the right in 0.4. Not on a first install: there it
  // didn't move from anywhere, and the walkthrough is what should open.
  const firstInstall = !context.globalState.get<boolean>('izzy.walkthroughShown');
  if (firstInstall) { void context.globalState.update('izzy.propertiesRightShown', true); }
  if (secondarySidebarSupported() && !firstInstall && !context.globalState.get('izzy.propertiesRightShown')) {
    void context.globalState.update('izzy.propertiesRightShown', true);
    setTimeout(async () => {
      await vscode.commands.executeCommand(`${viewId()}.focus`);
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      void vscode.window.showInformationMessage('IzzyBlazor\u2019s Properties view is now in the side bar on the right, beside your code. Click a component\u2019s tag to see its options there.');
    }, 1500);
  }

  cmd('izzy.refresh', () => { catalog.refresh(); components.refresh(); componentData.clear(); return checkCli(); });
  cmd('izzy.findComponent', async () => { await vscode.commands.executeCommand('izzy.components.focus'); await vscode.commands.executeCommand('list.find'); });
  cmd('izzy.clearRecentComponents', () => recent.clear());
  const needsComponents = () => {
    if (hasKindWords()) { return true; }
    void vscode.window.showInformationMessage(`Components need izzy ${KIND_WORDS_SINCE} or later.`, 'Update izzy').then((c) => c && vscode.commands.executeCommand('izzy.installCli'));
    return false;
  };
  cmd('izzy.insertComponent', async (arg: unknown) => {
    const item = asItem(arg);
    if (needsComponents() && item && (await insertComponent(izzy, item, false, (e) => handleCliError(account, e, item)))) { recent.add(item.id); void markDone('added'); }
  });
  cmd('izzy.insertExample', async (arg: unknown, exampleName?: string) => {
    const item = asItem(arg) as (ListItem & { examples?: unknown[] }) | undefined;
    if (!needsComponents() || !item) { return; }
    let name: string | null | undefined = exampleName;
    if (!name) {
      // A catalog row has no examples; ask describe for them.
      const examples = item.examples ?? (await izzy.describe(item).then((d) => d.examples, () => undefined));
      name = await pickExample(item.name, examples);
      if (name === undefined) { return; }
    }
    if (await insertComponent(izzy, item, true, (e) => handleCliError(account, e, item), name ?? undefined)) { recent.add(item.id); void markDone('added'); }
  });
  cmd('izzy.inspect', () => needsComponents() && inspector.showForCursor());
  cmd('izzy.search', async () => { const item = await searchCatalog(catalog); if (item) { await openItem(item); } });
  // A tree has no double-click event: two clicks on the same item within half a second count as one, and keep
  // its page in a tab of its own (as a double-click does in the Explorer).
  let lastOpen = { id: '', at: 0 };
  cmd('izzy.openItem', (arg: unknown) => {
    const item = asItem(arg);
    if (!item) { return; }
    const now = Date.now();
    const twice = lastOpen.id === item.id && now - lastOpen.at < 500;
    lastOpen = { id: item.id, at: now };
    return openItem(item, twice);
  });
  cmd('izzy.keepItemOpen', () => keepPreview());
  cmd('izzy.addItem', (arg?: unknown) => addItem(asItem(arg)));
  cmd('izzy.addAtCursor', addAtCursor);
  cmd('izzy.insertBlock', (arg: unknown) => { const item = asItem(arg); return item && insertBlockAtCursor(item); });
  cmd('izzy.newApp', (arg?: unknown) => newApp(asItem(arg)));
  cmd('izzy.addCrud', (uri?: vscode.Uri) => addCrud(uri instanceof vscode.Uri ? uri : undefined));
  const preview = new Preview(context, (line) => izzy.log.info(line));
  context.subscriptions.push(preview);
  cmd('izzy.preview', (arg?: unknown) => preview.show(arg instanceof vscode.Uri ? arg : undefined));
  cmd('izzy.stopPreview', () => preview.stop());
  const themeEditor = new ThemeEditor(context, izzy, account, componentData, preview);
  context.subscriptions.push(themeEditor);
  cmd('izzy.editTheme', () => themeEditor.open());
  cmd('izzy.newPage', (arg?: unknown) => newPage(arg));
  cmd('izzy.newComponent', (arg?: unknown) => newComponent(arg));
  cmd('izzy.addBlockAsPage', (arg?: unknown) => addBlockAsPage(arg));
  cmd('izzy.init', init);
  cmd('izzy.agent', agentFiles);
  cmd('izzy.signIn', () => account.signIn());
  cmd('izzy.signOut', () => account.signOut());
  cmd('izzy.accountMenu', () => account.menu());
  cmd('izzy.installCli', installCli);
  cmd('izzy.showOutput', () => log.show());
  cmd('izzy.copyCommand', async (arg: unknown) => {
    const item = asItem(arg);
    if (!item) { return; }
    await copyText(commandLine(itemCommand(item)));
  });
  cmd('izzy.showGate', (reason: 'pro' | 'account', label?: string) =>
    showGate(account, reason, label ? ({ name: label } as ListItem) : undefined));

  // Agents in VS Code find izzy mcp through VS Code's MCP API. The process reads files on disk,
  // so it won't see unsaved buffers; the CLI's own `izzy agent` covers agents outside VS Code.
  context.subscriptions.push(vscode.lm.registerMcpServerDefinitionProvider('izzy.mcp', {
    provideMcpServerDefinitions: async () => {
      if (!vscode.workspace.isTrusted) { return []; }
      const env = await resolveEnv();
      const inv = izzy.invocation();
      const def = new vscode.McpStdioServerDefinition('IzzyBlazor', inv.command, [...inv.prefix, 'mcp'], { PATH: env.PATH ?? null });
      if (inv.manifestDir) { def.cwd = vscode.Uri.file(inv.manifestDir); }
      return [def];
    },
  }));

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('izzyblazor.cliPath') && checkCli()),
    vscode.workspace.onDidGrantWorkspaceTrust(() => updateProjectContext()),
    vscode.workspace.onDidCreateFiles(() => updateProjectContext()),
  );

  // The walkthrough opens by itself only after a Marketplace install, not a .vsix or an update: open it once here.
  const walkthrough = `${context.extension.id}#izzy.start`;
  cmd('izzy.getStarted', async () => {
    await showGetStartedAgain();
    return vscode.commands.executeCommand('workbench.action.openWalkthrough', walkthrough, false);
  });
  if (!context.globalState.get<boolean>('izzy.walkthroughShown')) {
    await context.globalState.update('izzy.walkthroughShown', true);
    void vscode.commands.executeCommand('workbench.action.openWalkthrough', walkthrough, false);
  }

  // The app first: its folder decides which izzy the checks below ask.
  await updateProjectContext();
  await checkCli();
  await account.refresh();
}

export function deactivate() {}

/**
 * The catalog item a command was given. A button or menu on a catalog row passes the tree's node
 * ({ type: 'item', item }); the item page and other commands pass the item itself; the title bar's
 * New App passes nothing.
 */
function asItem(arg: unknown): ListItem | undefined {
  const a = arg as { type?: string; item?: ListItem; id?: string } | undefined;
  if (a?.type === 'item' && a.item) { return a.item; }
  if (a && typeof a.id === 'string') { return a as ListItem; }
  return undefined;
}

// ---------------------------------------------------------------- setup

let cliChecked = false;
async function checkCli() {
  cliChecked = true;
  const version = await izzy.version();
  setInstalledVersion(version);
  await loadCapabilities(izzy, version, extContext.globalState);
  izzy.log.info(`izzy ${version ?? 'not found'}${version && !hasKindWords() ? ` (components and the Properties view need ${KIND_WORDS_SINCE})` : ''}`);
  const state = !version ? 'missing' : isOlder(version, MIN_CLI) ? 'outdated' : 'ok';
  await vscode.commands.executeCommand('setContext', 'izzy.components', hasKindWords());
  await vscode.commands.executeCommand('setContext', 'izzy.cli', state);
  status.cli = state; status.cliVersion = version; changed();
  if (state === 'ok') { catalog.refresh(); components?.refresh(); }
}

async function updateProjectContext() {
  const projects = await findProjects();
  await vscode.commands.executeCommand('setContext', 'izzy.hasProject', projects.some((p) => p.izzyVersion));
  status.hasProject = projects.some((p) => p.izzyVersion); changed();
  catalog.setHasProject(status.hasProject);
  // izzy runs from the app's folder, so the app's own izzy (its tool manifest) answers. With several apps,
  // one that pins izzy comes first.
  const apps = projects.filter((p) => p.izzyVersion);
  const app = apps.find((p) => findToolManifest(p.root.fsPath)) ?? apps[0];
  if (izzy.setAppDir(app?.root.fsPath) && cliChecked) { await checkCli(); }
}

async function installCli() {
  // A .NET tool. Runs where the workspace runs (WSL, SSH, containers, Codespaces), beside the project.
  const version = await izzy.version();
  const verb = version ? 'update' : 'install';
  // When the app pins its own izzy (.config/dotnet-tools.json), that's the one the extension runs: update it
  // there, not the global one.
  const inv = izzy.invocation();
  const local = inv.local && inv.manifestDir;
  const task = new vscode.Task({ type: 'shell', izzy: 'install' }, vscode.TaskScope.Global, `${verb} izzy${local ? ' (this app\u2019s)' : ''}`, 'IzzyBlazor',
    local
      ? new vscode.ShellExecution('dotnet', ['tool', 'update', 'IzzyBlazor.Cli', '--prerelease'], { cwd: inv.manifestDir })
      : new vscode.ShellExecution('dotnet', ['tool', verb, '--global', 'IzzyBlazor.Cli', '--prerelease']));
  const execution = await vscode.tasks.executeTask(task);
  await new Promise<void>((resolve) => {
    const sub = vscode.tasks.onDidEndTask((e) => { if (e.execution === execution) { sub.dispose(); resolve(); } });
  });
  // Judge the install by whether izzy now answers, not by the task's exit code: dotnet prints
  // first-run notices and PATH advice, and the code isn't always reported for shell tasks.
  const now = await izzy.version();
  if (!now || isOlder(now, MIN_CLI)) {
    const choice = await vscode.window.showErrorMessage(
      now ? `izzy ${now} is older than this extension needs (${MIN_CLI}).` : 'izzy didn\u2019t install. It needs the .NET 10 SDK or later.',
      'Get the .NET SDK', 'Show Log');
    if (choice === 'Get the .NET SDK') { void vscode.env.openExternal(vscode.Uri.parse('https://dot.net/download')); }
    if (choice === 'Show Log') { void vscode.commands.executeCommand('izzy.showOutput'); }
  } else {
    void vscode.window.showInformationMessage(local ? `This app\u2019s izzy is now ${now}. Commit .config/dotnet-tools.json so everyone on the app gets it.` : `izzy ${now} is ready.`);
  }
  await checkCli();
}

// ---------------------------------------------------------------- items

async function openItem(item: ListItem, keep = false) {
  izzy.log.info(`Open item: ${item.kind} ${item.id} (${item.name})`);
  try {
    // describe doesn't always repeat the list's id (components answer with their name only), and every
    // command after this needs it: keep the catalog's id, kind and tier.
    const desc = await izzy.describe(item);
    showItemPage({ ...item, ...desc, id: item.id, kind: item.kind, tier: desc.tier ?? item.tier }, account.state.plan, keep);
  } catch (e) {
    await handleCliError(account, e, item);
  }
}

/** Shows the right prompt before a form for an item the person's tier doesn't reach. */
async function reaches(item: ListItem): Promise<boolean> {
  const plan = account.state.plan;
  if (item.tier === 'pro' && !hasPro(plan)) { await showGate(account, 'pro', item); return false; }
  if (item.tier === 'account' && !isSignedIn(plan)) { return showGate(account, 'account', item); }
  return true;
}

async function collect(desc: ItemDescription, title: string, buildArgs: (v: Values) => string[], cwd: string | undefined, extra?: Parameters<typeof collectWithQuickPick>[1]['before'], submitLabel?: string,
  panel?: Pick<PanelOptions, 'placeholders' | 'actions' | 'defaults'>) {
  if (useQuickPick(desc) && !panel) {
    return collectWithQuickPick(desc, { title, plan: account.state.plan, before: extra });
  }
  // Command-specific questions (name, folder) stay as Quick Pick steps; the item's settings go in the panel.
  const pre: Values = {};
  if (extra?.length) {
    const r = await collectWithQuickPick({ ...desc, parameters: { type: 'object', properties: {} } }, { title, plan: account.state.plan, before: extra });
    if (!r) { return undefined; }
    Object.assign(pre, r);
  }
  const values = await collectWithPanel(desc, {
    title, plan: account.state.plan, initial: pre, submitLabel, cwd,
    args: (v) => buildArgs({ ...pre, ...v }),
    dryRun: (args, token) => izzy.dryRun(args, cwd, token),
    ...panel,
  });
  return values && { ...pre, ...values };
}

/** Dry run → review → apply, again if the files moved under us. Handles the tier exit codes. */
async function dryRunAndReview(args: string[], project: ProjectInfo, label: string, item?: ListItem, needs?: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let cs: ChangeSet;
    try {
      cs = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Preparing ${label}\u2026`, cancellable: true },
        (_p, token) => izzy.dryRun(args, project.root.fsPath, token),
      );
    } catch (e) {
      // A command this izzy doesn't have yet (New Page, New Component): say so, not izzy's parse error.
      if (needs && e instanceof CliError && !e.needsPro && !e.needsAccount
        && /unrecogni[sz]ed|unknown (command|option|argument)|not a valid|required argument|did you mean|no (item|block|page) named|not found in the catalog/i.test(e.stderr + e.message)) {
        izzy.log.warn(e.stderr || e.message);
        const c = await vscode.window.showInformationMessage(`${needs} needs a newer izzy: this one (${status.cliVersion ?? 'unknown'}) doesn\u2019t have it yet.`, 'Update izzy', 'Show Log');
        if (c === 'Update izzy') { void vscode.commands.executeCommand('izzy.installCli'); }
        if (c === 'Show Log') { void vscode.commands.executeCommand('izzy.showOutput'); }
        return;
      }
      if (await handleCliError(account, e, item)) { continue; } // signed in; try again
      return;
    }
    const result = await reviewChanges(cs, {
      root: project.root,
      label,
      shown: formJustSubmitted(),
      rerunWithOverwrite: () => izzy.dryRun([...args, '--overwrite'], project.root.fsPath),
      // Contract 2: izzy writes the previewed changes, adds the packages and records the item.
      applyWithIzzy: has(F.expect) ? async (preview, overwrite) => {
        try {
          await izzy.json<ChangeSet>(applyArgs([...args, ...(overwrite ? ['--overwrite'] : [])], preview), { cwd: project.root.fsPath });
          return 'written';
        } catch (e) {
          if (e instanceof CliError && e.code === EXIT_STALE) { return 'stale'; }
          await handleCliError(account, e, item);
          return 'failed';
        }
      } : undefined,
    });
    if (result === 'applied') { void markDone('added'); }
    if (result !== 'stale') { return; }
  }
}

async function addItem(item?: ListItem, at?: { file: string; line: number }) {
  item ??= await searchCatalog(catalog);
  if (!item) { return; }
  izzy.log.info(`Add ${item.id}: tier ${item.tier}, signed in as ${account.state.plan}`);
  if (!(await reaches(item))) { izzy.log.info(`Add ${item.id}: stopped at the tier prompt`); return; }
  const project = await pickProject({ requireIzzy: true });
  if (!project) { izzy.log.info(`Add ${item.id}: no IzzyBlazor app chosen or found (${(await findProjects()).map((p) => `${p.name}=${p.izzyVersion ?? 'no IzzyBlazor'}`).join(', ') || 'no .csproj'})`); return; }
  izzy.log.info(`Add ${item.id}: app ${project.name} (IzzyBlazor ${project.izzyVersion})`);
  const desc = await izzy.describe(item).catch((e) => { void handleCliError(account, e, item); return undefined; });
  if (!desc) { return; }
  izzy.log.info(`Add ${item.id}: ${Object.keys(desc.parameters.properties).length} settings, ${useQuickPick(desc) ? 'Quick Pick' : 'panel'} form`);

  const buildArgs = (v: Values) => [
    'add', ...itemWords(desc), ...settingFlags(desc, v), '--project', project.csproj.fsPath,
    ...(at ? ['--at', `${at.file}:${at.line}`] : []),
  ];
  const values = await collect(desc, at ? `Add ${desc.name} at line ${at.line}` : `Add ${desc.name}`, buildArgs, project.root.fsPath);
  if (!values) { return; }
  await dryRunAndReview(buildArgs(values), project, desc.name, item);
}

async function addAtCursor() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !editor.document.fileName.endsWith('.razor')) {
    void vscode.window.showInformationMessage('Open a .razor file and place the cursor where the component or block should go.');
    return;
  }
  const project = await pickProject({ requireIzzy: true, uri: editor.document.uri });
  if (!project || !editor.document.uri.fsPath.startsWith(project.root.fsPath)) {
    void vscode.window.showInformationMessage('This file isn’t part of an IzzyBlazor app in this folder.');
    return;
  }
  if (inCodeBlock(editor.document, editor.selection.active)) {
    void vscode.window.showWarningMessage('The cursor is inside @code. Move it into the markup first.');
    return;
  }
  // One picker for both, like Xcode's Library: components you used lately first, then all components,
  // then blocks. Typing filters across all of them.
  const all = await catalog.all();
  const comps = hasKindWords() ? all.filter((i) => i.kind === 'component').sort((a, b) => a.name.localeCompare(b.name)) : [];
  const blocks = all.filter((i) => i.kind === 'block' || i.kind === 'section');
  const recentComps = recent.ids().map((id) => comps.find((c) => c.id === id)).filter((c): c is ListItem => !!c);
  type Pick = vscode.QuickPickItem & { i?: ListItem };
  const row = (i: ListItem): Pick => ({ label: i.name, description: [i.category, i.tier === 'pro' ? 'Pro' : undefined].filter(Boolean).join(' · '), detail: i.summary, i });
  const sep = (label: string): Pick => ({ label, kind: vscode.QuickPickItemKind.Separator });
  const picks: Pick[] = [
    ...(recentComps.length ? [sep('Recent'), ...recentComps.map(row)] : []),
    ...(comps.length ? [sep('Components'), ...comps.filter((c) => !recentComps.includes(c)).map(row)] : []),
    ...(blocks.length ? [sep('Blocks'), ...blocks.map(row)] : []),
  ];
  const pick = await vscode.window.showQuickPick(picks, {
    title: `Insert at line ${editor.selection.active.line + 1}`,
    placeHolder: comps.length ? 'Type to find a component or block' : 'Type to find a block',
    matchOnDescription: true, matchOnDetail: true,
  });
  if (!pick?.i) { return; }
  if (pick.i.kind === 'component') {
    const item = pick.i;
    if (await insertComponent(izzy, item, false, (e) => handleCliError(account, e, item))) { recent.add(item.id); void markDone('added'); }
    return;
  }
  const spot = safeLine(editor.document, editor.selection.active.line);
  noteMoved(spot.movedOut);
  const file = path.relative(project.root.fsPath, editor.document.uri.fsPath).split(path.sep).join('/');
  await addItem(pick.i, { file, line: spot.line + 1 });
}

/** A block at the cursor's line in the open .razor page: the block's settings form, with --at fixed. */
async function insertBlockAtCursor(item: ListItem) {
  const editor = await razorEditor();
  // No page to insert into: the + still works, as Add to App (its form asks which page).
  if (!editor) { return addItem(item); }
  const project = await pickProject({ requireIzzy: true, uri: editor.document.uri });
  if (!project || !editor.document.uri.fsPath.startsWith(project.root.fsPath)) { return addItem(item); }
  if (inCodeBlock(editor.document, editor.selection.active)) {
    void vscode.window.showWarningMessage('The cursor is inside @code. Move it into the markup to place a block.');
    return;
  }
  if (editor.document.isDirty) { await editor.document.save(); } // izzy reads the page from disk for blocks
  const spot = safeLine(editor.document, editor.selection.active.line);
  noteMoved(spot.movedOut);
  const file = path.relative(project.root.fsPath, editor.document.uri.fsPath).split(path.sep).join('/');
  await addItem(item, { file, line: spot.line + 1 });
}

async function newApp(item?: ListItem) {
  if (!item) {
    const starters = (await catalog.all()).filter((i) => i.kind === 'starter' || i.kind === 'kit');
    const pick = await vscode.window.showQuickPick(
      starters.map((i) => ({ label: i.name, description: i.tier === 'pro' ? 'Pro' : i.tier === 'free' ? 'No account' : undefined, detail: i.summary, i })),
      { title: 'New IzzyBlazor app: choose a starter or app kit' },
    );
    item = pick?.i;
  }
  if (!item || !(await reaches(item))) { return; }
  const desc = await izzy.describe(item).catch((e) => { void handleCliError(account, e, item); return undefined; });
  if (!desc) { return; }

  // The settings page asks for the name and location itself, so they can be fixed before creating.
  if (!useQuickPick(desc)) { return newAppPanel(item, desc); }
  const folder = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Create the App Here', title: 'Where should the app go?' });
  if (!folder?.[0]) { return; }
  const parent = folder[0].fsPath;

  const nameStep = textStep('Name', 'The app’s name. It becomes the project and folder name.',
    (v) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(v) ? undefined : 'Use letters, digits, dots and underscores, starting with a letter.'), 'MyApp');
  const buildArgs = (v: Values) => {
    const { Name, ...settings } = v;
    return ['new', desc.kind, desc.id, '-n', String(Name ?? 'MyApp'), '-o', path.join(parent, String(Name ?? 'MyApp')), ...settingFlags(desc, settings)];
  };
  const values = await collect(desc, `New app from ${desc.name}`, buildArgs, parent, [nameStep], 'Create App\u2026');
  if (!values) { return; }
  await createApp(item, values, parent, buildArgs(values));
}

/** New App as one page: the app's name and location first, then the starter's settings, then what it creates. */
async function newAppPanel(item: ListItem, desc: ItemDescription) {
  const lastParent = extContext.globalState.get<string>('izzy.newAppParent');
  const defaultParent = lastParent ?? (vscode.workspace.workspaceFolders?.[0] ? path.dirname(vscode.workspace.workspaceFolders[0].uri.fsPath) : os.homedir());
  const own: Record<string, SettingSchema> = {
    Name: { type: 'string', title: 'Name', description: 'The app\u2019s name. It becomes the project and folder name.', pattern: '[A-Za-z_][A-Za-z0-9_.]*', 'x-priority': 'important', 'x-required': true } as SettingSchema,
    Location: { type: 'string', title: 'Location', description: 'The app\u2019s folder is made inside this one.', default: defaultParent, 'x-priority': 'important', 'x-required': true, 'x-format': 'folder' } as SettingSchema,
  };
  const withOwn = { ...desc, parameters: { ...desc.parameters, properties: { ...own, ...desc.parameters.properties } } } as ItemDescription;
  const buildArgs = (v: Values) => {
    const { Name, Location, ...settings } = v;
    const name = String(Name ?? '');
    const parent = String(Location || defaultParent);
    return ['new', desc.kind, desc.id, '-n', name, '-o', name ? path.join(parent, name) : '', ...settingFlags(desc, settings)];
  };
  const values = await collectWithPanel(withOwn, {
    title: 'New App', subtitle: `${desc.name}: ${desc.summary}`, plan: account.state.plan, submitLabel: 'Create App\u2026',
    initial: { Location: defaultParent },
    args: buildArgs,
    ready: (v) => (!v.Name ? 'Give the app a name to see what it will create.' : undefined),
    dryRun: (args, token) => izzy.dryRun(args, String(defaultParent), token),
  });
  if (!values) { return; }
  const parent = String(values.Location || defaultParent);
  void extContext.globalState.update('izzy.newAppParent', parent);
  await createApp(item, values, parent, buildArgs(values));
}

async function createApp(item: ListItem, values: Values, parent: string, args: string[]) {

  // A new folder has nothing to clobber, so the review is a file list and izzy writes the files.
  let cs: ChangeSet;
  try { cs = await izzy.dryRun(args, parent); } catch (e) { await handleCliError(account, e, item); return; }
  const target = path.join(parent, String(values.Name));
  const ok = await vscode.window.showInformationMessage(
    `Create ${values.Name} with ${cs.creates.length} files?`,
    { modal: true, detail: [`Folder: ${target}`, ...cs.warnings.map(unwrap)].join('\n\n') },
    'Create App',
  );
  if (!ok) { return; }
  // Contract 2: the same ports and ids as the preview, and izzy refuses if anything differs from it.
  const run = has(F.expect) ? applyArgs(args, cs) : args;
  const code = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Creating ${values.Name}…`, cancellable: true },
    (_p, token) => izzy.stream(run, parent, token));
  if (code === EXIT_STALE) {
    void vscode.window.showInformationMessage(`Something in ${parent} changed since the preview, so nothing was written. Create the app again to see the new changes.`);
    return;
  }
  if (code !== 0) {
    const created = await vscode.workspace.fs.stat(vscode.Uri.file(target)).then(() => true, () => false);
    const choice = await vscode.window.showErrorMessage(
      created ? `${values.Name} was created, but a step after that failed (restoring packages or building). The log has the details.` : 'izzy couldn\u2019t create the app. The log has the details.',
      ...(created ? ['Open Folder', 'Show Log'] : ['Show Log']));
    if (choice === 'Show Log') { void vscode.commands.executeCommand('izzy.showOutput'); }
    if (choice === 'Open Folder') { void vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target)); }
    return;
  }
  const open = await vscode.window.showInformationMessage(`${values.Name} is ready.`, 'Open Folder', 'Add to Workspace');
  if (open === 'Open Folder') { void vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target)); }
  if (open === 'Add to Workspace') { vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, { uri: vscode.Uri.file(target) }); }
}

/** "TeamMember" → "team member". */
function wordsOf(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase();
}

/** English plurals, enough for model names: Activity → Activities, Box → Boxes, Person → People. */
function pluralOf(name: string): string {
  const irregular: Record<string, string> = { Person: 'People', Child: 'Children', Man: 'Men', Woman: 'Women', Mouse: 'Mice', Datum: 'Data' };
  const tail = /[A-Z][a-z0-9]*$/.exec(name)?.[0] ?? name;
  const head = name.slice(0, name.length - tail.length);
  if (irregular[tail]) { return head + irregular[tail]; }
  if (/[^aeiou]y$/i.test(tail)) { return head + tail.slice(0, -1) + 'ies'; }
  if (/(s|x|z|ch|sh)$/i.test(tail)) { return head + tail + 'es'; }
  return head + tail + 's';
}

/** Asks for a model's name and writes Models/<Name>.cs with an Id and a Name, in the app's namespace. */
async function writeModel(project: ProjectInfo, taken: string[] = []): Promise<{ name: string; uri: vscode.Uri } | undefined> {
  const name = await vscode.window.showInputBox({
    title: 'New model',
    prompt: 'The model\u2019s name, in the singular, such as Customer or Order. It gets an Id and a Name; add the rest yourself.',
    validateInput: (v) => (!/^[A-Z][A-Za-z0-9_]*$/.test(v) ? 'Start with a capital letter; use letters, digits and underscores.'
      : taken.includes(v) ? `The app already has a ${v} model.` : undefined),
  });
  if (!name) { return undefined; }
  const csproj = Buffer.from(await vscode.workspace.fs.readFile(project.csproj)).toString('utf8');
  const root = /<RootNamespace>([^<]+)<\/RootNamespace>/.exec(csproj)?.[1] ?? path.basename(project.csproj.fsPath, '.csproj').replace(/[^\w.]/g, '_');
  const uri = vscode.Uri.joinPath(project.root, 'Models', `${name}.cs`);
  try { await vscode.workspace.fs.stat(uri); void vscode.window.showWarningMessage(`Models/${name}.cs already exists.`); return undefined; } catch { /* new */ }
  const text = `namespace ${root}.Models;\n\npublic class ${name}\n{\n    public int Id { get; set; }\n\n    public string Name { get; set; } = "";\n}\n`;
  await vscode.workspace.fs.writeFile(uri, Buffer.from(text, 'utf8'));
  izzy.log.info(`Pages for a Model: made Models/${name}.cs.`);
  return { name, uri };
}

/** A starting model class, opened for adding properties, then on to its pages. */
async function createModel(project: ProjectInfo) {
  const made = await writeModel(project);
  if (!made) { return; }
  const { name, uri } = made;
  await vscode.window.showTextDocument(uri);
  const next = await vscode.window.showInformationMessage(`Made Models/${name}.cs. Add the properties your pages need, then make the pages.`, 'Make the Pages\u2026');
  if (next) { await addCrud(uri); }
}

async function addCrud(uri?: vscode.Uri) {
  const project = await pickProject({ requireIzzy: true, uri });
  if (!project) { return; }
  const models = await findModelClasses(project);
  if (!models.length) {
    const c = await vscode.window.showInformationMessage('Pages for a Model needs a model class.', {
      modal: true,
      detail: 'It makes pages from a C# class or record in your app that has an Id property, such as a Customer with an Id and a Name. This app doesn\u2019t have one yet.\n\nCreate a Model makes one in a Models folder for you to add properties to.',
    }, 'Create a Model\u2026');
    if (c) { await createModel(project); }
    return;
  }
  const fromFile = uri ? models.find((m) => m.uri.toString() === uri.toString()) : undefined;
  const plan = account.state.plan;
  // izzy describes add crud's settings (related records, names, store, render mode and more): ask for all of
  // them, as other forms do, with the model first. The fixed steps below are for an izzy that doesn't.
  const model = fromFile?.name ?? models[0].name;
  // izzy alpha.31 works out each setting's default for the model in this app (its plural, route, store...).
  const forModel = has(F.crudDefaults);
  const describeFor = (m: string) => izzy.json<ItemDescription>(['describe', 'crud', '--model', m, '--project', project.csproj.fsPath], { cwd: project.root.fsPath });
  const crud = await (forModel ? describeFor(model) : izzy.describe({ id: 'crud', kind: 'recipe' }, project.root.fsPath)).catch(() => undefined);
  if (crud?.parameters?.properties && Object.keys(crud.parameters.properties).length) {
    const own: Record<string, SettingSchema> = {
      Model: { type: 'string', title: 'Model', enum: models.map((m) => m.name), default: model, 'x-priority': 'important',
        description: 'The C# class or record the pages are for.' } as SettingSchema,
    };
    // The model list comes first and is the extension's own, even if izzy's settings name one too.
    // izzy's examples name a Customer model; beside the chosen model they read as the defaults, which the
    // fields now show as placeholders instead.
    const rest = Object.fromEntries(Object.entries(crud.parameters.properties).filter(([k]) => k.toLowerCase() !== 'model')
      .map(([k, p]): [string, SettingSchema] => [k, p.description ? { ...p, description: p.description.replace(/\s*\((?:such as |e\.g\. )?Customers?\)/g, '') } : p])
      // Names that follow the model show as placeholders, so they change with it and stay izzy's when left empty.
      .map(([k, p]: [string, SettingSchema]) => [k, forModel && typeof p.default === 'string' && !p.enum ? { ...p, default: undefined } : p]));
    const withModel = { ...crud, parameters: { ...crud.parameters, properties: { ...own, ...rest } } } as ItemDescription;
    // Each model's settings as izzy describes them for it: its defaults differ (a model with no DbSet gets the
    // Memory store, the others Ef), so the form follows the chosen model and the command leaves out only that
    // model's defaults.
    const described = new Map<string, ItemDescription>([[model, crud]]);
    const asking = new Map<string, Promise<ItemDescription>>([[model, Promise.resolve(crud)]]);
    const describeModel = (m: string) => {
      if (!asking.has(m)) { asking.set(m, describeFor(m).then((d) => { described.set(m, d); return d; })); }
      return asking.get(m)!;
    };
    const settingsOnly = (d: ItemDescription) => Object.entries(d.parameters.properties).filter(([k]) => k.toLowerCase() !== 'model');
    const build = (v: Values) => {
      const { Model, ...rest } = v;
      const m = String(Model ?? model);
      // Until izzy has described this model, every value is sent, so none is left to another model's default.
      const d = forModel ? described.get(m) : crud;
      const props = Object.fromEntries(settingsOnly(d ?? crud).map(([k, p]) => [k, d ? p : { ...p, default: undefined }]));
      return ['add', 'crud', m, ...settingFlags({ ...crud, parameters: { ...crud.parameters, properties: props } }, rest), '--project', project.csproj.fsPath];
    };
    // Names follow the chosen model (Activity: Activities, activity, /activities), so the fields show what
    // izzy will use when they're left empty.
    const key = (re: RegExp) => Object.keys(rest).find((k) => re.test(k));
    const defaultsOf = async (m: string, choices: boolean) => Object.fromEntries(settingsOnly(await describeModel(m))
      // An empty text default is kept, so a placeholder from the last model is cleared.
      .filter(([, p]) => p.default !== undefined && p.default !== null
        && (choices ? (!!p.enum || p.type === 'boolean') && p.default !== '' : typeof p.default === 'string' && !p.enum))
      .map(([k, p]) => [k, choices ? p.default as string | boolean | number : String(p.default)]));
    const defaults = forModel ? (v: Values) => defaultsOf(String(v.Model ?? model), true) : undefined;
    const placeholders = (v: Values) => {
      const m = String(v.Model ?? model);
      if (forModel) { return defaultsOf(m, false).then((x) => x as Record<string, string>).catch(() => ({})); }
      const out: Record<string, string> = {};
      const plural = pluralOf(m), words = wordsOf(m);
      for (const [re, val] of [[/^name$/i, plural], [/^plural$/i, wordsOf(plural)], [/^singular$/i, words], [/^(route|path)$/i, `/${wordsOf(plural).replace(/ /g, '-')}`]] as const) {
        const k = key(re); if (k) { out[k] = val; }
      }
      return out;
    };
    const names = models.map((m) => m.name);
    const actions = { newModel: { field: 'Model', label: 'New model\u2026', run: async () => {
      const made = await writeModel(project, names);
      if (made) { names.push(made.name); }
      return made?.name;
    } } };
    const chosen = await collect(withModel, 'Pages for a Model', build, project.root.fsPath, undefined, 'Review Changes', { placeholders, actions, defaults });
    if (!chosen) { return; }
    if (forModel) { await describeModel(String(chosen.Model ?? model)).catch(() => undefined); }
    await dryRunAndReview(build(chosen), project, `${chosen.Model ?? model} pages`);
    return;
  }
  const values = await collectWithQuickPick(
    { id: 'crud', name: 'Page for a model', kind: 'page', category: '', tier: 'free', summary: '', proChoices: {}, components: [], modes: {}, accessibility: [], parameters: { type: 'object', properties: {} } },
    {
      title: 'Add a page for a model',
      plan,
      initial: fromFile ? { Model: fromFile.name } : undefined,
      before: [
        ...(fromFile ? [] : [choiceStep('Model', 'Which model?', models.map((m) => ({ label: m.name, id: m.name, description: vscode.workspace.asRelativePath(m.uri) })))]),
        choiceStep('Mode', 'What to generate', [
          { label: 'Grid', id: 'Grid', detail: 'One page with a grid that adds, edits and deletes records.' },
          { label: 'Pages', id: 'Pages', description: hasPro(plan) ? (plan === 'preview' ? 'Pro preview' : undefined) : 'Pro', detail: 'List, detail and form pages.' },
        ]),
        choiceStep('Store', 'Where records are kept', [
          { label: 'Database', id: 'Ef', detail: 'Entity Framework, through the app’s DbContext.' },
          { label: 'Memory', id: 'Memory', detail: 'Kept in memory until the app stops. Good for trying it out.' },
          { label: 'Web API', id: 'Http', description: hasPro(plan) ? (plan === 'preview' ? 'Pro preview' : undefined) : 'Pro', detail: 'Over HTTP, so the pages can run in the browser (WebAssembly or Auto).' },
        ]),
        choiceStep('Render', 'How the pages run', [
          { label: 'The app\u2019s default', id: '', detail: 'As izzy chooses for the store.' },
          { label: 'Server', id: 'Server', detail: 'Over a circuit. Needs a store on the server (Database or Memory).' },
          { label: 'WebAssembly', id: 'WebAssembly', detail: 'In the browser. Needs the Web API store.' },
          { label: 'Auto', id: 'Auto', detail: 'Server first, then the browser. Needs the Web API store.' },
        ]),
        textStep('Route', 'The page’s address, such as /customers. Leave empty to use the plural name.', (v) => (v === '' || v.startsWith('/') ? undefined : 'Start the route with /.')),
      ],
    },
  );
  if (!values) { return; }
  if (values.Mode === 'Pages' && !hasPro(plan)) { await showGate(account, 'pro', { name: 'Pages mode' } as ListItem); return; }
  if (values.Store === 'Http' && !hasPro(plan)) { await showGate(account, 'pro', { name: 'The Web API store' } as ListItem); return; }
  if (/WebAssembly|Auto/.test(String(values.Render ?? '')) && values.Store !== 'Http') {
    void vscode.window.showWarningMessage(`${values.Render} pages run in the browser, so they need the Web API store. Choose Web API, or Server.`);
    return;
  }
  const args = ['add', 'crud', String(values.Model), '--mode', String(values.Mode), '--store', String(values.Store), '--project', project.csproj.fsPath,
    ...(values.Render ? ['--render', String(values.Render)] : []),
    ...(values.Route ? ['--route', String(values.Route)] : [])];
  await dryRunAndReview(args, project, `${values.Model} page`);
}

// ---------------------------------------------------------------- New Page, New Component

/** The folder a new file goes in: the folder right-clicked in the Explorer, else the app's usual one. */
async function targetFolder(project: ProjectInfo, arg: unknown, kind: 'page' | 'component'): Promise<string> {
  const rel = (u: vscode.Uri) => path.relative(project.root.fsPath, u.fsPath).split(path.sep).join('/');
  if (arg instanceof vscode.Uri && arg.fsPath.startsWith(project.root.fsPath)) {
    try {
      const st = await vscode.workspace.fs.stat(arg);
      return rel(st.type & vscode.FileType.Directory ? arg : vscode.Uri.file(path.dirname(arg.fsPath)));
    } catch { /* fall through */ }
  }
  const candidates = kind === 'page' ? ['Components/Pages', 'Pages'] : ['Components', 'Shared', 'Components/Shared'];
  for (const c of candidates) {
    try { await vscode.workspace.fs.stat(vscode.Uri.joinPath(project.root, c)); return c; } catch { /* next */ }
  }
  return candidates[0];
}

const PASCAL = (v: string) => (/^[A-Z][A-Za-z0-9_]*$/.test(v) ? undefined : 'Use a name like OrderList: letters and digits, starting with a capital letter.');
const kebabRoute = (name: string) => '/' + name.replace(/Page$/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

async function projectFrom(arg: unknown): Promise<ProjectInfo | undefined> {
  const p = (arg as { project?: ProjectInfo } | undefined)?.project;
  if (p) { return p; }
  return pickProject({ requireIzzy: true, uri: arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri });
}

async function newPage(arg?: unknown) {
  const project = await projectFrom(arg);
  if (!project) { return; }
  const folder = await targetFolder(project, arg, 'page');
  // A folder the person chose is always sent. The default one isn't, for a WebAssembly or Auto page: izzy puts
  // those in the .Client project, and refuses Components/Pages of the server project.
  const chosen = arg instanceof vscode.Uri;
  const folderArgs = (mode: string) => (chosen || !/WebAssembly|Auto/.test(mode) ? ['--folder', folder] : []);
  const layouts = (await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*Layout.razor'), '**/{bin,obj}/**', 50))
    .map((u) => path.basename(u.fsPath, '.razor')).sort();
  const plan = account.state.plan;
  if (vscode.workspace.getConfiguration('izzyblazor').get<string>('formStyle', 'auto') !== 'quickPick') {
    return newPagePanel(project, folder, layouts, folderArgs);
  }
  const routeStep: Step = (ctx) => textStep('Route', 'The page\u2019s address. It must start with /.',
    (v) => (v.startsWith('/') ? undefined : 'Start the route with /.'), kebabRoute(String(ctx.values.Name ?? '')))(ctx);
  const values = await collectWithQuickPick(
    { id: 'page', name: 'New page', kind: 'page', category: '', tier: 'free', summary: '', proChoices: {}, components: [], modes: {}, accessibility: [], parameters: { type: 'object', properties: {} } },
    {
      title: `New page in ${folder}`,
      plan,
      before: [
        textStep('Name', 'The page\u2019s name, such as Orders. It becomes the file name.', PASCAL),
        routeStep,
        choiceStep('Mode', 'How it renders', [
          { label: 'The app\u2019s default', id: '', detail: 'No @rendermode: the page renders as the app does.' },
          { label: 'Static', id: 'Static', detail: 'Rendered on the server, no circuit. Works with JavaScript off.' },
          { label: 'Interactive Server', id: 'InteractiveServer', detail: 'Live over a SignalR circuit.' },
          { label: 'Interactive WebAssembly', id: 'InteractiveWebAssembly', detail: 'Runs in the browser.' },
          { label: 'Interactive Auto', id: 'InteractiveAuto', detail: 'Server first, then WebAssembly once it has loaded.' },
        ]),
        ...(layouts.length > 1 ? [choiceStep('Layout', 'Which layout', [
          { label: 'The app\u2019s default', id: '', detail: 'No @layout.' },
          ...layouts.map((l) => ({ label: l, id: l })),
        ])] : []),
        choiceStep('Nav', 'Add it to the app\u2019s navigation?', [
          { label: 'Yes', id: 'yes', detail: 'Adds a link to the app\u2019s nav (AppShell or NavMenu).' },
          { label: 'No', id: '' },
        ]),
      ],
    },
  );
  if (!values) { return; }
  const args = ['add', 'page', '--name', String(values.Name), '--route', String(values.Route), ...folderArgs(String(values.Mode ?? '')), '--project', project.csproj.fsPath,
    ...(values.Mode ? ['--mode', String(values.Mode)] : []),
    ...(values.Layout ? ['--layout', String(values.Layout)] : []),
    ...(values.Nav ? ['--nav'] : [])];
  await dryRunAndReview(args, project, `${values.Name} page`, undefined, 'New Page');
}

const MODES: [string, string][] = [['The app\u2019s default', ''], ['Static', 'Static'], ['Interactive Server', 'InteractiveServer'],
  ['Interactive WebAssembly', 'InteractiveWebAssembly'], ['Interactive Auto', 'InteractiveAuto']];
const DEFAULT_LAYOUT = 'The app\u2019s default';

/**
 * New Page as one settings page, with a sentence saying what it will make and the files izzy would create
 * and change, updated as you type. Its questions don't depend on each other, so one page beats steps.
 */
/** A folder in the app: typed relative to it, or chosen with Browse. */
function folderSetting(folder: string, what: string): SettingSchema {
  return { type: 'string', title: 'Folder', default: folder, description: `Where the ${what} goes, relative to the app, such as ${folder}. Browse to choose another.`,
    'x-format': 'folder', 'x-relative': true, 'x-priority': 'important', 'x-required': true } as unknown as SettingSchema;
}

/** The folder as izzy wants it: relative to the app, with forward slashes; an error when it's outside. */
function appFolder(project: ProjectInfo, value: unknown): { folder?: string; error?: string } {
  const v = String(value ?? '').trim().replace(/\\/g, '/');
  if (!v) { return { error: 'Choose a folder for it.' }; }
  const rel = path.isAbsolute(v) ? path.relative(project.root.fsPath, v).split(path.sep).join('/') : v.replace(/^\.\//, '').replace(/\/+$/, '');
  if (rel.startsWith('..')) { return { error: 'Choose a folder inside the app.' }; }
  return { folder: rel || '.' };
}

async function newPagePanel(project: ProjectInfo, folder: string, layouts: string[], folderArgs: (mode: string) => string[]) {
  const plan = account.state.plan;
  const props: Record<string, SettingSchema> = {
    Name: { type: 'string', title: 'Name', description: 'Becomes the file name, such as Orders.razor.', pattern: '[A-Z][A-Za-z0-9_]*', 'x-priority': 'important', 'x-required': true } as SettingSchema,
    Folder: folderSetting(folder, 'page'),
    Route: { type: 'string', title: 'Route', description: 'The page\u2019s address. Leave it empty to use one made from the name.', pattern: '/.*', 'x-priority': 'important' } as SettingSchema,
    Mode: { type: 'string', title: 'Render mode', enum: MODES.map(([l]) => l), default: MODES[0][0], description: 'How the page renders. The app\u2019s default adds no @rendermode.', 'x-priority': 'important' },
    ...(layouts.length > 1 ? { Layout: { type: 'string', title: 'Layout', enum: [DEFAULT_LAYOUT, ...layouts], default: DEFAULT_LAYOUT, 'x-priority': 'important' } as SettingSchema } : {}),
    Nav: { type: 'boolean', title: 'Add a link to the app\u2019s navigation', default: true, 'x-priority': 'important' },
  };
  const desc = { id: 'page', name: 'New page', kind: 'page', category: '', tier: 'free', summary: `A new .razor page with a page title and a Container, ready for components. For a page that lists, shows and edits a model's records, use Pages for a Model.`, proChoices: {}, components: [], modes: {}, accessibility: [], parameters: { type: 'object', properties: props } } as unknown as ItemDescription;
  const route = (v: Values) => String(v.Route || (v.Name ? kebabRoute(String(v.Name)) : ''));
  const id = (pairs: [string, string][], label: unknown) => pairs.find(([l]) => l === label)?.[1] ?? '';
  // A folder other than the usual one is always sent; the usual one as before (not for WebAssembly or Auto).
  const pageFolder = (v: Values) => {
    const f = appFolder(project, v.Folder ?? folder).folder ?? folder;
    return f !== folder ? ['--folder', f] : folderArgs(id(MODES, v.Mode));
  };
  const args = (v: Values) => ['add', 'page', '--name', String(v.Name ?? ''), '--route', route(v), ...pageFolder(v), '--project', project.csproj.fsPath,
    ...(id(MODES, v.Mode) ? ['--mode', id(MODES, v.Mode)] : []),
    ...(v.Layout && v.Layout !== DEFAULT_LAYOUT ? ['--layout', String(v.Layout)] : []),
    ...(v.Nav === true || v.Nav === undefined ? ['--nav'] : [])];
  const values = await collectWithPanel(desc, {
    title: 'New Page', plan, submitLabel: 'Review Changes', initial: { Nav: true, Folder: folder }, cwd: project.root.fsPath,
    args,
    dryRun: (a, token) => izzy.dryRun(a, project.root.fsPath, token),
    ready: (v) => (!v.Name ? 'Give the page a name to see what it will create.' : PASCAL(String(v.Name)) ?? appFolder(project, v.Folder ?? folder).error),
    intent: (v) => {
      if (!v.Name) { return ''; }
      const mode = v.Mode && v.Mode !== MODES[0][0] ? String(v.Mode).toLowerCase() : '';
      const nav = v.Nav === false ? '' : ', with a link in the navigation';
      return `${appFolder(project, v.Folder ?? folder).folder ?? folder}/${v.Name}.razor: a ${mode ? `${mode} ` : ''}page at ${route(v)}${nav}.`;
    },
    explainError: (e) => (e instanceof CliError && /unrecogni[sz]ed|unknown (command|option|argument)|not a valid|required argument|did you mean/i.test(e.stderr + e.message)
      ? `This izzy (${status.cliVersion ?? 'unknown'}) can\u2019t make pages yet. Update izzy, then try again.` : undefined),
  });
  if (!values) { return; }
  await dryRunAndReview(args(values), project, `${values.Name} page`, undefined, 'New Page');
}

async function newComponent(arg?: unknown) {
  const project = await projectFrom(arg);
  if (!project) { return; }
  const folder = await targetFolder(project, arg, 'component');
  if (vscode.workspace.getConfiguration('izzyblazor').get<string>('formStyle', 'auto') === 'quickPick') {
    const name = await vscode.window.showInputBox({
      title: `New component in ${folder}`,
      prompt: 'The component\u2019s name, such as OrderCard. It becomes the file name and the tag.',
      validateInput: PASCAL,
    });
    if (!name) { return; }
    const args = ['add', 'razor', '--name', name, '--folder', folder, '--project', project.csproj.fsPath];
    await dryRunAndReview(args, project, `${name} component`, undefined, 'New Component');
    return;
  }
  // The form: a name and a folder. izzy's add razor takes those two today; more options (parameters, child
  // content, a type parameter, code-behind, scoped CSS) join the form once izzy describes them.
  const props: Record<string, SettingSchema> = {
    Name: { type: 'string', title: 'Name', description: 'Becomes the file name and the tag, such as OrderCard.razor and <OrderCard />.', pattern: '[A-Z][A-Za-z0-9_]*', 'x-priority': 'important', 'x-required': true } as SettingSchema,
    Folder: folderSetting(folder, 'component'),
  };
  const desc = { id: 'razor', name: 'New component', kind: 'page', category: '', tier: 'free', summary: 'A .razor component without a route, to use as a tag in your pages.', proChoices: {}, components: [], modes: {}, accessibility: [], parameters: { type: 'object', properties: props } } as unknown as ItemDescription;
  const args = (v: Values) => ['add', 'razor', '--name', String(v.Name ?? ''), '--folder', appFolder(project, v.Folder ?? folder).folder ?? folder, '--project', project.csproj.fsPath];
  const values = await collectWithPanel(desc, {
    title: 'New Component', plan: account.state.plan, submitLabel: 'Review Changes', initial: { Folder: folder }, cwd: project.root.fsPath,
    args,
    dryRun: (a, token) => izzy.dryRun(a, project.root.fsPath, token),
    ready: (v) => (!v.Name ? 'Give the component a name to see what it will create.' : PASCAL(String(v.Name)) ?? appFolder(project, v.Folder ?? folder).error),
    intent: (v) => (v.Name ? `${appFolder(project, v.Folder ?? folder).folder ?? folder}/${v.Name}.razor, used as <${v.Name} />.` : ''),
    explainError: (e) => (e instanceof CliError && /unrecogni[sz]ed|unknown (command|option|argument)|not a valid|required argument|did you mean/i.test(e.stderr + e.message)
      ? `This izzy (${status.cliVersion ?? 'unknown'}) can\u2019t make components yet. Update izzy, then try again.` : undefined),
  });
  if (!values) { return; }
  await dryRunAndReview(args(values), project, `${values.Name} component`, undefined, 'New Component');
}

/** A block from the catalog as its own page: pick one, then the block's own form and review. */
async function addBlockAsPage(arg?: unknown) {
  const blocks = (await catalog.all()).filter((i) => i.kind === 'block' || i.kind === 'section');
  const pick = await vscode.window.showQuickPick(
    blocks.map((i) => ({ label: i.name, description: [i.category, tierLabel(i)].filter(Boolean).join(' \u00b7 '), detail: i.summary, i })),
    { title: 'Add a block as a page', matchOnDescription: true, matchOnDetail: true },
  );
  if (pick) { await addItem(pick.i); }
  void arg;
}

async function init() {
  const project = await pickProject({ requireIzzy: false });
  if (!project) { return; }
  if (project.izzyVersion) {
    void vscode.window.showInformationMessage(`${project.name} already uses IzzyBlazor ${project.izzyVersion}.`);
    return;
  }
  const values = await collectWithQuickPick(
    { id: 'init', name: 'Set up IzzyBlazor', kind: 'page', category: '', tier: 'free', summary: '', proChoices: {}, components: [], modes: {}, accessibility: [], parameters: { type: 'object', properties: {} } },
    {
      title: `Set up IzzyBlazor in ${project.name}`,
      plan: account.state.plan,
      before: [
        // TODO(cli): presets and brands as data (describe for init) instead of hard-coded choices.
        choiceStep('Preset', 'The starting look', ['Standard', 'Compact', 'Soft', 'Editorial'].map((p) => ({ label: p, id: p.toLowerCase() }))),
        textStep('Brand', 'Brand color, such as blue or #2563eb. Leave empty for the default.'),
        choiceStep('Interactivity', 'Render mode for new pages', [
          { label: 'None', id: 'None', detail: 'Static server rendering. Script adds browser behavior.' },
          { label: 'Server', id: 'Server', detail: 'Interactive Server for pages that need it.' },
        ]),
      ],
    },
  );
  if (!values) { return; }
  const args = ['init', '--project', project.csproj.fsPath, '--no-build', '--preset', String(values.Preset), '--interactivity', String(values.Interactivity),
    ...(values.Brand ? ['--brand', String(values.Brand)] : [])];
  await dryRunAndReview(args, project, 'IzzyBlazor setup');
  await updateProjectContext();
}

/**
 * izzy wraps its text for an 80-column terminal; a dialog wraps it again. Rejoin lines that continue a sentence,
 * keeping blank lines, list items and indented lines (file names) where they are.
 */
export function unwrap(text: string): string {
  const out: string[] = [];
  for (const raw of text.trim().split(/\r?\n/)) {
    const line = raw.trimEnd();
    const prev = out[out.length - 1];
    const starts = /^\s*([-*\u2022]|\d+[.)])\s|^\s{2,}\S/.test(line);
    if (prev !== undefined && prev !== '' && line !== '' && !starts && !/[.:!?]$/.test(prev)) {
      out[out.length - 1] = `${prev} ${line.trim()}`;
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}

async function agentFiles() {
  const project = await pickProject({ requireIzzy: false });
  if (!project) { return; }
  // `izzy agent` has --dry-run but no --json today; show its text, then run it.
  try {
    const preview = await izzy.run(['agent', '--project', project.csproj.fsPath, '--dry-run'], { cwd: project.root.fsPath });
    // Nothing to write: say so, with nothing to click.
    if (/nothing to change|up to date/i.test(preview)) {
      void markDone('agent');
      void vscode.window.showInformationMessage('The agent files are up to date.');
      return;
    }
    const ok = await vscode.window.showInformationMessage('Write the IzzyBlazor skill and MCP settings for coding agents?', { modal: true, detail: unwrap(preview) }, 'Write Files');
    if (!ok) { return; }
    await izzy.run(['agent', '--project', project.csproj.fsPath], { cwd: project.root.fsPath });
    void markDone('agent');
    const choice = await vscode.window.showInformationMessage('Agent files written. The log lists each file.', 'Show Log');
    if (choice) { void vscode.commands.executeCommand('izzy.showOutput'); }
  } catch (e) {
    await handleCliError(account, e);
  }
}
