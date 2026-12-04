// The Theme page's sample, as far as the tests can reach it: izzy's sample and the theme's <head> from the
// tag's values, through the extension's own izzy runner. The page itself (frames, contrast) stays with Israel.
import * as assert from 'node:assert';
import type { SettingSchema } from '../../cli';
import { themeVarsArgs } from '../../theme';
import { findThemeTag, resetAllEdit } from '../../themeTag';
import { APP, CSPROJ, extension } from './helpers';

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

  test('Reset All takes every setting off the tag, and leaves the ones set in code', () => {
    const after = (t: string) => { const tag = findThemeTag(t)!; const r = resetAllEdit(t, tag); return r && { text: t.slice(0, r.edit.start) + r.edit.text + t.slice(r.edit.end), kept: r.kept }; };
    const one = ['<head>', '  <IzzyTheme Brand="violet" Radius="ThemeRadius.Lg" />', '</head>'].join('\n');
    assert.deepStrictEqual(after(one), { text: ['<head>', '  <IzzyTheme />', '</head>'].join('\n'), kept: [] });
    const lines = ['<head>', '  <IzzyTheme', '    Brand="violet"', '    Gray="@gray"', '    Radius="ThemeRadius.Lg" />', '</head>'].join('\n');
    assert.deepStrictEqual(after(lines), { text: ['<head>', '  <IzzyTheme', '    Gray="@gray" />', '</head>'].join('\n'), kept: ['Gray'] });
    assert.strictEqual(after('<head><IzzyTheme Gray="@gray" /></head>'), undefined);
  });
});
