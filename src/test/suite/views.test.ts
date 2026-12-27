// Properties' breadcrumbs (the components a tag sits in) and where the Preview opens (izzyblazor.preview.position).
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as vscode from 'vscode';
import { startRelay } from '../../framing';
import type { PageRow } from '../../pagesView';
import { addPosted, closeAdd } from '../../addPage';
import { nameProblem } from '../../pageFiles';
import { addressArgs, addressProblem, askAddress, linksTo } from '../../pageAddress';
import { answer, differences, extension, file, izzyRuns, read, shown, shownText } from './helpers';
import { ancestors } from '../../markup';
import { findProjects } from '../../project';
import { auditHeader, findRoutes, PageGroup } from '../../audit';

suite('Breadcrumbs and the Preview', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });

  test('the Accessibility view’s header says the last check while it’s closed', () => {
    const page = (at: string, findings: number) => ({ path: '/', url: '/', at, failed: [], variants: [], findings: Array(findings).fill({}), manual: [] }) as unknown as PageGroup;
    const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    assert.strictEqual(auditHeader([]), undefined, 'Nothing before the first check: the view says how to start one.');
    assert.strictEqual(auditHeader([page('2026-11-26T10:00:00Z', 2), page('2026-11-27T10:00:00Z', 1)]), `3 problems · ${day('2026-11-27T10:00:00Z')}`);
    assert.strictEqual(auditHeader([page('2026-11-27T10:00:00Z', 0)]), `No problems · ${day('2026-11-27T10:00:00Z')}`);
    assert.strictEqual(auditHeader([page('2026-11-27T10:00:00Z', 1)], 'Nov 20, 9:14'), 'Nov 20, 9:14 · 1 problem', 'A past audit shows its label instead.');
  });

  test('a type argument in @inject or code isn’t a parent', () => {
    const page = fs.readFileSync(file('Components/Account/Pages/Login.razor'), 'utf8');
    assert.match(page, /@inject \w+<ApplicationUser>/, 'Login.razor injects a generic type');
    const names = (tag: string) => ancestors(page, page.indexOf(tag)).map((a) => a.name).join(' > ');
    assert.strictEqual(names('<Form '), 'AccountPanel > Column');
    assert.strictEqual(names('<Checkbox'), 'AccountPanel > Column > Form > Row');
    const code = '@code { List<Contact> xs = new(); }\n<Card>Hi<Body>@if (x<y) { <Row><Text>hi</Text>';
    assert.strictEqual(ancestors(code, code.indexOf('<Text>')).map((a) => a.name).join(' > '), 'Card > Row');
  });

  const previewGroup = () => vscode.window.tabGroups.all.find((g) => g.tabs.some((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('izzy.preview')));
  const config = () => vscode.workspace.getConfiguration('izzyblazor');

  async function open(where: 'beside' | 'above' | 'below') {
    await config().update('preview.position', where, vscode.ConfigurationTarget.Workspace);
    const doc = await vscode.workspace.openTextDocument(file('Components/Account/Pages/Login.razor'));
    await vscode.window.showTextDocument(doc);
    const { preview } = await extension();
    const project = (await findProjects()).find((p) => p.name === 'SuperCRM'); // APP may be the temp folder's short name
    assert.ok(project, 'SuperCRM found');
    // An app "already running" at an address nothing answers: no build, the Preview just opens.
    preview.attach(project, 'http://127.0.0.1:9');
    await vscode.commands.executeCommand('izzy.preview', doc.uri);
    // VS Code adds a side group for a new panel a moment after creating it.
    for (let i = 0; i < 40 && !previewGroup(); i++) { await new Promise((r) => setTimeout(r, 50)); }
    return doc;
  }

  async function closeAll() {
    (await extension()).preview.stop();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  }
  teardown(async () => { await closeAll(); await config().update('preview.position', undefined, vscode.ConfigurationTarget.Workspace); });

  for (const [where, column, editorColumn] of [['below', 2, 1], ['above', 1, 2], ['beside', 2, 1]] as const) {
    test(`the Preview opens ${where} the editor, and the editor keeps focus`, async function () {
      this.timeout(30_000);
      await closeAll();
      const doc = await open(where);
      assert.strictEqual(vscode.window.tabGroups.all.length, 2);
      const layout = vscode.window.tabGroups.all.map((g) => `${g.viewColumn}: ${g.tabs.map((t) => t.label).join(', ')}`).join(' | ');
      assert.strictEqual(previewGroup()?.viewColumn, column, layout);
      assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, doc.uri.fsPath);
      assert.strictEqual(vscode.window.activeTextEditor?.viewColumn, editorColumn);
    });
  }

  test('the toolbar’s layout button moves an open Preview', async function () {
    this.timeout(30_000);
    await closeAll();
    await open('below');
    assert.strictEqual(previewGroup()?.viewColumn, 2);
    const { preview } = await extension();
    answer([/Where the Preview Opens/, 'Above the Editor']);
    // What the button's message runs.
    await (preview as unknown as { choosePlace(): Promise<void> }).choosePlace();
    for (let i = 0; i < 40 && previewGroup()?.viewColumn !== 1; i++) { await new Promise((r) => setTimeout(r, 50)); }
    const layout = vscode.window.tabGroups.all.map((g) => `${g.viewColumn}: ${g.tabs.map((t) => t.label).join(', ')}`).join(' | ');
    assert.strictEqual(config().get('preview.position'), 'above');
    assert.strictEqual(previewGroup()?.viewColumn, 1, layout);
    assert.strictEqual(vscode.window.tabGroups.all.length, 2, layout);
  });

  test('an open Preview stays where it is when shown again', async function () {
    this.timeout(30_000);
    await closeAll();
    await open('above');
    await config().update('preview.position', 'below', vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand('izzy.preview');
    assert.strictEqual(vscode.window.tabGroups.all.length, 2);
    assert.strictEqual(previewGroup()?.viewColumn, 1);
  });

  test('the Site Map lists the pages by title and address, with locks, and finds the page you’re on', async () => {
    const { pages } = await extension();
    type Row = vscode.TreeItem & { node: PageRow };
    const rows = async (node?: PageRow): Promise<Row[]> => Promise.all(((await pages.getChildren(node)) ?? [])
      .map(async (n) => Object.assign(pages.getTreeItem(n), { node: n })));
    const label = (r: vscode.TreeItem) => typeof r.label === 'string' ? r.label : r.label?.label;
    // One app: its pages at the top. Each row is the page's title, its address part beside it; the pages under one start closed.
    const top = await rows();
    assert.strictEqual(top[0].description, '/');
    const at = (list: Row[], address: string) => list.find((r) => r.description === address || String(r.description).startsWith(`${address} ·`));
    const account = at(top, '/Account')!;
    assert.strictEqual(label(account), 'Account');
    assert.match(String(account.description), /^\/Account · \d+$/);
    const login = at(await rows(account.node), '/Login');
    assert.strictEqual(label(login!), 'Log in', 'the <PageTitle>’s text');
    assert.strictEqual(login?.contextValue, 'page');
    assert.strictEqual((await rows(at(top, '/deals')!.node))[0].contextValue, 'page', 'a page can go under one with a {parameter}');
    const deals = at(top, '/deals')!;
    assert.strictEqual(deals.collapsibleState, vscode.TreeItemCollapsibleState.Collapsed);
    assert.strictEqual((deals.iconPath as vscode.ThemeIcon).id, 'lock', 'the app’s pages need sign-in');
    const deal = await rows(deals.node);
    assert.deepStrictEqual(deal.map((r) => r.description), ['/{Id}'], 'the route’s :int is left out');
    assert.strictEqual(label(deal[0]), 'Detail', 'a title made in code: the file’s name');
    assert.strictEqual(deal[0].command?.command, 'izzy.openPage');

    // The page you're on, for selecting it: a file's page (its parent is its section, for revealing), and an address.
    const byFile = await pages.rowForFile(vscode.Uri.file(file('Components/Pages/Deals/Detail.razor')));
    assert.ok(byFile?.type === 'page' && byFile.route.template === '/deals/{Id:int}');
    assert.strictEqual(pages.getParent(byFile!), deals.node);
    const byAddress = await pages.rowForAddress('/deals/5');
    assert.strictEqual(byAddress, byFile);
    assert.strictEqual(await pages.rowForFile(vscode.Uri.file(file('Components/Layout/MainLayout.razor'))), undefined, 'a component isn’t a page');

    // Find a Page… has every page, the ones in closed groups too (VS Code's find in a tree sees only drawn rows).
    const picks = await pages.pagePicks();
    const detail = picks.find((p) => p.description === '/deals/{Id}');
    assert.ok(detail, `Find a Page should list /deals/{Id}. Has: ${picks.map((p) => p.description).join(', ')}`);
    assert.strictEqual(detail.label, '$(lock) Detail');
    assert.match(detail.detail ?? '', /Deals[\\/]Detail\.razor$/);
    assert.strictEqual(picks.length, new Set(picks.map((p) => p.row)).size);
    // Expand All opens each row with pages under it, with or without the view showing.
    await vscode.commands.executeCommand('izzy.pages.expandAll');
  });

  test('a Pages row opens its file in the code’s group, not over the Preview', async function () {
    this.timeout(30_000);
    await closeAll();
    await open('beside');
    const routes = await findRoutes((await findProjects()).find((p) => p.name === 'SuperCRM')!);
    // Focus in the Preview's group, as after clicking in it.
    await vscode.commands.executeCommand('workbench.action.focusSecondEditorGroup');
    await vscode.commands.executeCommand('izzy.openPage', { route: routes.find((r) => r.template === '/deals') });
    assert.match(vscode.window.activeTextEditor?.document.fileName ?? '', /Deals[\\/]Index\.razor$/);
    assert.strictEqual(vscode.window.activeTextEditor?.viewColumn, 1);
    assert.strictEqual(previewGroup()?.viewColumn, 2);
    assert.ok(previewGroup()!.tabs.every((t) => t.input instanceof vscode.TabInputWebview), 'nothing opened over the Preview');

    // The code's last file closed, so only the Preview's group is left: the page opens left of it, not to its right.
    for (const g of vscode.window.tabGroups.all.filter((x) => x !== previewGroup())) { await vscode.window.tabGroups.close(g); }
    for (let i = 0; i < 40 && (vscode.window.tabGroups.all.length > 1 || vscode.window.visibleTextEditors.length); i++) { await new Promise((r) => setTimeout(r, 50)); }
    assert.strictEqual(vscode.window.tabGroups.all.length, 1);
    await vscode.commands.executeCommand('izzy.openPage', { route: routes.find((r) => r.template === '/companies') });
    assert.match(vscode.window.activeTextEditor?.document.fileName ?? '', /Companies[\\/]Index\.razor$/);
    assert.strictEqual(vscode.window.activeTextEditor?.viewColumn, 1, `the code left of the Preview. Groups: ${vscode.window.tabGroups.all.map((g) => `${g.viewColumn}:${g.tabs.map((t) => t.label).join('+')}`).join(' | ')}; position ${JSON.stringify(vscode.workspace.getConfiguration('izzyblazor').inspect('preview.position'))}`);
    assert.strictEqual(previewGroup()?.viewColumn, 2);
  });

  test('a page’s preview button, the Preview’s file button, and Follow editor keeping the address', async function () {
    this.timeout(30_000);
    await closeAll();
    const { preview } = await extension();
    await open('beside');
    const routes = await findRoutes((await findProjects()).find((p) => p.name === 'SuperCRM')!);
    // What the row's button runs.
    await vscode.commands.executeCommand('izzy.previewPage', { route: routes.find((r) => r.template === '/deals') });
    const at = () => (preview as unknown as { path: string }).path;
    assert.strictEqual(at(), '/deals');
    // Clicked through to a deal in the frame: the file button opens Detail.razor, and the Preview stays on /deals/5.
    (preview as unknown as { path: string }).path = '/deals/5';
    await (preview as unknown as { openPageFile(): Promise<void> }).openPageFile();
    assert.match(vscode.window.activeTextEditor?.document.fileName ?? '', /Deals[\\/]Detail\.razor$/);
    assert.strictEqual(at(), '/deals/5');
  });

  test('a page’s right-click menu: everything the row does, Preview its only button, and what the actions do', async function () {
    this.timeout(60_000);
    await closeAll();
    const menu = (vscode.extensions.getExtension('izzyblazor.izzyblazor')!.packageJSON.contributes.menus['view/item/context'] as { command: string; when: string; group: string }[])
      .filter((m) => m.when.includes('izzy.pages'));
    const inline = menu.filter((m) => m.group.startsWith('inline')).map((m) => m.command);
    assert.deepStrictEqual(inline, ['izzy.previewPage']);
    const listed = menu.filter((m) => !m.group.startsWith('inline')).map((m) => m.command);
    assert.ok(inline.every((c) => listed.includes(c)), 'the button’s action is in the menu too');
    const known = await vscode.commands.getCommands(true);
    assert.deepStrictEqual(listed.filter((c) => !known.includes(c)), [], 'every action exists');

    const routes = await findRoutes((await findProjects()).find((p) => p.name === 'SuperCRM')!);
    const deals = routes.find((r) => r.template === '/deals')!;
    const deal = routes.find((r) => r.template === '/deals/{Id:int}')!;
    await vscode.commands.executeCommand('izzy.pages.copyAddress', { route: deal });
    assert.strictEqual(await vscode.env.clipboard.readText(), '/deals/{Id}');

    // Beside what's open, not in its place.
    await vscode.window.showTextDocument(vscode.Uri.file(file('Program.cs')), { viewColumn: 1 });
    await vscode.commands.executeCommand('izzy.pages.openToSide', { route: deals });
    assert.match(vscode.window.activeTextEditor!.document.fileName, /Deals[\\/]Index\.razor$/);
    assert.strictEqual(vscode.window.activeTextEditor!.viewColumn, 2);

    // The address started for the name to finish.
    addPosted.length = 0;
    await vscode.commands.executeCommand('izzy.pages.newUnder', { route: deals });
    const sent = addPosted.find((m) => (m as { type: string }).type === 'item') as { item: string; initial?: { Route?: string } };
    assert.deepStrictEqual([sent.item, sent.initial], ['page', { Route: 'deals/' }]);
    closeAdd();
    // Under one with a {parameter}, izzy's page gets the parameter.
    const under = await (await extension()).izzy.dryRun(['add', 'page', '--name', 'Notes', '--route', 'deals/{Id:int}/notes', '--project', file('SuperCRM.csproj')], file(''));
    assert.match(under.creates[0].text!, /\[Parameter\] public int Id/);

    // Names: a C# one that isn't taken.
    assert.match((await nameProblem(deals.uri, 'deal list')) ?? '', /C# name/);
    assert.match((await nameProblem(deals.uri, 'Detail')) ?? '', /already in this folder/);
    assert.strictEqual(await nameProblem(deals.uri, 'DealList'), undefined);
    // The tests run without the C# extension, which does the renaming: said, and nothing written.
    await vscode.commands.executeCommand('izzy.pages.rename', { route: deals, to: 'DealList' });
    assert.ok(shown.some((s) => /needs the C# extension/.test(s.message)), shownText());
    // Delete asks first, naming the links izzy finds, and dismissed it deletes nothing.
    await vscode.commands.executeCommand('izzy.pages.delete', { route: deals });
    const ask = shown.find((s) => /^Delete Index\.razor\?$/.test(s.message));
    assert.ok(ask, shownText());
    assert.deepStrictEqual(ask.buttons, ['Delete File', 'Show Links']);
    assert.match(String(ask.detail), /\d+ links to \/deals will stop working\. Look in .*MainLayout\.razor/);
    const links = (await linksTo((await extension()).izzy, (await findProjects()).find((p) => p.name === 'SuperCRM')!, deals))!;
    assert.ok(links.some((l) => l.path === 'Components/Layout/MainLayout.razor') && links.every((l) => l.path !== 'Components/Pages/Deals/Index.razor'), JSON.stringify(links));
    assert.deepStrictEqual(differences(), []);
  });

  test('Change Address… moves the page, its links and the pages under it, says what izzy isn’t sure of, and Undo puts it back', async function () {
    this.timeout(90_000);
    await closeAll();
    // An address compared in code: izzy leaves it alone and says so.
    const extra = 'Components/Pages/Watcher.razor';
    fs.writeFileSync(file(extra), '@page "/watcher"\n@inject NavigationManager Nav\n@code {\n    bool On => new Uri(Nav.Uri).AbsolutePath.StartsWith("/deals");\n}\n');
    const before = differences();
    const { izzy } = await extension();
    const project = (await findProjects()).find((p) => p.name === 'SuperCRM')!;
    const deals = (await findRoutes(project)).find((r) => r.template === '/deals')!;

    // Refusals in the page's words, without izzy's options.
    for (const [to, said] of [['/contacts', /^\/contacts is already the route of .+\. Enter another address\.$/], ['my deals', /^Enter an address such as .+, not “my deals”\.$/], ['/deals/{Id:int}', /no parameter/]] as [string, RegExp][]) {
      await assert.rejects(izzy.dryRun(addressArgs(project, deals, to), project.root.fsPath), (e: Error) => {
        assert.match(addressProblem(e.message), said);
        assert.ok(!/--/.test(addressProblem(e.message)), e.message);
        return true;
      });
    }
    // The question stays open on a refusal, which shows under the address, and closes with izzy's preview once it's fine.
    const make = vscode.window.createInputBox;
    let accept = () => { /* set below */ };
    const box = { value: '', validationMessage: undefined as string | undefined, show() { /* not drawn */ }, dispose() { /* nothing to free */ },
      onDidChangeValue: () => undefined, onDidHide: () => undefined, onDidAccept: (f: () => void) => { accept = f; } };
    (vscode.window as { createInputBox: unknown }).createInputBox = () => box;
    try {
      const asked = askAddress(izzy, project, deals);
      assert.strictEqual(box.value, '/deals');
      box.value = 'contacts';
      accept();
      for (let i = 0; i < 100 && !box.validationMessage; i++) { await new Promise((r) => setTimeout(r, 100)); }
      assert.match(String(box.validationMessage), /^\/contacts is already the route of/);
      box.value = 'opportunities/';
      accept();
      const r = await asked;
      assert.ok(r?.to === '/opportunities' && r.cs?.under?.length === 1, JSON.stringify(r));
    } finally { (vscode.window as { createInputBox: unknown }).createInputBox = make; }
    const alone = await izzy.dryRun(addressArgs(project, deals, '/opportunities'), project.root.fsPath);
    assert.deepStrictEqual(alone.under, [{ path: 'Components/Pages/Deals/Detail.razor', from: '/deals/{Id:int}', to: '/opportunities/{Id:int}', moved: false }]);
    assert.deepStrictEqual(alone.unsure!.map((u) => [u.path, u.line]), [[extra, 4]]);

    answer([/read izzy’s notes/, 'Review Changes'], [/: .*\. Apply\?$/, 'Apply']);
    izzyRuns.length = 0;
    await vscode.commands.executeCommand('izzy.pages.changeAddress', { route: deals, to: '/opportunities', under: true });
    assert.ok(shown.some((s) => /^1 place may still lead to \/deals, the old address\. Check whether it needs the new one\.$/.test(s.message)), shownText());
    assert.ok(izzyRuns.some((a) => a.includes('--with-pages-under') && a.includes('--expect')), JSON.stringify(izzyRuns));
    assert.match(read('Components/Pages/Deals/Index.razor')!, /^@page "\/opportunities"/m);
    assert.match(read('Components/Pages/Deals/Detail.razor')!, /^@page "\/opportunities\/\{Id:int\}"/m);
    assert.match(read('Components/Layout/MainLayout.razor')!, /"opportunities"/);
    assert.match(read(extra)!, /StartsWith\("\/deals"\)/);

    answer([/Undo/, 'Undo']);
    await vscode.commands.executeCommand('izzy.undoLastChange');
    assert.deepStrictEqual(differences(), before);
  });

  test('the Preview’s relay keeps the app’s own whole addresses in the relay (a ?dialog= link)', async () => {
    // A page rendered on the server writes links with the app's own address (NavigationManager): following one
    // left the relay, lost the sign-in, and the frame went blank.
    const app = http.createServer((req, res) => {
      const self = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'SAMEORIGIN' });
      res.end(`<!doctype html><html><head></head><body><a href="${self}/companies?dialog=new-company">Add company</a></body></html>`);
    });
    await new Promise<void>((r) => app.listen(0, '127.0.0.1', () => r()));
    const origin = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
    const relay = await startRelay(origin);
    try {
      for (const method of ['GET', 'POST']) {
        const page = await new Promise<{ body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
          const req = http.request(`${relay.url}/companies`, { method }, (res) => {
            let body = ''; res.setEncoding('utf8'); res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ body, headers: res.headers }));
          });
          req.on('error', reject); req.end();
        });
        assert.ok(page.body.includes(`href="${relay.url}/companies?dialog=new-company"`), `${method}: ${page.body}`);
        assert.ok(!page.body.includes(origin), `${method}: the app's own address is left`);
        assert.strictEqual(page.headers['x-frame-options'], undefined);
      }
    } finally { relay.close(); app.close(); }
  });
});
