// The library's CSS variables (hand-off item 10), against the real izzy on a copy of SuperCRM: warnings on a name the
// library doesn't have and an internal one, the fix for a typo, the hover, and completion.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { F, has } from '../../capabilities';
import { choiceEntries, ChoiceEntry } from '../../inspector';
import { colorNameError, hexError } from '../../colors';
import { answer, APP, differences, extension, file, izzyRuns, reset, shownMessage, shownText, wait } from './helpers';

const CSS = 'wwwroot/tokens-test.css';
const THEME = 'wwwroot/tokens-own.css';

async function variableWarnings(uri: vscode.Uri, count: number, ms = 20_000): Promise<vscode.Diagnostic[]> {
  const end = Date.now() + ms;
  for (;;) {
    const list = vscode.languages.getDiagnostics(uri).filter((d) => d.source === 'IzzyBlazor' && /variable$/.test(String(d.code)));
    if (list.length === count) { return list; }
    if (Date.now() > end) { assert.fail(`Expected ${count} warnings in ${CSS}, got: ${list.map((d) => d.message).join(' | ') || 'none'}`); }
    await wait(200);
  }
}

const hoverText = (hovers: vscode.Hover[]) => hovers.flatMap((h) => h.contents.map((c) => (typeof c === 'string' ? c : c.value))).filter((s) => s.includes('IzzyBlazor')).join('\n');

suite('CSS variables', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('warnings, the fix for a typo, the hover and completion', async function () {
    if (!has(F.tokens)) { this.skip(); }
    // The app's own color, set in another of its stylesheets, as izzy add token writes it.
    fs.writeFileSync(file(THEME), ':root {\n  --ib-color-promo: light-dark(#c2410c, #fb923c);\n}\n');
    fs.writeFileSync(file(CSS), [
      '.x {',
      '  color: var(--ib-color-primary);',
      '  background: var(--ib-colr-surface);',
      '  gap: var(--ib-acc-content-gap);',
      '  border-color: var(--ib-color-promo);',
      '  font-family: var(--ib-font-sans);',
      '  /* var(--ib-not-checked) */',
      '  ',
      '}',
      '',
    ].join('\n'));
    const uri = vscode.Uri.file(file(CSS));
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc);

    // Only the typo and the internal one: the app's own and the renamed one (izzy check's) aren't warned about here.
    const list = await variableWarnings(uri, 2);
    const typo = list.find((d) => d.code === 'unknown-variable')!;
    assert.strictEqual(typo.message, 'IzzyBlazor has no CSS variable --ib-colr-surface. Did you mean --ib-color-surface?');
    assert.strictEqual(doc.getText(typo.range), '--ib-colr-surface');
    const internal = list.find((d) => d.code === 'internal-variable')!;
    assert.strictEqual(internal.message, '--ib-acc-content-gap is internal to IzzyBlazor: it can change or go away in any release.');

    // Hover: the description and both schemes' values; the app's own says where it's set.
    const primary = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', uri, new vscode.Position(1, 20));
    const ph = hoverText(primary);
    assert.match(ph, /\*\*--ib-color-primary\*\*/, ph);
    assert.match(ph, /Light: !\[\]\(data:image\/svg\+xml;base64,[^)]+\) `#[0-9a-f]{6}` · Dark: /i, ph);
    const own = hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', uri, new vscode.Position(4, 25)));
    assert.match(own, /Your app’s own variable\./, own);
    assert.match(own, /\[wwwroot\/tokens-own\.css:2\]\(file:/, own);

    // The fix writes the close name, and its warning goes.
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', uri, typo.range);
    const fix = actions.find((a) => a.title === 'Change to --ib-color-surface');
    assert.ok(fix?.edit, actions.map((a) => a.title).join(', '));
    assert.ok(await vscode.workspace.applyEdit(fix.edit));
    assert.ok(doc.getText().includes('var(--ib-color-surface)'));
    await variableWarnings(uri, 1);
    // Completion after `var(--ib-col`: the library's public names (no internal ones), then the app's own.
    const edit = new vscode.WorkspaceEdit();
    edit.insert(uri, new vscode.Position(7, 2), 'outline-color: var(--ib-col');
    assert.ok(await vscode.workspace.applyEdit(edit));
    // VS Code's own CSS completion adds the names used in the file: only the extension's items count here.
    const items = (await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', uri, new vscode.Position(7, 29), '-')).items
      .filter((i) => i.documentation instanceof vscode.MarkdownString && i.documentation.value.includes('[CSS variables]'));
    const names = items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
    assert.ok(names.includes('--ib-color-primary'), names.slice(0, 20).join(', '));
    assert.ok(names.includes('--ib-color-promo'));
    assert.ok(!names.includes('--ib-acc-content-gap'));
    const item = items.find((i) => typeof i.label !== 'string' && i.label.label === '--ib-color-primary')!;
    assert.strictEqual(typeof item.label !== 'string' && item.label.description, 'Brand');

    await doc.save();
  });
});

// The app's own colors in the Properties view (hand-off item 12): inspect's `choices`, as the view lists them.
suite('Your app’s colors in Properties', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('the library’s values, then the app’s own, with the tag’s value picked', async function () {
    if (!has(F.choices)) { this.skip(); }
    const { izzy } = await extension();
    fs.mkdirSync(file('Theme'), { recursive: true });
    fs.writeFileSync(file('Theme/AppTokens.cs'), [
      'using IzzyBlazor;', '', 'namespace SuperCRM;', '',
      'public static class AccentExtensions', '{', '    extension(Accent)', '    {',
      '        public static Accent Promo => Accent.Token("promo");', '    }', '}', '',
      'public static class ColorExtensions', '{', '    extension(Color)', '    {',
      '        public static Color Promo => Color.Token("promo");', '    }', '}', '',
    ].join('\n'));
    const page = 'Components/Pages/ChoicesTest.razor';
    const text = '@page "/choices-test"\n<Button Accent="Accent.Promo">Go</Button>\n<TextBlock Color="Color.Muted">Hi</TextBlock>\n<Button Accent="Accent.Danger">Delete</Button>\n';
    fs.writeFileSync(file(page), text);

    const button = await izzy.inspect(page, 2, 3, text, APP);
    const accent = button.choices?.Accent ?? [];
    const promo = accent.find((c) => c.own);
    assert.ok(promo, JSON.stringify(button.choices));
    assert.deepStrictEqual([promo.name, promo.write, promo.path?.split('\\').join('/'), promo.line], ['Promo', 'Accent.Promo', 'Theme/AppTokens.cs', 9]);
    assert.ok(accent.indexOf(promo) > accent.findIndex((c) => c.name === 'Danger'), 'The app’s own come after the library’s.');
    const list = (entries: ChoiceEntry[]) => entries.map((e) => (e.heading ? `# ${e.label}` : `${e.label}${e.selected ? ' *' : ''}`));
    assert.deepStrictEqual(list(choiceEntries(accent, 'Accent', 'Accent.Promo', 'Accent.Primary')), ['Primary (default)', '# IzzyBlazor', 'Primary', 'Neutral', 'Danger', '# Your app', 'Promo *']);

    // A library value is C# to izzy (value null): the list still shows it picked.
    const danger = await izzy.inspect(page, 4, 3, text, APP);
    const a = danger.attributes.find((x) => x.parameter === 'Accent')!;
    assert.strictEqual(a.expression ?? a.value, 'Accent.Danger');
    assert.ok(list(choiceEntries(danger.choices!.Accent, 'Accent', a.expression ?? '', 'Accent.Primary')).includes('Danger *'));

    const textBlock = await izzy.inspect(page, 3, 3, text, APP);
    assert.ok(textBlock.choices?.Color?.some((c) => c.own && c.write === 'Color.Promo'), JSON.stringify(Object.keys(textBlock.choices ?? {})));
  });
});

// New Color… (hand-off item 11): izzy add token, reviewed and applied like any change, then undone.
suite('New Color', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('the name is checked, izzy adds the color, and Undo takes it away', async function () {
    if (!has(F.tokenEdit)) { this.skip(); }
    const library = new Set(['primary', 'danger']);
    assert.strictEqual(colorNameError('promo', library), undefined);
    assert.strictEqual(colorNameError('sale-green2', library), undefined);
    assert.match(colorNameError('Promo', library)!, /lowercase letters/);
    assert.match(colorNameError('sale green', library)!, /lowercase letters/);
    assert.match(colorNameError('primary', library)!, /already has primary/);
    assert.strictEqual(hexError('', true), undefined);
    assert.ok(hexError('', false) && hexError('orange', true));

    let applied: string[] = [];
    answer([/^Before you review/, 'Review Changes'], [/: .*\. Apply\?$/, 'Apply'], [/^(Created|Changed) /, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.newColor', { color: { name: 'promo', light: '#c2410c', dark: '#fb923c' } });
    await shownMessage(/^Undid /);
    const run = izzyRuns.find((a) => a[0] === 'add' && a[1] === 'token' && a.includes('--expect'));
    assert.ok(run && run.includes('--light') && run.includes('#c2410c') && run.includes('--dark') && run.includes('#fb923c'), `Apply should run izzy with the colors and --expect: ${JSON.stringify(izzyRuns)}`);
    assert.ok(applied.includes('added wwwroot/theme.css') && applied.includes('added Theme/AppTokens.cs'), `${applied.join(', ')}\n${shownText()}`);
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });
});
