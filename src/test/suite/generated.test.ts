// Project › Maintain › Generated: what izzy made in the app, from SuperCRM's own .izzy/items.json (the Izzy CRM kit
// and a RuleItem component), named from izzy's catalog.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { extension, file, read, reset } from './helpers';

interface Row { tree: vscode.TreeItem; node: unknown }

async function children(provider: vscode.TreeDataProvider<unknown>, node?: unknown): Promise<Row[]> {
  const nodes = (await provider.getChildren(node)) ?? [];
  return Promise.all(nodes.map(async (n) => ({ node: n, tree: await provider.getTreeItem(n) })));
}

const label = (t: vscode.TreeItem) => (typeof t.label === 'string' ? t.label : t.label?.label ?? '');
const tooltip = (t: vscode.TreeItem) => (t.tooltip instanceof vscode.MarkdownString ? t.tooltip.value.replace(/&nbsp;/g, ' ') : String(t.tooltip ?? ''));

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
    assert.deepStrictEqual(rows.map((r) => [label(r.tree), r.tree.description]), [
      ['Izzy CRM', 'App kit · 0.1.0-alpha.30'],
      ['RuleItem', 'Component · 0.1.0-alpha.31'],
    ]);

    // The kit has no file of its own: it opens its item page. Ports, GUIDs and empty settings aren't shown.
    const [crm, rule] = rows.map((r) => r.tree);
    assert.strictEqual(crm.command?.command, 'izzy.openItem');
    assert.strictEqual((crm.command?.arguments?.[0] as { id: string }).id, 'crm');
    assert.strictEqual(crm.contextValue, 'generated:item');
    const tip = tooltip(crm);
    assert.match(tip, /Shell: Tinted/);
    for (const hidden of ['Kestrel', 'UserSecretsGuid', 'NoRestore', 'Starter:', 'Brand:']) { assert.ok(!tip.includes(hidden), `${hidden} shouldn't be in: ${tip}`); }

    // The component opens its file.
    assert.strictEqual(rule.command?.command, 'vscode.open');
    assert.strictEqual(path.normalize((rule.command?.arguments?.[0] as vscode.Uri).fsPath).toLowerCase(), path.normalize(file('Components/RuleItem.razor')).toLowerCase());
    assert.match(tooltip(rule), /Parameters: Name, Age:int, Occupation/);
    assert.match(tooltip(rule), /Main file: .*RuleItem\.razor/);

    // Show Item Page from a row opens the catalog's page for it.
    await vscode.commands.executeCommand('izzy.showItemPage', rows[1].node);
  });

  test('an item without a file opens its page; one izzy no longer lists keeps its id; none says so', async () => {
    const items = JSON.parse(read('.izzy/items.json')!.replace(/^﻿/, ''));
    items.items.push(
      { id: 'page', version: '0.1.0-alpha.31', settings: { Name: 'NotThere', Nav: 'true' } },
      { id: 'retired-thing', version: '0.1.0-alpha.3', settings: {} },
    );
    fs.writeFileSync(file('.izzy/items.json'), JSON.stringify(items, null, 2));
    const { list, rows } = await generated();
    assert.strictEqual(list.description, '4 items');
    const [page, retired] = rows.slice(2).map((r) => r.tree);
    assert.strictEqual(label(page), 'NotThere');
    assert.strictEqual(page.description, 'Page · 0.1.0-alpha.31');
    assert.strictEqual(page.command?.command, 'izzy.openItem');
    assert.strictEqual(label(retired), 'retired-thing');
    assert.strictEqual(retired.description, '0.1.0-alpha.3');
    assert.strictEqual(retired.command, undefined);
    assert.strictEqual(retired.contextValue, 'generated');

    fs.rmSync(file('.izzy/items.json'));
    const none = await generated();
    assert.strictEqual(none.list.description, 'Nothing yet');
    assert.deepStrictEqual(none.rows, []);
  });
});
