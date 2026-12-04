// Project › Configure: the app's email and database from izzy's own state (`izzy email --json`, `database --json`),
// set up and changed through izzy's settings, reviewed and written with --expect. No password is ever sent: copies of
// SuperCRM share its user-secrets id, so a password would land in the person's own user secrets.
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import { tierLabel } from '../../catalog';
import { itemCommand } from '../../cli';
import { policyArgs } from '../../configure';
import { shownPolicies } from '../../policiesPage';
import { status } from '../../sidebar';
import { testHooks } from '../../testHooks';
import * as fs from 'node:fs';
import { answer, differences, extension, file, izzyRuns, reset, shown, shownMessage, wait } from './helpers';

const APPLY = /: .*\. Apply\?$/;
const DONE = /^(Created|Changed) /;
const UNDID = /^Undid /;
const ALONG: [RegExp, string][] = [[/^Before you review/, 'Review Changes']];

interface Row { tree: vscode.TreeItem; node: unknown }
/** The arguments without `--project <path>` (its drive letter's case varies). */
const bare = (args: string[]) => args.filter((a, i) => a !== '--project' && args[i - 1] !== '--project');
const label = (t: vscode.TreeItem) => (typeof t.label === 'string' ? t.label : t.label?.label ?? '');

async function configureRows(): Promise<Row[]> {
  const { appProvider } = await extension();
  const kids = async (node?: unknown) => Promise.all(((await appProvider.getChildren(node as never)) ?? []).map(async (n) => ({ node: n, tree: await appProvider.getTreeItem(n) })));
  const group = (await kids()).find((r) => label(r.tree) === 'Configure');
  assert.ok(group, 'Project should have a Configure group.');
  return kids(group.node);
}

suite('Configure', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => reset());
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

  test('the rows say what the app has: no email, a SQLite database, accounts and four policies', async () => {
    const rows = await configureRows();
    assert.deepStrictEqual(rows.map((r) => [label(r.tree), r.tree.description]), [
      ['Email', 'Not set up'],
      ['Database', 'SQLite · Data/app.db'],
      ['Sign-in', 'Individual accounts'],
      ['Policies', '4 policies'],
    ]);
    // Only one that's set up has a check; sign-in with accounts gives a user roles; policies take another.
    assert.strictEqual(rows[0].tree.contextValue, undefined);
    assert.strictEqual(rows[1].tree.contextValue, 'configCheck');
    assert.strictEqual(rows[2].tree.contextValue, 'signIn');
    assert.strictEqual(rows[3].tree.contextValue, 'policies');
    assert.strictEqual(rows[0].tree.command?.command, 'izzy.configure');
    // Policies is one row, opening the Policies page.
    assert.strictEqual(rows[3].tree.collapsibleState, vscode.TreeItemCollapsibleState.None);
    assert.strictEqual(rows[3].tree.command?.command, 'izzy.policies');
  });

  test('the Policies page: who each lets in, the pages behind it and the parts checked in code', async () => {
    await vscode.commands.executeCommand('izzy.policies');
    const view = shownPolicies();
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
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });

  test('Sign-in: a way izzy would refuse says why; Google’s form says where to register, and is undone', async () => {
    // Entra ID replaces Individual accounts, which SuperCRM has: listed, and picking it says why not.
    answer([/^Sign-in$/, 'Microsoft Entra ID']);
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth' });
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
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth' });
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
    await vscode.commands.executeCommand('izzy.configure', { id: 'email' });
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
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    assert.ok(checked, 'The form should have been shown.');
    assert.deepStrictEqual(differences(), [], 'Closing the form writes nothing.');
  });

  test('Check the Connection on Database: izzy opens it and counts the migrations', async () => {
    const rows = await configureRows();
    answer([/^The database answered/, () => undefined]);
    await vscode.commands.executeCommand('izzy.configureCheck', rows[1].node);
    const m = await shownMessage(/^The database answered/);
    assert.match(m.message, /Every migration is applied\.$/);
  });

  test('a form opens again without waiting for izzy, until the app’s files change', async () => {
    const asked = () => izzyRuns.filter((a) => a[0] === 'database' && a[1] === '--project').length;
    let opened = 0;
    testHooks.form = async () => { opened++; return undefined; };
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    const before = asked();
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    assert.strictEqual(asked(), before, 'The second time, the form should open from what izzy said the first time.');
    // A change in the app (here appsettings.json, as a database set would make) and izzy is asked again.
    fs.appendFileSync(file('appsettings.json'), '\n');
    const until = Date.now() + 10_000;
    for (;;) {
      await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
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
