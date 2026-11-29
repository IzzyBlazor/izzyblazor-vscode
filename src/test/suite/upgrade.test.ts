// Update IzzyBlazor (hand-off item 15), against the real izzy on a copy of SuperCRM moved back to IzzyBlazor
// 0.1.0-alpha.1, with a stylesheet that uses a renamed CSS variable and a removed one. The app keeps its own
// izzy (alpha.31), so the extension's izzy still runs.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { F, has } from '../../capabilities';
import { answer, CSPROJ, extension, file, izzyRuns, read, reset, shownMessage, shownText, wait } from './helpers';

const CSS = 'wwwroot/upgrade-test.css';
const OLD = '0.1.0-alpha.1';

const ran = (...words: string[]) => izzyRuns.find((a) => words.every((w, i) => a[i] === w));

suite('Update IzzyBlazor', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('the plan, then the update and izzy’s renames, each reviewed', async function () {
    if (!has(F.upgradePlan)) { this.skip(); }
    const csproj = read('SuperCRM.csproj')!;
    const to = /Include="IzzyBlazor" Version="([^"]+)"/.exec(csproj)![1];
    fs.writeFileSync(CSPROJ, csproj.replace(`Include="IzzyBlazor" Version="${to}"`, `Include="IzzyBlazor" Version="${OLD}"`));
    fs.writeFileSync(file(CSS), '.x {\r\n  font-family: var(--ib-font-sans);\r\n  font: var(--ib-font-serif);\r\n}\r\n');

    answer([/^IzzyBlazor \d.*Apply\?$/, 'Apply'], [/^IzzyBlazor’s renames: .*Apply\?$/, 'Apply']);
    await vscode.commands.executeCommand('izzy.upgrade');
    const plan = ran('upgrade', '--plan');
    assert.ok(plan, `izzy upgrade --plan should run. Ran: ${izzyRuns.map((a) => a.join(' ')).join(' | ')}`);
    assert.deepStrictEqual(plan.slice(2).map((a) => a.toLowerCase()), ['--project', CSPROJ.toLowerCase(), '--json']);
    const tabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs);
    for (let i = 0; i < 30 && !tabs().some((t) => t.label === 'Update IzzyBlazor'); i++) { await wait(100); }
    assert.ok(tabs().some((t) => t.label === 'Update IzzyBlazor'), `The Update IzzyBlazor page should open. Tabs: ${tabs().map((t) => t.label).join(', ')}`);

    await vscode.commands.executeCommand('izzy.upgrade.update');
    // The versions first, without a build, then the renames, each written by izzy with --expect.
    const update = izzyRuns.find((a) => a[0] === 'update' && a.includes('--expect'));
    assert.ok(update, `izzy update should write the versions. Ran: ${izzyRuns.map((a) => a.join(' ')).join(' | ')}\n${shownText()}`);
    assert.ok(update.includes('--no-build') && !update.includes('--dry-run'), update.join(' '));
    const upgrade = izzyRuns.find((a) => a[0] === 'upgrade' && a[1] === '--apply' && a.includes('--expect'));
    assert.ok(upgrade, `izzy upgrade --apply should write the renames. Ran: ${izzyRuns.map((a) => a.join(' ')).join(' | ')}`);
    assert.ok(izzyRuns.indexOf(update) < izzyRuns.indexOf(upgrade));

    assert.match(read('SuperCRM.csproj')!, new RegExp(`Include="IzzyBlazor" Version="${to.replace(/\./g, '\\.')}"`));
    const css = read(CSS)!;
    assert.match(css, /var\(--ib-font-body\)/);
    assert.match(css, /var\(--ib-font-serif\)/, 'A removed name is left for the person.');
    const left = await shownMessage(/needs a change by you/);
    assert.match(left.message, new RegExp(`on IzzyBlazor ${to.replace(/\./g, '\\.')}\\. 1 use needs a change by you`));
  });

  test('Discard on the update writes nothing', async function () {
    if (!has(F.upgradePlan)) { this.skip(); }
    const csproj = read('SuperCRM.csproj')!;
    const old = csproj.replace(/Include="IzzyBlazor" Version="[^"]+"/, `Include="IzzyBlazor" Version="${OLD}"`);
    fs.writeFileSync(CSPROJ, old);
    answer([/^IzzyBlazor \d.*Apply\?$/, 'Discard']);
    await vscode.commands.executeCommand('izzy.upgrade');
    await vscode.commands.executeCommand('izzy.upgrade.update');
    assert.strictEqual(read('SuperCRM.csproj'), old);
    assert.ok(!izzyRuns.some((a) => a[0] === 'upgrade' && a[1] === '--apply'), 'No renames after a discarded update.');
  });
});
