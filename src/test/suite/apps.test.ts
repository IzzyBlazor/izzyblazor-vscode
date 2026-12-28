// Catalog › Apps (appsPage.ts, media/apps) against the real izzy: the starters and kits, a starter's settings, the
// command and izzy's preview, the folder check, writing an app (its files, with --expect and without izzy's restore)
// and stopping before the restore, and a folder that changed since the preview (exit 6: nothing written).
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { AppsView, appsPosted as posted, closeApps, fromAppsPage } from '../../appsPage';
import { extension, izzyRuns, shownText, wait } from './helpers';

const type = (m: unknown) => (m as { type: string }).type;
const lastOf = <T>(t: string, pred: (m: T) => boolean = () => true) => [...posted].reverse().find((m) => type(m) === t && pred(m as T)) as T | undefined;
async function until<T>(fn: () => T | undefined, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) { return v; } if (Date.now() > end) { throw new Error(`Timed out waiting. Posted: ${posted.map(type).join(', ')}\nShown:\n${shownText()}`); } await wait(100); }
}
interface Detail { id: string; detail?: { settings: Record<string, unknown> }; error?: string }
interface Command { id: string; key: string; text: string; target: string; files: number }
interface Summary { key: string; files?: number; error?: string }
type Values = { id: string; name: string; location: string; settings: Record<string, unknown> };
/** The values as the page would send them, and izzy's preview of them: sent again if the open page's own values
 *  cancelled it. */
async function preview(v: Values): Promise<{ cmd: Command; sum: Summary }> {
  for (let i = 0; i < 20; i++) {
    await fromAppsPage({ type: 'values', ...v, preview: true });
    const cmd = lastOf<Command>('command', (m) => m.text.includes(`-n ${v.name} `))!;
    const end = Date.now() + 3000;
    while (Date.now() < end) { const sum = lastOf<Summary>('summary', (m) => m.key === cmd.key); if (sum) { return { cmd, sum }; } await wait(100); }
  }
  throw new Error(`No preview. Posted: ${posted.map(type).join(', ')}`);
}

suite('Catalog › Apps', () => {
  let where: string;
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => { posted.length = 0; izzyRuns.length = 0; where = fs.mkdtempSync(path.join(os.tmpdir(), 'izzy-apps-')); });
  teardown(() => { closeApps(); fs.rmSync(where, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

  test('a starter’s settings, izzy’s command and preview, the folder check, writing it and stopping before the restore', async () => {
    await vscode.commands.executeCommand('izzy.newApp');
    const view = (await until(() => lastOf<{ view: AppsView }>('state', (m) => m.view.items.length > 0))).view;
    assert.ok(view.items.some((i) => i.id === 'blazor' && i.kind === 'starter'), 'IzzyBlazor App is listed');
    assert.ok(view.items.some((i) => i.kind === 'kit'), 'app kits are listed');
    const blazor = await until(() => lastOf<Detail>('detail', (m) => m.id === 'blazor'));
    assert.ok(blazor.detail?.settings.Interactivity && blazor.detail.settings.Auth, `izzy’s settings: ${blazor.error}`);

    // The command a person would type (izzy restores itself there), and izzy's preview of the files.
    const settings = { Auth: 'Individual', Database: 'Sqlite' };
    const { cmd, sum } = await preview({ id: 'blazor', name: 'TestApp', location: where, settings });
    assert.match(cmd.text, /new starter blazor -n TestApp -o .*TestApp'? --auth Individual --database Sqlite/);
    assert.doesNotMatch(cmd.text, /--no-restore/);
    assert.strictEqual(cmd.files, 0);
    assert.ok(!sum.error && (sum.files ?? 0) > 10, `izzy’s preview: ${sum.error ?? sum.files}`);

    // A folder that has files already: the page says so before izzy runs.
    fs.mkdirSync(path.join(where, 'Taken'));
    fs.writeFileSync(path.join(where, 'Taken', 'notes.txt'), 'mine');
    await fromAppsPage({ type: 'values', id: 'blazor', name: 'Taken', location: where, settings: {}, preview: false });
    assert.strictEqual(lastOf<Command>('command', (m) => m.text.includes('-n Taken '))!.files, 1);

    // Create App, then Cancel at once: the files are written, the restore and build don't run.
    await preview({ id: 'blazor', name: 'TestApp', location: where, settings });
    izzyRuns.length = 0;
    const making = fromAppsPage({ type: 'create', id: 'blazor', name: 'TestApp', location: where, settings });
    await fromAppsPage({ type: 'cancel' });
    await making;
    const cancelled = await until(() => lastOf<{ skipped: string; files: number }>('cancelled'), 120_000);
    assert.strictEqual(cancelled.skipped, 'restore');
    assert.ok(fs.existsSync(path.join(where, 'TestApp', 'TestApp.csproj')), 'izzy wrote the app');
    assert.ok(!fs.existsSync(path.join(where, 'TestApp', 'obj')), 'nothing was restored');
    const write = izzyRuns.find((a) => a[0] === 'new' && !a.includes('--dry-run'));
    assert.ok(write?.includes('--expect') && write.includes('--no-restore'), `izzy wrote what it previewed: ${write?.join(' ')}`);
    assert.ok(lastOf<{ step: string; state: string }>('step', (m) => m.step === 'write')?.state === 'done');

    // The app has a database (its preview has migrations), so Make the database is a step: run on its own here,
    // after the starter's own app.db is taken away, izzy database update makes it with its tables.
    assert.strictEqual(lastOf<{ database: boolean }>('steps')?.database, true, 'Make the database is one of the steps');
    for (const f of fs.readdirSync(path.join(where, 'TestApp', 'Data')).filter((x) => /^app\.db/.test(x))) { fs.rmSync(path.join(where, 'TestApp', 'Data', f)); }
    izzyRuns.length = 0;
    await fromAppsPage({ type: 'databaseAgain' });
    const made = await until(() => lastOf<{ db?: { ok: boolean; database: string; created: boolean; applied: string[] }; dbFailed?: string }>('created'), 120_000);
    assert.ok(made.db?.ok && made.db.created && made.db.applied.length > 0, `izzy made the database: ${JSON.stringify(made)}`);
    assert.strictEqual(made.db.database, 'Data/app.db');
    assert.ok(fs.existsSync(path.join(where, 'TestApp', 'Data', 'app.db')));
    assert.ok(izzyRuns.some((a) => a.join(' ') === 'database update --json'), izzyRuns.map((a) => a.join(' ')).join(' | '));
    assert.strictEqual(lastOf<{ step: string; state: string }>('step', (m) => m.step === 'database')?.state, 'done');
  });

  test('a folder that changed since the preview: izzy writes nothing, and the page says so', async () => {
    await vscode.commands.executeCommand('izzy.newApp', { id: 'blazor', kind: 'starter', name: 'IzzyBlazor App' });
    await until(() => lastOf<Detail>('detail', (m) => m.id === 'blazor' && !!m.detail));
    const { sum } = await preview({ id: 'blazor', name: 'Moved', location: where, settings: {} });
    assert.ok(!sum.error, sum.error);
    // Something appears in the folder after the preview.
    fs.mkdirSync(path.join(where, 'Moved'));
    fs.writeFileSync(path.join(where, 'Moved', 'Program.cs'), '// mine');
    await fromAppsPage({ type: 'create', id: 'blazor', name: 'Moved', location: where, settings: {} });
    const stale = await until(() => lastOf<{ files: number }>('stale') ?? (lastOf('refused') ? { files: -1, refused: lastOf('refused') } : undefined), 60_000);
    assert.strictEqual(stale.files, 1, `exit 6: ${JSON.stringify(stale)}`);
    assert.deepStrictEqual(fs.readdirSync(path.join(where, 'Moved')), ['Program.cs']);
    assert.strictEqual(fs.readFileSync(path.join(where, 'Moved', 'Program.cs'), 'utf8'), '// mine');
  });

  test('a kit whose tables izzy leaves to dotnet ef: Create App adds the migration, and the database has them', async function () {
    this.timeout(240_000);
    await vscode.commands.executeCommand('izzy.newApp', { id: 'helpdesk', kind: 'kit', name: 'Help desk' });
    await until(() => lastOf<Detail>('detail', (m) => m.id === 'helpdesk' && !!m.detail));
    const { sum } = await preview({ id: 'helpdesk', name: 'Desk1', location: where, settings: {} });
    assert.ok(!sum.error, sum.error);
    await fromAppsPage({ type: 'create', id: 'helpdesk', name: 'Desk1', location: where, settings: {} });
    const made = await until(() => lastOf<{ db?: { ok: boolean; applied: string[] }; dbFailed?: string; failed?: string; error?: string; migrate?: string }>('created'), 200_000);
    assert.ok(made.db?.ok, `the database was made: ${JSON.stringify(made)}`);
    assert.strictEqual(made.migrate, undefined, 'nothing is left to run by hand');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(where, 'Desk1', 'Data', 'app.db'), { readOnly: true });
    try { assert.ok(db.prepare("select name from sqlite_master where name = 'DeskSettings'").get(), 'the app’s own tables are there'); } finally { db.close(); }
  });

  test('an app kit: its own settings, sign-in fixed', async () => {
    await vscode.commands.executeCommand('izzy.newApp', { id: 'crm', kind: 'kit', name: 'CRM' });
    const crm = await until(() => lastOf<Detail>('detail', (m) => m.id === 'crm'));
    assert.ok(crm.detail, crm.error);
    assert.ok(!crm.detail.settings.Auth && crm.detail.settings.ConfirmEmail, 'a kit has no sign-in choice, only its options');
    await fromAppsPage({ type: 'values', id: 'crm', name: 'Kit1', location: where, settings: { TwoFactor: false }, preview: false });
    assert.match(lastOf<Command>('command', (m) => m.text.includes('-n Kit1 '))!.text, /new kit crm -n Kit1 .*--two-factor false/);
  });
});
