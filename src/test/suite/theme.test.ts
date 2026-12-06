// The Theme page's sample, as far as the tests can reach it: izzy's sample and the theme's <head> from the
// tag's values, through the extension's own izzy runner. The page itself (frames, contrast) stays with Israel.
import * as assert from 'node:assert';
import type { SettingSchema } from '../../cli';
import { themeVarsArgs } from '../../theme';
import { findThemeTag, resetAllEdit } from '../../themeTag';
import { contrastChecks } from '../../contrast';
import { rowBadges } from '../../sidebar';
import * as vscode from 'vscode';
import { APP, CSPROJ, extension, file, reset, wait } from './helpers';

const ENUM = (t: string) => ({ type: 'string', 'x-kind': 'enum', 'x-type': t }) as SettingSchema;

suite('Theme page against the real izzy', () => {
  test('izzy’s sample comes through whole, with its sections', async function () {
    this.timeout(60_000);
    const { izzy } = await extension();
    const r = await izzy.json<{ html: string; assets: string }>(['theme', 'sample', '--base', 'http://127.0.0.1:1/assets/', '--project', CSPROJ], { cwd: APP });
    const sections = [...r.html.matchAll(/data-izzy-section="(\w+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(sections, ['shell', 'type', 'color', 'actions', 'forms', 'data', 'navigation', 'feedback']);
    // Whole addresses under --base, no <base>: its own links (#) stay on the page, and nothing submits.
    assert.ok(/<link[^>]+href="http:\/\/127\.0\.0\.1:1\/assets\//.test(r.html), 'The sample should load its stylesheets from the address given.');
    assert.ok(!/<base\b/i.test(r.html), 'The sample should have no <base>.');
    const away = [...r.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]).filter((h) => !h.startsWith('#'));
    assert.deepStrictEqual(away, [], 'The sample’s links should stay on the page.');
    assert.ok(!/type="submit"/i.test(r.html), 'The sample should have nothing that submits.');
    assert.ok(!r.html.includes('�'), 'The sample’s text should come through as written (izzy writes UTF-8 here).');
  });

  test('the tag’s values become izzy theme vars options it takes', async function () {
    this.timeout(60_000);
    const { izzy } = await extension();
    const values = {
      Preset: 'ThemePreset.Compact', Brand: '#0f766e', Radius: 'ThemeRadius.Full', ChartPalette: 'ChartPalette.OkabeIto',
      HeadingWeight: 'Semibold', BodyFont: "'Source Sans 3', sans-serif", Gray: '@grayFromCode', Unknown: 'x',
    };
    const schemas = { Preset: ENUM('ThemePreset'), Radius: ENUM('ThemeRadius'), ChartPalette: ENUM('ChartPalette') };
    const args = themeVarsArgs(values, schemas, new Set(['Preset', 'Brand', 'Radius', 'ChartPalette', 'HeadingWeight', 'BodyFont', 'Gray']));
    assert.deepStrictEqual(args, ['--preset', 'compact', '--brand', '#0f766e', '--radius', 'full', '--chart-palette', 'okabe-ito',
      '--heading-weight', '600', '--body-font', "'Source Sans 3', sans-serif"], 'Razor expressions and unknown settings are left out.');
    const r = await izzy.json<{ meta: { name: string; content: string }[]; head: string }>(['theme', 'vars', ...args, '--project', CSPROJ], { cwd: APP });
    const meta = Object.fromEntries(r.meta.map((m) => [m.name, m.content]));
    assert.strictEqual(meta['ib-preset'], 'compact');
    assert.strictEqual(meta['ib-radius'], 'full');
    assert.strictEqual(meta['ib-chart-palette'], 'okabe-ito');
    assert.ok(/<style data-ib-theme-style/.test(r.head), `The head should have the theme's style: ${r.head.slice(0, 200)}`);
  });

  test('a change says what it set under the setting, and its Undo puts the tag back', async function () {
    this.timeout(90_000);
    const { theme } = await extension();
    const doc = await vscode.workspace.openTextDocument(file('Components/App.razor'));
    const tagOf = () => { const t = doc.getText(); const tag = findThemeTag(t); return tag ? t.slice(tag.start, tag.end) : ''; };
    const before = tagOf();
    const value = /Radius="[^"]*Full"/.test(before) ? 'Sm' : 'Full';
    await vscode.commands.executeCommand('izzy.editTheme', { tab: 'theme' });
    // What the page is sent, kept as well as sent.
    const page = theme as unknown as { post(m: unknown): void };
    const post = page.post.bind(page);
    const controls: string[] = [];
    page.post = (m) => { const c = m as { type: string; html?: string }; if (c.type === 'controls' && c.html) { controls.push(c.html); } post(m); };
    try {
      await theme.onMessage({ type: 'set', name: 'Radius', value });
      assert.ok(new RegExp(`Radius="[^"]*${value}"`).test(tagOf()), `The tag should have Radius ${value}: ${tagOf()}`);
      const shown = controls[controls.length - 1] ?? '';
      assert.ok(shown.includes(`Radius set to ${value}.`) && shown.includes('data-msg="undoSaved"'), 'The page should say what was set, with Undo.');
      await theme.onMessage({ type: 'undoSaved' });
      assert.strictEqual(tagOf(), before, 'Undo should put the tag back as it was.');
      assert.ok(!(controls[controls.length - 1] ?? '').includes('undoSaved'), 'After Undo the line goes.');
    } finally {
      page.post = post;
      for (const t of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
        if (t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('izzy.theme')) { await vscode.window.tabGroups.close(t); }
      }
      await wait(500);
      if (doc.isDirty) { await doc.save(); }
      await reset();
    }
  });

  test('a failing contrast check badges Project’s Appearance row and is a row in Accessibility, until the theme changes', async function () {
    this.timeout(120_000);
    const { theme, appProvider, audit } = await extension();
    const csproj = vscode.Uri.file(CSPROJ).fsPath;
    const label = (t: vscode.TreeItem) => (typeof t.label === 'string' ? t.label : t.label?.label ?? '');
    const appearance = async () => {
      for (const n of (await appProvider.getChildren()) ?? []) { const t = await appProvider.getTreeItem(n); if (label(t) === 'Appearance') { return t; } }
      throw new Error('No Appearance row');
    };
    const themeRows = async () => (await Promise.all(((await audit.getChildren()) ?? []).map((n) => audit.getTreeItem(n)))).filter((t) => label(t).startsWith('Theme:'));
    const until = async <T>(fn: () => T | undefined | Promise<T | undefined>, what: string, ms = 45_000) => {
      const end = Date.now() + ms;
      for (;;) { const v = await fn(); if (v) { return v; } if (Date.now() > end) { throw new Error(`Timed out: ${what}`); } await wait(200); }
    };
    const doc = await vscode.workspace.openTextDocument(file('Components/App.razor'));
    const fail = { id: 'onPrimary', label: 'Text on brand buttons', scheme: 'dark' as const, ratio: 3.1, min: 4.5, cause: 'Brand' };
    try {
      await vscode.commands.executeCommand('izzy.editTheme', { tab: 'theme' });
      // The page measures izzy's sample in light and dark and reports it; the host keeps it with the tag.
      const measured = await until(() => contrastChecks.of(csproj), 'the page’s contrast report');
      assert.ok(measured.checks >= 5, `The page should report its checks: ${JSON.stringify(measured)}`);
      // Closed, the page reports nothing more: a failing result stands in for a theme that fails.
      for (const t of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
        if (t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('izzy.theme')) { await vscode.window.tabGroups.close(t); }
      }
      await theme.onMessage({ type: 'contrast', checks: 7, fails: [fail] });
      const row = await until(async () => { const t = await appearance(); return rowBadges.get(t.resourceUri)?.badge === '1' ? t : undefined; }, 'the Appearance badge');
      assert.ok(String(row.tooltip).includes('Text on brand buttons is 3.1:1 in dark; it needs 4.5:1.'), `The tooltip says which: ${String(row.tooltip)}`);
      assert.strictEqual((row.command?.arguments?.[0] as { tab?: string }).tab, 'theme', 'The row opens the Theme tab.');
      const rows = await themeRows();
      assert.deepStrictEqual(rows.map(label), ['Theme: Text on brand buttons has too little contrast']);
      assert.strictEqual(rows[0].command?.command, 'izzy.editTheme');
      // The theme changed by hand: the result no longer holds.
      const tag = findThemeTag(doc.getText())!;
      const edit = new vscode.WorkspaceEdit();
      edit.insert(doc.uri, doc.positionAt(tag.start + '<IzzyTheme'.length), ' Radius="ThemeRadius.Full"');
      await vscode.workspace.applyEdit(edit);
      await until(async () => (!rowBadges.get((await appearance()).resourceUri) ? true : undefined), 'the badge to go', 10_000);
      assert.deepStrictEqual(await themeRows(), [], 'The Accessibility row goes too.');
    } finally {
      if (doc.isDirty) { await vscode.commands.executeCommand('workbench.action.files.revert', doc.uri); }
      await reset();
      // Leave a passing result, so later tests and runs see no badge.
      await wait(500);
      await theme.onMessage({ type: 'contrast', checks: 7, fails: [] });
    }
  });

  test('the Icons tab lists izzy’s icons, and Insert at Cursor puts one in the open page, named', async function () {
    this.timeout(90_000);
    const { theme } = await extension();
    await vscode.commands.executeCommand('izzy.editTheme', { tab: 'icons' });
    const page = theme as unknown as { post(m: unknown): void };
    const post = page.post.bind(page);
    const sent: { type: string; icons?: { write: string; body: string }[]; sets?: { id: string }[]; ok?: boolean; text?: string }[] = [];
    page.post = (m) => { sent.push(m as never); post(m); };
    const doc = await vscode.workspace.openTextDocument(file('Components/Pages/Home.razor'));
    try {
      await theme.onMessage({ type: 'icons.load' });
      const list = sent.find((m) => m.type === 'icons');
      assert.ok(list?.icons?.some((i) => i.write === 'Lucide.Pencil' && i.body.includes('<path')), 'izzy’s icons, with their SVG, should reach the tab.');
      assert.ok(list?.sets?.some((x) => x.id === 'lucide'), 'The sets should come too.');
      // The cursor at the start of the page's first line of markup.
      const editor = await vscode.window.showTextDocument(doc, { preview: false });
      const line = doc.getText().split(String.fromCharCode(10)).findIndex((l) => l.trimStart().startsWith('<'));
      assert.ok(line >= 0, 'Home.razor should have markup.');
      editor.selection = new vscode.Selection(line, 0, line, 0);
      await theme.onMessage({ type: 'icons.insert', value: 'Lucide.Pencil' });
      const done = sent.find((m) => m.type === 'iconDone');
      assert.ok(done?.ok, `The icon should go in: ${done?.text}`);
      assert.ok(doc.getText().includes('<Icon Name="Lucide.Pencil" />'), 'The page should have the icon, named.');
      assert.ok(doc.isDirty, 'The change is in the editor, not saved.');
    } finally {
      page.post = post;
      await vscode.window.showTextDocument(doc);
      await vscode.commands.executeCommand('workbench.action.files.revert');
      for (const t of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
        if (t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('izzy.theme')) { await vscode.window.tabGroups.close(t); }
      }
      await reset();
    }
  });

  test('Reset All takes every setting off the tag, and leaves the ones set in code', () => {
    const after = (t: string) => { const tag = findThemeTag(t)!; const r = resetAllEdit(t, tag); return r && { text: t.slice(0, r.edit.start) + r.edit.text + t.slice(r.edit.end), kept: r.kept }; };
    const one = ['<head>', '  <IzzyTheme Brand="violet" Radius="ThemeRadius.Lg" />', '</head>'].join('\n');
    assert.deepStrictEqual(after(one), { text: ['<head>', '  <IzzyTheme />', '</head>'].join('\n'), kept: [] });
    const lines = ['<head>', '  <IzzyTheme', '    Brand="violet"', '    Gray="@gray"', '    Radius="ThemeRadius.Lg" />', '</head>'].join('\n');
    assert.deepStrictEqual(after(lines), { text: ['<head>', '  <IzzyTheme', '    Gray="@gray" />', '</head>'].join('\n'), kept: ['Gray'] });
    assert.strictEqual(after('<head><IzzyTheme Gray="@gray" /></head>'), undefined);
  });
});
