// The library's CSS variables (hand-off item 10), against the real izzy on a copy of SuperCRM: warnings on a name the
// library doesn't have and an internal one, the fix for a typo, the hover, and completion.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { choiceEntries, ChoiceEntry } from '../../inspector';
import { iconPicks, iconValue } from '../../iconList';
import { colorNameError, colorOnLine, hexError, refusalUses } from '../../colors';
import { CliError } from '../../cli';
import { AutoDarks, darkIn, readAppColors } from '../../appColors';
import { pickProject } from '../../project';
import { lastChangeLabel, undoLastChange } from '../../review';
import { answer, APP, CSPROJ, differences, extension, file, izzyRuns, read, reset, shown, shownMessage, shownText, wait } from './helpers';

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
    // The app's own color, set in another of its stylesheets, as izzy color add writes it.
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

    // Only the typo and the internal one: the app's own and the renamed one (izzy upgrade's) aren't warned about here.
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
    assert.match(own, /your app’s own variable\./, own);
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

    // Color's long list in the Colors tab's groups (from describe tokens), the app's own last; Accent's three stay as they were.
    const tokens = await izzy.json<{ tokens: { name: string; type: string | null; group: string | null }[] }>(['list', 'tokens', '--project', CSPROJ], { cwd: APP });
    const groups = new Map(tokens.tokens.filter((t) => t.type === 'color' && t.group).map((t) => [t.name, t.group!]));
    const color = list(choiceEntries(textBlock.choices!.Color, 'Color', 'Color.Muted', '', groups));
    const headings = color.filter((x) => x.startsWith('# '));
    assert.deepStrictEqual(headings.slice(0, 4), ['# Brand', '# Status', '# Page and surfaces', '# Text and lines'], color.join(', '));
    assert.strictEqual(headings[headings.length - 1], '# Your app', color.join(', '));
    const under = (name: string) => { let g = ''; for (const x of color) { if (x.startsWith('# ')) { g = x.slice(2); } else if (x.replace(' *', '') === name) { return g; } } return ''; };
    assert.deepStrictEqual([under('Primary'), under('OnSuccess'), under('SurfaceSunken'), under('Muted'), under('Promo')], ['Brand', 'Status', 'Page and surfaces', 'Text and lines', 'Your app']);
    assert.ok(color.includes('Muted *'), 'The tag’s value stays picked.');
    assert.deepStrictEqual(list(choiceEntries(accent, 'Accent', 'Accent.Promo', 'Accent.Primary', groups)), ['Primary (default)', '# IzzyBlazor', 'Primary', 'Neutral', 'Danger', '# Your app', 'Promo *']);

    // Set Option… lists the same, with the headings as separators, and writes the pick into the open page.
    const doc = await vscode.workspace.openTextDocument(file(page));
    await vscode.window.showTextDocument(doc);
    let options: string[] = [];
    answer([/: set an option$/, 'Accent'], [/: Accent$/, (s) => { options = s.buttons; return 'Promo'; }]);
    await vscode.commands.executeCommand('izzy.setOption', doc.uri, text.indexOf('<Button Accent="Accent.Danger"') + 1);
    assert.deepStrictEqual(options, ['$(discard) Reset to Primary (default)', '# IzzyBlazor', 'Primary', 'Neutral', 'Danger', '# Your app', 'Promo'], shownText());
    assert.match(doc.getText(), /<Button Accent="Accent\.Promo">Delete<\/Button>/);
  });
});

// Icon options (izzy's x-kind: icon): izzy's icons with their pictures in Set an Option…, as the picker on the pages has them.
suite('Icon options', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(async () => { await vscode.commands.executeCommand('workbench.action.closeAllEditors'); await reset(); });

  test('Set an Option… lists izzy’s icons, sets one and resets it', async function () {
    this.timeout(120_000);
    const text = '@page "/icons-test"\n<Button StartIcon="Lucide.Pencil">Edit</Button>\n<Button StartIcon="@_mine">Mine</Button>\n';
    fs.writeFileSync(file('Components/Pages/IconsTest.razor'), text);
    const doc = await vscode.workspace.openTextDocument(file('Components/Pages/IconsTest.razor'));
    await vscode.window.showTextDocument(doc);

    // What izzy reads: an icon's name is C# to it, and so is a field; only the first is one of its icons.
    const { izzy } = await extension();
    const at = async (line: number) => (await izzy.inspect('Components/Pages/IconsTest.razor', line, 3, text, APP)).attributes.find((a) => a.parameter === 'StartIcon');
    assert.strictEqual(iconValue(await at(2)), 'Lucide.Pencil');
    assert.strictEqual(iconValue(await at(3)), undefined, 'A field of the page’s own stays as code.');

    let options: string[] = [];
    answer([/: set an option$/, 'Start icon'], [/: Start icon$/, (s) => { options = s.buttons; return 'Trash'; }]);
    await vscode.commands.executeCommand('izzy.setOption', doc.uri, text.indexOf('<Button') + 1);
    assert.strictEqual(options[0], '$(discard) Reset to None (default)', shownText());
    assert.strictEqual(options[1], '# Used in your app');
    assert.ok(options.indexOf('Pencil') < options.indexOf('# Lucide'), 'The icon the page uses comes first.');
    assert.ok(options.indexOf('# Lucide') > 0 && options.indexOf('# Brands') > options.indexOf('# Lucide') && options.length > 1800, `${options.length} entries`);
    assert.match(doc.getText(), /<Button StartIcon="Lucide\.Trash">Edit<\/Button>/);

    answer([/: set an option$/, 'Start icon'], [/: Start icon$/, '$(discard) Reset to None (default)']);
    await vscode.commands.executeCommand('izzy.setOption', doc.uri, text.indexOf('<Button') + 1);
    assert.match(doc.getText(), /<Button>Edit<\/Button>/);
  });

  test('each icon in the Quick Pick has its picture, for light and dark', async () => {
    const list = { sets: [{ id: 'lucide', name: 'Lucide', license: 'ISC', count: 2, current: true }], icons: ['Bell', 'Star'].map((name) => ({ name, write: `Lucide.${name}`, set: 'lucide', keywords: ['k'], viewBox: '0 0 24 24', body: '<path d="M1 1"/>' })) };
    const picks = iconPicks(list, { 'Lucide.Star': 2 }, 'Lucide.Bell', undefined);
    assert.deepStrictEqual(picks.map((p) => p.label), ['Used in your app', 'Star', 'Lucide', 'Bell'], 'No Reset for an option that needs an icon.');
    const bell = picks[3], icon = bell.iconPath as { light: vscode.Uri; dark: vscode.Uri };
    assert.ok(bell.current && /^current · k$/.test(bell.description ?? ''));
    assert.match(Buffer.from(icon.dark.toString(true).split('base64,')[1], 'base64').toString(), /^<svg [^>]*stroke="#c5c5c5"[^>]*><path d="M1 1"\/><\/svg>$/);
    assert.notStrictEqual(icon.light.toString(), icon.dark.toString());
  });
});

// New Color… (hand-off item 11): izzy color add, reviewed and applied like any change, then undone.
suite('New Color', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('the name is checked, izzy adds the color, and Undo takes it away', async function () {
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
    const run = izzyRuns.find((a) => a[0] === 'color' && a[1] === 'add' && a.includes('--expect'));
    assert.ok(run && run.includes('--light') && run.includes('#c2410c') && run.includes('--dark') && run.includes('#fb923c'), `Apply should run izzy with the colors and --expect: ${JSON.stringify(izzyRuns)}`);
    // Added, or changed when the copy of SuperCRM already has colors of its own.
    assert.ok(['wwwroot/theme.css', 'Theme/AppTokens.cs'].every((p) => applied.includes(`added ${p}`) || applied.includes(`changed ${p}`)), `${applied.join(', ')}\n${shownText()}`);
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });
});

suite('Rename and Remove Color', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  const PAGE = 'Components/Pages/PromoTest.razor';
  /** The app with its own color promo, as izzy color add writes it, and a page that uses it. */
  function withPromo() {
    fs.mkdirSync(file('Theme'), { recursive: true });
    fs.writeFileSync(file('wwwroot/theme.css'), ':root {\n  --ib-color-promo: light-dark(#c2410c, #fb923c);\n  --ib-color-on-promo: light-dark(#ffffff, #1c0a00);\n}\n');
    fs.writeFileSync(file('Theme/AppTokens.cs'), [
      'using IzzyBlazor;', '', 'namespace SuperCRM;', '',
      'public static class AccentExtensions', '{', '    extension(Accent)', '    {',
      '        public static Accent Promo => Accent.Token("promo");', '    }', '}', '',
      'public static class ColorExtensions', '{', '    extension(Color)', '    {',
      '        public static Color Promo => Color.Token("promo");', '    }', '}', '',
    ].join('\n'));
    fs.writeFileSync(file(PAGE), '@page "/promo-test"\n<Button Accent="Accent.Promo">Go</Button>\n');
  }
  const snapshot = () => Object.fromEntries(['wwwroot/theme.css', 'Theme/AppTokens.cs', PAGE].map((f) => [f, read(f)]));

  test('the light bulb offers them where the app defines its color', async function () {
    const library = new Set(['primary', 'on-primary']);
    assert.strictEqual(colorOnLine('        public static Accent Promo => Accent.Token("promo");', '', false, library), 'promo');
    assert.strictEqual(colorOnLine('        public static Accent Primary => Accent.Primary;', '', false, library), undefined);
    const css = ':root {\n  --ib-color-promo: x;\n  --ib-color-on-promo: y;\n  --ib-color-primary: z;\n}';
    assert.strictEqual(colorOnLine('  --ib-color-on-promo: y;', css, true, library), 'promo');
    assert.strictEqual(colorOnLine('  --ib-color-primary: z;', css, true, library), undefined);
    assert.strictEqual(colorOnLine('  color: var(--ib-color-promo);', css, true, library), undefined);
    const use = { path: 'Components/Pages/A.razor', line: 2, column: 17, text: 'Accent.Promo' };
    assert.deepStrictEqual(refusalUses(new CliError(7, 'The app still uses promo, so nothing was removed: …', '', JSON.stringify({ removed: false, reason: 'in-use', uses: [use] }))), [use]);
    assert.strictEqual(refusalUses(new CliError(1, 'wwwroot/theme.css has no --ib-color-nope.', '')), undefined);

    withPromo();
    const titles = async (rel: string, line: number) => {
      const doc = await vscode.workspace.openTextDocument(file(rel));
      const end = Date.now() + 20_000;
      for (;;) {
        const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, new vscode.Range(line, 10, line, 10), vscode.CodeActionKind.Refactor.value);
        const mine = (actions ?? []).map((a) => a.title).filter((t) => /Color promo/.test(t));
        if (mine.length || Date.now() > end) { return mine; }
        await wait(300);
      }
    };
    assert.deepStrictEqual(await titles('Theme/AppTokens.cs', 8), ['Rename Color promo…', 'Remove Color promo']);
    assert.deepStrictEqual(await titles('wwwroot/theme.css', 2), ['Rename Color promo…', 'Remove Color promo']);
  });

  test('izzy renames the color and its uses, and won’t remove it while the app uses it', async function () {
    withPromo();
    const before = snapshot();

    // Remove while a page uses it: izzy refuses, nothing is written, and the message names the page.
    answer();
    await vscode.commands.executeCommand('izzy.removeColor', { name: 'promo', uri: vscode.Uri.file(file(PAGE)) });
    const refused = await shownMessage(/still uses promo/);
    assert.match(refused.message, /PromoTest\.razor, line 2/);
    assert.deepStrictEqual(refused.buttons, ['Open It', 'Rename…']);
    assert.deepStrictEqual(snapshot(), before);

    // Rename: the variables, the members and the page, reviewed and applied with --expect, then undone.
    let after: Record<string, string | undefined> = {};
    answer([/: .*\. Apply\?$/, 'Apply'], [/^(Created|Changed) /, () => { after = snapshot(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.renameColor', { name: 'promo', to: 'sale', uri: vscode.Uri.file(file(PAGE)) });
    await shownMessage(/^Undid /);
    assert.ok(izzyRuns.some((a) => a.join(' ').startsWith('color rename promo sale') && a.includes('--expect')), JSON.stringify(izzyRuns));
    assert.match(after['wwwroot/theme.css'] ?? '', /--ib-color-sale:.*\n.*--ib-color-on-sale:/, shownText());
    assert.match(after['Theme/AppTokens.cs'] ?? '', /Accent Sale => Accent\.Token\("sale"\)/);
    assert.match(after[PAGE] ?? '', /Accent="Accent\.Sale"/);
    assert.deepStrictEqual(snapshot(), before, 'Undo should put the color back.');

    // Remove once nothing uses it.
    fs.rmSync(file(PAGE));
    answer([/: .*\. Apply\?$/, 'Apply'], [/^(Created|Changed) /, () => { after = snapshot(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.removeColor', { name: 'promo', uri: vscode.Uri.file(file('Theme/AppTokens.cs')) });
    await shownMessage(/^Undid /);
    assert.ok(!/promo/i.test(after['Theme/AppTokens.cs'] ?? '') && !/promo/.test(after['wwwroot/theme.css'] ?? ''), `${JSON.stringify(after)}\n${shownText()}`);
  });
  test('the Colors tab reads the app’s colors, and adds, changes and renames them at once with Undo', async function () {
    const { izzy } = await extension();
    withPromo();
    const project = await pickProject({ requireIzzy: true, uri: vscode.Uri.file(file(PAGE)), quiet: true });
    assert.ok(project);
    const colors = () => readAppColors(izzy, project.csproj.fsPath, project.root.fsPath);
    const own = await colors();
    assert.deepStrictEqual(own.map((c) => [c.name, c.light, c.dark, c.members.map((m) => `${m.write} ${m.path}:${m.line}`)]),
      [['promo', '#c2410c', '#fb923c', ['Accent.Promo Theme/AppTokens.cs:9', 'Color.Promo Theme/AppTokens.cs:17']]]);
    assert.strictEqual(own[0].uses, 1, 'the page uses it once');

    // Which darks are izzy's own: unknown until asked, then Auto for one made without --dark (lifted to show in dark mode).
    assert.strictEqual(darkIn('  --ib-color-a: light-dark(#7a1a1a, #A84640);\n', 'a'), '#a84640');
    await izzy.json(['color', 'add', 'brick', '--light', '#7a1a1a', '--project', project.csproj.fsPath], { cwd: project.root.fsPath });
    const autos = new AutoDarks(), all = await colors(), before = snapshot();
    assert.ok(autos.mark(all).every((c) => c.auto === undefined));
    assert.strictEqual(await autos.learn(izzy, all, project.csproj.fsPath, project.root.fsPath), true);
    const brick = autos.mark(all).find((c) => c.name === 'brick')!;
    assert.ok(brick.auto && brick.dark !== brick.light, `izzy made brick's dark color, and lifted it: ${JSON.stringify(brick)}`);
    assert.strictEqual(autos.mark([{ ...brick, dark: '#123456' }])[0].auto, false, 'another dark color is Custom');
    assert.strictEqual(await autos.learn(izzy, all, project.csproj.fsPath, project.root.fsPath), false, 'asked once');
    assert.deepStrictEqual(snapshot(), before, 'asking writes nothing');
    await izzy.json(['color', 'remove', 'brick', '--project', project.csproj.fsPath], { cwd: project.root.fsPath });

    // The Colors tab writes at once (direct): no diffs and no prompts, and Undo Last Change takes each back.
    type Outcome = { result?: string; warnings?: string[]; error?: string };
    answer();
    const changed = await vscode.commands.executeCommand<Outcome>('izzy.newColor', { color: { name: 'promo', light: '#1d4ed8', dark: '#93c5fd' }, project, direct: true });
    assert.strictEqual(changed?.result, 'applied', shownText());
    assert.deepStrictEqual(changed?.warnings, [], 'izzy’s "already has" warning is what was asked for, so it isn’t passed on.');
    assert.match(read('wwwroot/theme.css') ?? '', /--ib-color-promo:\s*light-dark\(#1d4ed8, #93c5fd\)/);
    assert.ok(izzyRuns.some((x) => x.join(' ').startsWith('color add promo --light #1d4ed8 --dark #93c5fd') && x.includes('--expect')), JSON.stringify(izzyRuns));
    // Two new colors in a row, then a rename: each written as it's made.
    for (const [name, light] of [['sale', '#15803d'], ['plan-gold', '#a16207']]) {
      const out: Outcome | undefined = await vscode.commands.executeCommand<Outcome>('izzy.newColor', { color: { name, light }, project, direct: true });
      assert.strictEqual(out?.result, 'applied', `${name}: ${JSON.stringify(out)} ${shownText()}`);
    }
    const renamed = await vscode.commands.executeCommand<Outcome>('izzy.renameColor', { name: 'sale', to: 'sale-green', project, direct: true });
    assert.strictEqual(renamed?.result, 'applied', JSON.stringify(renamed));
    assert.deepStrictEqual((await colors()).map((c) => c.name).sort(), ['plan-gold', 'promo', 'sale-green']);
    // A name izzy refuses comes back to the tab, not as a popup.
    const refused = await vscode.commands.executeCommand<Outcome>('izzy.renameColor', { name: 'promo', to: 'plan-gold', project, direct: true });
    assert.match(refused?.error ?? '', /already has/, JSON.stringify(refused));
    assert.ok(!shown.some((m) => m.kind === 'error'), shownText());
    assert.ok(!shown.some((m) => /Apply\?$|^Before you review/.test(m.message)), `Nothing asked to review: ${shownText()}`);
    assert.strictEqual(lastChangeLabel(), 'the rename of sale to sale-green');
    await undoLastChange(false);
    assert.deepStrictEqual((await colors()).map((c) => c.name).sort(), ['plan-gold', 'promo', 'sale']);
  });
});
