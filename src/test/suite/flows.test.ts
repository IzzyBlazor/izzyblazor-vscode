// The checks Israel did by hand on Nov 28 (docs/test-2026-11-28.md), against the real izzy on a copy of SuperCRM.
// The commands run as from the UI; messages and forms are answered by the helpers, and results checked on disk.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { contract } from '../../capabilities';
import type { ListItem } from '../../cli';
import { testHooks } from '../../testHooks';
import { answer, APP, differences, extension, file, izzyRuns, original, proposedTabs, read, reset, shownMessage, shownText, wait } from './helpers';

const HERO = { id: 'hero', kind: 'block', tier: 'account', name: 'Hero', category: 'Heroes', summary: '' } as ListItem;
const PAGE = 'Components/Pages/Reports.razor';
const EDIT = '\n<p>Edited after.</p>\n';
const APPLY = /: .*\. Apply\?$/;
const DONE = /^(Created|Changed) /;
const UNDID = /^Undid /;
/** Messages any flow may show on the way, answered as the person would. */
const ALONG: [RegExp, string][] = [[/^Before you review/, 'Review Changes']];

/** Add to App for the Hero block, into Reports.razor. */
async function addHero() {
  testHooks.form = async () => ({ Into: PAGE });
  await vscode.commands.executeCommand('izzy.addItem', HERO);
}

/** Fails with what was shown, so a failure says where the flow went. */
function check(ok: boolean, what: string) { assert.ok(ok, `${what}\nShown:\n${shownText()}\nDifferences:\n  ${differences().join('\n  ') || '(none)'}`); }

suite('IzzyBlazor against the real izzy', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('the app’s own izzy answers when its parent folder is open', async () => {
    const { izzy } = await extension();
    assert.strictEqual(vscode.workspace.workspaceFolders?.[0].uri.fsPath.toLowerCase(), path.dirname(APP).toLowerCase(), 'VS Code should have the app’s parent folder open.');
    const inv = izzy.invocation();
    assert.ok(inv.local, `izzy should be the app’s own (dotnet izzy), not ${inv.command}.`);
    assert.strictEqual(inv.manifestDir?.toLowerCase(), APP.toLowerCase());
    // 4 from alpha.33 (izzy's commands regrouped: show, list tokens, color, upgrade).
    assert.ok(contract() >= 4, `izzy should answer with contract 4 or later, not ${contract()}.`);
  });

  test('Discard writes nothing', async () => {
    let diffs: string[] = [];
    answer(...ALONG, [APPLY, () => { diffs = proposedTabs().map((t) => t.label); return 'Discard'; }]);
    await addHero();
    check(diffs.some((d) => d.startsWith('Reports.razor')), `Reports.razor’s proposed change should be open as a diff, not ${JSON.stringify(diffs)}.`);
    assert.deepStrictEqual(differences(), []);
    assert.strictEqual(proposedTabs().length, 0, 'The diffs should close.');
  });

  test('a block from + starts at the cursor’s page and line, and both can be changed', async () => {
    const doc = await vscode.workspace.openTextDocument(file(PAGE));
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(2, 0, 2, 0);
    // The form starts at the cursor (line 3 of Reports.razor), with Page first and Line under it.
    let request: { desc: { parameters: { properties: Record<string, { title?: string }> } }; initial?: Record<string, unknown> } | undefined;
    const fields = () => Object.entries(request!.desc.parameters.properties).slice(0, 2).map(([, s]) => s.title);
    testHooks.form = async (r) => { request = r as typeof request; return { Into: PAGE, __line: '3' }; };
    answer(...ALONG, [APPLY, 'Discard']);
    await vscode.commands.executeCommand('izzy.insertBlock', HERO);
    assert.deepStrictEqual(fields(), ['Page', 'Line']);
    assert.deepStrictEqual(request!.initial, { Into: PAGE, __line: '3' });
    check(izzyRuns.some((a) => a.join(' ').includes(`--at ${PAGE}:3`) && !a.includes('--into')), `izzy should get --at ${PAGE}:3.`);

    // Another page and no line: --into, and izzy places it.
    izzyRuns.length = 0;
    testHooks.form = async () => ({ Into: 'Components/Pages/Search.razor' });
    answer(...ALONG, [APPLY, 'Discard']);
    await vscode.commands.executeCommand('izzy.insertBlock', HERO);
    check(izzyRuns.some((a) => a.join(' ').includes('--into Components/Pages/Search.razor') && !a.includes('--at')), 'izzy should get --into the page chosen.');
    assert.deepStrictEqual(differences(), []);
  });

  test('closing the diffs counts as Discard', async () => {
    answer(...ALONG, [APPLY, () => { void wait(300).then(() => vscode.window.tabGroups.close(proposedTabs(), true)); return new Promise<undefined>(() => undefined); }]);
    await addHero();
    assert.deepStrictEqual(differences(), []);
    check(!izzyRuns.some((a) => a.includes('--expect')), 'izzy shouldn’t be asked to write.');
  });

  test('Apply has izzy write what was previewed; Undo puts it all back and removes its folders', async () => {
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await addHero();
    await shownMessage(UNDID);
    const write = izzyRuns.find((a) => a.includes('--expect'));
    check(!!write && !write.includes('--dry-run'), 'Apply should run izzy with --expect and without --dry-run.');
    check(applied.includes(`changed ${PAGE}`), `Apply should change Reports.razor. Changed: ${applied.join(', ')}`);
    check(applied.includes('changed .izzy/items.json'), 'izzy should record the block in .izzy/items.json.');
    check(applied.some((d) => d.startsWith('added folder ')), 'The Hero block should make a folder, to check that Undo removes it.');
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('Undo after an edit to a changed file: Keep My Edits', async () => {
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { fs.appendFileSync(file(PAGE), EDIT); return 'Undo'; }], [/edited after the change\.$/, 'Keep My Edits']);
    await addHero();
    await shownMessage(UNDID);
    assert.deepStrictEqual(differences(), [`changed ${PAGE}`], 'Only the edited page should differ.');
    check(read(PAGE)!.endsWith(EDIT), 'The edit should be kept.');
  });

  test('Undo after an edit to a changed file: Put Back Anyway', async () => {
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { fs.appendFileSync(file(PAGE), EDIT); return 'Undo'; }], [/edited after the change\.$/, 'Put Back Anyway']);
    await addHero();
    await shownMessage(UNDID);
    assert.deepStrictEqual(differences(), []);
  });

  test('Undo Last Change after the message was dismissed asks first, then undoes', async () => {
    answer(...ALONG, [APPLY, 'Apply'], [/^Undo .*\?$/, 'Undo']);
    await addHero();
    await shownMessage(DONE);
    check(differences().length > 0, 'Apply should have written.');
    await vscode.commands.executeCommand('izzy.undoLastChange');
    const ask = await shownMessage(/^Undo .*\?$/);
    check(!!ask.modal && /Deletes .* and puts back /.test(ask.detail ?? ''), `The confirmation should say what Undo does, not "${ask.detail}".`);
    await shownMessage(UNDID);
    assert.deepStrictEqual(differences(), []);
    await vscode.commands.executeCommand('izzy.undoLastChange');
    await shownMessage(/no change to undo/);
  });

  test('a file edited since the preview: nothing written, and the changes shown again', async () => {
    let asked = 0;
    answer(...ALONG, [APPLY, () => {
      if (++asked === 1) { fs.appendFileSync(file(PAGE), EDIT); return 'Apply'; }
      return 'Discard';
    }]);
    await addHero();
    await shownMessage(/^Since the preview, a file was edited/);
    check(asked === 2, `The changes should be shown again once, not ${asked - 1} times.`);
    assert.deepStrictEqual(differences(), [`changed ${PAGE}`]);
    assert.strictEqual(read(PAGE), original(PAGE) + EDIT, 'Only the edit should be in the page.');
  });

  test('CRUD follows the model and keeps a changed choice', async () => {
    let checked = false;
    testHooks.form = async ({ desc, panel }) => {
      assert.ok(panel?.defaults, 'CRUD should open the panel form, with defaults that follow the model.');
      // The models are izzy's (add crud --help --json), not the extension's own search.
      const listed = desc.parameters.properties.Model?.enum ?? [];
      assert.ok(listed.includes('Note') && listed.includes('UserRow') && listed.includes('CompanyLogo'), `izzy’s models: ${listed.join(', ')}`);
      const userRow = await panel.defaults({ Model: 'UserRow' });
      const note = await panel.defaults({ Model: 'Note' });
      assert.strictEqual(userRow.Store, 'Memory', 'UserRow has no DbSet: izzy picks the Memory store.');
      assert.strictEqual(note.Store, 'Ef');
      // UserRow's key is typed by people, so the grid can't take it: Pages, with izzy's reason under Model.
      assert.strictEqual(userRow.Mode, 'Pages', 'UserRow can only have Pages.');
      assert.strictEqual(note.Mode, 'Grid');
      assert.match(panel.notes?.({ Model: 'UserRow' }).Model ?? '', /typed by people.*Mode Pages/);
      assert.deepStrictEqual(panel.notes?.({ Model: 'Note' }), {});
      const asIs = panel.args({ Model: 'Note', ...note });
      assert.ok(!asIs.includes('--store'), `izzy’s own store for Note needn’t be sent: ${asIs.join(' ')}`);
      const changed = panel.args({ Model: 'Note', ...note, Store: 'Memory' });
      assert.ok(changed.join(' ').includes('--store Memory'), `A store the person changed should be sent: ${changed.join(' ')}`);
      checked = true;
      return { Model: 'Note', ...note };
    };
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.addCrud');
    check(checked, 'The form should have been shown.');
    await shownMessage(UNDID);
    check(applied.some((d) => /^added .*Note.*\.razor$/.test(d)), `Note’s pages should be made. Differences: ${applied.join(', ')}`);
    check(applied.some((d) => /^added .*EfNoteStore\.cs$/.test(d)), 'The Ef store should be made for Note.');
    check(applied.includes('changed Program.cs'), 'Program.cs should register the store.');
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('CRUD Data Grid and CRUD Pages open the same form on their own mode', async () => {
    const seen: Record<string, unknown> = {};
    for (const [command, mode] of [['izzy.addCrudGrid', 'Grid'], ['izzy.addCrudPages', 'Pages']]) {
      testHooks.form = async ({ desc, panel }) => {
        seen[command] = { start: desc.parameters.properties.Mode?.default, note: (await panel!.defaults!({ Model: 'Note' })).Mode,
          userRow: (await panel!.defaults!({ Model: 'UserRow' })).Mode };
        return undefined; // closed: nothing written
      };
      await vscode.commands.executeCommand(command);
      assert.deepStrictEqual(seen[command], { start: mode, note: mode, userRow: 'Pages' }, `${command} should start on ${mode}; UserRow can only have Pages.`);
    }
    assert.deepStrictEqual(differences(), [], 'Closing the form writes nothing.');
  });

  test('New Page links in the navigation by default when the app has an AppShell', async () => {
    testHooks.form = async ({ desc, initial, panel }) => {
      assert.strictEqual(desc.parameters.properties.Nav?.default, true, 'SuperCRM has an AppShell: the link should be on.');
      const args = panel!.args({ ...initial, Name: 'TestPage' });
      assert.ok(args.includes('--nav'), `The command should have --nav: ${args.join(' ')}`);
      assert.ok(!args.includes('--route') && !args.includes('--folder'), `izzy picks the route and folder: ${args.join(' ')}`);
      // The Route field's placeholder is the route izzy gives the name (checked against izzy alpha.33), and a
      // name typed as words reads as the name it should be; the Name field says why it isn't one.
      const route = async (Name: string) => (await panel!.placeholders!({ Name })).Route;
      assert.deepStrictEqual(await Promise.all(['TestPage', 'Test Page', 'OrderHistory2FA', 'HTMLEditor'].map(route)),
        ['test-page', 'test-page', 'order-history2-fa', 'htmleditor']);
      assert.match(String(desc.parameters.properties.Name['x-pattern-message']), /no spaces/);
      return { ...initial, Name: 'TestPage', Nav: true };
    };
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.newPage');
    await shownMessage(UNDID);
    check(applied.includes('added Components/Pages/TestPage.razor'), `The page should be made. Differences: ${applied.join(', ')}`);
    check(applied.some((d) => /^changed .*Layout\.razor$/.test(d)), 'The layout should get the link.');
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('New Component takes parameters, child content and scoped CSS from izzy’s settings', async () => {
    // As the form sends them: a string parameter is its name alone.
    const values = { Name: 'OrderCard', Parameters: ['Title', 'Count:int'], ChildContent: true, Css: true };
    let args: string[] = [];
    testHooks.form = async ({ desc, panel }) => {
      const keys = Object.keys(desc.parameters.properties);
      assert.ok(desc.parameters.properties.TypeParam?.['x-priority'] === 'important' && keys.indexOf('TypeParam') === keys.indexOf('Parameters') - 1,
        `Type parameter should come right before Parameters, at the top: ${keys.join(', ')}`);
      const params = desc.parameters.properties.Parameters;
      assert.strictEqual(params?.items?.['x-format'], 'parameter', 'Parameters should ask for a name and a type.');
      const types = [...(params?.items?.['x-suggestions'] ?? []), ...(params?.items?.['x-app-types'] ?? [])];
      assert.ok(types.includes('int') && types.includes('UserRow'), `The types should include int and the app’s models: ${types.join(', ')}`);
      args = panel!.args(values);
      return values;
    };
    let applied: string[] = [];
    let card = '';
    answer(...ALONG, [DONE, () => { applied = differences(); card = read('Components/OrderCard.razor') ?? ''; return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.newComponent');
    await shownMessage(UNDID);
    assert.deepStrictEqual(args.slice(0, 12), ['add', 'razor', '--name', 'OrderCard', '--parameter', 'Title', '--parameter', 'Count:int', '--child-content', 'true', '--css', 'true']);
    check(applied.includes('added Components/OrderCard.razor') && applied.includes('added Components/OrderCard.razor.css'), `The component and its CSS should be made. Differences: ${applied.join(', ')}`);
    check(/public string\? Title/.test(card) && /public int Count/.test(card) && /@ChildContent/.test(card), `The component should have the parameters and child content:
${card}`);
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });
});
