// Project › Maintain › Generated: what izzy made in the app, from SuperCRM's own .izzy/items.json (the Izzy CRM kit
// and a RuleItem component), named from izzy's catalog.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { shownGenerated } from '../../generatedPage';
import { extension, file, read, reset } from './helpers';

interface Row { tree: vscode.TreeItem; node: unknown }

async function children(provider: vscode.TreeDataProvider<unknown>, node?: unknown): Promise<Row[]> {
  const nodes = (await provider.getChildren(node)) ?? [];
  return Promise.all(nodes.map(async (n) => ({ node: n, tree: await provider.getTreeItem(n) })));
}

const label = (t: vscode.TreeItem) => (typeof t.label === 'string' ? t.label : t.label?.label ?? '');
/** Clicks a row: its command opens the page, which the tests read back. */
async function open(row: Row): Promise<{ title: string; html: string }> {
  assert.strictEqual(row.tree.command?.command, 'izzy.showGenerated');
  await vscode.commands.executeCommand(row.tree.command.command, ...(row.tree.command.arguments ?? []));
  const page = shownGenerated();
  assert.ok(page, 'The row should open its page.');
  return page;
}

const tooltip = (t: vscode.TreeItem) => (t.tooltip instanceof vscode.MarkdownString ? t.tooltip.value.replace(/&nbsp;/g, ' ').replace(/\\([^\w\s])/g, '$1') : String(t.tooltip ?? ''));

/** The Generated row and its children. */
async function generated(): Promise<{ list: vscode.TreeItem; rows: Row[] }> {
  const { appProvider } = await extension();
  const maintain = (await children(appProvider)).find((r) => label(r.tree) === 'Maintain');
  assert.ok(maintain, 'The Project view should have a Maintain group.');
  const list = (await children(appProvider, maintain.node)).find((r) => label(r.tree) === 'Generated');
  assert.ok(list, 'Maintain should have a Generated row.');
  return { list: list.tree, rows: await children(appProvider, list.node) };
}

suite('Generated items', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('lists what izzy made, with catalog names and without internal settings', async () => {
    const { list, rows } = await generated();
    assert.strictEqual(list.description, '2 items');
    // The catalog calls the kit "CRM" from izzy alpha.32 ("Izzy CRM" before).
    const kit = label(rows[0].tree);
    assert.match(String(kit), /^(Izzy )?CRM$/);
    assert.deepStrictEqual(rows.map((r) => [label(r.tree), r.tree.description]), [
      [kit, 'App kit'],
      ['RuleItem', 'Component'],
    ]);

    // Ports, GUIDs and empty settings aren't in the tooltip.
    const [crm, rule] = rows.map((r) => r.tree);
    const tip = tooltip(crm);
    assert.match(tip, /Shell: Tinted/);
    for (const hidden of ['Kestrel', 'UserSecretsGuid', 'NoRestore', 'Starter:', 'Brand:']) { assert.ok(!tip.includes(hidden), `${hidden} shouldn't be in: ${tip}`); }
    assert.match(tooltip(rule), /Parameters: Name \(string\), Age \(int\), Occupation \(string\)/);
    assert.match(tooltip(rule), /Main file: .*RuleItem\.razor/);

    // Every row opens its page. The kit's offers its project file and documentation, not the catalog's Create App.
    const crmPage = await open(rows[0]);
    assert.strictEqual(crmPage.title, kit);
    assert.match(crmPage.html, /App kit<span class="sep">·<\/span>IzzyBlazor 0\.1\.0-alpha\.30<span class="sep">·<\/span><button class="link" data-cmd="open"[^>]*>[^<]*SuperCRM\.csproj/);
    assert.match(crmPage.html, /Open Project File/);
    assert.match(crmPage.html, /SuperCRM\.csproj/);
    assert.match(crmPage.html, /data-cmd="docs"/);
    assert.ok(!crmPage.html.includes('data-cmd="catalog"'), 'A kit\u2019s page shouldn\u2019t offer its catalog page.');
    assert.match(crmPage.html, /<th scope="row">[^<]*<\/th><td>Tinted<\/td>/);
    for (const hidden of ['Kestrel', 'UserSecretsGuid', '5288']) { assert.ok(!crmPage.html.includes(hidden), `${hidden} shouldn't be on the page.`); }

    // The component's page opens its file and its catalog page; its list setting stays one entry per line.
    const rulePage = await open(rows[1]);
    assert.strictEqual(rulePage.title, 'RuleItem');
    assert.match(rulePage.html, /Component<span class="sep">·<\/span>IzzyBlazor 0\.1\.0-alpha\.31<span class="sep">·<\/span><button class="link" data-cmd="open"[^>]*>[^<]*Components\/RuleItem\.razor/);
    assert.match(rulePage.html, />Open File</);
    assert.match(rulePage.html, /Components\/RuleItem\.razor/);
    assert.match(rulePage.html, /data-cmd="catalog"/);
    assert.ok(!rulePage.html.includes('ready to use on a page'), 'The catalog\u2019s summary is about making one, so it isn\u2019t shown.');
    assert.match(rulePage.html, /<div class="entry">Name \(string\)<\/div><div class="entry">Age \(int\)<\/div><div class="entry">Occupation \(string\)<\/div>/);
    assert.match(rulePage.html, /<td>No<\/td>/);
  });

  test('an item without a file, one izzy no longer lists, and none', async () => {
    const items = JSON.parse(read('.izzy/items.json')!.replace(/^﻿/, ''));
    items.items.push(
      { id: 'page', version: '0.1.0-alpha.31', settings: { Name: 'NotThere', Nav: 'true' } },
      { id: 'retired-thing', version: '0.1.0-alpha.3', settings: {} },
    );
    fs.writeFileSync(file('.izzy/items.json'), JSON.stringify(items, null, 2));
    const { list, rows } = await generated();
    assert.strictEqual(list.description, '4 items');
    assert.deepStrictEqual(rows.slice(2).map((r) => [label(r.tree), r.tree.description]), [
      ['NotThere', 'Page'],
      ['retired-thing', ''],
    ]);
    const page = await open(rows[2]);
    assert.ok(!page.html.includes('data-cmd="open"'), 'A page whose file isn\u2019t found has nothing to open.');
    assert.match(page.html, /data-cmd="catalog"/);
    const retired = await open(rows[3]);
    assert.match(retired.html, /catalog doesn\u2019t list retired-thing any more/);
    assert.ok(!/data-cmd="(open|catalog|docs)"/.test(retired.html.replace(/<script[\s\S]*<\/script>/, '')), 'It has no actions.');
    assert.match(retired.html, /Settings it was made with<\/h2>\s*<p class="muted">None\.<\/p>/);

    fs.rmSync(file('.izzy/items.json'));
    const none = await generated();
    assert.strictEqual(none.list.description, 'Nothing yet');
    assert.deepStrictEqual(none.rows, []);
  });

  test('an entry with the files izzy made opens its file: a page its own, a block the page it went on', async () => {
    // izzy alpha.32 records `files` (main .razor first) and `changed`; the name isn't how the file is found any more.
    fs.writeFileSync(file('.izzy/items.json'), JSON.stringify({ items: [
      { id: 'page', version: '0.1.0-alpha.32', key: '1a2b3c4d', settings: { Name: 'Elsewhere' }, files: ['Components/Pages/Deals/Index.razor'], changed: ['Components/Layout/NavMenu.razor'] },
      { id: 'hero', version: '0.1.0-alpha.32', key: '5e6f7a8b', settings: {}, files: ['wwwroot/images/hero.svg'], changed: ['Components/Pages/Home.razor'] },
      { id: 'page', version: '0.1.0-alpha.32', key: '9c0d1e2f', settings: { Name: 'Gone' }, files: ['Components/Pages/Gone.razor'] },
    ] }, null, 2));
    const { rows } = await generated();
    assert.match((await open(rows[0])).html, /data-cmd="open"[^>]*>[^<]*Components\/Pages\/Deals\/Index\.razor/);
    assert.match((await open(rows[1])).html, /data-cmd="open"[^>]*>[^<]*Components\/Pages\/Home\.razor/);
    assert.ok(!(await open(rows[2])).html.includes('data-cmd="open"'), 'A recorded file that isn’t there has nothing to open.');
  });
});
