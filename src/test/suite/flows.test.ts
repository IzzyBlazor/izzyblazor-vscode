// The checks Israel did by hand on Nov 28 (docs/test-2026-11-28.md), against the real izzy on a copy of SuperCRM.
// The commands run as from the UI; messages and forms are answered by the helpers, and results checked on disk.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { contract } from '../../capabilities';
import type { ListItem } from '../../cli';
import { addPosted, closeAdd } from '../../addPage';
import { answer, APP, differences, extension, file, izzyRuns, original, proposedTabs, read, reset, shownMessage, shownText, wait } from './helpers';

const HERO = { id: 'hero', kind: 'block', tier: 'account', name: 'Hero', category: 'Heroes', summary: '' } as ListItem;
const REPORTS = 'Components/Pages/Reports.razor';
/** The file the review tests edit: izzy color add changes it (SuperCRM has colors of its own). */
const PAGE = 'wwwroot/theme.css';
const EDIT = '\n/* Edited after. */\n';
const APPLY = /: .*\. Apply\?$/;
const DONE = /^(Created|Changed) /;
const UNDID = /^Undid /;
/** Messages any flow may show on the way, answered as the person would. */
const ALONG: [RegExp, string][] = [[/^Before you review/, 'Review Changes']];

/** A change reviewed in diffs with a notification (the Add and Configure pages review in the page): New Color. */
async function addColor() {
  await vscode.commands.executeCommand('izzy.newColor', { color: { name: 'promo', light: '#c2410c', dark: '#fb923c' } });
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
    await addColor();
    check(diffs.some((d) => d.startsWith('theme.css')), `theme.css’s proposed change should be open as a diff, not ${JSON.stringify(diffs)}.`);
    assert.deepStrictEqual(differences(), []);
    assert.strictEqual(proposedTabs().length, 0, 'The diffs should close.');
  });

  test('a block from + opens the Add page at the cursor’s page and line, and Add to App without one', async () => {
    const doc = await vscode.workspace.openTextDocument(file(REPORTS));
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(2, 0, 2, 0);
    addPosted.length = 0;
    await vscode.commands.executeCommand('izzy.insertBlock', HERO);
    const at = [...addPosted].reverse().find((m) => (m as { type: string }).type === 'item') as { item: string; initial?: Record<string, unknown> } | undefined;
    assert.deepStrictEqual(at, { type: 'item', item: 'blk:hero', initial: { Into: REPORTS, __line: '3', Place: 'line' } });
    // The catalog's Add to App: the block's item, its place left to the page.
    addPosted.length = 0;
    await vscode.commands.executeCommand('izzy.addItem', HERO);
    const add = [...addPosted].reverse().find((m) => (m as { type: string }).type === 'item') as { item: string; initial?: unknown } | undefined;
    assert.deepStrictEqual(add, { type: 'item', item: 'blk:hero', initial: undefined });
    closeAdd();
    assert.deepStrictEqual(differences(), []);
  });

  test('closing the diffs counts as Discard', async () => {
    answer(...ALONG, [APPLY, () => { void wait(300).then(() => vscode.window.tabGroups.close(proposedTabs(), true)); return new Promise<undefined>(() => undefined); }]);
    await addColor();
    assert.deepStrictEqual(differences(), []);
    check(!izzyRuns.some((a) => a.includes('--expect')), 'izzy shouldn’t be asked to write.');
  });

  test('Apply has izzy write what was previewed; Undo puts it all back', async () => {
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await addColor();
    await shownMessage(UNDID);
    const write = izzyRuns.find((a) => a.includes('--expect'));
    check(!!write && !write.includes('--dry-run'), 'Apply should run izzy with --expect and without --dry-run.');
    check(applied.includes(`changed ${PAGE}`), `Apply should change theme.css. Changed: ${applied.join(', ')}`);
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('Undo after an edit to a changed file: Keep My Edits', async () => {
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { fs.appendFileSync(file(PAGE), EDIT); return 'Undo'; }], [/edited after the change\.$/, 'Keep My Edits']);
    await addColor();
    await shownMessage(UNDID);
    assert.deepStrictEqual(differences(), [`changed ${PAGE}`], 'Only the edited page should differ.');
    check(read(PAGE)!.endsWith(EDIT), 'The edit should be kept.');
  });

  test('Undo after an edit to a changed file: Put Back Anyway', async () => {
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { fs.appendFileSync(file(PAGE), EDIT); return 'Undo'; }], [/edited after the change\.$/, 'Put Back Anyway']);
    await addColor();
    await shownMessage(UNDID);
    assert.deepStrictEqual(differences(), []);
  });

  test('Undo Last Change after the message was dismissed asks first, then undoes', async () => {
    answer(...ALONG, [APPLY, 'Apply'], [/^Undo .*\?$/, 'Undo']);
    await addColor();
    await shownMessage(DONE);
    check(differences().length > 0, 'Apply should have written.');
    await vscode.commands.executeCommand('izzy.undoLastChange');
    const ask = await shownMessage(/^Undo .*\?$/);
    check(!!ask.modal && /(Deletes .* and puts|Puts) back /.test(ask.detail ?? ''), `The confirmation should say what Undo does, not "${ask.detail}".`);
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
    await addColor();
    await shownMessage(/^Since the preview, a file was edited/);
    check(asked === 2, `The changes should be shown again once, not ${asked - 1} times.`);
    assert.deepStrictEqual(differences(), [`changed ${PAGE}`]);
    assert.strictEqual(read(PAGE), original(PAGE) + EDIT, 'Only the edit should be in the page.');
  });
});
