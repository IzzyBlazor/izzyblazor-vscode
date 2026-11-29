// The accessibility audit of a page behind sign-in (hand-off item 1), against the real izzy on a copy of SuperCRM:
// the CRM sends signed-out visitors to its sign-in page, and its kit has a sample user izzy can sign in as.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { F, has } from '../../capabilities';
import { answer, extension, file, izzyRuns, reset, shownMessage, shownText } from './helpers';

const HOME = 'Components/Pages/Home.razor';
const NEEDS_SIGN_IN = /^\/ needs sign-in, so nothing was checked\.$/;
const CHECKED = /(problems? found|Found \d+ problems?) on \/\..*Signed in as /;

suite('Accessibility audit and sign-in', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('a page behind sign-in says so, and is checked as the sample user', async function () {
    this.timeout(600_000);
    if (!has(F.signIn)) { this.skip(); }
    answer([NEEDS_SIGN_IN, 'Sign In as the Sample User']);
    await vscode.commands.executeCommand('izzy.auditPage', vscode.Uri.file(file(HOME)));

    const blocked = await shownMessage(NEEDS_SIGN_IN, 240_000);
    assert.deepStrictEqual(blocked.buttons, ['Sign In as the Sample User', 'Sign In…'], 'The CRM has a sample user, so both ways to sign in should be offered.');

    await shownMessage(CHECKED, 300_000);
    const runs = izzyRuns.filter((a) => a[0] === 'audit');
    assert.ok(runs.length >= 2 && !runs[0].includes('--sign-in'), `The first audit should be signed out: ${JSON.stringify(runs[0])}`);
    assert.ok(runs[1].join(' ').includes('--sign-in sample'), `The second should sign in as the sample user: ${JSON.stringify(runs[1])}\nShown:\n${shownText()}`);
    assert.ok(fs.existsSync(file('.izzy/sign-in.json')), 'izzy should keep the sign-in for later audits.');

    await vscode.commands.executeCommand('izzy.audit.signOut');
    await shownMessage(/^Signed out\./, 60_000);
    assert.ok(!fs.existsSync(file('.izzy/sign-in.json')), 'Sign Out should delete the kept sign-in.');
  });
});
