// The accessibility audit of a page behind sign-in (hand-off item 1), against the real izzy on a copy of SuperCRM:
// the CRM sends signed-out visitors to its sign-in page, and its kit has a sample user izzy can sign in as.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { answer, extension, file, izzyRuns, reset, shownMessage, shownText } from './helpers';
import type { PreviewInfo } from '../../cli';

const HOME = 'Components/Pages/Home.razor';
const NEEDS_SIGN_IN = /^\/ needs sign-in, so nothing was checked\.$/;
const CHECKED = /The audit found (no|\d+) problems? on \/, signed in as /;

suite('Accessibility audit and sign-in', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('a page behind sign-in says so, and is checked as the sample user', async function () {
    this.timeout(600_000);
    answer([NEEDS_SIGN_IN, 'Sign In as the Sample User']);
    await vscode.commands.executeCommand('izzy.auditPage', vscode.Uri.file(file(HOME)));

    const blocked = await shownMessage(NEEDS_SIGN_IN, 240_000);
    assert.deepStrictEqual(blocked.buttons, ['Sign In as the Sample User', 'Sign In…'], 'The CRM has a sample user, so both ways to sign in should be offered.');

    await shownMessage(CHECKED, 300_000);
    const runs = izzyRuns.filter((a) => a[0] === 'audit');
    assert.ok(runs.length >= 2 && !runs[0].includes('--login'), `The first audit should be signed out: ${JSON.stringify(runs[0])}`);
    assert.ok(runs[1].join(' ').includes('--login sample'), `The second should sign in as the sample user: ${JSON.stringify(runs[1])}\nShown:\n${shownText()}`);
    assert.ok(fs.existsSync(file('.izzy/login.json')), 'izzy should keep the sign-in for later audits.');

    await vscode.commands.executeCommand('izzy.audit.signOut');
    await shownMessage(/^izzy no longer signs in to /, 60_000);
    assert.ok(!fs.existsSync(file('.izzy/login.json')), 'Sign Out should delete the kept sign-in.');
  });

  test('Check as: a page checked as a role through izzy’s preview, its row saying who', async function () {
    this.timeout(600_000);
    const { izzy, audit } = await extension();
    const csproj = fs.readdirSync(file('.')).find((f) => f.endsWith('.csproj'))!;
    const info = await izzy.json<PreviewInfo>(['preview', '--project', file(csproj)], { cwd: file('.') });
    const viewer = info.personas.find((p) => p.as === 'role:Viewer');
    if (!info.installed || !viewer) { this.skip(); return; } // the app needs izzy's preview piece and a Viewer role

    await vscode.commands.executeCommand('izzy.audit.checkPageAs', '/', 'role:Viewer', 'Viewer');
    await shownMessage(/^The audit found (no|\d+) problems? on \/ as Viewer\./, 300_000);
    const run = izzyRuns.filter((a) => a[0] === 'audit').pop()!;
    assert.ok(run.join(' ').includes('--as role:Viewer') && !run.includes('--login'), `izzy should check the page as Viewer: ${JSON.stringify(run)}\nShown:\n${shownText()}`);

    const rows = await Promise.all(((await audit.getChildren()) ?? []).map((n) => audit.getTreeItem(n)));
    const labels = rows.map((r) => typeof r.label === 'string' ? r.label : r.label?.label ?? '');
    assert.ok(labels.includes('Check as Me'), `The view should say who the next check is as: ${labels.join(', ')}`);
    assert.ok(labels.includes('/ as Viewer'), `The page’s row should say who it was checked as: ${labels.join(', ')}`);
    // Its row opens the report that run wrote (signed in, izzy writes report.html).
    const row = rows[labels.indexOf('/ as Viewer')];
    assert.match(String(row.contextValue), /:report$/, 'The page’s row should offer its report.');
    const reports = fs.readdirSync(file('.izzy/audit')).map((d) => file(`.izzy/audit/${d}/report.html`)).filter((f) => fs.existsSync(f));
    assert.ok(reports.length, 'The run should have written report.html.');

    // Check As › An Account…: the page checked again as the account picked.
    if (!info.accounts) { return; }
    answer([/^Check Accessibility As$/, '$(account) An Account…'], [/^Check Accessibility As an Account$/, '$(blank) taylor@example.com']);
    await vscode.commands.executeCommand('izzy.audit.checkAs');
    await shownMessage(/^The audit found (no|\d+) problems? on \/ as taylor@example\.com\./, 300_000);
    assert.ok(izzyRuns.filter((a) => a[0] === 'audit').pop()!.join(' ').includes('--as user:taylor@example.com'), shownText());
  });
});
