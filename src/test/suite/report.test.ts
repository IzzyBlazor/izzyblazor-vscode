// Report a Bug: the extension repository's bug form, filled in by its field ids.
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import { reportBugUrl } from '../../sidebar';

suite('Report a Bug', () => {
  test('opens the extension’s form with the versions and the setup check', () => {
    const url = new URL(reportBugUrl('0.1.0-alpha.69', '[ok]   .NET: 9.0.100\n[FAIL] izzy: not found'));
    assert.strictEqual(url.origin + url.pathname, 'https://github.com/IzzyBlazor/izzyblazor-vscode/issues/new');
    const q = url.searchParams;
    assert.strictEqual(q.get('template'), '1-extension.yml');
    assert.strictEqual(q.get('extension'), '0.1.0-alpha.69');
    assert.strictEqual(q.get('vscode'), vscode.version);
    assert.match(q.get('os') ?? '', /^(Windows|macOS|Linux) \S+ \w+$/);
    assert.match(q.get('setup') ?? '', /^\[ok\] {3}\.NET: 9\.0\.100\n\[FAIL\] izzy: not found\n\(/);
    assert.ok(!q.has('body') && !q.has('labels'), 'A form takes fields by id; it sets its own labels.');
  });

  test('a long setup check is cut by whole lines to keep the address short enough', () => {
    const setup = Array.from({ length: 400 }, (_, i) => `[info] Check ${i}: ${'x'.repeat(40)}`).join('\n');
    const url = reportBugUrl('0.1.0-alpha.69', setup);
    assert.ok(url.length <= 7500, `${url.length}`);
    const text = new URL(url).searchParams.get('setup') ?? '';
    assert.match(text, /^\[info\] Check 0: /);
    assert.match(text, /\n…$/);
  });
});
