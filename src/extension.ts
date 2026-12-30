import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Account, handleCliError, hasPro, labelsPro, isSignedIn, showGate } from './account';
import { CatalogProvider, RecentComponents, searchCatalog, setHavePro, tierLabel } from './catalog';
import { loadCapabilities } from './capabilities';
import { appArgs, AppState, openingArea, SettingsArea, SettingsAreaId, settingsAreas, AuthState, authForm, behindText, checkText, CONFIG_IDS, isSetUp, ConfigCheck, ConfigId, ConfigState, DatabaseState, DbTables, EmailState, formFor, newMigrationsArgs, policyArgs, PolicyUse, appRoles, policyRule, providerName, UserChange, UserList } from './configure';
import { deletePage, renamePage } from './pageFiles';
import { addressArgs, askAddress, askUnder, linksTo, showPlaces, unsureNotes } from './pageAddress';
import { accessText, pageAccess, pageTitle, plainAddress } from './pages';
import { checkFrom, closeConfigure, ConfigTab, ConfigureHost, configureShowTables, initConfigurePage, onDidShowArea, showConfigure, tablesKnown } from './configurePage';
import { addPanelColumn, AddApp, AddHost, AddItemId, ComponentInfo, CrudModelInfo, cursorMoved, initAddPage, PageTemplate, isBlk, isCrud, isLay, isTpl, lastAddItem, lastAddItemOf, showAdd } from './addPage';
import { applyArgs, ChangeSet, CliError, cliReady, CrudModel, commandLine, describeWords, EXIT_STALE, findToolManifest, jsonIn, secretArgs, setCommandPrefix, isOlder, itemCommand, InitApp, ItemDescription, itemWords, Izzy, LinkPlace, ListItem, markRequired, MIN_CLI, PreviewInfo, resolveEnv, setInstalledVersion, settingFlags, SettingSchema } from './cli';
import { choiceStep, collectWithQuickPick, addAppTypes, textStep, useQuickPick, Values } from './form';
import { collectWithPanel, formJustSubmitted, PanelOptions } from './formPanel';
import { ComponentData, componentPlace, insertAtPlace, insertComponent, noteMoved, onDidChangeInsertTarget, razorCursor, razorEditor, safeLine, trackRazorEditors } from './components';
import { IconLists } from './iconList';
import { setExtensionUri } from './icons';
import { Inspector, secondarySidebarSupported, viewId } from './inspector';
import { openFeedback } from './feedback';
import { AppProvider, CatalogViewProvider, changed, dismissGetStarted, GetStartedProvider, HelpProvider, initSidebarState, markDone, rememberApp, reportBug, rowBadges, showGetStartedAgain, sidebarChanged, status } from './sidebar';
import { DbUpdate, initAppsPage, showApps } from './appsPage';
import { appFacts, kindPhrase } from './appKind';
import { GetStartedPages, START_VIEWS } from './getStarted';
import { initSetupPage, showSetup } from './setupPage';
import { contrastChecks } from './contrast';
import { findModelClasses, findProjects, hasNavigation, pickProject, ProjectInfo } from './project';
import { buildApp, lastChangeLabel, registerReviewCommands, reviewChanges, ReviewPage, ReviewResult, undoLastChange } from './review';
import { Upgrades } from './upgrade';
import { Audit, findRoutes, Route } from './audit';
import { PagesProvider } from './pagesView';
import { LibraryCheck } from './check';
import { TokenHelp } from './tokens';
import { askColorRename, ColorActions, isNewColor, newColorArgs, openUse, refusalUses, removeColorArgs, renameColorArgs } from './colors';
import { reportText, runChecks, showSetupCheck } from './doctor';
import { pickAccount } from './people';
import { Preview } from './preview';
import { ThemeEditor } from './theme';
import { copyText } from './copy';
import { initElements } from './elements';
import { setOption, TagActions, TagHover } from './setOption';
import { RefactorActions, Refactors } from './refactor';
import { openColumn } from './showFile';

let izzy: Izzy;
let account: Account;
let catalog: CatalogProvider;
let recent: RecentComponents;
/** izzy's description of every component, for the Properties view and Catalog › Components. */
let componentLib: ComponentData;
let iconLib: IconLists | undefined;
let extContext: vscode.ExtensionContext;
let libraryCheck: LibraryCheck | undefined;
let tokenHelp: TokenHelp | undefined;
let themeEditorRef: ThemeEditor | undefined;
let previewRef: Preview | undefined;
let pagesRef: PagesProvider | undefined;

export async function activate(context: vscode.ExtensionContext) {
  extContext = context;
  registerReviewCommands(context);
  initElements(context.extensionUri);
  initConfigurePage(context.extensionUri);
  initAddPage(context.extensionUri);
  initAppsPage(context.extensionUri);
  initSetupPage(context.extensionUri);
  setExtensionUri(context.extensionUri);
  context.subscriptions.push(trackRazorEditors(), onDidChangeInsertTarget(() => cursorMoved()));
  const log = vscode.window.createOutputChannel('IzzyBlazor', { log: true });
  izzy = new Izzy(log);
  // Commands shown and copied start as izzy runs here: `dotnet izzy` where the app pins its own izzy.
  setCommandPrefix((cwd) => (izzy.invocation(cwd).local ? ['dotnet', 'izzy'] : ['izzy']));
  account = new Account(izzy);
  catalog = new CatalogProvider(izzy);

  // First, so every label drawn after a plan change has it: Pro items say "Pro" only without Pro.
  context.subscriptions.push(account.onDidChange((state) => { setHavePro(!labelsPro(state.plan)); }));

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

  // The components inserted last, Recent on Catalog › Components; the Catalog view's four kinds.
  recent = new RecentComponents(context.globalState);
  context.subscriptions.push(vscode.window.createTreeView('izzy.catalog', { treeDataProvider: new CatalogViewProvider() }));
  context.subscriptions.push(log, account);

  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  // Sidebar sections: Get started (until done), Your app, Help & Feedback.
  initSidebarState(context);
  // The theme's contrast as the Appearance page last measured it: Project's Appearance badge and an Accessibility row.
  contrastChecks.init(context.workspaceState);
  context.subscriptions.push(contrastChecks);
  const getStarted = new GetStartedProvider();
  const startPages = new GetStartedPages(vscode.Uri.joinPath(context.extensionUri, 'media'), getStarted);
  const appProvider = new AppProvider((project, id) => readConfig(project, id));
  // Project's rows show their state as a badge on the right (a count, ↑), drawn as a file decoration.
  context.subscriptions.push(vscode.window.registerFileDecorationProvider(rowBadges));
  // Preview with Hot Reload is the title bar's ▶ (■ while the app runs); the view's description says it's running.
  const appView = vscode.window.createTreeView('izzy.app', { treeDataProvider: appProvider });
  const runningText = () => { appView.description = status.running ? (status.runningUrl ? 'Running' : 'Starting…') : undefined; };
  context.subscriptions.push(sidebarChanged(runningText));
  // Settings opens on the area that needs a look, else the one viewed last.
  context.subscriptions.push(onDidShowArea(({ tab }) => void context.workspaceState.update('izzy.settings.area', tab)));
  context.subscriptions.push(
    ...START_VIEWS.map((id) => vscode.window.registerWebviewViewProvider(id, startPages)), startPages.bind(),
    appView,
    vscode.window.createTreeView('izzy.help', { treeDataProvider: new HelpProvider() }),
    account.onDidChange((a) => { status.signedIn = isSignedIn(a.plan); status.pro = !labelsPro(a.plan); catalog.redraw(); changed(); }),
  );
  cmd('izzy.dismissGetStarted', () => dismissGetStarted());
  // Get Started's "skip" on Sign in: IzzyBlazor App needs no account, so the step counts as done.
  cmd('izzy.skipSignIn', () => markDone('signin'));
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
  cmd('izzy.auditPage', (arg?: vscode.Uri | { route?: Route }) => arg && 'route' in arg && arg.route ? audit.auditRoute(arg.route) : audit.auditFile(arg instanceof vscode.Uri ? arg : undefined));
  cmd('izzy.audit.rerun', () => audit.rerun());
  cmd('izzy.audit.rerunPage', (node) => audit.rerunPage(node));
  cmd('izzy.audit.clear', () => audit.clear());
  cmd('izzy.audit.openReport', () => audit.openReport());
  cmd('izzy.audit.openPageReport', (node) => audit.openPageReport(node));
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
  cmd('izzy.audit.checkAs', () => audit.checkAs());
  cmd('izzy.audit.checkPageAs', (page: string, as: string, name: string) => audit.checkPageAs(page, as, name));
  cmd('izzy.audit.checkEveryone', (page?: unknown) => audit.checkEveryone(typeof page === 'string' ? page
    : (page as { type?: string; page?: { path: string } } | undefined)?.type === 'page' ? (page as { page: { path: string } }).page.path : undefined));
  cmd('izzy.audit.showFinding',(key: string, element?: string) => audit.showFinding(key, element));

  const componentData = componentLib = new ComponentData(izzy);
  const iconLists = iconLib = new IconLists(izzy);
  const inspector = new Inspector(izzy, account, componentData, iconLists, (p) => tokenHelp!.colorGroups(p));
  // Native ways into a component's options: Set Option… in the light bulb menu, and a hover on the tag.
  const razor: vscode.DocumentSelector = [{ language: 'aspnetcorerazor' }, { language: 'razor' }, { pattern: '**/*.razor' }];
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(razor, new TagActions(), { providedCodeActionKinds: TagActions.kinds }),
    vscode.languages.registerCodeActionsProvider(razor, new RefactorActions(), { providedCodeActionKinds: RefactorActions.kinds }),
    vscode.languages.registerHoverProvider(razor, new TagHover(componentData)),
  );
  cmd('izzy.setOption', (uri?: vscode.Uri | string, offset?: number) => setOption(izzy, account, componentData, iconLists, uri, offset, (p) => tokenHelp!.colorGroups(p)));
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

  cmd('izzy.refresh', () => { izzy.forget(); catalog.refresh(); componentData.clear(); return checkCli(); });
  const needsComponents = () => {
    if (cliReady()) { return true; }
    void vscode.window.showInformationMessage(`Components need izzy ${MIN_CLI} or later.`, 'Update izzy').then((c) => c && vscode.commands.executeCommand('izzy.installCli'));
    return false;
  };
  cmd('izzy.insertComponent', async (arg: unknown) => {
    const item = asItem(arg);
    if (needsComponents() && item && (await insertComponent(izzy, item, (e) => handleCliError(account, e, item)))) { recent.add(item.id); void markDone('added'); }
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
  cmd('izzy.addItem', (arg?: unknown) => addItem(asItem(arg)));
  cmd('izzy.addAtCursor', addAtCursor);
  cmd('izzy.insertBlock', (arg: unknown) => { const item = asItem(arg); return item && insertBlockAtCursor(item); });
  cmd('izzy.newApp', (arg?: unknown) => newApp(asItem(arg)));
  // CRUD: one izzy item whose Mode makes a data grid (one page, edits in a dialog) or separate pages (Pro).
  // izzy.addCrud is the catalog's CRUD item, with izzy's own mode.
  // CRUD Data Grid and CRUD Pages: the Add page, whose one form switches between them; the catalog's CRUD opens on Data Grid.
  cmd('izzy.addCrud', (uri?: unknown) => addPage('crudGrid', uri));
  cmd('izzy.addCrudGrid', (uri?: unknown) => addPage('crudGrid', uri));
  cmd('izzy.addCrudPages', (uri?: unknown) => addPage('crudPages', uri));
  const preview = new Preview(context, (line) => izzy.log.info(line));
  previewRef = preview;
  context.subscriptions.push(preview);
  // Preview as (izzy preview): who the app can be shown as, and izzy's piece in Program.cs, reviewed as any change.
  preview.host = {
    info: (project) => izzy.json<PreviewInfo>(['preview', '--project', project.csproj.fsPath], { cwd: project.root.fsPath }),
    install: async (project) => (await dryRunAndReview(['preview', 'add', '--project', project.csproj.fsPath], project, 'izzy’s preview piece', { build: false })) === 'applied',
    addSignIn: (project) => { void configurePage('auth', project); },
    pickAccount: (project, current) => pickAccount(izzy, project, 'Preview As an Account', current),
    addPersona: (project) => { void configurePage('auth', project, 'people'); },
    checkEveryone: (project, page) => { void audit.checkEveryone([page], project); },
  };
  cmd('izzy.preview', (arg?: unknown) => preview.show(arg instanceof vscode.Uri ? arg : undefined));
  // The Project view's ▶: the same, with the view's own icon (the editor's title bar keeps the preview icon).
  // The editor menu's, named for the page it opens on.
  cmd('izzy.previewThis', (arg?: unknown) => preview.show(arg instanceof vscode.Uri ? arg : undefined));
  cmd('izzy.app.preview', () => preview.show());
  cmd('izzy.stopPreview', () => preview.stop());
  // The Pages group's preview button: the row's page, asking for a {parameter} with no value yet.
  cmd('izzy.previewPage', (node?: { route?: Route }) => node?.route && preview.showPage(node.route));
  // A Pages row's click: its file in the code's editor group, never over the Preview.
  // The Site Map view (izzy.pages): the app's pages by title and address; it selects the page you're on.
  const pages = new PagesProvider(() => preview.shownPath);
  pagesRef = pages;
  const pagesView = vscode.window.createTreeView('izzy.pages', { treeDataProvider: pages, showCollapseAll: true });
  pages.attach(pagesView);
  context.subscriptions.push(pages, pagesView, preview.onDidNavigate((at) => { void pages.revealAddress(at); }));
  cmd('izzy.pages.refresh', () => pages.refresh());
  cmd('izzy.pages.expandAll', () => pages.expandAll());
  cmd('izzy.pages.find', () => pages.findPage());
  cmd('izzy.openPage', (node?: { route?: Route }) => node?.route && preview.openFile(node.route));
  // A page's right-click menu in the Site Map.
  type OnPage = { route?: Route; to?: string } | undefined;
  cmd('izzy.pages.openToSide', async (node: OnPage) => {
    if (!node?.route) { return; }
    const at = new vscode.Position(node.route.line, 0);
    await vscode.window.showTextDocument(node.route.uri, { viewColumn: vscode.ViewColumn.Beside, selection: new vscode.Range(at, at) });
  });
  // The address so far; the page's name finishes it (add.js, routeOf).
  cmd('izzy.pages.newUnder', async (node: OnPage) => {
    const project = node?.route && await pickProject({ requireIzzy: true, uri: node.route.uri });
    if (project) { await addPage('page', { project }, { Route: `${node!.route!.template.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/$/, '') }); }
  });
  cmd('izzy.pages.copyAddress', (node: OnPage) => node?.route && copyText(plainAddress(node.route.template || '/')));
  cmd('izzy.pages.reveal', (node: OnPage) => node?.route && vscode.commands.executeCommand('revealInExplorer', node.route.uri));
  cmd('izzy.pages.rename', (node: OnPage) => node?.route && renamePage(node.route, async () => {
    const project = await pickProject({ requireIzzy: true, uri: node.route!.uri });
    if (project) { await buildApp(project.root); }
  }, node.to));
  cmd('izzy.pages.changeAddress', (node: ChangeAddress) => node?.route && changeAddress({ ...node, route: node.route }));
  cmd('izzy.pages.delete', async (node: OnPage) => {
    if (!node?.route) { return; }
    const route = node.route, project = await pickProject({ requireIzzy: true, uri: route.uri });
    const links = project && await busy(linksTo(izzy, project, route));
    await deletePage(route, links, async () => { if (project && links) { await showPlaces(project, links, `Links to ${path.basename(route.uri.path)}`); } });
  });
  const themeEditor = new ThemeEditor(context, izzy, account, componentData, preview, iconLists, tokenHelp);
  context.subscriptions.push(themeEditor);
  themeEditorRef = themeEditor;
  // `csproj` names the app by its project file (the Accessibility view's theme row, which keeps no ProjectInfo).
  cmd('izzy.editTheme', async (arg?: { tab?: 'theme' | 'colors' | 'icons'; project?: ProjectInfo; csproj?: string }) => {
    const project = arg?.project ?? (arg?.csproj ? (await findProjects()).find((p) => p.csproj.fsPath === arg.csproj) : undefined);
    return themeEditor.open(arg?.tab, false, project);
  });
  // Project › Add…: the Add page, on the item it was last on; its own list is where to pick (Israel, Dec 5).
  cmd('izzy.add', (arg?: unknown) => addPage(lastAddItem(), arg));
  // The Catalog view (Israel, Dec 5): izzy's page templates, blocks and components on the Add page with their list,
  // each on the one last used; Apps is New App's starters and kits.
  cmd('izzy.catalog', (arg?: { kind?: 'pages' | 'blocks' | 'components' | 'apps'; project?: ProjectInfo }) => {
    const kind = arg?.kind ?? 'pages';
    if (kind === 'apps') { return newApp(); }
    return addPage(lastAddItemOf(kind === 'blocks' ? 'block' : kind === 'components' ? 'library' : 'template'), arg?.project ? { project: arg.project } : undefined);
  });
  cmd('izzy.newPage', (arg?: unknown) => addPage('page', arg));
  cmd('izzy.newComponent', (arg?: unknown) => addPage('razor', arg));
  cmd('izzy.newColor', (arg?: unknown) => newColor(arg));
  cmd('izzy.renameColor', (arg?: unknown) => renameColor(arg));
  cmd('izzy.removeColor', (arg?: unknown) => removeColor(arg));
  cmd('izzy.init', init);
  cmd('izzy.agent', agentFiles);
  // Project › Configure: email, the database and sign-in, from izzy's state and its settings; policies and roles.
  // The rows open the Configure page on their tab.
  cmd('izzy.configure', (arg?: { id?: ConfigTab; project?: ProjectInfo; way?: string }) => configurePage(arg?.id ?? 'app', arg?.project, arg?.way));
  // Project › Settings: the page on the area that needs a look, else the one viewed last.
  cmd('izzy.settings', (arg?: { project?: ProjectInfo }) => configurePage(undefined, arg?.project));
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
  // Show Get Started (Help and Feedback, the Command Palette): back after it was hidden or finished, and opened.
  cmd('izzy.getStarted', async () => {
    await showGetStartedAgain();
    await vscode.commands.executeCommand('setContext', 'izzy.getStarted', 'on');
    await vscode.commands.executeCommand('setContext', 'izzy.emptyView', 'steps');
    await vscode.commands.executeCommand(`${status.hasProject ? 'izzy.getStartedFolded' : 'izzy.getStartedView'}.focus`);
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
  return process.env.IZZY_TEST ? { izzy, appProvider, preview, pages, theme: themeEditor, audit: audit.treeData } : undefined;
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
  if (state === 'ok') { catalog.refresh(); void libraryCheck?.checkAll(); tokenHelp?.refresh(); void warmUp(); }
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
  status.hasProject = projects.some((p) => p.izzyVersion);
  // Get Started's agent step: an app here with the IzzyBlazor skill (izzy agent, or Create App's Connect coding agents).
  status.agentFiles = projects.some((p) => p.izzyVersion && hasAgentFiles(p.root.fsPath));
  // The start view's Recent: the apps opened with IzzyBlazor.
  for (const p of projects.filter((x) => x.izzyVersion)) { void rememberApp({ path: p.root.fsPath, name: p.name }); }
  const without = projects.filter((p) => !p.izzyVersion);
  status.folder = !vscode.workspace.workspaceFolders?.length ? { kind: 'none' }
    : status.hasProject ? { kind: 'izzy' }
    : without.length === 1 ? { kind: 'app', name: without[0].name, phrase: kindPhrase((await readAppFacts(without[0]).catch(() => undefined))?.kind ?? '.NET') }
    : without.length > 1 ? { kind: 'apps', count: without.length }
    : { kind: 'empty' };
  changed();
  catalog.setHasProject(status.hasProject);
  // izzy runs from the app's folder, so the app's own izzy (its tool manifest) answers. With several apps,
  // one that pins izzy comes first.
  const apps = projects.filter((p) => p.izzyVersion);
  const app = apps.find((p) => findToolManifest(p.root.fsPath)) ?? apps[0];
  if (izzy.setAppDir(app?.root.fsPath) && cliChecked) { await checkCli(); }
}

/** The files `izzy agent` writes for coding agents: the IzzyBlazor skill. */
function hasAgentFiles(folder: string): boolean {
  return ['.agents', '.claude'].some((d) => fs.existsSync(path.join(folder, d, 'skills', 'izzyblazor', 'SKILL.md')));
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

async function openItem(item: ListItem, _keep = false) {
  izzy.log.info(`Open item: ${item.kind} ${item.id} (${item.name})`);
  // Components, blocks and page templates have their Catalog page; starters and kits, Catalog › Apps.
  if (item.kind === 'starter' || item.kind === 'kit') { return newApp(item); }
  const onPage = item.kind === 'component' ? `cmp:${item.id}` as const : addItemOf(item);
  if (onPage) { return addPage(onPage); }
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
/** `add crud …`, or one of its pages alone: run again, it changes the pages it made. */
const isCrudRun = (args: string[]) => args[1] === 'crud' || (args[1] === 'page' && ['list', 'details', 'form'].includes(args[2]));

/** izzy's changes with the files they replace as changed files, not new ones: a diff each, and Undo puts them back. */
async function replacing(cs: ChangeSet, conflicts: string[], root: vscode.Uri): Promise<ChangeSet> {
  const over = cs.creates.filter((c) => conflicts.includes(c.path) && c.text !== undefined);
  const inserts = await Promise.all(over.map(async (c) => {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, c.path));
    return { path: c.path, offset: 0, length: doc.getText().length, text: c.text! };
  }));
  return { ...cs, creates: cs.creates.filter((c) => !over.includes(c)), inserts: [...cs.inserts, ...inserts] as ChangeSet['inserts'], conflicts: [] };
}

async function dryRunAndReview(args: string[], project: ProjectInfo, label: string,
  { item, build = true, refused, expected, direct, warnings, input, page, more, over }: {
    /** Files that are there already are replaced, each reviewed as a changed file (CRUD run again for its own pages). */
    over?: boolean; item?: ListItem; build?: boolean; refused?: (e: unknown) => Promise<boolean>; expected?: RegExp;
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
    let replaces = false;
    try {
      cs = await vscode.window.withProgress(
        { location: page ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification, title: `Preparing ${label}\u2026`, cancellable: !page },
        async (_p, token) => {
          if (!over) { return izzy.dryRun(args, project.root.fsPath, token, input); }
          const { conflicts } = await izzy.dryRunOver(args, project.root.fsPath, token);
          if (!conflicts.length) { return izzy.dryRun(args, project.root.fsPath, token); }
          replaces = true;
          return replacing(await izzy.dryRun([...args, '--overwrite'], project.root.fsPath, token), conflicts, project.root);
        },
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
          await izzy.json<ChangeSet>(applyArgs([...args, ...(overwrite || replaces ? ['--overwrite'] : [])], preview), { cwd: project.root.fsPath, input });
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

/** The Add page's item for a catalog item: a block, a page template, or the blank page, component and CRUD. */
function addItemOf(item: ListItem): AddItemId | undefined {
  if (item.kind === 'block' || item.kind === 'section') { return `blk:${item.id}`; }
  if (item.kind === 'layout') { return `lay:${item.id}`; }
  if (item.kind !== 'page') { return undefined; }
  return item.id === 'page' ? 'page' : item.id === 'razor' ? 'razor' : item.id === 'crud' ? 'crudGrid' : `tpl:${item.id}`;
}

async function addItem(item?: ListItem, at?: { file: string; line: number; uri?: vscode.Uri }) {
  item ??= await searchCatalog(catalog);
  if (!item) { return; }
  // Blocks and page templates: the Add page on the item, which shows its own gates; from + or a drop, at the line.
  const onPage = addItemOf(item);
  if (onPage) {
    return addPage(onPage, at?.uri ?? (at ? undefined : vscode.window.activeTextEditor?.document.uri),
      at ? { Into: at.file, __line: String(at.line), Place: 'line' } : undefined);
  }
  // A component goes in at the cursor; a starter or kit makes a new app.
  if (item.kind === 'component') { const c = item; return insertComponent(izzy, c, (e) => handleCliError(account, e, c)); }
  if (item.kind === 'starter' || item.kind === 'kit') { return newApp(item); }
  // Anything else izzy lists later: its own settings form.
  izzy.log.info(`Add ${item.id}: tier ${item.tier}, signed in as ${account.state.plan}`);
  if (!(await reaches(item))) { izzy.log.info(`Add ${item.id}: stopped at the tier prompt`); return; }
  const project = await pickProject({ requireIzzy: true });
  if (!project) { izzy.log.info(`Add ${item.id}: no IzzyBlazor app chosen or found (${(await findProjects()).map((p) => `${p.name}=${p.izzyVersion ?? 'no IzzyBlazor'}`).join(', ') || 'no .csproj'})`); return; }
  const desc = await busy(izzy.describe(item)).catch((e) => { void handleCliError(account, e, item); return undefined; });
  if (!desc) { return; }
  const buildArgs = (v: Values) => ['add', ...itemWords(desc), ...settingFlags(desc, v), '--project', project.csproj.fsPath];
  const values = await collect(desc, `Add ${desc.name}`, buildArgs, project.root.fsPath);
  if (!values) { return; }
  await dryRunAndReview(buildArgs(values), project, desc.name, { item });
}

/**
 * A block's flags, for an item with izzy's `Into` (the page or layout): with the Add page's line (`__line`, never a
 * setting) `--at <file>:<line>`, izzy's place above that line; without, `--into`, and izzy places it.
 */
export function blockPlace(desc: ItemDescription) {
  const props = desc.parameters.properties;
  const into = Object.keys(props).find((k) => props[k]['x-option'] === 'into');
  if (!into) { return undefined; }
  const flags = (v: Values) => {
    const n = String(v[LINE] ?? '').trim();
    const { [LINE]: _l, ...settings } = v;
    if (!/^[1-9][0-9]*$/.test(n)) { return settingFlags(desc, settings); }
    const file = String(settings[into] ?? props[into].default ?? '').trim();
    const { [into]: _i, ...others } = settings;
    return [...settingFlags(desc, others), '--at', `${file}:${n}`];
  };
  return { flags };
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
    if (await insertComponent(izzy, item, (e) => handleCliError(account, e, item))) { recent.add(item.id); void markDone('added'); }
    return;
  }
  const spot = safeLine(editor.document, editor.selection.active.line);
  noteMoved(spot.movedOut);
  const file = path.relative(project.root.fsPath, editor.document.uri.fsPath).split(path.sep).join('/');
  await addItem(pick.i, { file, line: spot.line + 1, uri: editor.document.uri });
}

/** A block at the cursor's line in the open .razor page: the Add page on the block, at that page and line. */
async function insertBlockAtCursor(item: ListItem) {
  const editor = await razorEditor();
  // No page to insert into: the + still works, as Add to App (the Add page asks where it goes).
  if (!editor) { return addItem(item); }
  const project = await pickProject({ requireIzzy: true, uri: editor.document.uri });
  if (!project || !editor.document.uri.fsPath.startsWith(project.root.fsPath)) { return addItem(item); }
  if (editor.document.isDirty) { await editor.document.save(); } // izzy reads the page from disk for blocks
  const spot = safeLine(editor.document, editor.selection.active.line);
  noteMoved(spot.movedOut);
  const file = path.relative(project.root.fsPath, editor.document.uri.fsPath).split(path.sep).join('/');
  await addItem(item, { file, line: spot.line + 1, uri: editor.document.uri });
}

/**
 * Catalog › Apps (New App…): the page with izzy's starters and app kits, on the one given or the one last used. It
 * makes the app itself, in the page (appsPage.ts): no Quick Pick, form, modal or notifications.
 */
async function newApp(item?: ListItem) {
  await showApps({
    list: () => catalog.all(),
    describe: (i) => izzy.describe(i),
    account: () => ({ signedIn: isSignedIn(account.state.plan), pro: hasPro(account.state.plan), label: labelsPro(account.state.plan), preview: account.state.plan === 'preview' }),
    signIn: async () => { await account.signIn(); },
    signUp: async () => { await vscode.env.openExternal(vscode.Uri.parse('https://account.izzyblazor.com')); },
    getPro: async (i) => { await showGate(account, 'pro', i); },
    dryRun: (args, cwd, token) => izzy.dryRun(args, cwd, token),
    write: async (args, cwd, token, onLine) => {
      const r = await izzy.capture(args, { cwd, token, onLine });
      for (const l of r.stdout.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) { izzy.log.info(l); onLine(l); }
      return { code: r.code, stderr: r.stderr };
    },
    databaseUpdate: async (cwd, token, onLine) => {
      onLine('izzy database update');
      const r = await izzy.capture(['database', 'update', '--json'], { cwd, token, onLine });
      if (r.cancelled || token.isCancellationRequested) { return { cancelled: true }; }
      // izzy's JSON on stdout, failures included (database check's error kinds, exit 1); else its sentence on stderr.
      const at = r.stdout.indexOf('{');
      let result: DbUpdate | undefined;
      try { result = at >= 0 ? JSON.parse(r.stdout.slice(at, r.stdout.lastIndexOf('}') + 1)) as DbUpdate : undefined; } catch { result = undefined; }
      for (const n of result?.notes ?? []) { onLine(n); }
      const said = r.stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      return result ? { result, error: result.ok ? undefined : result.error?.message } : { error: said[said.length - 1] ?? `izzy database update stopped (exit ${r.code}).` };
    },
    commandLine: (args, cwd) => commandLine(args, cwd),
    settingFlags: (desc, values) => settingFlags(desc, values),
    log: (l) => izzy.log.info(l),
    output: () => izzy.log.show(),
    setupApp: () => (status.folder.kind === 'app' ? status.folder.name : undefined),
    defaultLocation: () => extContext.globalState.get<string>('izzy.newAppParent')
      ?? (vscode.workspace.workspaceFolders?.[0] ? path.dirname(vscode.workspace.workspaceFolders[0].uri.fsPath) : os.homedir()),
    remember: (location) => { void extContext.globalState.update('izzy.newAppParent', location); },
    created: (target, name) => {
      void rememberApp({ path: target, name });
      void markDone('app');
      // Connect coding agents was ticked: izzy wrote the agent files.
      if (hasAgentFiles(target)) { void markDone('agent'); }
    },
  }, item?.id);
}

/** Asks for a model's name and writes Models/<Name>.cs with an Id and a Name, in the app's namespace. */
async function writeModel(project: ProjectInfo, taken: string[] = []): Promise<{ name: string; uri: vscode.Uri } | undefined> {
  const name = await vscode.window.showInputBox({
    title: 'New Model Class',
    prompt: 'Use the singular, such as Customer or Order. The class gets an Id and a Name; add the rest yourself.',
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
type CrudMode = 'Grid' | 'Pages';
/** `add crud [<Model>] --help` for the app: the models it takes, or one model's settings. */
const crudWords = (project: ProjectInfo, model?: string) => [...describeWords({ id: 'crud', kind: 'page' }, model), '--project', project.csproj.fsPath];
const CRUD_TITLE: Record<CrudMode | 'any', string> = { Grid: 'CRUD Data Grid', Pages: 'CRUD Pages', any: 'CRUD' };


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

async function projectFrom(arg: unknown): Promise<ProjectInfo | undefined> {
  const p = (arg as { project?: ProjectInfo } | undefined)?.project;
  if (p) { return p; }
  return pickProject({ requireIzzy: true, uri: arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri });
}

/**
 * New Blank Page and New Component: the Add page on that item (addPage.ts, media/add). izzy's settings for each
 * (`add page|razor --help --json`, kept between opens), the app's routes, layouts, navigation and policies for the
 * checks and choices, the review in the page. A folder right-clicked in the Explorer fills in Folder.
 */
async function addPage(item: AddItemId, arg?: unknown, initial?: Record<string, unknown>) {
  const project = await projectFrom(arg);
  if (!project) { return; }
  const folder = await chosenFolder(project, arg);
  const descs = new Map<AddItemId, ItemDescription>();
  // CRUD: izzy's settings for no model in particular, and each model's own (its defaults), asked for as it's picked.
  let crudAll: ItemDescription | undefined;
  const crudDescs = new Map<string, ItemDescription>();
  const crudArgs = (p: ProjectInfo, v: Record<string, unknown>) => {
    const { Model, Models, Part, ...rest } = v;
    // The page sends only what differs from what the pages have, which may be izzy's own default: no default is dropped but Mode's.
    const asSent = (k: string, x: SettingSchema): SettingSchema => (k === 'Mode' ? x : { ...x, default: undefined });
    // Start with sample data: izzy writes the model itself, so none is named.
    if (rest.Sample && crudAll) {
      const props = Object.fromEntries(Object.entries(crudAll.parameters.properties).filter(([k]) => k !== 'Model' && k !== 'Part' && k !== 'Sample').map(([k, x]): [string, SettingSchema] => [k, asSent(k, x)]));
      return ['add', 'crud', '--sample', ...settingFlags({ ...crudAll, parameters: { ...crudAll.parameters, properties: props } }, rest), '--project', p.csproj.fsPath];
    }
    // Several models in one run (Pro): the shared settings once, the per-model ones as Model=… (the page writes them so).
    if (Array.isArray(Models) && Models.length > 1 && crudAll) {
      const props = Object.fromEntries(Object.entries(crudAll.parameters.properties).filter(([k]) => k !== 'Model' && k !== 'Part')
        .map(([k, x]): [string, SettingSchema] => [k, asSent(k, x)]));
      return ['add', 'crud', ...Models.map(String), ...settingFlags({ ...crudAll, parameters: { ...crudAll.parameters, properties: props } }, rest), '--project', p.csproj.fsPath];
    }
    const m = String(Model ?? '');
    const d = crudDescs.get(m);
    const base = d ?? crudAll;
    if (!base || !m) { return ['add', 'crud', '--project', p.csproj.fsPath]; }
    const props = Object.fromEntries(Object.entries(base.parameters.properties)
      .filter(([k]) => k !== 'Model' && k !== 'Part' && !(Part && k === 'Mode'))
      .map(([k, x]): [string, SettingSchema] => [k, asSent(k, x)]));
    const flags = settingFlags({ ...base, parameters: { ...base.parameters, properties: props } }, Part ? Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'Mode')) : rest);
    // One of Pages' pages alone is izzy's `add page list|details|form <Model>`.
    return Part ? ['add', 'page', String(Part).toLowerCase(), m, ...flags, '--project', p.csproj.fsPath] : ['add', 'crud', m, ...flags, '--project', p.csproj.fsPath];
  };
  // Page Templates: izzy's descriptions, by id, for their flags.
  const tplDescs = new Map<string, ItemDescription>();
  const templateArgs = (p: ProjectInfo, v: Record<string, unknown>) => {
    // Reports' model is a word of the command (`add page reports Order`), not an option.
    const { Template, Overwrite, Model, ...rest } = v;
    const id = String(Template ?? '');
    const d = tplDescs.get(id);
    return ['add', 'page', id, ...(Model ? [String(Model)] : []), ...(d ? settingFlags(d, rest) : []), ...(Overwrite ? ['--overwrite'] : []), '--project', p.csproj.fsPath];
  };
  // Page layouts: izzy's descriptions, by id, for their flags.
  const layDescs = new Map<string, ItemDescription>();
  // Blocks: izzy's descriptions, by id; the place is `--into <file>`, or `--at <file>:<line>` with a line (blockPlace).
  const blkDescs = new Map<string, ItemDescription>();
  const blockArgs = (p: ProjectInfo, id: string, { Overwrite, ...v }: Record<string, unknown>) => {
    const d = blkDescs.get(id);
    const place = d && blockPlace(d);
    return ['add', 'block', id, ...(place ? place.flags(v as Values) : d ? settingFlags(d, v) : []),
      // Footer, in a layout that has a footer already.
      ...(Overwrite ? ['--overwrite'] : []), '--project', p.csproj.fsPath];
  };
  const described = async (p: ProjectInfo, x: ListItem, kind: 'page' | 'layout' | 'block', into: Map<string, ItemDescription>): Promise<PageTemplate> => {
    const d = await izzy.describe({ id: x.id, kind }, p.root.fsPath) as ItemDescription & { requires?: string[]; considerations?: string[]; tags?: string[] }
      & Pick<PageTemplate, 'fits' | 'reason' | 'missing' | 'has' | 'access' | 'route' | 'migration'> & { models?: PageTemplate['models'] };
    into.set(x.id, d);
    return {
      id: x.id, name: d.name ?? x.name, summary: d.summary ?? x.summary ?? '', tags: d.tags ?? [], tier: String(d.tier ?? x.tier ?? 'account'), docs: d.docs ?? null,
      picture: d.picture ?? null,
      screens: (d.screens ?? []).map((sc) => ({ light: sc.light, dark: sc.dark, light2x: sc.light2x, dark2x: sc.dark2x, width: sc.width, height: sc.height, thumb: sc.thumbnail, thumbDark: sc.thumbnailDark, caption: sc.caption ?? '' })),
      requires: d.requires ?? [], considerations: d.considerations ?? [], settings: kind === 'layout' ? markRequired(JSON.parse(JSON.stringify(d))).parameters.properties : d.parameters?.properties ?? {},
      fits: d.fits, reason: d.reason ?? null, missing: d.missing ?? [], has: d.has ?? null, access: d.access ?? null, route: d.route ?? null, migration: d.migration ?? null, models: d.models,
    };
  };
  let insertedDoc: vscode.TextDocument | undefined;
  const host: AddHost = {
    icons: (p) => iconLib!.message(p),
    templates: async (p, again) => {
      // After a change izzy is asked again: whether a template fits and what the app has may have changed.
      if (again) { izzy.forget(); }
      const all = await izzy.kept<ListItem[]>(['list'], p.root.fsPath);
      const ids = all.filter((x) => x.kind === 'page' && !['page', 'razor', 'crud'].includes(x.id));
      return Promise.all(ids.map((x) => described(p, x, 'page', tplDescs)));
    },
    layouts: async (p) => {
      const all = await izzy.kept<ListItem[]>(['list'], p.root.fsPath);
      return Promise.all(all.filter((x) => x.kind === 'layout').map((x) => described(p, x, 'layout', layDescs)));
    },
    blocks: async (p) => {
      const all = await izzy.kept<ListItem[]>(['list'], p.root.fsPath);
      return Promise.all(all.filter((x) => x.kind === 'block' || x.kind === 'section').map((x) => described(p, x, 'block', blkDescs)));
    },
    configure: async (p, tab) => { await configurePage(tab, p); },
    crud: async (p) => {
      crudAll = await izzy.kept<ItemDescription>(crudWords(p), p.root.fsPath);
      const x = crudAll as ItemDescription & { considerations?: string[] };
      return { models: (crudAll.models ?? []) as CrudModelInfo[], settings: crudAll.parameters.properties, considerations: x.considerations ?? [] };
    },
    crudModel: async (p, model) => {
      const d = await izzy.kept<ItemDescription>(crudWords(p, model), p.root.fsPath);
      crudDescs.set(model, d);
      return d.parameters.properties;
    },
    newModel: async (p, taken) => (await writeModel(p, taken))?.name,
    database: async (p, tables) => { await configurePage('database', p); if (tables) { await configureShowTables(); } },
    tables: (p) => {
      const t = tablesKnown(p.root.fsPath);
      return t ? { provider: t.provider, count: t.tables.length, noModel: t.tables.filter((x) => x.pullable && !x.pulled).map((x) => x.name) } : undefined;
    },
    signUp: async () => { await vscode.env.openExternal(vscode.Uri.parse('https://account.izzyblazor.com')); },
    account: () => ({ signedIn: isSignedIn(account.state.plan), pro: hasPro(account.state.plan), label: labelsPro(account.state.plan), preview: account.state.plan === 'preview' }),
    signIn: async () => { await account.signIn(); },
    getPro: async () => { await showGate(account, 'pro', { name: 'CRUD Pages' } as ListItem); },
    describe: async (p, id) => {
      const desc = await izzy.describe({ id, kind: 'page' }, p.root.fsPath);
      descs.set(id, desc);
      const props: Record<string, SettingSchema> = markRequired(JSON.parse(JSON.stringify(desc))).parameters.properties;
      // The app's model classes as parameter types, a group of their own.
      if (id === 'razor') { addAppTypes(props, (await findModelClasses(p).catch(() => [])).map((m) => m.name)); }
      return props;
    },
    app: addApp,
    args: (p, id, v) => {
      if (isCrud(id)) { return crudArgs(p, v); }
      if (isTpl(id)) { return templateArgs(p, { ...v, Template: id.slice(4) }); }
      if (isLay(id)) { const d = layDescs.get(id.slice(4)); return ['add', 'layout', id.slice(4), ...(d ? settingFlags(d, v) : []), '--project', p.csproj.fsPath]; }
      if (isBlk(id)) { return blockArgs(p, id.slice(4), v); }
      const desc = descs.get(id);
      return ['add', id, ...(desc ? settingFlags(desc, v) : []), '--project', p.csproj.fsPath];
    },
    dryRun: (p, args, token) => (isCrudRun(args) ? izzy.dryRunOver(args, p.root.fsPath, token) : izzy.dryRun(args, p.root.fsPath, token)),
    change: async (p, args, label, page, refused) => {
      const result = await dryRunAndReview(args, p, label, {
        page, build: false, over: isCrudRun(args),
        // izzy's own sentence goes to the page; a gate or a crash is the IDE's.
        refused: async (e) => {
          if (!(e instanceof CliError) || e.needsAccount || e.needsPro || e.code === -1) { return false; }
          refused(e.message);
          return true;
        },
      });
      if (result === 'applied') { changed(); }
      return result === 'applied';
    },
    undo: async () => {
      const before = lastChangeLabel();
      await undoLastChange(false);
      return !!before && !lastChangeLabel();
    },
    update: async (p, to) => { await vscode.commands.executeCommand('izzy.doctor.updatePackage', p.csproj.fsPath, to); },
    build: (p) => buildApp(p.root),
    preview: async (_p, uri, address) => { await previewRef?.showPage({ template: address, uri, line: 0 }); },
    siteMap: async (uri) => {
      await vscode.commands.executeCommand('izzy.pages.focus');
      pagesRef?.refresh();
      await pagesRef?.revealFile(uri);
    },
    output: () => izzy.log.show(),
    // In izzy list's order (its categories as the site has them: Layout, Typography, Buttons…); a part's summary from its own entry.
    components: async (p) => {
      const [all, list] = await Promise.all([componentLib.get(p), izzy.kept<ListItem[]>(['list'], p.root.fsPath).catch(() => [] as ListItem[])]);
      const order = new Map(list.filter((x) => x.kind === 'component').map((x, k) => [x.id, k]));
      const partOf = (x: ItemDescription) => (x as { partOf?: string | null }).partOf;
      const byName = new Map(all.components.map((x) => [x.name, x]));
      const entry = (x: unknown) => (typeof x === 'string' ? { name: x, summary: byName.get(x)?.summary } : x as { name: string; type?: string; summary?: string });
      return all.components.filter((x) => !partOf(x)).sort((a, b) => (order.get(a.id) ?? 1e6) - (order.get(b.id) ?? 1e6)).map((x) => {
        const d = x as ItemDescription & { tag?: string; typeParameters?: string[] };
        return { id: d.id, name: d.name, tag: d.tag ?? d.name, category: d.category, summary: d.summary, tier: String(d.tier), docs: d.docs, picture: d.picture,
          modes: d.modes, typeParameters: d.typeParameters ?? [], parameters: d.parameters, bindable: d.bindable ?? [],
          slots: (d.slots ?? []).map(entry), events: (d.events ?? []).map(entry), parts: (d.parts ?? []).map(entry) } satisfies ComponentInfo;
      });
    },
    recent: () => recent.ids(),
    place: (p, id, file, line, token) => componentPlace(izzy, p, id, file, line, token),
    insert: async (p, id, at) => {
      if (!(await insertAtPlace(at, p, addPanelColumn()))) { return false; }
      insertedDoc = at.doc;
      noteMoved(at.movedOut);
      recent.add(id);
      void markDone('added');
      return true;
    },
    cursor: (p) => razorCursor(p),
    // The page with the new tag gets the focus, its cursor in the tag, so the Properties view shows that component.
    properties: async () => {
      const shown = insertedDoc && vscode.window.visibleTextEditors.find((e) => e.document === insertedDoc);
      if (insertedDoc && !insertedDoc.isClosed) { await vscode.window.showTextDocument(insertedDoc, { viewColumn: shown?.viewColumn ?? openColumn(insertedDoc.uri) ?? vscode.ViewColumn.Beside, selection: shown?.selection }); }
      await vscode.commands.executeCommand('izzy.inspect');
    },
  };
  // A model's .cs file right-clicked in the Explorer picks that model.
  const modelFile = isCrud(item) && arg instanceof vscode.Uri && /\.cs$/i.test(arg.fsPath) ? path.relative(project.root.fsPath, arg.fsPath).split(path.sep).join('/') : undefined;
  await showAdd(project, host, item, initial ?? (modelFile ? { ModelPath: modelFile } : folder && (item === 'page' || item === 'razor') ? { Folder: folder } : undefined));
}

/** What the Add page checks a page against: the app's addresses, layouts, navigation and policies. */
async function addApp(project: ProjectInfo): Promise<AddApp> {
  const [routes, layoutUris, nav, auth, defaultLayout, db, email] = await Promise.all([
    findRoutes(project).catch(() => [] as Route[]),
    vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*Layout.razor'), '**/{bin,obj}/**', 50).then((us) => us, () => [] as vscode.Uri[]),
    hasNavigation(project).catch(() => false),
    readConfig(project, 'auth').then((s) => s as AuthState, () => undefined),
    // The router's DefaultLayout="typeof(Layout.MainLayout)", in Routes.razor (or App.razor in older apps).
    vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/{Routes,App}.razor'), '**/{bin,obj}/**', 5).then(async (us) => {
      for (const u of us) {
        const t = Buffer.from(await vscode.workspace.fs.readFile(u)).toString('utf8');
        const m = /DefaultLayout\s*=\s*"@?typeof\(([\w.]+)\)"/.exec(t);
        if (m) { return m[1].split('.').pop(); }
      }
      return undefined;
    }, () => undefined),
    readConfig(project, 'database').then((s) => s as DatabaseState, () => undefined),
    readConfig(project, 'email').then((s) => s as EmailState, () => undefined),
  ]);
  const layouts = layoutUris.map((u) => path.basename(u.fsPath, '.razor')).sort();
  const layoutFiles = layoutUris.map((u) => path.relative(project.root.fsPath, u.fsPath).split(path.sep).join('/')).sort();
  return {
    defaultLayout, layoutFiles,
    routes: routes.map((r) => ({ address: r.template, file: path.relative(project.root.fsPath, r.uri.fsPath).split(path.sep).join('/') })),
    layouts, nav, signIn: !!auth && isSetUp(auth), policies: (auth?.policies ?? []).map((x) => x.name),
    db: db ? { provider: db.provider ? providerName(db.provider) : undefined, context: db.context?.name, connection: db.connection?.name } : undefined,
    individual: !!auth?.individual, email: !!email?.provider,
  };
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
    // The tab's menu says Delete…, so the question does too (the light bulb's Remove Color asks nothing first).
    const go = await vscode.window.showWarningMessage(`Delete ${c.name}?`,
      { modal: true, detail: `izzy takes ${c.name} out of your theme and your app’s code. Undo puts it back.` }, 'Delete');
    if (go !== 'Delete') { return {}; }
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
        `Your app still uses ${c.name}${where}, so it wasn’t removed. Change where it’s used first, or rename the color.`,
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

/** Set Up IzzyBlazor in This App: its own page for an app without IzzyBlazor (setupPage.ts). */
async function init() {
  const all = await findProjects();
  const without = all.filter((p) => !p.izzyVersion);
  if (!without.length) {
    void vscode.window.showInformationMessage(all.length ? `${all[0].name} already uses IzzyBlazor.` : 'This folder has no .NET app. Open your app’s folder, or choose New App… to start one.');
    return;
  }
  let project = without[0];
  if (without.length > 1) {
    const pick = await vscode.window.showQuickPick(without.map((p) => ({ label: p.name, description: vscode.workspace.asRelativePath(p.csproj), p })), { title: 'Set Up IzzyBlazor in which app?' });
    if (!pick) { return; }
    project = pick.p;
  }
  const descs = new Map<string, ItemDescription>();
  await showSetup(project, {
    describe: async (p) => {
      const d = await izzy.describe({ id: 'init', kind: 'page' }, p.root.fsPath);
      descs.set('init', d);
      return { settings: d.parameters.properties, facts: appFacts((d as { app?: InitApp }).app) };
    },
    args: (p, settings, values) => ['init', ...settingFlags({ parameters: { type: 'object', properties: settings } } as ItemDescription, values), '--no-build', '--project', p.csproj.fsPath],
    dryRun: (p, args, token) => izzy.dryRun(args, p.root.fsPath, token),
    change: async (p, args, page, refused) => {
      const result = await dryRunAndReview(args, p, 'IzzyBlazor setup', {
        page, build: false,
        refused: async (e) => {
          if (!(e instanceof CliError) || e.needsAccount || e.needsPro || e.code === -1) { return false; }
          refused(e.message);
          return true;
        },
      });
      if (result === 'applied') { await updateProjectContext(); changed(); }
      return result === 'applied';
    },
    undo: async () => {
      const before = lastChangeLabel();
      await undoLastChange(false);
      await updateProjectContext();
      return !!before && !lastChangeLabel();
    },
    build: (p) => buildApp(p.root),
    commandLine: (args, cwd) => commandLine(args, cwd),
    appearance: async () => { await vscode.commands.executeCommand('izzy.editTheme'); },
    newPage: async () => { await vscode.commands.executeCommand('izzy.newPage'); },
    output: () => izzy.log.show(),
  });
}

/** What kind of app a project is, as izzy init finds it (`init --help --json`'s `app`). */
async function readAppFacts(p: ProjectInfo) {
  const d = await izzy.describe({ id: 'init', kind: 'page' }, p.root.fsPath);
  return appFacts((d as { app?: InitApp }).app);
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
/** The Settings list's areas for an app, from izzy's state of each (kept, so cheap after the first read). */
async function settingsAreasOf(project: ProjectInfo): Promise<SettingsArea[]> {
  const ids: ConfigId[] = ['app', 'database', 'auth', 'email'];
  const states = await Promise.all(ids.map((id) => readConfig(project, id).catch(() => null)));
  return settingsAreas(Object.fromEntries(ids.map((id, n) => [id, states[n]])));
}

/**
 * The Settings page on an area; none: the first that needs a look, else the one viewed last. */
async function configurePage(tab?: ConfigTab, project?: ProjectInfo, way?: string) {
  project ??= await pickProject({ requireIzzy: true });
  if (!project) { return; }
  // izzy's answers are kept, so this is quick; the page draws the list from them in its first paint.
  const areas = await busy(settingsAreasOf(project));
  tab ??= openingArea(areas, extContext.workspaceState.get<SettingsAreaId>('izzy.settings.area'));
  const area: ConfigTab = tab;
  const host: ConfigureHost = {
    icons: (p) => iconLib!.message(p),
    read: readConfig,
    args: (p, id, state, v, way) => {
      // App: `app set` with what changed, the site icons as the whole new list.
      if (id === 'app') { return { args: [...appArgs(state as AppState, v), '--project', p.csproj.fsPath], hide: [] }; }
      // Sign-in: `auth add <way>` with that way's settings, as its form would send them.
      const form = id === 'auth' ? authForm(state as AuthState, way ?? 'individual') : formFor(id as 'email' | 'database', state as EmailState | DatabaseState);
      const secret = secretArgs(form.desc, v);
      return { args: [...form.words, ...settingFlags(form.desc, v as Values), ...secret.args,
        ...(id === 'database' ? newMigrationsArgs(state as DatabaseState, v) : []), '--project', p.csproj.fsPath], input: secret.input, hide: secret.hide, label: id === 'auth' ? form.label : undefined };
    },
    change: async (p, args, label, input, page, refused) => {
      const result = await dryRunAndReview(args, p, label, {
        input, page, build: false,
        // izzy's own sentence ("…already sends email…") goes to the page, by the bar; a gate or a crash is the IDE's.
        refused: async (e) => {
          if (!(e instanceof CliError) || e.needsAccount || e.needsPro || e.code === -1) { return false; }
          refused(e.message);
          return true;
        },
      });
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
    users: async (p) => {
      // Never kept: the accounts are in the database, which changes outside the app's files.
      try { return await izzy.json<UserList>(['user', '--json', '--project', p.csproj.fsPath], { cwd: p.root.fsPath }); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    },
    user: async (p, op, v) => {
      const args = ['user', op, v.email, ...(op === 'set' && v.confirmEmail ? ['--confirm-email'] : []), ...v.roles.flatMap((r) => ['--role', r]), ...(op === 'set' ? v.removeRoles ?? [] : []).flatMap((r) => ['--remove-role', r]), '--json', '--project', p.csproj.fsPath];
      try { return { result: await izzy.json<UserChange>(args, { cwd: p.root.fsPath }) }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    },
    passwordLink: async (p, url, where) => {
      if (where === 'browser') { await vscode.env.openExternal(vscode.Uri.parse(url)); return; }
      // The link is the app's own address; the Preview shows the same page through its relay.
      const u = new URL(url);
      await previewRef?.showPage({ template: u.pathname + u.search, uri: p.csproj, line: 0 });
    },
    policyDesc,
    policy: async (p, args, label, page, refused) => {
      const result = await dryRunAndReview(args, p, label, {
        page, build: false,
        // izzy's no (remove, while the app uses it: exit 7 with the uses) goes to the page; a crash is the IDE's.
        refused: async (e) => {
          if (!(e instanceof CliError) || e.needsAccount || e.needsPro || e.code === -1) { return false; }
          refused({ message: e.message, uses: refusalUses(e) as PolicyUse[] | undefined });
          return true;
        },
      });
      if (result === 'applied') { izzy.forget(); changed(); }
      return result === 'applied';
    },
    tables: (p) => izzy.json<DbTables>(['database', 'tables', '--json', '--project', p.csproj.fsPath], { cwd: p.root.fsPath }),
    pull: async (p, args, page) => {
      // Pro: asked before izzy runs, as the other Pro items are.
      if (!hasPro(account.state.plan)) { await showGate(account, 'pro', { name: 'Making models from tables' } as ListItem); return false; }
      const result = await dryRunAndReview(args, p, 'the models', { page, build: false,
        more: (cs) => { const x = cs as ChangeSet & { behind?: Parameters<typeof behindText>[0]; notes?: string[] }; return [...behindText(x.behind), ...(x.notes ?? [])]; } });
      if (result === 'applied') { izzy.forget(); changed(); }
      return result === 'applied';
    },
    removeWay: async (p, way, title, page, refused) => {
      let notes: string[] = [];
      // Written at once (Israel: the Remove card already says what happens, and Undo is there): izzy previews,
      // the files are kept for Undo, izzy writes with --expect, and the page says what changed.
      const result = await dryRunAndReview(['auth', 'remove', way, '--project', p.csproj.fsPath], p, `${title} sign-in`, {
        page, direct: true, build: false,
        // izzy's notes (what stays, what's next) in the review, and kept for the page after.
        more: (cs) => { notes = (cs as ChangeSet & { notes?: string[] }).notes ?? []; return notes; },
        refused: async (e) => {
          if (!(e instanceof CliError) || e.needsAccount || e.needsPro || e.code === -1) { return false; }
          refused(e.message);
          return true;
        },
      });
      if (result === 'applied') { izzy.forget(); changed(); }
      return { applied: result === 'applied', notes };
    },
    rolesPage: async (p) => {
      // The Roles page izzy adds (`add page roles`): the app's page at an address ending in /roles.
      const route = (await findRoutes(p).catch(() => [] as Route[])).find((r) => /\/roles$/i.test(r.template));
      if (route) { await previewRef?.showPage(route); return; }
      void vscode.window.showInformationMessage('Your app has no Roles page at an address ending in /roles. Open the page that sets permissions in the Preview, and change who gets in there.');
    },
    personas: async (p) => {
      // Never kept: .izzy/preview.json changes with each person added, and the derived people follow the accounts.
      try { return await izzy.json<PreviewInfo>(['preview', '--project', p.csproj.fsPath], { cwd: p.root.fsPath }); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    },
    persona: async (p, args, label, page, direct) => {
      const result = await dryRunAndReview(args, p, label, { page, direct, build: false });
      return result === 'applied';
    },
    previewAs: async (p, as, path) => { await previewRef?.showAs(p, as, path); },
    pieceAdded: (p) => previewRef?.pieceAdded(p),
    runApp: async (p) => { await previewRef?.show(p.csproj); },
    dbUpdate: async (p) => {
      try {
        const r = await izzy.json<DbUpdate>(['database', 'update', '--project', p.csproj.fsPath], { cwd: p.root.fsPath });
        return { ok: r.ok, database: r.database, applied: r.applied, error: r.error?.message };
      } catch (e) {
        // A failure is izzy's JSON on stdout (database check's error kinds), else its sentence.
        const found = e instanceof CliError && e.stdout ? jsonIn(e.stdout)?.value as DbUpdate | undefined : undefined;
        return { ok: false, error: found?.error?.message ?? (e instanceof Error ? e.message : String(e)) };
      }
    },
    pro: () => !labelsPro(account.state.plan),
  };
  await showConfigure(project, host, area, areas, way);
}

/** izzy's settings for `policy add` in this app (its roles as suggestions; the CRM kit's has no Authenticated or Claim). */
function policyDesc(project: ProjectInfo): Promise<ItemDescription> {
  return izzy.kept<ItemDescription>(['policy', 'add', '--help', '--json', '--project', project.csproj.fsPath], project.root.fsPath);
}

/** `policy add` from the Policies tab's New Policy, with izzy's settings, then the change reviewed. */
async function addPolicy(project: ProjectInfo, values: Record<string, unknown>, page?: ReviewPage): Promise<boolean> {
  const result = await dryRunAndReview([...policyArgs(await policyDesc(project), values), '--project', project.csproj.fsPath], project, `the ${String(values.Name)} policy`, { page, build: !page });
  if (result === 'applied') { izzy.forget(); changed(); }
  return result === 'applied';
}

/** Change Address…'s argument: a Site Map row, and (the tests) the answers, which skip the questions. */
type ChangeAddress = { route?: Route; to?: string; under?: boolean } | undefined;

/**
 * A page's address, with the links to it and, when asked, the pages under it: `izzy set <file> --route`, reviewed like any
 * change. The places izzy isn't sure of are named before the review and listed after it.
 */
async function changeAddress(arg: { route: Route; to?: string; under?: boolean }) {
  const { route } = arg;
  const project = await pickProject({ requireIzzy: true, uri: route.uri });
  if (!project) { return; }
  const asked = arg.to ? { to: arg.to, cs: undefined } : await askAddress(izzy, project, route);
  if (!asked) { return; }
  const under = asked.cs?.under ?? [];
  const move = arg.under ?? (under.length ? await askUnder(route, under) : false);
  if (move === undefined) { return; }
  let unsure: LinkPlace[] = [];
  const at = plainAddress(route.template);
  const result = await dryRunAndReview(addressArgs(project, route, asked.to, move), project, `the new address of ${path.basename(route.uri.path)}`,
    { build: false, more: (cs) => { unsure = cs.unsure ?? []; return unsureNotes(cs); } });
  if (result !== 'applied') { return; }
  izzy.forget();
  changed();
  if (unsure.length) {
    const n = unsure.length;
    const go = await vscode.window.showWarningMessage(`${n === 1 ? '1 place' : `${n} places`} may still lead to ${at}, the old address. Check whether ${n === 1 ? 'it needs' : 'they need'} the new one.`, n === 1 ? 'Open It' : 'Show Them');
    if (go === 'Open It') { await openUse(project.root.fsPath, unsure[0]); } else if (go) { await showPlaces(project, unsure, `Places That May Still Lead to ${at}`); }
  }
}

/** Who May Open It…'s argument: a Site Map row, a page's file, and (the tests) the answer, which skips the pick. */
type PageAccessArg = { route?: { uri: vscode.Uri } } | vscode.Uri | { uri: vscode.Uri; access?: string } | undefined;

/**
 * Who may open a page: Everyone, Anyone signed in or one of the app's policies, as `izzy set <file> --access`, reviewed
 * like any change. The current one is read by the extension (`pageAccess`; quicker than `izzy routes`) and marked in the
 * pick. Under a folder's [Authorize] (an _Imports.razor), Everyone is izzy's [AllowAnonymous] on the page (hand-off 49).
 */
async function pageAccessCommand(arg: PageAccessArg) {
  const uri = arg instanceof vscode.Uri ? arg : arg && 'route' in arg && arg.route ? arg.route.uri : arg && 'uri' in arg ? arg.uri : vscode.window.activeTextEditor?.document.uri;
  const answer = arg && !(arg instanceof vscode.Uri) && 'access' in arg ? arg.access : undefined;
  if (!uri || !uri.fsPath.endsWith('.razor')) { void vscode.window.showInformationMessage('Open a page (a .razor file with an @page line) to choose who may open it.'); return; }
  const project = await pickProject({ requireIzzy: true, uri });
  if (!project) { return; }
  const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
  const name = path.basename(uri.fsPath, '.razor');
  if (!/^\s*@page\s/m.test(text)) { void vscode.window.showInformationMessage(`${name} isn’t a page: it has no @page line, so there’s no address to protect.`); return; }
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
  type Pick = vscode.QuickPickItem & { value?: string; newPolicy?: boolean };
  const mark = (v: string, d: string) => (now(v) ? `Now · ${d}` : d);
  const picks: Pick[] = [
    // Under a folder's [Authorize], izzy writes [AllowAnonymous] on the page (hand-off 49).
    { label: 'Everyone', value: 'Everyone', description: mark('Everyone', 'Signed in or not'), detail: inherited ? `Every other page in ${folder} still needs sign-in.` : undefined },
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
  if (!picked.value || now(picked.value)) { return; }
  const file = path.relative(project.root.fsPath, uri.fsPath).split(path.sep).join('/');
  const result = await dryRunAndReview(['set', file, '--access', picked.value, '--project', project.csproj.fsPath], project, `who may open ${name}`, { build: false });
  if (result === 'applied') { izzy.forget(); changed(); }
}

/** Give a User Roles…'s answers, which skip its questions (the tests). */
interface GiveRoles { id?: 'auth'; project?: ProjectInfo; email?: string; roles?: string[]; confirmEmail?: boolean }

/**
 * `user set`: confirms an account's email or gives it roles, in the app's database. izzy checks it first
 * (`--dry-run --json`); it isn't a file change, so there's no review or Undo: a modal says what will change.
 */
async function giveRoles(arg?: GiveRoles): Promise<void> {
  const project = arg?.project ?? await pickProject({ requireIzzy: true });
  if (!project) { return; }
  let state: AuthState;
  try { state = await busy(readConfig(project, 'auth')) as AuthState; } catch (e) { await handleCliError(account, e); return; }
  const email = arg?.email ?? await vscode.window.showInputBox({
    title: 'Give a User Roles', prompt: 'Type the account’s email address. The account must exist: register it in the app first.', placeHolder: 'name@example.com',
    validateInput: (v) => (/^\S+@\S+$/.test(v.trim()) ? undefined : 'Enter an email address, like name@example.com.'),
  });
  if (!email?.trim()) { return; }
  let roles = arg?.roles;
  let confirm = arg?.confirmEmail ?? false;
  if (!roles) {
    const CONFIRM = 'Confirm their email';
    const picked = await vscode.window.showQuickPick([
      ...appRoles(state).map((r) => ({ label: r, description: (state.policies ?? []).filter((p) => p.roles.includes(r)).map((p) => p.name).join(', ') })),
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      { label: CONFIRM, description: 'Lets them sign in without the confirmation email' },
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
    void vscode.window.showWarningMessage(e instanceof Error ? e.message : String(e));
    return;
  }
  const what = [
    plan.rolesGiven.length ? `give ${plan.user.email} the ${plan.rolesGiven.length === 1 ? 'role' : 'roles'} ${plan.rolesGiven.join(', ')}` : '',
    confirm && !plan.emailConfirmedBefore ? 'confirm their email' : '',
  ].filter(Boolean);
  if (!what.length) {
    void vscode.window.showInformationMessage(`${plan.user.email} already has that, so nothing changes.`);
    return;
  }
  const sentence = what.join(' and ');
  const ok = await vscode.window.showInformationMessage(`${sentence[0].toUpperCase()}${sentence.slice(1)}?`,
    { modal: true, detail: 'This changes the database your app uses on this machine. Undo can’t take it back.' }, 'Change');
  if (ok !== 'Change') { return; }
  try {
    await izzy.run(args, { cwd: project.root.fsPath });
    const done = `${plan.user.email} ${[plan.rolesGiven.length ? `now has ${plan.rolesGiven.join(', ')}` : '', confirm && !plan.emailConfirmedBefore ? 'is confirmed' : ''].filter(Boolean).join(' and ')}.`;
    void vscode.window.showInformationMessage(`Done: ${done}`);
  } catch (e) {
    await handleCliError(account, e);
  }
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
    const choice = await vscode.window.showInformationMessage('izzy wrote the agent files. The log lists each one.', 'Show Log');
    if (choice) { void vscode.commands.executeCommand('izzy.showOutput'); }
  } catch (e) {
    await handleCliError(account, e);
  }
}
