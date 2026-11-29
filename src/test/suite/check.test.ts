// Renamed and removed IzzyBlazor names (hand-off item 14), against the real izzy on a copy of SuperCRM: a stylesheet
// that uses a renamed CSS variable and a removed one.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { F, has } from '../../capabilities';
import { answer, extension, file, reset, shownMessage, shownText, wait } from './helpers';

const CSS = 'wwwroot/check-test.css';

async function diagnosticsFor(uri: vscode.Uri, count: number, ms = 20_000): Promise<vscode.Diagnostic[]> {
  const end = Date.now() + ms;
  for (;;) {
    const list = vscode.languages.getDiagnostics(uri).filter((d) => d.source === 'IzzyBlazor');
    if (list.length === count) { return list; }
    if (Date.now() > end) { assert.fail(`Expected ${count} IzzyBlazor warnings in ${CSS}, got: ${list.map((d) => d.message).join(' | ') || 'none'}`); }
    await wait(200);
  }
}

suite('Renamed IzzyBlazor names', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('uses show as warnings, and a renamed one is changed by its quick fix', async function () {
    if (!has(F.check)) { this.skip(); }
    fs.writeFileSync(file(CSS), '.x {\r\n  font-family: var(--ib-font-sans);\r\n  font: var(--ib-font-serif);\r\n}\r\n');
    const uri = vscode.Uri.file(file(CSS));
    answer();
    await vscode.commands.executeCommand('izzy.check.run');
    const msg = await shownMessage(/renamed or removed IzzyBlazor names/);
    assert.match(msg.message, /uses 2 renamed or removed IzzyBlazor names\. 1 can be changed for you\./, shownText());
    assert.deepStrictEqual(msg.buttons, ['Change All', 'Show Problems']);

    const [renamed] = (await diagnosticsFor(uri, 2)).filter((d) => d.code === 'renamed');
    assert.strictEqual(renamed.message, 'CSS variable --ib-font-sans was renamed to --ib-font-body in IzzyBlazor 0.1.0-alpha.2.');
    const doc = await vscode.workspace.openTextDocument(uri);
    assert.strictEqual(doc.getText(renamed.range), '--ib-font-sans');

    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', uri, renamed.range);
    const fix = actions.find((a) => a.title === 'Change to --ib-font-body');
    assert.ok(fix?.edit, `There should be a quick fix: ${actions.map((a) => a.title).join(', ')}`);
    assert.ok(await vscode.workspace.applyEdit(fix.edit));
    assert.ok(doc.getText().includes('var(--ib-font-body)'));

    // Fixed in the editor: its warning goes at once; on save izzy looks again and finds only the removed one.
    await diagnosticsFor(uri, 1, 2000);
    await doc.save();
    await wait(1500);
    const [left] = await diagnosticsFor(uri, 1);
    assert.match(left.message, /--ib-font-serif changed in IzzyBlazor 0\.1\.0-alpha\.2: Set --ib-font-heading/);
    assert.match(fs.readFileSync(file(CSS), 'utf8'), /var\(--ib-font-body\)/);
  });
});
