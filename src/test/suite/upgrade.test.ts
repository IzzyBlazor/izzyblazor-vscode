// Update IzzyBlazor (hand-off item 15), against the real izzy on a copy of SuperCRM moved back to IzzyBlazor
// 0.1.0-alpha.1, with a stylesheet that uses a renamed CSS variable and a removed one. The app's own izzy
// stays as it is, so the extension's izzy still runs. izzy moves the versions and renames in one change (contract 4).
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { isOlder } from '../../cli';
import { answer, CSPROJ, extension, file, izzyRuns, read, reset, shownMessage, shownText, wait } from './helpers';

const CSS = 'wwwroot/upgrade-test.css';
const OLD = '0.1.0-alpha.1';

const ran = (...words: string[]) => izzyRuns.find((a) => words.every((w, i) => a[i] === w));

suite('Update IzzyBlazor', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
  teardown(() => reset());

  test('the plan, then the update and izzy’s renames, reviewed as one', async function () {
    const csproj = read('SuperCRM.csproj')!;
    const to = /Include="IzzyBlazor" Version="([^"]+)"/.exec(csproj)![1];
    fs.writeFileSync(CSPROJ, csproj.replace(`Include="IzzyBlazor" Version="${to}"`, `Include="IzzyBlazor" Version="${OLD}"`));
    fs.writeFileSync(file(CSS), '.x {\r\n  font-family: var(--ib-font-sans);\r\n  font: var(--ib-font-serif);\r\n}\r\n');

    answer([/^IzzyBlazor \d.*Apply\?$/, 'Apply']);
    await vscode.commands.executeCommand('izzy.upgrade');
    const plan = ran('upgrade', '--plan');
    assert.ok(plan, `izzy upgrade --plan should run. Ran: ${izzyRuns.map((a) => a.join(' ')).join(' | ')}`);
    assert.deepStrictEqual(plan.slice(2).map((a) => a.toLowerCase()), ['--project', CSPROJ.toLowerCase(), '--json']);
    const tabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs);
    for (let i = 0; i < 30 && !tabs().some((t) => t.label === 'Update IzzyBlazor'); i++) { await wait(100); }
    assert.ok(tabs().some((t) => t.label === 'Update IzzyBlazor'), `The Update IzzyBlazor page should open. Tabs: ${tabs().map((t) => t.label).join(', ')}`);

    await vscode.commands.executeCommand('izzy.upgrade.update');
    // The versions and the renames in one change, without a build, written by izzy with --expect.
    const writes = izzyRuns.filter((a) => a[0] === 'upgrade' && a[1] === '--apply' && a.includes('--expect'));
    assert.strictEqual(writes.length, 1, `One write. Ran: ${izzyRuns.map((a) => a.join(' ')).join(' | ')}`);
    const update = writes[0];
    assert.ok(update, `izzy upgrade --apply should write the versions and renames. Ran: ${izzyRuns.map((a) => a.join(' ')).join(' | ')}\n${shownText()}`);
    assert.ok(update.includes('--no-build') && !update.includes('--dry-run'), update.join(' '));

    // izzy plans the newest IzzyBlazor it finds, which can be newer than the app's own (alpha.32 after alpha.31).
    const target = update[update.indexOf('--to') + 1];
    assert.ok(target && target !== OLD && !isOlder(target, to), `update --to ${target}`);
    assert.match(read('SuperCRM.csproj')!, new RegExp(`Include="IzzyBlazor" Version="${target.replace(/\./g, '\\.')}"`));
    const css = read(CSS)!;
    assert.match(css, /var\(--ib-font-body\)/);
    assert.match(css, /var\(--ib-font-serif\)/, 'A removed name is left for the person.');
    const left = await shownMessage(/needs a change by you/);
    assert.match(left.message, new RegExp(`on IzzyBlazor ${target.replace(/\./g, '\\.')}\\. 1 use needs a change by you`));
  });

  test('Discard on the update writes nothing', async function () {
    const csproj = read('SuperCRM.csproj')!;
    const old = csproj.replace(/Include="IzzyBlazor" Version="[^"]+"/, `Include="IzzyBlazor" Version="${OLD}"`);
    fs.writeFileSync(CSPROJ, old);
    answer([/^IzzyBlazor \d.*Apply\?$/, 'Discard']);
    await vscode.commands.executeCommand('izzy.upgrade');
    await vscode.commands.executeCommand('izzy.upgrade.update');
    assert.strictEqual(read('SuperCRM.csproj'), old);
    assert.ok(!izzyRuns.some((a) => a[0] === 'upgrade' && a[1] === '--apply' && a.includes('--expect')), 'Nothing written after Discard.');
  });
});
