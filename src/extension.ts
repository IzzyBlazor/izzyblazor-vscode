import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Account, handleCliError, hasPro, isSignedIn, showGate } from './account';
import { CatalogProvider, ComponentsProvider, RecentComponents, searchCatalog, setHavePro, tierLabel } from './catalog';
import { loadCapabilities } from './capabilities';
import { appArgs, AppState, AuthState, authForm, behindText, checkText, CONFIG_IDS, ConfigCheck, ConfigId, ConfigState, DatabaseState, DbTables, EmailState, formFor, policyArgs, policyRoles, policyRule } from './configure';
import { accessText, pageAccess, pageTitle } from './pages';
import { checkFrom, ConfigTab, ConfigureHost, initConfigurePage, showConfigure } from './configurePage';
import { applyArgs, ChangeSet, CliError, cliReady, CrudModel, commandLine, describeWords, EXIT_STALE, findToolManifest, jsonIn, secretArgs, setCommandPrefix, isOlder, itemCommand, ItemDescription, itemWords, Izzy, ListItem, MIN_CLI, resolveEnv, setInstalledVersion, settingFlags, SettingSchema } from './cli';
import { choiceStep, collectWithQuickPick, addAppTypes, textStep, useQuickPick, Values } from './form';
import { collectWithPanel, formJustSubmitted, PanelOptions } from './formPanel';
import { ComponentData, insertComponent, noteMoved, pickExample, razorEditor, safeLine, trackRazorEditors } from './components';
import { setExtensionUri } from './icons';
import { Inspector, secondarySidebarSupported, viewId } from './inspector';
import { openFeedback } from './feedback';
import { AppProvider, bindGetStarted, changed, dismissGetStarted, GetStartedProvider, HelpProvider, initSidebarState, markDone, reportBug, showGetStartedAgain, status } from './sidebar';
import { keepPreview, refreshItemPages, showItemPage } from './itemPage';
import { GeneratedEntry, showGenerated } from './generatedPage';
import { findModelClasses, findProjects, hasNavigation, inCodeBlock, pickProject, ProjectInfo } from './project';
import { buildApp, registerReviewCommands, reviewChanges, ReviewPage, ReviewResult, undoLastChange } from './review';
import { Upgrades } from './upgrade';
import { Audit, Route } from './audit';
import { PagesProvider } from './pagesView';
import { LibraryCheck } from './check';
import { TokenHelp } from './tokens';
import { askColorRename, ColorActions, isNewColor, newColorArgs, openUse, refusalUses, removeColorArgs, renameColorArgs } from './colors';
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
let libraryCheck: LibraryCheck | undefined;
let tokenHelp: TokenHelp | undefined;
let themeEditorRef: ThemeEditor | undefined;

export async function activate(context: vscode.ExtensionContext) {
  extContext = context;
  registerReviewCommands(context);
  initElements(context.extensionUri);
  initConfigurePage(context.extensionUri);
  setExtensionUri(context.extensionUri);
  context.subscriptions.push(trackRazorEditors());
  const log = vscode.window.createOutputChannel('IzzyBlazor', { log: true });
  izzy = new Izzy(log);
  // Commands shown and copied start as izzy runs here: `dotnet izzy` where the app pins its own izzy.
  setCommandPrefix((cwd) => (izzy.invocation(cwd).local ? ['dotnet', 'izzy'] : ['izzy']));
  account = new Account(izzy);
  catalog = new CatalogProvider(izzy);

  // First, so every label drawn after a plan change has it: Pro items say "Pro" only without Pro.
  context.subscriptions.push(account.onDidChange((state) => { setHavePro(hasPro(state.plan)); refreshItemPages(state.plan); }));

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

  // izzy's answers the forms open with are kept until the app's files change (bin and obj aside, which a
  // build rewrites), then asked again a moment later, so the next click doesn't wait for izzy.
  const appFiles = vscode.workspace.createFileSystemWatcher('**/*.{cs,razor,csproj,props,json}');
  const appChanged = (u: vscode.Uri) => { if (!/[\\/](bin|obj|node_modules|\.git|\.vscode-test)[\\/]/i.test(u.fsPath)) { izzy.forget(); } };
  context.subscriptions.push(appFiles, appFiles.onDidChange(appChanged), appFiles.onDidCreate(appChanged), appFiles.onDidDelete(appChanged));
  let askAgain: NodeJS.Timeout | undefined;
  izzy.onForget = (asked) => {
    clearTimeout(askAgain);
    if (process.env.IZZY_TEST) { return; } // the tests change the app all the time; they ask when they need to
    askAgain =setTimeout(async () => { for (const a of asked) { await izzy.kept(a.args, a.cwd).catch(() => undefined); } }, 1500);
  };
  context.subscriptions.push({ dispose: () => clearTimeout(askAgain) });

  // Blocks and components can be dragged from these trees into a .razor page.
  const drag =new ItemDragController((line) => izzy.log.info(line));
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
  const appProvider = new AppProvider(() => catalog.all(), (project, id) => readConfig(project, id));
  context.subscriptions.push(
    getStartedView, bindGetStarted(getStartedView, getStarted),
    vscode.window.createTreeView('izzy.app', { treeDataProvider: appProvider }),
    vscode.window.createTreeView('izzy.help', { treeDataProvider: new HelpProvider() }),
    account.onDidChange((a) => { status.signedIn = isSignedIn(a.plan); status.pro = hasPro(a.plan); catalog.redraw(); changed(); }),
  );
  cmd('izzy.dismissGetStarted', () => dismissGetStarted());
  cmd('izzy.feedback', (about?: unknown) => openFeedback(izzy, account, typeof about === 'string' ? about : undefined));
  const extVersion = String(context.extension.packageJSON.version);
  cmd('izzy.reportBug', async () => reportBug(extVersion, reportText(await runChecks(izzy, account))));
  cmd('izzy.checkSetup', () => showSetupCheck(izzy, account, extVersion));
  // The app's package (and its own izzy) to izzy's version, through izzy update, reviewed like any change.
  cmd('izzy.doctor.updatePackage', async (csproj: string, version: string) => {
    const project = (await findProjects()).find((p) => p.csproj.fsPath === csproj) ?? await pickProject({ requireIzzy: true });
    if (!project) { return; }
    if (await dryRunAndReview(['upgrade', '--apply', '--to', version, '--no-build', '--project', project.csproj.fsPath], project, `IzzyBlazor ${version}`) === 'applied') {
      await checkCli();
      appProvider.refresh();
      void libraryCheck?.run(project);
    }
  });
  // Update IzzyBlazor… (Pro): what the newest release takes, then the update and izzy's renames.
  const upgrades = new Upgrades(izzy, account, (args, project, label, opts) => dryRunAndReview(args, project, label, opts));
  context.subscriptions.push(upgrades);
  cmd('izzy.upgrade', (arg?: { project?: ProjectInfo }) => upgrades.open(arg?.project));
  cmd('izzy.upgrade.update', () => upgrades.updateNow());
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
  // Renamed and removed IzzyBlazor names in the app (izzy check): warnings with a quick fix.
  libraryCheck = new LibraryCheck(izzy);
  context.subscriptions.push(libraryCheck);
  // The library's CSS variables (izzy describe tokens): completion, hover and warnings in .css and .razor files.
  tokenHelp = new TokenHelp(izzy);
  context.subscriptions.push(tokenHelp);
  // Rename and Remove on the light bulb where the app's C# or CSS defines one of its own colors.
  context.subscriptions.push(vscode.languages.registerCodeActionsProvider(
    [{ scheme: 'file', language: 'csharp' }, { scheme: 'file', pattern: '**/*.{css,scss,less}' }],
    new ColorActions(async (uri) => { const p = await pickProject({ requireIzzy: true, uri, quiet: true }); return p && tokenHelp!.libraryColors(p); }),
    { providedCodeActionKinds: ColorActions.kinds }));
  cmd('izzy.check.run', (arg?: { project?: ProjectInfo }) => libraryCheck!.run(arg?.project));
  cmd('izzy.check.fixAll', (root?: string) => libraryCheck!.fixAll(typeof root === 'string' ? root : undefined));
  cmd('izzy.audit', (arg?: { project?: ProjectInfo }) => audit.pick(arg?.project));
  cmd('izzy.auditPage', (uri?: vscode.Uri) => audit.auditFile(uri instanceof vscode.Uri ? uri : undefined));
  cmd('izzy.audit.rerun', () => audit.rerun());
  cmd('izzy.audit.rerunPage', (node) => audit.rerunPage(node));
  cmd('izzy.audit.clear', () => audit.clear());
  cmd('izzy.audit.expandAll', () => audit.expandAll());
  cmd('izzy.audit.openReport', () => audit.openReport());
  cmd('izzy.audit.pastAudits', () => audit.pastAudits());
  cmd('izzy.audit.backToLatest', () => audit.backToLatest());
  cmd('izzy.audit.openHtml', () => audit.openReport('report.html'));
  cmd('izzy.audit.openJson', () => audit.openReport('results.json'));
  cmd('izzy.audit.revealFolder', () => audit.openReport('folder'));
  cmd('izzy.audit.openTasks', () => audit.openReport('tasks.md'));
  cmd('izzy.audit.openPageFile', (node) => audit.openPageFile(node));
  cmd('izzy.audit.copySelector', (node) => audit.copySelector(node));
  cmd('izzy.audit.signIn', (page?: string, how?: 'window' | 'sample') => audit.signIn(typeof page === 'string' ? page : undefined, how === 'sample' ? 'sample' : 'window'));
  cmd('izzy.audit.signInSample', () => audit.signIn(undefined, 'sample'));
  cmd('izzy.audit.signOut', () => audit.signOut());
  cmd('izzy.audit.showFinding',(key: string, element?: string) => audit.showFinding(key, element));

  const componentData = new ComponentData(izzy);
  const inspector = new Inspector(izzy, account, componentData, (p) => tokenHelp!.colorGroups(p));
  // Native ways into a component's options: Set Option… in the light bulb menu, and a hover on the tag.
  const razor: vscode.DocumentSelector = [{ language: 'aspnetcorerazor' }, { language: 'razor' }, { pattern: '**/*.razor' }];
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(razor, new TagActions(), { providedCodeActionKinds: TagActions.kinds }),
    vscode.languages.registerCodeActionsProvider(razor, new RefactorActions(), { providedCodeActionKinds: RefactorActions.kinds }),
    vscode.languages.registerHoverProvider(razor, new TagHover(componentData)),
  );
  cmd('izzy.setOption', (uri?: vscode.Uri | string, offset?: number) => setOption(izzy, account, componentData, uri, offset, (p) => tokenHelp!.colorGroups(p)));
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

  cmd('izzy.refresh', () => { izzy.forget(); catalog.refresh(); components.refresh(); componentData.clear(); return checkCli(); });
  cmd('izzy.findComponent', async () => { await vscode.commands.executeCommand('izzy.components.focus'); await vscode.commands.executeCommand('list.find'); });
  cmd('izzy.clearRecentComponents', () => recent.clear());
  const needsComponents = () => {
    if (cliReady()) { return true; }
    void vscode.window.showInformationMessage(`Components need izzy ${MIN_CLI} or later.`, 'Update izzy').then((c) => c && vscode.commands.executeCommand('izzy.installCli'));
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
  cmd('izzy.showGenerated', (entry: GeneratedEntry) => showGenerated(entry));
  cmd('izzy.keepItemOpen', () => keepPreview());
  cmd('izzy.addItem', (arg?: unknown) => addItem(asItem(arg)));
  cmd('izzy.addAtCursor', addAtCursor);
  cmd('izzy.insertBlock', (arg: unknown) => { const item = asItem(arg); return item && insertBlockAtCursor(item); });
  cmd('izzy.newApp', (arg?: unknown) => newApp(asItem(arg)));
  // CRUD: one izzy item whose Mode makes a data grid (one page, edits in a dialog) or separate pages (Pro).
  // izzy.addCrud is the catalog's CRUD item, with izzy's own mode.
  cmd('izzy.addCrud', (uri?: vscode.Uri) => addCrud(uri instanceof vscode.Uri ? uri : undefined));
  cmd('izzy.addCrudGrid', (uri?: vscode.Uri) => addCrud(uri instanceof vscode.Uri ? uri : undefined, 'Grid'));
  cmd('izzy.addCrudPages', (uri?: vscode.Uri) => addCrud(uri instanceof vscode.Uri ? uri : undefined, 'Pages'));
  const preview = new Preview(context, (line) => izzy.log.info(line));
  context.subscriptions.push(preview);
  cmd('izzy.preview', (arg?: unknown) => preview.show(arg instanceof vscode.Uri ? arg : undefined));
  cmd('izzy.stopPreview', () => preview.stop());
  // The Pages group's preview button: the row's page, asking for a {parameter} with no value yet.
  cmd('izzy.previewPage', (node?: { route?: Route }) => node?.route && preview.showPage(node.route));
  // A Pages row's click: its file in the code's editor group, never over the Preview.
  // The Site Map view (izzy.pages): the app's pages by title and address; it selects the page you're on.
  const pages = new PagesProvider(() => preview.shownPath);
  const pagesView = vscode.window.createTreeView('izzy.pages', { treeDataProvider: pages, showCollapseAll: true });
  pages.attach(pagesView);
  context.subscriptions.push(pages, pagesView, preview.onDidNavigate((at) => { void pages.revealAddress(at); }));
  cmd('izzy.pages.refresh', () => pages.refresh());
  cmd('izzy.pages.expandAll', () => pages.expandAll());
  cmd('izzy.pages.find', () => pages.findPage());
  cmd('izzy.openPage', (node?: { route?: Route }) => node?.route && preview.openFile(node.route));
  const themeEditor = new ThemeEditor(context, izzy, account, componentData, preview, tokenHelp);
  context.subscriptions.push(themeEditor);
  themeEditorRef = themeEditor;
  cmd('izzy.editTheme', (arg?: { tab?: 'theme' | 'colors' | 'icons' }) => themeEditor.open(arg?.tab));
  cmd('izzy.newPage', (arg?: unknown) => newPage(arg));
  cmd('izzy.newComponent', (arg?: unknown) => newComponent(arg));
  cmd('izzy.newColor', (arg?: unknown) => newColor(arg));
  cmd('izzy.renameColor', (arg?: unknown) => renameColor(arg));
  cmd('izzy.removeColor', (arg?: unknown) => removeColor(arg));
  cmd('izzy.init', init);
  cmd('izzy.agent', agentFiles);
  // Project › Configure: email, the database and sign-in, from izzy's state and its settings; policies and roles.
  // The rows open the Configure page on their tab.
  cmd('izzy.configure', (arg?: { id?: ConfigTab; project?: ProjectInfo }) => configurePage(arg?.id, arg?.project));
  cmd('izzy.policies', (arg?: { project?: ProjectInfo }) => configurePage('policies', arg?.project));
  // With values (the tests), `policy add` reviewed at once; else the Configure page's Policies tab.
  cmd('izzy.addPolicy', async (arg?: { project?: ProjectInfo; values?: Values }) => {
    if (!arg?.values) { return configurePage('policies', arg?.project); }
    const project = arg.project ?? await pickProject({ requireIzzy: true });
    return project && addPolicy(project, arg.values);
  });
  cmd('izzy.pageAccess', (arg?: PageAccessArg) => pageAccessCommand(arg));
  cmd('izzy.giveRoles', (node?: { command?: vscode.Command } | GiveRoles) => {
    const arg = (node && 'command' in node ? node.command?.arguments?.[0] : node) as GiveRoles | undefined;
    return giveRoles(arg);
  });
  cmd('izzy.configureCheck', (node?: { command?: vscode.Command }) => {
    const arg = node?.command?.arguments?.[0] as { id?: ConfigId; project?: ProjectInfo } | undefined;
    return configureCheck(arg?.id, arg?.project);
  });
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
  // The automated tests (src/test) reach the izzy this window runs; nothing else gets an API.
  return process.env.IZZY_TEST ? { izzy, appProvider, preview, pages } : undefined;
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
  izzy.log.info(`izzy ${version ?? 'not found'}${version && !cliReady() ? ` (this extension needs ${MIN_CLI} or later)` : ''}`);
  const state = !version ? 'missing' : isOlder(version, MIN_CLI) ? 'outdated' : 'ok';
  await vscode.commands.executeCommand('setContext', 'izzy.components', cliReady());
  await vscode.commands.executeCommand('setContext', 'izzy.cli', state);
  status.cli = state; status.cliVersion = version; changed();
  if (state === 'ok') { catalog.refresh(); components?.refresh(); void libraryCheck?.checkAll(); tokenHelp?.refresh(); void warmUp(); }
}

/**
 * Asks izzy ahead, one at a time, for what Project › Add's and Configure's forms open with: a click on one
 * then opens it at once instead of after 0.5 to 2 s. Kept answers make this a no-op the second time.
 */
let warming = false;
async function warmUp() {
  if (warming || !cliReady() || process.env.IZZY_TEST) { return; }
  const project = (await findProjects()).find((p) => p.izzyVersion && p.root.fsPath === izzy.defaultCwd());
  if (!project) { return; }
  warming = true;
  try {
    const cwd = project.root.fsPath;
    for (const id of ['page', 'razor']) { await izzy.describe({ id, kind: 'page' }, cwd).catch(() => undefined); }
    const crud = await izzy.kept<ItemDescription>(crudWords(project), cwd).catch(() => undefined);
    const first = crud?.models?.find((m) => m.modes.length);
    if (first) { await izzy.kept(crudWords(project, first.name), cwd).catch(() => undefined); }
    for (const id of CONFIG_IDS) { await readConfig(project, id).catch(() => undefined); }
  } finally { warming = false; }
}

/** A wait for izzy after a click: the Project view's progress bar shows at once, so the click is seen to work. */
function busy<T>(wait: Promise<T>): Promise<T> {
  void vscode.window.withProgress({ location: { viewId: 'izzy.app' } }, () => wait.catch(() => undefined));
  return wait;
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
  panel?: Pick<PanelOptions, 'placeholders' | 'actions' | 'defaults' | 'notes' | 'input' | 'hide' | 'subtitle' | 'ready'>, initial?: Values) {
  if (useQuickPick(desc) && !panel) {
    return collectWithQuickPick(desc, { title, plan: account.state.plan, before: extra, initial });
  }
  // Command-specific questions (name, folder) stay as Quick Pick steps; the item's settings go in the panel.
  const pre: Values = {};
  if (extra?.length) {
    const r = await collectWithQuickPick({ ...desc, parameters: { type: 'object', properties: {} } }, { title, plan: account.state.plan, before: extra });
    if (!r) { return undefined; }
    Object.assign(pre, r);
  }
  const values = await collectWithPanel(desc, {
    // The fields start from `initial`; a field emptied in the panel isn't in its values, so only `pre` is merged.
    title, plan: account.state.plan, initial: { ...initial, ...pre }, submitLabel, cwd,
    args: (v) => buildArgs({ ...pre, ...v }),
    dryRun: (args, token, input) => izzy.dryRun(args, cwd, token, input),
    ...panel,
  });
  return values && { ...pre, ...values };
}

/**
 * Dry run → review → apply, again if the files moved under us. Handles the tier exit codes. `refused`: an
 * error of izzy's preview the caller explains itself (true when it did).
 */
async function dryRunAndReview(args: string[], project: ProjectInfo, label: string,
  { item, build = true, refused, expected, direct, warnings, input, page, more }: { item?: ListItem; build?: boolean; refused?: (e: unknown) => Promise<boolean>; expected?: RegExp;
    /** What the command's own JSON says beyond izzy's warnings (a pull's `behind`), shown with them. */
    more?: (cs: ChangeSet) => string[];
    /** The page decides (Configure): the review in the page, the diffs beside it (`ReviewOptions.page`). */
    page?: ReviewPage;
    /** A secret izzy reads from stdin (`--password-stdin`), sent with the preview and again with the write. */
    input?: string;
    /** Written at once, with Undo but no diffs (the Colors tab); its warnings go to `warnings`. */
    direct?: boolean; warnings?: (w: string[]) => void } = {}): Promise<ReviewResult | undefined> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let cs: ChangeSet;
    try {
      cs = await vscode.window.withProgress(
        { location: page ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification, title: `Preparing ${label}\u2026`, cancellable: !page },
        (_p, token) => izzy.dryRun(args, project.root.fsPath, token, input),
      );
    } catch (e) {
      if (refused && await refused(e)) { return undefined; }
      if (await handleCliError(account, e, item)) { continue; } // signed in; try again
      return undefined;
    }
    // A warning that only says what the person asked for (a color's colors changed): not worth a stop.
    if (expected) { cs = { ...cs, warnings: cs.warnings.filter((w) => !expected.test(w)) }; }
    if (more) { cs = { ...cs, warnings: [...cs.warnings, ...more(cs)] }; }
    warnings?.(cs.warnings);
    const result = await reviewChanges(cs, {
      root: project.root,
      label,
      build: build && !direct,
      direct,
      page,
      shown: formJustSubmitted(),
      rerunWithOverwrite: () => izzy.dryRun([...args, '--overwrite'], project.root.fsPath, undefined, input),
      // izzy writes the previewed changes, adds the packages and records the item.
      apply: async (preview, overwrite) => {
        try {
          await izzy.json<ChangeSet>(applyArgs([...args, ...(overwrite ? ['--overwrite'] : [])], preview), { cwd: project.root.fsPath, input });
          return 'written';
        } catch (e) {
          if (e instanceof CliError && e.code === EXIT_STALE) { return 'stale'; }
          await handleCliError(account, e, item);
          return 'failed';
        }
      },
    });
    if (result === 'applied') { void markDone('added'); }
    if (result !== 'stale') { return result; }
  }
  return 'stale';
}

async function addItem(item?: ListItem, at?: { file: string; line: number }) {
  item ??= await searchCatalog(catalog);
  if (!item) { return; }
  // A recipe (Email) is set up with its own commands, as Project › Configure does.
  if (item.kind === 'recipe' && (CONFIG_IDS as string[]).includes(item.id)) { return configurePage(item.id as ConfigId); }
  izzy.log.info(`Add ${item.id}: tier ${item.tier}, signed in as ${account.state.plan}`);
  if (!(await reaches(item))) { izzy.log.info(`Add ${item.id}: stopped at the tier prompt`); return; }
  const project = await pickProject({ requireIzzy: true });
  if (!project) { izzy.log.info(`Add ${item.id}: no IzzyBlazor app chosen or found (${(await findProjects()).map((p) => `${p.name}=${p.izzyVersion ?? 'no IzzyBlazor'}`).join(', ') || 'no .csproj'})`); return; }
  izzy.log.info(`Add ${item.id}: app ${project.name} (IzzyBlazor ${project.izzyVersion})`);
  const desc = await busy(izzy.describe(item)).catch((e) => { void handleCliError(account, e, item); return undefined; });
  if (!desc) { return; }
  izzy.log.info(`Add ${item.id}: ${Object.keys(desc.parameters.properties).length} settings, ${useQuickPick(desc) ? 'Quick Pick' : 'panel'} form`);

  const place = blockPlace(desc, at);
  const buildArgs = (v: Values) => ['add', ...itemWords(desc), ...(place ? place.flags(v) : settingFlags(desc, v)), '--project', project.csproj.fsPath];
  const values = await collect(place?.shown ?? desc, `Add ${desc.name}`, buildArgs, project.root.fsPath, undefined, undefined, undefined, place?.initial);
  if (!values) { return; }
  await dryRunAndReview(buildArgs(values), project, desc.name, { item });
}

/**
 * Where a block goes, for an item with izzy's `Into` (the page): the page at the top of the form with a Line under
 * it, both filled from the cursor when the block came from + or the cursor, and both changeable. A line sends
 * `--at <page>:<line>` (izzy's place for it, above that line); no line sends `--into`, and izzy places it after
 * the page's title. Line is the form's own, never sent as a setting.
 */
export function blockPlace(desc: ItemDescription, at?: { file: string; line: number }) {
  const props = desc.parameters.properties;
  const into = Object.keys(props).find((k) => props[k]['x-option'] === 'into');
  if (!into) { return undefined; }
  const page: SettingSchema = { ...props[into], title: 'Page', 'x-priority': 'important' };
  const line: SettingSchema = {
    type: 'string', title: 'Line', pattern: '[0-9]*', 'x-priority': 'important',
    description: 'The block goes above this line of the page. Leave it empty and izzy puts it after the page’s title.',
  };
  const rest = Object.fromEntries(Object.entries(props).filter(([k]) => k !== into));
  const shown = { ...desc, parameters: { ...desc.parameters, properties: { [into]: page, [LINE]: line, ...rest } } } as ItemDescription;
  const flags = (v: Values) => {
    const n = String(v[LINE] ?? '').trim();
    const { [LINE]: _l, ...settings } = v;
    if (!/^[1-9][0-9]*$/.test(n)) { return settingFlags(desc, settings); }
    const file = String(settings[into] ?? props[into].default ?? '').trim();
    const { [into]: _i, ...others } = settings;
    return [...settingFlags(desc, others), '--at', `${file}:${n}`];
  };
  return { shown, flags, initial: at ? { [into]: at.file, [LINE]: String(at.line) } as Values : undefined };
}
const LINE = '__line';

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
  const comps = all.filter((i) => i.kind === 'component').sort((a, b) => a.name.localeCompare(b.name));
  const blocks = all.filter((i) => i.kind === 'block' || i.kind === 'section');
  const recentComps = recent.ids().map((id) => comps.find((c) => c.id === id)).filter((c): c is ListItem => !!c);
  type Pick = vscode.QuickPickItem & { i?: ListItem };
  const row = (i: ListItem): Pick => ({ label: i.name, description: [i.category, tierLabel(i)].filter(Boolean).join(' · '), detail: i.summary, i });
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
      starters.map((i) => ({ label: i.name, description: tierLabel(i), detail: i.summary, i })),
      { title: 'New IzzyBlazor app: choose a starter or app kit' },
    );
    item = pick?.i;
  }
  if (!item || !(await reaches(item))) { return; }
  const full = await busy(izzy.describe(item)).catch((e) => { void handleCliError(account, e, item); return undefined; });
  if (!full) { return; }
  // The form asks for the app's name and the folder it goes in itself (-n, -o): izzy's own two are left out.
  const desc = { ...full, parameters: { ...full.parameters, properties: Object.fromEntries(Object.entries(full.parameters.properties)
    .filter(([, s]) => s['x-option'] !== 'name' && s['x-option'] !== 'output')) } } as ItemDescription;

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
    Location: { type: 'string', title: 'Location', description: 'The app\u2019s folder is made inside this one.', default: defaultParent, 'x-priority': 'important', 'x-required': true, 'x-format': 'folder', 'x-relative': false } as SettingSchema,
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
  // The same ports and ids as the preview, and izzy refuses if anything differs from it.
  const run = applyArgs(args, cs);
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
  izzy.log.info(`CRUD: made Models/${name}.cs.`);
  return { name, uri };
}

/** A starting model class, opened for adding properties, then on to its pages. */
async function createModel(project: ProjectInfo, mode?: CrudMode) {
  const made = await writeModel(project);
  if (!made) { return; }
  const { name, uri } = made;
  await vscode.window.showTextDocument(uri);
  const next = await vscode.window.showInformationMessage(`Made Models/${name}.cs. Add the properties your pages need, then make the pages.`, 'Make the Pages\u2026');
  if (next) { await addCrud(uri, mode); }
}

type CrudMode = 'Grid' | 'Pages';
/** `add crud [<Model>] --help` for the app: the models it takes, or one model's settings. */
const crudWords = (project: ProjectInfo, model?: string) => [...describeWords({ id: 'crud', kind: 'page' }, model), '--project', project.csproj.fsPath];
const CRUD_TITLE: Record<CrudMode | 'any', string> = { Grid: 'CRUD Data Grid', Pages: 'CRUD Pages', any: 'CRUD' };

/** CRUD Data Grid, CRUD Pages (Pro), or the catalog's CRUD with izzy's own mode: one form, Mode set from the entry. */
async function addCrud(uri?: vscode.Uri, mode?: CrudMode) {
  const title = CRUD_TITLE[mode ?? 'any'];
  if (mode === 'Pages' && !hasPro(account.state.plan)) { await showGate(account, 'pro', { name: title } as ListItem); return; }
  const project = await pickProject({ requireIzzy: true, uri });
  if (!project) { return; }
  const describeFor = (m?: string) => izzy.kept<ItemDescription>(crudWords(project, m), project.root.fsPath);
  // izzy lists the models it would take, by the checks `add crud` runs, and why a mode is left out for one.
  let all: CrudModel[];
  try { all = (await busy(describeFor())).models ?? []; } catch (e) { await handleCliError(account, e); return; }
  const models = all.filter((m) => m.modes.length);
  if (!models.length) {
    const refused = all.map((m) => `${m.name}: ${m.note ?? ''}`).join('\n');
    const c = await vscode.window.showInformationMessage(`${title} needs a model class.`, {
      modal: true,
      detail: (refused
        ? `None of this app\u2019s models can have pages:\n${refused}`
        : 'It makes pages from a C# class or record in your app that has an Id property, such as a Customer with an Id and a Name. This app doesn\u2019t have one yet.')
        + '\n\nCreate a Model makes one in a Models folder for you to add properties to.',
    }, 'Create a Model\u2026');
    if (c) { await createModel(project, mode); }
    return;
  }
  const same = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const fromFile = uri ? models.find((m) => same(path.join(project.root.fsPath, m.path), uri.fsPath)) : undefined;
  // izzy describes add crud's settings for each model in this app (its plural, route, store and more): ask for
  // all of them, as other forms do, with the model first.
  const model = fromFile?.name ?? models[0].name;
  let crud: ItemDescription;
  try { crud = await busy(describeFor(model)); } catch (e) { await handleCliError(account, e); return; }
  const modeKey = Object.entries(crud.parameters.properties).find(([, p]) => p['x-option'] === 'mode')?.[0];
  /** izzy's note on a model, with its options named as the form names them: "use --mode pages" \u2192 "use Mode Pages". */
  const noteOf = (m: string) => {
    const note = models.find((x) => x.name === m)?.note;
    if (!note) { return undefined; }
    const props = Object.entries(crud.parameters.properties);
    return note.replace(/--([a-z][a-z0-9-]*)(?: ([A-Za-z]\w*))?/g, (all, flag: string, value?: string) => {
      const p = props.find(([k, s]) => (s['x-option'] ?? k.toLowerCase()) === flag)?.[1];
      if (!p) { return all; }
      const label = p.title ?? flag;
      const choice = value ? p.enum?.find((e) => e.toLowerCase() === value.toLowerCase()) : undefined;
      return choice ? `${label} ${choice}` : value ? `${label} ${value}` : label;
    });
  };
  const own: Record<string, SettingSchema> = {
    Model: { type: 'string', title: 'Model', enum: models.map((m) => m.name), default: model, 'x-priority': 'important',
      description: 'The C# class or record the pages are for.' } as SettingSchema,
  };
  // The model list comes first and is the extension's own, even if izzy's settings name one too.
  // izzy's examples name a Customer model; beside the chosen model they read as the defaults, which the
  // fields show as placeholders instead.
  const rest = Object.fromEntries(Object.entries(crud.parameters.properties).filter(([k]) => k.toLowerCase() !== 'model')
    .map(([k, p]): [string, SettingSchema] => [k, p.description ? { ...p, description: p.description.replace(/\s*\((?:such as |e\.g\. )?Customers?\)/g, '') } : p])
    // Names that follow the model show as placeholders, so they change with it and stay izzy's when left empty.
    .map(([k, p]: [string, SettingSchema]) => [k, typeof p.default === 'string' && !p.enum ? { ...p, default: undefined } : p]));
  const withModel = { ...crud, parameters: { ...crud.parameters, properties: { ...own, ...rest } } } as ItemDescription;
  // The form opens on the entry's mode, before izzy's defaults for the model come in.
  const startMode = models.find((x) => x.name === model)?.modes.includes(mode ?? '') ? mode : undefined;
  if (modeKey && startMode) { withModel.parameters.properties[modeKey] = { ...withModel.parameters.properties[modeKey], default: startMode }; }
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
    const { Model, ...values } = v;
    const m = String(Model ?? model);
    // Until izzy has described this model, every value is sent, so none is left to another model's default.
    const d = described.get(m);
    const props = Object.fromEntries(settingsOnly(d ?? crud).map(([k, p]) => [k, d ? p : { ...p, default: undefined }]));
    return ['add', 'crud', m, ...settingFlags({ ...crud, parameters: { ...crud.parameters, properties: props } }, values), '--project', project.csproj.fsPath];
  };
  // Choices (store, mode) follow the chosen model; names (Activity: Activities, activity, /activities) show
  // as placeholders, so the fields show what izzy will use when they're left empty.
  const defaultsOf = async (m: string, choices: boolean) => {
    const map: Record<string, string | boolean | number> = Object.fromEntries(settingsOnly(await describeModel(m))
      // An empty text default is kept, so a placeholder from the last model is cleared.
      .filter(([, p]) => p.default !== undefined && p.default !== null
        && (choices ? (!!p.enum || p.type === 'boolean') && p.default !== '' : typeof p.default === 'string' && !p.enum))
      .map(([k, p]) => [k, choices ? p.default as string | boolean | number : String(p.default)]));
    // The entry's mode (CRUD Pages), else izzy's; a model that can't use it (UserRow: Pages only) starts on one it can.
    const modes = models.find((x) => x.name === m)?.modes;
    if (choices && modeKey) {
      if (mode) { map[modeKey] = mode; }
      if (modes?.length && !modes.includes(String(map[modeKey]))) { map[modeKey] = modes[0]; }
    }
    return map;
  };
  const defaults = (v: Values) => defaultsOf(String(v.Model ?? model), true);
  const placeholders = (v: Values) => defaultsOf(String(v.Model ?? model), false).then((x) => x as Record<string, string>).catch(() => ({}));
  const notes = (v: Values): Record<string, string> => { const n = noteOf(String(v.Model ?? model)); return n ? { Model: n } : {}; };
  const names = all.map((m) => m.name);
  const actions = { newModel: { field: 'Model', label: 'New model…', run: async () => {
    const made = await writeModel(project, names);
    if (made) { names.push(made.name); }
    return made?.name;
  } } };
  const chosen = await collect(withModel, title, build, project.root.fsPath, undefined, 'Review Changes', { placeholders, actions, defaults, notes });
  if (!chosen) { return; }
  await describeModel(String(chosen.Model ?? model)).catch(() => undefined);
  const kind = modeKey && chosen[modeKey] === 'Grid' ? 'data grid' : 'pages';
  await dryRunAndReview(build(chosen), project, `${chosen.Model ?? model} ${kind}`);
}

// ---------------------------------------------------------------- New Page, New Component

/** The folder right-clicked in the Explorer, relative to the app; undefined for izzy's usual one. */
async function chosenFolder(project: ProjectInfo, arg: unknown): Promise<string | undefined> {
  if (!(arg instanceof vscode.Uri) || !arg.fsPath.startsWith(project.root.fsPath)) { return undefined; }
  try {
    const st = await vscode.workspace.fs.stat(arg);
    const dir = st.type & vscode.FileType.Directory ? arg.fsPath : path.dirname(arg.fsPath);
    return path.relative(project.root.fsPath, dir).split(path.sep).join('/') || undefined;
  } catch { return undefined; }
}

const PASCAL_PATTERN = '[A-Z][A-Za-z0-9_]*';
const PASCAL_MESSAGE = 'Use a name like OrderList: letters and digits, starting with a capital letter, no spaces.';
const PASCAL = (v: string) => (new RegExp(`^${PASCAL_PATTERN}$`).test(v) ? undefined : PASCAL_MESSAGE);
/** The route izzy makes from a page's name: OrderList → order-list. */
/**
 * The route izzy gives a page's name: OrderHistory → order-history, HTMLEditor → htmleditor. A name typed as
 * words ("Test Page", which izzy refuses as a name) reads as the name it should be (TestPage → test-page).
 */
const kebabRoute = (name: string) => name.trim().replace(/[\s-]+([A-Za-z0-9])/g, (_, c: string) => c.toUpperCase())
  .replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

async function projectFrom(arg: unknown): Promise<ProjectInfo | undefined> {
  const p = (arg as { project?: ProjectInfo } | undefined)?.project;
  if (p) { return p; }
  return pickProject({ requireIzzy: true, uri: arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri });
}

/** A folder the person typed, checked before asking izzy: inside the app, with forward slashes. */
function folderError(project: ProjectInfo, value: unknown): string | undefined {
  const v = String(value ?? '').trim().replace(/\\/g, '/');
  if (!v) { return undefined; } // izzy's usual folder
  const rel = path.isAbsolute(v) ? path.relative(project.root.fsPath, v).split(path.sep).join('/') : v;
  return rel.startsWith('..') || path.isAbsolute(rel) ? 'Choose a folder inside the app.' : undefined;
}

/**
 * New Page and New Component: izzy's own settings (`describe page`, `describe razor`), a name required before
 * asking izzy, a sentence saying what it makes, then the review. `shown` changes only what the form shows; the
 * flags come from izzy's schema, so a default the form changed (Navigation on) is still sent.
 */
async function newFile(project: ProjectInfo, id: 'page' | 'razor', title: string, opts: {
  shown?: (props: Record<string, SettingSchema>) => void;
  initial?: Values;
  /** Values as izzy takes them (the form's "app's default" layout is no --layout). */
  toIzzy?: (v: Values) => Values;
  intent: (v: Values) => string;
  placeholders?: (v: Values) => Record<string, string>;
  what: string;
}) {
  const desc = await busy(izzy.describe({ id, kind: 'page' }, project.root.fsPath)).catch((e) => { void handleCliError(account, e); return undefined; });
  if (!desc) { return; }
  const props: Record<string, SettingSchema> = JSON.parse(JSON.stringify(desc.parameters.properties));
  if (props.Name) { Object.assign(props.Name, { pattern: PASCAL_PATTERN, 'x-pattern-message': PASCAL_MESSAGE, 'x-required': true, 'x-priority': 'important' }); }
  opts.shown?.(props);
  const shown = { ...desc, parameters: { ...desc.parameters, properties: props } } as ItemDescription;
  const args = (v: Values) => ['add', id, ...settingFlags(desc, (opts.toIzzy ?? ((x) => x))(v)), '--project', project.csproj.fsPath];
  const values = useQuickPick(shown)
    ? await collectWithQuickPick(shown, { title, plan: account.state.plan, initial: opts.initial })
    : await collectWithPanel(shown, {
      title, plan: account.state.plan, submitLabel: 'Review Changes', initial: opts.initial, cwd: project.root.fsPath,
      args,
      dryRun: (a, token) => izzy.dryRun(a, project.root.fsPath, token),
      ready: (v) => (!v.Name ? `Give the ${opts.what} a name to see what it will create.` : PASCAL(String(v.Name)) ?? folderError(project, v.Folder)),
      intent: opts.intent,
      placeholders: opts.placeholders,
    });
  if (!values) { return; }
  await dryRunAndReview(args(values), project, `${values.Name} ${opts.what}`);
}

const DEFAULT_LAYOUT = 'The app’s default';

async function newPage(arg?: unknown) {
  const project = await projectFrom(arg);
  if (!project) { return; }
  // izzy puts a page in Components/Pages, or in the .Client project for WebAssembly and Auto; a folder
  // right-clicked in the Explorer is sent as chosen.
  const folder = await chosenFolder(project, arg);
  const layouts = (await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*Layout.razor'), '**/{bin,obj}/**', 50))
    .map((u) => path.basename(u.fsPath, '.razor')).sort();
  // A link in the navigation by default when the app has a menu (an app shell's starter); not when it hasn't.
  const nav = await hasNavigation(project);
  const linked = (v: Values) => v.Nav === true || (v.Nav === undefined && nav);
  await newFile(project, 'page', 'New Page', {
    what: 'page',
    initial: folder ? { Folder: folder } : undefined,
    shown: (p) => {
      for (const k of ['Name', 'Route', 'Mode', 'Nav']) { if (p[k]) { p[k]['x-priority'] = 'important'; } }
      if (p.Nav) {
        p.Nav.default = nav;
        if (!nav) { p.Nav.description = `${p.Nav.description ?? ''} This app has no navigation menu (AppShell or NavMenu) for the link to go in.`.trim(); }
      }
      // The app's own layouts to choose from, when it has more than one.
      if (p.Layout && layouts.length > 1) { Object.assign(p.Layout, { enum: [DEFAULT_LAYOUT, ...layouts], default: DEFAULT_LAYOUT }); }
    },
    // Navigation as the form shows it, on by default here though izzy's default is off.
    toIzzy: (v) => { const { Layout, ...rest } = v; return { ...rest, Nav: linked(v), ...(Layout && Layout !== DEFAULT_LAYOUT ? { Layout } : {}) }; },
    placeholders: (v) => ({ Route: v.Name ? kebabRoute(String(v.Name)) : '' }),
    intent: (v) => {
      if (!v.Name) { return ''; }
      const route = String(v.Route || kebabRoute(String(v.Name))).replace(/^\/?/, '/');
      const mode = v.Mode && v.Mode !== 'Static' ? `, in ${v.Mode} mode` : '';
      return `A page at ${route}${mode}${linked(v) ? ', with a link in the navigation' : ''}.`;
    },
  });
}

/**
 * Type parameter right before the parameters, with them at the top of the form: a parameter of type List<TItem>
 * needs TItem declared, and once it is, the types offered include it. izzy puts it under More settings.
 */
function typeParamsFirst(props: Record<string, SettingSchema>) {
  const tp = Object.entries(props).find(([, s]) => s['x-option'] === 'typeparam');
  const params = Object.keys(props).find((k) => props[k].items?.['x-format'] === 'parameter');
  if (!tp || !params) { return; }
  tp[1]['x-priority'] = 'important';
  // The order of the form is the order of the keys: put it back in with the type parameter before the parameters.
  const entries = Object.entries(props).filter(([k]) => k !== tp[0]);
  for (const k of Object.keys(props)) { delete props[k]; }
  for (const [k, s] of entries) { if (k === params) { props[tp[0]] = tp[1]; } props[k] = s; }
}

/** New Color…: the app's own color, as Accent.<Name> and Color.<Name> and its CSS variables (izzy color add). */
async function newColor(arg?: unknown) {
  const project = await projectFrom(arg);
  if (!project) { return; }
  // Without the color: the Appearance page's Colors tab, with a new row to fill in.
  if (!isNewColor(arg)) { await themeEditorRef?.open('colors', true, project); return; }
  const color = arg.color;
  // The same name again changes its colors (the Colors tab): izzy says so, which is the point.
  const out: ColorOutcome = {};
  out.result = await dryRunAndReview(newColorArgs(color, project.csproj.fsPath), project, `the color ${color.name}`, {
    // And with no dark color, that dark mode keeps the light one when it shows there: the tab's empty field says so.
    expected: /already has --ib-color-[a-z0-9-]+: its colors are set to these|^Dark mode uses #[0-9a-f]+ too/i,
    ...direct(arg, out),
  });
  return out;
}

/** What a color command did, for the Colors tab: izzy's result, its warnings, or why it refused. */
interface ColorOutcome { result?: ReviewResult; warnings?: string[]; error?: string; }

/** `{ direct: true }` (the Colors tab): written at once with Undo, and izzy's warnings and refusals go back to the tab. */
function direct(arg: unknown, out: ColorOutcome) {
  if (!(arg as { direct?: boolean } | undefined)?.direct) { return {}; }
  return {
    direct: true,
    warnings: (w: string[]) => { out.warnings = w; },
    refused: async (e: unknown) => {
      if (!(e instanceof CliError) || e.needsAccount || e.needsPro || e.code === -1) { return false; }
      out.error = e.message;
      return true;
    },
  };
}

/** The color a Rename or Remove is for, from Properties or the light bulb: `{ name, project? | uri?, to? }`. */
async function colorFrom(arg: unknown): Promise<{ name: string; to?: string; project: ProjectInfo } | undefined> {
  const a = arg as { name?: unknown; to?: unknown; project?: ProjectInfo; uri?: vscode.Uri } | undefined;
  if (typeof a?.name !== 'string') {
    // TODO(cli): hand-off 31 (`list tokens`) gives a list to pick from; until then it starts where a color shows.
    void vscode.window.showInformationMessage('Pick one of your app’s colors in the Properties view, or put the cursor on it in AppTokens.cs or theme.css and use the light bulb.');
    return undefined;
  }
  const project = a.project ?? await pickProject({ requireIzzy: true, uri: a.uri ?? vscode.window.activeTextEditor?.document.uri });
  return project && { name: a.name, to: typeof a.to === 'string' ? a.to : undefined, project };
}

async function renameColor(arg?: unknown) {
  const c = await colorFrom(arg);
  if (!c) { return; }
  const to = c.to ?? await askColorRename(c.name, await tokenHelp!.libraryColors(c.project));
  if (!to) { return; }
  const out: ColorOutcome = {};
  out.result = await dryRunAndReview(renameColorArgs(c.name, to, c.project.csproj.fsPath), c.project, `the rename of ${c.name} to ${to}`, direct(arg, out));
  return out;
}

async function removeColor(arg?: unknown) {
  const c = await colorFrom(arg);
  if (!c) { return; }
  const isDirect = !!(arg as { direct?: boolean } | undefined)?.direct;
  if (isDirect) {
    // Written at once from the Colors tab, so it asks first.
    const go = await vscode.window.showWarningMessage(`Remove ${c.name}?`,
      { modal: true, detail: `izzy takes it out of your theme and its Accent and Color members. Undo puts it back.` }, 'Remove');
    if (go !== 'Remove') { return {}; }
  }
  const out: ColorOutcome = {};
  out.result = await dryRunAndReview(removeColorArgs(c.name, c.project.csproj.fsPath), c.project, `the removal of ${c.name}`, {
    direct: isDirect,
    // izzy won't remove a color the app still uses (exit 7), and says where.
    refused: async (e) => {
      const uses = refusalUses(e);
      if (!uses) { return false; }
      const where = uses.length === 1 ? ` (${uses[0].path}, line ${uses[0].line})` : uses.length ? ` in ${uses.length} places` : '';
      const open = uses.length === 1 ? 'Open It' : uses.length ? 'Show Them' : undefined;
      const choice = await vscode.window.showWarningMessage(
        `Your app still uses ${c.name}${where}, so it wasn’t removed. Change those first, or rename the color.`,
        ...(open ? [open] : []), 'Rename…');
      if (choice === 'Rename…') { void vscode.commands.executeCommand('izzy.renameColor', { name: c.name, project: c.project }); }
      else if (choice === 'Open It') { await openUse(c.project.root.fsPath, uses[0]); }
      else if (choice === 'Show Them') {
        const pick = await vscode.window.showQuickPick(uses.map((u) => ({ label: u.path, description: `line ${u.line}`, u })),
          { title: `Where your app uses ${c.name}` });
        if (pick) { await openUse(c.project.root.fsPath, pick.u); }
      }
      return true;
    },
  });
  return out;
}

async function newComponent(arg?: unknown) {
  const project = await projectFrom(arg);
  if (!project) { return; }
  const folder = await chosenFolder(project, arg);
  // The app's model classes are offered as parameter types, after the usual ones.
  const models = (await findModelClasses(project).catch(() => [])).map((m) => m.name);
  await newFile(project, 'razor', 'New Component', {
    what: 'component',
    initial: folder ? { Folder: folder } : undefined,
    shown: (p) => { addAppTypes(p, models); typeParamsFirst(p); },
    intent: (v) => {
      if (!v.Name) { return ''; }
      const generic = v.TypeParam ? ` ${String(v.TypeParam).split(',').map((t) => `${t.trim()}="…"`).join(' ')}` : '';
      const n = Array.isArray(v.Parameters) ? v.Parameters.length : 0;
      const tag = v.ChildContent ? `<${v.Name}${generic}>…</${v.Name}>` : `<${v.Name}${generic} />`;
      return `${v.Name}, used as ${tag}${n ? `, with ${n} ${n === 1 ? 'parameter' : 'parameters'}` : ''}.`;
    },
  });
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

// ---------------------------------------------------------------- Configure

/** izzy's state of the app's email, database, sign-in or what it is, with the settings it takes (their defaults: the app's values). */
async function readConfig(project: ProjectInfo, id: ConfigId): Promise<ConfigState> {
  return izzy.kept<ConfigState>([id, '--project', project.csproj.fsPath], project.root.fsPath);
}

/**
 * The Configure page, on a tab: what the app has, its settings in place, the review in the page (configurePage.ts,
 * media/configure). This side runs izzy for it and opens files and diffs.
 */
async function configurePage(tab?: ConfigTab, project?: ProjectInfo) {
  project ??= await pickProject({ requireIzzy: true });
  if (!project) { return; }
  const host: ConfigureHost = {
    read: readConfig,
    args: (p, id, state, v, way) => {
      // App: `app set` with what changed, the site icons as the whole new list.
      if (id === 'app') { return { args: [...appArgs(state as AppState, v), '--project', p.csproj.fsPath], hide: [] }; }
      // Sign-in: `auth add <way>` with that way's settings, as its form would send them.
      const form = id === 'auth' ? authForm(state as AuthState, way ?? 'individual') : formFor(id as 'email' | 'database', state as EmailState | DatabaseState);
      const secret = secretArgs(form.desc, v);
      return { args: [...form.words, ...settingFlags(form.desc, v as Values), ...secret.args, '--project', p.csproj.fsPath], input: secret.input, hide: secret.hide, label: id === 'auth' ? form.label : undefined };
    },
    change: async (p, args, label, input, page) => {
      const result = await dryRunAndReview(args, p, label, { input, page, build: false });
      if (result === 'applied') { izzy.forget(); changed(); }
      return result === 'applied';
    },
    write: async (p, args, label) => {
      const result = await dryRunAndReview(args, p, label, { direct: true, build: false });
      if (result === 'applied') { izzy.forget(); changed(); }
      return result === 'applied';
    },
    check: async (p, id) => {
      try { return { check: (await izzy.json<{ check?: ConfigCheck }>([id, 'check', '--json', '--project', p.csproj.fsPath], { cwd: p.root.fsPath })).check }; } catch (e) { return checkFrom(e); }
    },
    undo: () => undoLastChange(false),
    build: (p) => buildApp(p.root),
    giveRoles: (p, v) => giveRoles({ project: p, ...v, page: true }),
    addPolicy: (p, values, page) => addPolicy(p, values, page),
    tables: (p) => izzy.json<DbTables>(['database', 'tables', '--json', '--project', p.csproj.fsPath], { cwd: p.root.fsPath }),
    pull: async (p, args, page) => {
      // Pro: asked before izzy runs, as the other Pro items are.
      if (!hasPro(account.state.plan)) { await showGate(account, 'pro', { name: 'Making models from tables' } as ListItem); return false; }
      const result = await dryRunAndReview(args, p, 'the models', { page, build: false,
        more: (cs) => { const x = cs as ChangeSet & { behind?: Parameters<typeof behindText>[0]; notes?: string[] }; return [...behindText(x.behind), ...(x.notes ?? [])]; } });
      if (result === 'applied') { izzy.forget(); changed(); }
      return result === 'applied';
    },
    pro: () => hasPro(account.state.plan),
  };
  await showConfigure(project, host, tab ?? 'app');
}

/** `policy add`: the extension's form (izzy has no schema for it yet, hand-off 44), then the change reviewed. */
async function addPolicy(project: ProjectInfo, values: Record<string, unknown>, page?: ReviewPage): Promise<boolean> {
  const result = await dryRunAndReview([...policyArgs(values), '--project', project.csproj.fsPath], project, `the ${String(values.Name)} policy`, { page, build: !page });
  if (result === 'applied') { izzy.forget(); changed(); }
  return result === 'applied';
}

/** Who May Open It…'s argument: a Site Map row, a page's file, and (the tests) the answer, which skips the pick. */
type PageAccessArg = { route?: { uri: vscode.Uri } } | vscode.Uri | { uri: vscode.Uri; access?: string } | undefined;

/**
 * Who may open a page: Everyone, Anyone signed in or one of the app's policies, as `izzy set <file> --access`, reviewed
 * like any change. The current one is read by the extension (`pageAccess`, hand-off 49) and marked in the pick. Under a
 * folder's [Authorize] (an _Imports.razor), Everyone is listed with why it can't be picked: izzy changes nothing there.
 */
async function pageAccessCommand(arg: PageAccessArg) {
  const uri = arg instanceof vscode.Uri ? arg : arg && 'route' in arg && arg.route ? arg.route.uri : arg && 'uri' in arg ? arg.uri : vscode.window.activeTextEditor?.document.uri;
  const answer = arg && !(arg instanceof vscode.Uri) && 'access' in arg ? arg.access : undefined;
  if (!uri || !uri.fsPath.endsWith('.razor')) { void vscode.window.showInformationMessage('Open a page (a .razor file with an @page line) to choose who may open it.'); return; }
  const project = await pickProject({ requireIzzy: true, uri });
  if (!project) { return; }
  const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
  const name = path.basename(uri.fsPath, '.razor');
  if (!/^\s*@page\s/m.test(text)) { void vscode.window.showInformationMessage(`${name} has no @page line: only a page has an address to keep people from.`); return; }
  const current = pageAccess(uri.fsPath, text, project.root.fsPath);
  let auth: AuthState;
  try { auth = await busy(readConfig(project, 'auth')) as AuthState; } catch (e) { await handleCliError(account, e); return; }
  if (!auth.providers.length) {
    const go = await vscode.window.showInformationMessage('Your app has no sign-in yet, so everyone can open every page. Set up sign-in first.', 'Set Up Sign-in…');
    if (go) { await configurePage('auth', project); }
    return;
  }
  const inherited = current.kind !== 'everyone' && current.from ? current.from : undefined;
  const folder = inherited ? vscode.workspace.asRelativePath(path.dirname(inherited)) : '';
  const now = (v: string) => (current.kind === 'everyone' ? v === 'Everyone' : current.kind === 'authenticated' ? v === 'Authenticated' : current.kind === 'policy' && current.policy === v);
  type Pick = vscode.QuickPickItem & { value?: string; why?: string; newPolicy?: boolean };
  const mark = (v: string, d: string) => (now(v) ? `Now · ${d}` : d);
  const picks: Pick[] = [
    inherited
      ? { label: 'Everyone', description: 'Not for this page now', detail: `Every page in ${folder} needs sign-in (its _Imports.razor), and izzy can’t open one of them to everyone yet.`, why: 'folder' }
      : { label: 'Everyone', value: 'Everyone', description: mark('Everyone', 'Signed in or not') },
    { label: 'Anyone signed in', value: 'Authenticated', description: mark('Authenticated', 'Any account') },
    { label: 'Policies', kind: vscode.QuickPickItemKind.Separator },
    ...(auth.policies ?? []).map((p): Pick => ({ label: p.name, value: p.name, description: mark(p.name, policyRule(p)), detail: p.summary ?? undefined })),
    { label: '', kind: vscode.QuickPickItemKind.Separator },
    { label: '$(add) New Policy…', description: 'Who gets in by role, claim or sign-in', newPolicy: true },
  ];
  let picked: Pick | undefined;
  if (answer !== undefined) {
    picked = picks.find((p) => p.value === answer) ?? picks.find((p) => p.label === answer);
  } else {
    picked = await vscode.window.showQuickPick(picks, { title: `Who May Open ${pageTitle(uri.fsPath, text)}?`, placeHolder: `Now: ${accessText(current)}`, matchOnDescription: true, ignoreFocusOut: true });
  }
  if (!picked) { return; }
  if (picked.newPolicy) { await configurePage('policies', project); return; }
  if (picked.why === 'folder') {
    const open = await vscode.window.showInformationMessage(`Every page in ${folder} needs sign-in: its _Imports.razor says [Authorize]. izzy can’t open one of them to everyone yet.`, 'Open _Imports.razor');
    if (open) { await vscode.window.showTextDocument(vscode.Uri.file(inherited!)); }
    return;
  }
  if (!picked.value || now(picked.value)) { return; }
  const file = path.relative(project.root.fsPath, uri.fsPath).split(path.sep).join('/');
  const result = await dryRunAndReview(['set', file, '--access', picked.value, '--project', project.csproj.fsPath], project, `who may open ${name}`, { build: false });
  if (result === 'applied') { izzy.forget(); changed(); }
}

/** Give a User Roles…'s answers, which skip its questions (the tests). */
interface GiveRoles { id?: 'auth'; project?: ProjectInfo; email?: string; roles?: string[]; confirmEmail?: boolean;
  /** From the Configure page: the outcome is returned for the page to show, not shown as a notification. */
  page?: boolean }

/**
 * `user set`: confirms an account's email or gives it roles, in the app's database. izzy checks it first
 * (`--dry-run --json`); it isn't a file change, so there's no review or Undo: a modal says what will change.
 */
async function giveRoles(arg?: GiveRoles): Promise<{ done?: string; error?: string } | undefined> {
  const project = arg?.project ?? await pickProject({ requireIzzy: true });
  if (!project) { return; }
  let state: AuthState;
  try { state = await busy(readConfig(project, 'auth')) as AuthState; } catch (e) { await handleCliError(account, e); return; }
  const email = arg?.email ?? await vscode.window.showInputBox({
    title: 'Give a User Roles', prompt: 'The account’s email address. It must exist: register it in the app first.', placeHolder: 'name@example.com',
    validateInput: (v) => (/^\S+@\S+$/.test(v.trim()) ? undefined : 'Enter an email address, like name@example.com.'),
  });
  if (!email?.trim()) { return; }
  let roles = arg?.roles;
  let confirm = arg?.confirmEmail ?? false;
  if (!roles) {
    const CONFIRM = 'Confirm their email';
    const picked = await vscode.window.showQuickPick([
      ...policyRoles(state).map((r) => ({ label: r, description: (state.policies ?? []).filter((p) => p.roles.includes(r)).map((p) => p.name).join(', ') })),
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      { label: CONFIRM, description: 'So they can sign in without the email' },
    ], { title: `Give ${email.trim()} Roles`, canPickMany: true, placeHolder: 'The roles to give (the ones the app’s policies ask for)', ignoreFocusOut: true });
    if (!picked?.length) { return; }
    roles = picked.filter((p) => p.label !== CONFIRM).map((p) => p.label);
    confirm = picked.some((p) => p.label === CONFIRM);
  }
  const args = ['user', 'set', email.trim(), ...(confirm ? ['--confirm-email'] : []), ...roles.flatMap((r) => ['--role', r]), '--project', project.csproj.fsPath];
  type UserSet = { user: { email: string }; emailConfirmedBefore: boolean; emailConfirmed: boolean; rolesGiven: string[]; rolesHad: string[] };
  let plan: UserSet;
  try {
    plan = await busy(izzy.json<UserSet>([...args, '--dry-run', '--json'], { cwd: project.root.fsPath }));
  } catch (e) {
    // No such account, a role no policy asks for: izzy's sentence says what to do.
    const error = e instanceof Error ? e.message : String(e);
    if (arg?.page) { return { error }; }
    void vscode.window.showWarningMessage(error);
    return;
  }
  const what = [
    plan.rolesGiven.length ? `give ${plan.user.email} the ${plan.rolesGiven.length === 1 ? 'role' : 'roles'} ${plan.rolesGiven.join(', ')}` : '',
    confirm && !plan.emailConfirmedBefore ? 'confirm their email' : '',
  ].filter(Boolean);
  if (!what.length) {
    const done = `${plan.user.email} already has that. Nothing to change.`;
    if (arg?.page) { return { done }; }
    void vscode.window.showInformationMessage(done);
    return;
  }
  const sentence = what.join(' and ');
  const ok = await vscode.window.showInformationMessage(`${sentence[0].toUpperCase()}${sentence.slice(1)}?`,
    { modal: true, detail: 'This changes the app’s database, as the app reads it here. Undo can’t take it back.' }, 'Change');
  if (ok !== 'Change') { return; }
  try {
    await izzy.run(args, { cwd: project.root.fsPath });
    const done = `${plan.user.email} ${[plan.rolesGiven.length ? `now has ${plan.rolesGiven.join(', ')}` : '', confirm && !plan.emailConfirmedBefore ? 'is confirmed' : ''].filter(Boolean).join(' and ')}.`;
    if (arg?.page) { return { done }; }
    void vscode.window.showInformationMessage(`Done: ${done}`);
  } catch (e) {
    if (arg?.page) { return { error: e instanceof Error ? e.message : String(e) }; }
    await handleCliError(account, e);
  }
  return undefined;
}

/** `izzy email check` / `database check`: whether the server answers (and the migrations), nothing changed. */
async function configureCheck(id?: ConfigId, project?: ProjectInfo) {
  if (!id) { return; }
  project ??= await pickProject({ requireIzzy: true });
  if (!project) { return; }
  const p = project;
  const what = id === 'email' ? 'the SMTP server' : 'the database';
  let check: ConfigCheck | undefined;
  let refusal: string | undefined;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Checking ${what}…` }, async () => {
    try {
      check = (await izzy.json<{ check?: ConfigCheck }>([id!, 'check', '--json', '--project', p.csproj.fsPath], { cwd: p.root.fsPath })).check;
    } catch (e) {
      // A failed check exits 1 with its JSON on stdout; not set up, izzy says so in a sentence.
      const found = e instanceof CliError && e.stdout ? jsonIn(e.stdout)?.value as { check?: ConfigCheck } | undefined : undefined;
      check = found?.check;
      refusal = e instanceof Error ? e.message : String(e);
    }
  });
  const { ok, text } = checkText(id, check, refusal);
  const show = ok ? vscode.window.showInformationMessage : vscode.window.showWarningMessage;
  const choice = await show(text, ...(ok ? [] : [id === 'email' ? 'Change Email…' : 'Change Database…']));
  if (choice) { await configurePage(id, p); }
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
