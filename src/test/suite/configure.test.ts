// Project › Configure: the app's email and database from izzy's own state (`izzy email --json`, `database --json`),
// set up and changed through izzy's settings, reviewed and written with --expect. No password is ever sent: copies of
// SuperCRM share its user-secrets id, so a password would land in the person's own user secrets.
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import { tierLabel } from '../../catalog';
import { itemCommand } from '../../cli';
import { policyArgs } from '../../configure';
import { closeConfigure, ConfigureView, fromPage, posted } from '../../configurePage';
import { status } from '../../sidebar';
import { testHooks } from '../../testHooks';
import * as fs from 'node:fs';
import { answer, differences, extension, file, izzyRuns, reset, shown, shownMessage, shownText, wait } from './helpers';

const APPLY = /: .*\. Apply\?$/;
const DONE = /^(Created|Changed) /;
const UNDID = /^Undid /;
const ALONG: [RegExp, string][] = [[/^Before you review/, 'Review Changes']];

interface Row { tree: vscode.TreeItem; node: unknown }
/** The arguments without `--project <path>` (its drive letter's case varies). */
const bare = (args: string[]) => args.filter((a, i) => a !== '--project' && args[i - 1] !== '--project');
interface PageReviewMsg { files: { path: string; kind: string; added: number; removed: number }[] }
/** The last view posted to the Configure page. */
const lastState = () => [...posted].reverse().find((m) => (m as { type: string }).type === 'state') as { tab?: string; view: ConfigureView } | undefined;
/** Waits until fn gives something. */
async function until<T>(fn: () => T | undefined, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) { return v; } if (Date.now() > end) { throw new Error('Timed out waiting.'); } await wait(100); }
}
const label = (t: vscode.TreeItem) => (typeof t.label === 'string' ? t.label : t.label?.label ?? '');
const byLabel = (rows: Row[], name: string) => rows.find((r) => label(r.tree) === name)!;

async function configureRows(): Promise<Row[]> {
  const { appProvider } = await extension();
  const kids = async (node?: unknown) => Promise.all(((await appProvider.getChildren(node as never)) ?? []).map(async (n) => ({ node: n, tree: await appProvider.getTreeItem(n) })));
  const group = (await kids()).find((r) => label(r.tree) === 'Configure');
  assert.ok(group, 'Project should have a Configure group.');
  return kids(group.node);
}

suite('Configure', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => { posted.length = 0; return reset(); });
  teardown(() => reset());

  test('Configure comes before Add, and CRUD Pages says Pro only without Pro', async () => {
    const { appProvider } = await extension();
    const top = await Promise.all(((await appProvider.getChildren()) ?? []).map(async (n) => ({ node: n, tree: await appProvider.getTreeItem(n) })));
    const groups = top.map((r) => label(r.tree)).filter((l) => ['Configure', 'Add', 'Check', 'Maintain'].includes(l));
    assert.deepStrictEqual(groups, ['Configure', 'Add', 'Check', 'Maintain']);
    const add = top.find((r) => label(r.tree) === 'Add')!;
    const rows = await Promise.all(((await appProvider.getChildren(add.node as never)) ?? []).map((n) => appProvider.getTreeItem(n)));
    // One rule for every label: "Pro" says what you'd need, so it shows only while you don't have it.
    assert.strictEqual(rows.find((t) => label(t) === 'CRUD Pages…')?.description, status.pro ? undefined : 'Pro');
    assert.strictEqual(tierLabel({ tier: 'pro', kind: 'block' }), status.pro ? undefined : 'Pro');
  });

  test('the rows say what the app has, in the order each builds on the one before', async () => {
    const rows = await configureRows();
    assert.deepStrictEqual(rows.map((r) => [label(r.tree), r.tree.description]), [
      ['Database', 'SQLite · Data/app.db'],
      ['Sign-in', 'Individual accounts'],
      ['Policies', '4 policies'],
      ['Email', 'Not set up'],
    ]);
    const [database, signIn, policies, email] = rows.map((r) => r.tree);
    // Only one that's set up has a check; sign-in with accounts gives a user roles; policies take another.
    assert.strictEqual(database.contextValue, 'configCheck');
    assert.strictEqual(signIn.contextValue, 'signIn');
    assert.strictEqual(policies.contextValue, 'policies');
    assert.strictEqual(email.contextValue, undefined);
    assert.strictEqual(email.command?.command, 'izzy.configure');
    // Policies is one row, opening its tab.
    assert.strictEqual(policies.collapsibleState, vscode.TreeItemCollapsibleState.None);
    assert.strictEqual(policies.command?.command, 'izzy.policies');
  });

  test('a row opens the Configure page on its tab, with izzy’s state of all four', async () => {
    const rows = await configureRows();
    posted.length = 0;
    await vscode.commands.executeCommand(byLabel(rows, 'Database').tree.command!.command, ...(byLabel(rows, 'Database').tree.command!.arguments ?? []));
    const state = await until(() => lastState());
    assert.strictEqual(state.tab, 'database');
    assert.strictEqual(state.view.email?.provider ?? null, null, 'SuperCRM has no email.');
    assert.strictEqual(state.view.database?.provider, 'sqlite');
    assert.ok(state.view.auth?.individual, 'Individual accounts.');
    assert.strictEqual(state.view.policies?.policies.length, 4);
    // Opening it again moves the same page to another tab.
    await vscode.commands.executeCommand('izzy.policies');
    assert.ok(posted.some((m) => (m as { type: string; tab?: string }).type === 'tab' && (m as { tab: string }).tab === 'policies'));
    closeConfigure();
  });

  test('Email in the page: review beside it, Apply, Undo; Discard writes nothing', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'email' });
    await until(() => lastState());
    // The command shown as the settings are typed.
    posted.length = 0;
    await fromPage({ type: 'command', tab: 'email', values: { Host: 'smtp.example.com', From: 'noreply@example.com' } });
    const cmd = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.match(cmd?.text ?? '', /izzy email add smtp --host smtp\.example\.com --from noreply@example\.com/);
    assert.ok(!/--project/.test(cmd!.text), 'The shown command leaves out --project.');

    // Discard: izzy previews, the page lists the files, nothing is written.
    const review = async () => {
      posted.length = 0;
      const done = fromPage({ type: 'review', tab: 'email', values: { Host: 'smtp.example.com', From: 'noreply@example.com' } });
      const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
      return { r, done };
    };
    let { r, done } = await review();
    assert.ok(r.files.some((f) => f.path === 'Email/EmailSender.cs' && f.kind === 'new' && f.added > 0), JSON.stringify(r.files));
    assert.ok(r.files.some((f) => f.path === 'Program.cs' && f.kind === 'changed'));
    assert.ok(!shown.some((s) => /Apply\?$|^Before you review/.test(s.message)), `Nothing asked outside the page: ${shownText()}`);
    await fromPage({ type: 'decide', apply: false });
    await done;
    assert.ok(posted.some((m) => (m as { type: string }).type === 'reviewEnd'));
    assert.deepStrictEqual(differences(), [], 'Discard writes nothing.');

    // Apply: izzy writes with --expect; the page says what changed; Undo puts it back.
    ({ r, done } = await review());
    await fromPage({ type: 'decide', apply: true });
    await done;
    const applied = posted.find((m) => (m as { type: string }).type === 'applied') as { what: string } | undefined;
    assert.ok(applied, 'The page should say it was applied.');
    const changed = differences();
    assert.ok(changed.includes('added Email/EmailSender.cs') && changed.includes('changed Program.cs'), changed.join(', '));
    const write = izzyRuns.find((a) => a[0] === 'email' && a[1] === 'add' && a.includes('--expect'));
    assert.ok(write && !write.includes('--password-stdin'), 'Written with --expect, no password.');
    await fromPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
    closeConfigure();
  });

  test('Database in the page: only what changed is sent, reviewed beside it', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    await until(() => lastState());
    // Another kind with its server: the command names only those.
    posted.length = 0;
    await fromPage({ type: 'command', tab: 'database', values: { Provider: 'postgres', Host: 'localhost', Name: 'crm' } });
    const cmd = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.match(cmd?.text ?? '', /izzy database set --provider postgres --host localhost --name crm$/);
    // A connection string is hidden in the shown command.
    posted.length = 0;
    await fromPage({ type: 'command', tab: 'database', values: { ConnectionString: 'Data Source=Data/other.db' } });
    const hidden = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.ok(hidden && !hidden.text.includes('other.db') && /<hidden>/.test(hidden.text), hidden?.text);
    // Another file: izzy's files listed in the page; Discard writes nothing.
    posted.length = 0;
    const done = fromPage({ type: 'review', tab: 'database', values: { File: 'Data/crm.db' } });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.ok(r.files.some((f) => f.path === 'appsettings.json' && f.kind === 'changed'), JSON.stringify(r.files));
    assert.ok(izzyRuns.some((a) => bare(a).join(' ').startsWith('database set --file Data/crm.db') && a.includes('--dry-run')), izzyRuns.map((a) => a.join(' ')).join(' | '));
    await fromPage({ type: 'decide', apply: false });
    await done;
    assert.deepStrictEqual(differences(), [], 'Discard writes nothing.');
    closeConfigure();
  });

  test('Sign-in’s forwarded headers: the fix reviewed in the page, applied, then undone', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth' });
    const st = await until(() => lastState());
    assert.strictEqual((st.view.auth as unknown as { forwardedHeaders?: boolean })?.forwardedHeaders, false, 'SuperCRM has no UseForwardedHeaders.');
    posted.length = 0;
    const done = fromPage({ type: 'fix', id: 'forwardedHeaders' });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.deepStrictEqual(r.files.map((f) => f.path), ['Program.cs'], 'Only Program.cs changes.');
    await fromPage({ type: 'decide', apply: true });
    await done;
    assert.ok(/UseForwardedHeaders\(\)/.test(fs.readFileSync(file('Program.cs'), 'utf8')), 'Program.cs should call UseForwardedHeaders.');
    assert.ok(izzyRuns.some((a) => a[0] === 'auth' && a[1] === 'add' && a[2] === 'individual' && a.includes('--expect')));
    // Read again after the change: izzy no longer warns.
    const after = await until(() => { const s = lastState(); return s && (s.view.auth as unknown as { forwardedHeaders?: boolean })?.forwardedHeaders === true ? s : undefined; });
    assert.ok(!after.view.auth!.warnings.some((w) => /UseForwardedHeaders/.test(w)));
    await fromPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
    closeConfigure();
  });

  test('Sign-in in the page: every way grouped, Google reviewed beside it, roles answered in place', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth' });
    const st = await until(() => lastState());
    const si = st.view.signIn!;
    // Every way listed, by how it fits; the ones izzy would refuse say why.
    assert.deepStrictEqual(si.ways.map((w) => [w.id, w.group, w.has]), [
      ['individual', 'accounts', true], ['google', 'login', false], ['microsoft', 'login', false], ['github', 'login', false], ['entra', 'instead', false], ['oidc', 'instead', false],
    ]);
    assert.match(si.ways.find((w) => w.id === 'entra')!.blocked ?? '', /^Replaces Individual accounts/);
    // Accounts: what was chosen when they were added is shown locked, not changeable.
    const accounts = si.ways[0];
    assert.deepStrictEqual(accounts.locked.map((l) => [l.name, l.why]), [['Registration', 'fixed'], ['Passwords', 'fixed'], ['Passkeys', 'always']]);
    assert.deepStrictEqual(Object.keys(accounts.props), ['ConfirmEmail', 'TwoFactor']);
    const google = si.ways.find((w) => w.id === 'google')!;
    assert.ok(google.registerAt?.url?.startsWith('https://') && /\/signin-google$/.test(google.redirectUris[0]), JSON.stringify(google));
    assert.deepStrictEqual(si.roles, ['Admin', 'Manager', 'Viewer']);

    // Google: the command as typed, then reviewed in the page with no secret; Discard writes nothing.
    posted.length = 0;
    await fromPage({ type: 'command', tab: 'auth', way: 'google', values: { ClientId: 'test-client' } });
    const cmd = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.match(cmd?.text ?? '', /izzy auth add google --client-id test-client$/);
    posted.length = 0;
    const done = fromPage({ type: 'review', tab: 'auth', way: 'google', values: { ClientId: 'test-client' } });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.ok(r.files.some((f) => f.path === 'Program.cs'), JSON.stringify(r.files));
    assert.ok(izzyRuns.some((a) => bare(a).join(' ').startsWith('auth add google --client-id test-client') && a.includes('--dry-run') && !a.includes('--client-secret-stdin')));
    await fromPage({ type: 'decide', apply: false });
    await done;
    assert.deepStrictEqual(differences(), [], 'Discard writes nothing.');

    // Give a User Roles: izzy's refusal comes back to the page, not as a notification.
    posted.length = 0;
    await fromPage({ type: 'giveRoles', email: 'nobody@example.com', roles: ['Viewer'], confirmEmail: false });
    const res = posted.find((m) => (m as { type: string }).type === 'rolesResult') as { error?: string } | undefined;
    assert.match(res?.error ?? '', /^No account has the email nobody@example\.com/);
    assert.ok(!shown.some((s) => /nobody@example\.com/.test(s.message)), `Nothing shown outside the page: ${shownText()}`);
    closeConfigure();
  });

  test('Check the Connection in the page: izzy’s answer is kept with the time', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    await until(() => lastState());
    posted.length = 0;
    await fromPage({ type: 'check', tab: 'database' });
    const st = await until(() => lastState());
    const c = st.view.checks.database;
    assert.ok(c && c.at > 0 && c.check?.ok, JSON.stringify(c));
    closeConfigure();
  });

  test('the Policies tab: who each lets in, the pages behind it and the parts checked in code', async () => {
    await vscode.commands.executeCommand('izzy.policies');
    const view = (await until(() => lastState()?.view.policies ?? undefined))!;
    assert.ok(view, 'The page should have been shown.');
    assert.strictEqual(view.file, 'Security/Policies.cs');
    assert.deepStrictEqual(view.policies.map((p) => [p.name, p.rule]), [
      ['ViewRecords', 'Admin, Manager or Viewer'], ['EditRecords', 'Admin or Manager'], ['ManageUsers', 'Admin'], ['ViewAudit', 'Admin'],
    ]);
    assert.deepStrictEqual(view.roles, ['Admin', 'Manager', 'Viewer']);
    const records = view.policies[0];
    // Pages behind it: by their @attribute [Authorize(Policy = …)], with their address (no route constraints).
    assert.ok(records.pages.some((p) => p.address === '/contacts' && p.path === 'Components/Pages/Contacts/Index.razor'), JSON.stringify(records.pages));
    assert.ok(records.pages.some((p) => p.address === '/contacts/{Id}'));
    assert.ok(!records.pages.some((p) => p.path.startsWith('Components/Layout/')));
    // A part: the layout's AuthorizeView. A name in a comment doesn't count.
    assert.ok(records.parts.some((p) => p.path === 'Components/Layout/MainLayout.razor'));
    const audit = view.policies.find((p) => p.name === 'ViewAudit')!;
    assert.deepStrictEqual(audit.pages.map((p) => p.path), ['Components/Pages/Settings/AuditLog.razor']);
    assert.ok(!audit.parts.some((p) => p.path === 'Components/Pages/Settings/AuditLog.razor'), 'AuditLog names it in a comment too.');
    closeConfigure();
  });

  test('Sign-in: a way izzy would refuse says why; Google’s form says where to register, and is undone', async () => {
    // Entra ID replaces Individual accounts, which SuperCRM has: listed, and picking it says why not.
    answer([/^Sign-in$/, 'Microsoft Entra ID']);
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth', form: true });
    const picker = shown.find((s) => s.kind === 'quickPick' && s.message === 'Sign-in')!;
    assert.deepStrictEqual(picker.buttons, ['Individual accounts', 'Google', 'Microsoft account', 'GitHub', 'Microsoft Entra ID', 'OpenID Connect']);
    await shownMessage(/^Microsoft Entra ID: Replaces Individual accounts/);
    assert.ok(!izzyRuns.some((a) => a[0] === 'auth' && a[1] === 'add'), 'izzy shouldn’t be asked to add it.');

    let args: string[] = [];
    testHooks.form = async ({ desc, panel }) => {
      assert.match(panel!.subtitle ?? '', /redirect URI https:\/\/localhost:\d+\/signin-google/);
      assert.deepStrictEqual(Object.keys(desc.parameters.properties), ['ClientId', 'ClientSecret']);
      const values = { ClientId: 'test-client' };
      args = bare(panel!.args(values));
      // The client secret goes on stdin, through the option izzy names for it.
      const secret = panel!.args({ ...values, ClientSecret: 'not-sent' });
      assert.ok(secret.includes('--client-secret-stdin') && !secret.includes('not-sent'), `The secret should go on stdin: ${secret.join(' ')}`);
      return values;
    };
    let applied: string[] = [];
    answer([/^Sign-in$/, 'Google'], ...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth', form: true });
    assert.deepStrictEqual(args, ['auth', 'add', 'google', '--client-id', 'test-client']);
    await shownMessage(UNDID);
    assert.ok(applied.includes('changed Program.cs') && applied.includes('changed appsettings.json'), `Google should be added. Differences: ${applied.join(', ')}`);
    assert.ok(izzyRuns.some((a) => a[0] === 'auth' && a[1] === 'add' && a.includes('--expect') && !a.includes('--client-secret-stdin')), 'izzy should write it with --expect, no secret.');
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('New Policy: policy add with its roles, written with --expect, then undone', async () => {
    // What the page sends: the roles picked and typed, no empty entries.
    assert.deepStrictEqual(policyArgs({ Name: 'X', Roles: [], Authenticated: true, Claims: ['department=Sales'] }), ['policy', 'add', 'X', '--authenticated', '--claim', 'department=Sales']);
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.addPolicy', { values: { Name: 'ViewBilling', Roles: ['Admin', 'Manager', ''], Authenticated: false, Claims: [] } });
    assert.ok(izzyRuns.some((a) => bare(a).slice(0, 7).join(' ') === 'policy add ViewBilling --role Admin --role Manager'), izzyRuns.map((a) => a.join(' ')).join(' | '));
    await shownMessage(UNDID);
    assert.ok(applied.includes('changed Security/Policies.cs'), `The policy should be added. Differences: ${applied.join(', ')}`);
    assert.ok(izzyRuns.some((a) => a[0] === 'policy' && a[1] === 'add' && a.includes('--expect')));
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('Give a User Roles: izzy checks the account first, and nothing changes until Change', async () => {
    // No such account: izzy's sentence.
    await vscode.commands.executeCommand('izzy.giveRoles', { email: 'nobody@example.com', roles: ['Viewer'] });
    await shownMessage(/^No account has the email nobody@example\.com/);
    // The sample admin: the change is said in a modal, dismissed here.
    await vscode.commands.executeCommand('izzy.giveRoles', { email: 'jamie@northstar.example', roles: ['Viewer'] });
    const m = await shownMessage(/^Give jamie@northstar\.example the role Viewer\?$/);
    assert.ok(m.modal && /Undo can’t take it back/.test(m.detail ?? ''));
    const runs = izzyRuns.filter((a) => a[0] === 'user' && a[1] === 'set');
    assert.ok(runs.length === 2 && runs.every((a) => a.includes('--dry-run')), `Only checks should have run: ${runs.map((a) => a.join(' ')).join(' | ')}`);
  });

  test('Set Up Email: izzy’s settings, email add smtp, written with --expect, then undone', async () => {
    let args: string[] = [];
    testHooks.form = async ({ desc, panel }) => {
      assert.ok(desc.parameters.properties.Host && desc.parameters.properties.Password, 'The form should have izzy’s email settings.');
      const values = { Host: 'smtp.example.com', From: 'noreply@example.com' };
      args = panel!.args(values);
      // A password goes on stdin, never in the command.
      const secret = panel!.args({ ...values, Password: 'not-sent' });
      assert.ok(secret.includes('--password-stdin') && !secret.includes('not-sent'), `The password should go on stdin: ${secret.join(' ')}`);
      assert.strictEqual(panel!.input?.({ ...values, Password: 'not-sent' }), 'not-sent');
      return values;
    };
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.configure', { id: 'email', form: true });
    assert.deepStrictEqual(args.slice(0, 7), ['email', 'add', 'smtp', '--host', 'smtp.example.com', '--from', 'noreply@example.com']);
    await shownMessage(UNDID);
    assert.ok(applied.includes('added Email/EmailSender.cs') && applied.includes('changed Program.cs'), `Email should be set up. Differences: ${applied.join(', ')}`);
    const write = izzyRuns.find((a) => a[0] === 'email' && a[1] === 'add' && a.includes('--expect'));
    assert.ok(write && !write.includes('--password-stdin'), `izzy should write it with --expect, no password. Ran: ${izzyRuns.map((a) => a.join(' ')).join(' | ')}`);
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('the Database form starts at the app’s values and sends only what changes', async () => {
    let checked = false;
    testHooks.form = async ({ desc, panel }) => {
      const p = desc.parameters.properties;
      assert.strictEqual(p.Provider.default, 'sqlite');
      assert.match(String(p.ConnectionString['x-current']), /^Data ?Source=Data\/app\.db/i, 'The connection string field shows the app’s, without a password.');
      assert.deepStrictEqual(p.Host['x-providers'], ['sqlserver', 'postgres'], 'Server fields are for SQL Server and PostgreSQL only.');
      assert.deepStrictEqual(bare(panel!.args({ Provider: 'sqlite', File: 'Data/app.db' })), ['database', 'set'], 'Nothing changed: nothing sent.');
      assert.deepStrictEqual(bare(panel!.args({ Provider: 'sqlserver', Host: 'localhost', Name: 'crm' })),
        ['database', 'set', '--provider', 'sqlserver', '--host', 'localhost', '--name', 'crm']);
      // A connection string stays an option, but the shown command hides it.
      const cs = 'Server=x;Password=hunter2';
      assert.ok(panel!.args({ ConnectionString: cs }).includes(cs));
      assert.deepStrictEqual(panel!.hide?.({ ConnectionString: cs }), [cs]);
      checked = true;
      return undefined; // closed
    };
    await vscode.commands.executeCommand('izzy.configure', { id: 'database', form: true });
    assert.ok(checked, 'The form should have been shown.');
    assert.deepStrictEqual(differences(), [], 'Closing the form writes nothing.');
  });

  test('Check the Connection on Database: izzy opens it and counts the migrations', async () => {
    const rows = await configureRows();
    answer([/^The database answered/, () => undefined]);
    await vscode.commands.executeCommand('izzy.configureCheck', byLabel(rows, 'Database').node);
    const m = await shownMessage(/^The database answered/);
    assert.match(m.message, /Every migration is applied\.$/);
  });

  test('a form opens again without waiting for izzy, until the app’s files change', async () => {
    const asked = () => izzyRuns.filter((a) => a[0] === 'database' && a[1] === '--project').length;
    let opened = 0;
    testHooks.form = async () => { opened++; return undefined; };
    await vscode.commands.executeCommand('izzy.configure', { id: 'database', form: true });
    const before = asked();
    await vscode.commands.executeCommand('izzy.configure', { id: 'database', form: true });
    assert.strictEqual(asked(), before, 'The second time, the form should open from what izzy said the first time.');
    // A change in the app (here appsettings.json, as a database set would make) and izzy is asked again.
    fs.appendFileSync(file('appsettings.json'), '\n');
    const until = Date.now() + 10_000;
    for (;;) {
      await vscode.commands.executeCommand('izzy.configure', { id: 'database', form: true });
      if (asked() > before || Date.now() > until) { break; }
      await wait(300);
    }
    assert.ok(asked() > before, 'After the app changed, izzy should be asked again.');
    assert.ok(opened >= 3);
  });

  test('the catalog’s Email recipe shows izzy’s real command', () => {
    assert.deepStrictEqual(itemCommand({ id: 'email', kind: 'recipe' }), ['email', 'add', 'smtp']);
  });
});
