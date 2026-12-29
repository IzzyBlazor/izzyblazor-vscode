// Project › Configure: the app's email and database from izzy's own state (`izzy email --json`, `database --json`),
// set up and changed through izzy's settings, reviewed and written with --expect. No password is ever sent: copies of
// SuperCRM share its user-secrets id, so a password would land in the person's own user secrets.
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import { hasPro, labelsPro } from '../../account';
import { tierLabel } from '../../catalog';
import { behindText, checkText, DatabaseState, newMigrationsArgs, policyArgs, pullArgs } from '../../configure';
import { pageAccess } from '../../pages';
import { findProjects } from '../../project';
import { iconKind, closeConfigure, ConfigureView, fromPage, posted } from '../../configurePage';
import { CatalogViewProvider, rowBadges, status } from '../../sidebar';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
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
async function until<T>(fn: () => T | undefined | Promise<T | undefined>, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) { return v; } if (Date.now() > end) { throw new Error(`Timed out waiting. Posted: ${posted.map((m) => (m as { type: string }).type).join(', ')}
Shown:
${shownText()}`); } await wait(100); }
}
const label = (t: vscode.TreeItem) => (typeof t.label === 'string' ? t.label : t.label?.label ?? '');

/** Project's Settings row, once izzy's state is in: it's drawn at once and filled in the background. */
async function settingsRow(): Promise<Row> {
  const { appProvider } = await extension();
  return until(async () => {
    const top = await Promise.all(((await appProvider.getChildren()) ?? []).map(async (n) => ({ node: n, tree: await appProvider.getTreeItem(n) })));
    const row = top.find((r) => label(r.tree) === 'Settings');
    return row && rowBadges.get(row.tree.resourceUri) ? row : undefined;
  });
}
/** An app that doesn't read a proxy's forwarded headers, which izzy warns about (a new CRM kit app reads them). */
async function withoutForwardedHeaders() {
  const p = file('Program.cs'), text = fs.readFileSync(p, 'utf8');
  fs.writeFileSync(p, text.replace(/^\s*app\.UseForwardedHeaders\(\);\r?\n/m, ''));
  assert.notStrictEqual(fs.readFileSync(p, 'utf8'), text);
  (await extension()).izzy.forget();
}
/** The editor tabs of a webview kind (izzy.configure: Settings; izzy.theme: Appearance). */
const webviewTabs = (kind = 'configure') => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith(`izzy.${kind}`));
const settingsTabs = () => webviewTabs();

suite('Configure', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => { posted.length = 0; return reset(); });
  teardown(() => reset());

  test('Project is Settings, Appearance, Tools and Add with your own things; the Catalog view has izzy’s; Pro labels unless the plan is Pro', async () => {
    const { appProvider } = await extension();
    const top = await Promise.all(((await appProvider.getChildren()) ?? []).map(async (n) => ({ node: n, tree: await appProvider.getTreeItem(n) })));
    // No Configure, Check or Maintain groups, and no Preview row (it's the title bar's button); Undo comes and goes.
    assert.deepStrictEqual(top.map((r) => label(r.tree)).filter((l) => l !== 'Undo Last Change'),
      ['Settings', 'Appearance', 'Tools', 'Add']);
    assert.strictEqual(top.find((r) => label(r.tree) === 'Appearance')!.tree.command?.command, 'izzy.editTheme', 'Appearance is its own page.');
    const tools = top.find((r) => label(r.tree) === 'Tools')!;
    assert.strictEqual(tools.tree.collapsibleState, vscode.TreeItemCollapsibleState.Collapsed, 'The tooling starts closed.');
    // Names only: state is a badge on the right, the version is in the tooltip.
    assert.ok(top.every((r) => r.tree.description === undefined), 'No descriptions on Project’s rows.');
    assert.match(String(tools.tree.tooltip), /^IzzyBlazor \S+/);
    const tooling = await Promise.all(((await appProvider.getChildren(tools.node as never)) ?? []).map((n) => appProvider.getTreeItem(n)));
    assert.deepStrictEqual(tooling.map(label).filter((l) => !/^Update the App/.test(l)), ['Update IzzyBlazor…', 'Update izzy', 'Check Setup', 'Write Agent Files']);
    const rowsOf = async (name: string) => Promise.all(((await appProvider.getChildren(top.find((r) => label(r.tree) === name)!.node as never)) ?? []).map((n) => appProvider.getTreeItem(n)));
    // Add: each row opens its item's page directly.
    const add = await rowsOf('Add');
    assert.deepStrictEqual(add.map((t) => [label(t), t.command?.command]), [['New Blank Page…', 'izzy.newPage'], ['New Component…', 'izzy.newComponent'], ['CRUD Data Grid…', 'izzy.addCrudGrid'], ['CRUD Pages…', 'izzy.addCrudPages']]);
    assert.strictEqual(add[3].description, status.pro ? undefined : 'PRO');
    // The Catalog view: izzy's designs by kind.
    const catalog = new CatalogViewProvider();
    const cat = catalog.getChildren().map((r) => catalog.getTreeItem(r));
    assert.deepStrictEqual(cat.map((t) => [label(t), t.command?.command, (t.command?.arguments?.[0] as { kind: string }).kind]),
      [['Pages', 'izzy.catalog', 'pages'], ['Blocks', 'izzy.catalog', 'blocks'], ['Components', 'izzy.catalog', 'components'], ['Apps', 'izzy.catalog', 'apps']]);
    // One rule for every label: "Pro" shows unless the plan is Pro. The preview opens Pro features and keeps the labels.
    assert.deepStrictEqual(['free', 'preview', 'pro', 'ci'].map((p) => [hasPro(p as never), labelsPro(p as never)]), [[false, true], [true, true], [true, false], [true, false]]);
    assert.strictEqual(tierLabel({ tier: 'pro', kind: 'block' }), status.pro ? undefined : 'PRO');
  });

  test('the Settings list says what the app has, in the order each builds on the one before', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'app' });
    const state = await until(() => lastState());
    // The app's name, or "No name": SuperCRM's copies may have one.
    const appName = /AppName = "([^"]+)"/.exec(fs.readFileSync(file('Program.cs'), 'utf8'))?.[1] ?? 'No name';
    assert.deepStrictEqual(state.view.areas?.map((a) => [a.label, a.state]), [
      ['App', appName],
      ['Database', 'SQLite · Data/app.db'],
      ['Sign-in', 'Individual accounts'],
      ['Policies', '4 policies'],
      ['Email', state.view.email?.provider ? 'Written to the log' : 'Not set up'],
    ]);
    // The CRM kit sends email, to the log until it has a server, and a new app has nothing to look at.
    const by = (id: string) => state.view.areas!.find((a) => a.id === id)!;
    assert.strictEqual(!!by('email').notSetUp, !state.view.email?.provider);
    assert.ok(!by('database').notSetUp);
    assert.strictEqual(by('auth').warnings, 0);
    // No description is izzy's suggestion, not a warning: only the person can write one.
    assert.deepStrictEqual(state.view.app!.warningsDetail!.map((d) => [d.id, d.level]), [['description-missing', 'suggestion']]);
    assert.strictEqual(by('app').warnings, 0);
    closeConfigure();
  });

  test('the Settings row says what needs a look, and opens the page there', async function () {
    this.timeout(60_000);
    await withoutForwardedHeaders();
    const row = (await settingsRow()).tree;
    const badge = rowBadges.get(row.resourceUri)!;
    assert.match(String(badge.badge), /^(\d|9\+)$/, 'A count of what needs a look.');
    assert.match(String(badge.tooltip), /^(Email not set up( · \d+ warnings?)?|\d+ warnings?)$/);
    assert.ok(badge.color, 'In the warning color.');
    assert.strictEqual((row.iconPath as vscode.ThemeIcon).id, 'settings-gear');
    assert.match((row.tooltip as vscode.MarkdownString).value, /\*\*Sign-in\*\*: Individual accounts( · \d+ warnings?)?/);
    // The first area that needs a look: App when izzy warns about it, else Sign-in.
    posted.length = 0;
    await vscode.commands.executeCommand(row.command!.command, ...(row.command!.arguments ?? []));
    const state = await until(() => lastState());
    const first = state.view.areas!.find((a) => a.warnings || a.notSetUp)!;
    assert.strictEqual(state.tab, first.id);
    closeConfigure();
  });

  test('one editor tab, “Settings · app”, for every area; Appearance its own page', async function () {
    this.timeout(120_000);
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    const state = await until(() => lastState());
    assert.strictEqual(state.tab, 'database');
    assert.strictEqual(state.view.database?.provider, 'sqlite');
    assert.ok(state.view.auth?.individual, 'Individual accounts.');
    assert.strictEqual(state.view.policies?.policies.length, 4);
    assert.ok(!state.view.areas?.some((a) => (a.id as string) === 'appearance'), 'Appearance isn’t a Settings tab.');
    const name = (await findProjects()).find((p) => p.izzyVersion)!.name;
    assert.deepStrictEqual(settingsTabs().map((t) => t.label), [`Settings · ${name}`]);
    // Another area, by its command or a pick in the tabs, moves the same page.
    await vscode.commands.executeCommand('izzy.policies');
    assert.ok(posted.some((m) => (m as { type: string; tab?: string }).type === 'tab' && (m as { tab: string }).tab === 'policies'));
    await fromPage({ type: 'tab', tab: 'email' });
    assert.strictEqual(settingsTabs().length, 1);
    // Appearance: its own editor tab beside Settings', opened again rather than twice.
    await vscode.commands.executeCommand('izzy.editTheme', { tab: 'colors' });
    await until(() => (webviewTabs('theme').length ? true : undefined), 30_000);
    await vscode.commands.executeCommand('izzy.editTheme', { tab: 'theme' });
    assert.deepStrictEqual(webviewTabs('theme').map((t) => t.label), [`Appearance · ${name}`]);
    assert.strictEqual(settingsTabs().length, 1, 'Settings stays open.');
    for (const t of webviewTabs('theme')) { await vscode.window.tabGroups.close(t); }
    closeConfigure();
  });

  test('Email in the page: review beside it, Apply, Undo; Discard writes nothing', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'email' });
    const st = await until(() => lastState());
    // An app with email set up gets `email set` (Israel's SuperCRM has had it since Dec 6); one without, `email add smtp` and izzy's presets.
    const add = !st.view.email!.provider;
    if (add) {
      // izzy's presets reach the page (Start from), each with the settings it fills.
      const presets = (st.view.email!.settings as unknown as { 'x-presets'?: { id: string; values: Record<string, unknown> }[] })['x-presets'] ?? [];
      assert.deepStrictEqual(presets.map((p) => p.id), ['mailpit', 'resend', 'sendgrid', 'other']);
      assert.strictEqual(presets[0].values.Host, 'localhost');
    }
    // The command shown as the settings are typed.
    posted.length = 0;
    await fromPage({ type: 'command', tab: 'email', values: { Host: 'smtp.example.com', From: 'noreply@example.com' } });
    const cmd = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.match(cmd?.text ?? '', add ? /izzy email add smtp --host smtp\.example\.com --from noreply@example\.com/ : /izzy email set --host smtp\.example\.com --from noreply@example\.com/);
    assert.ok(!/--project/.test(cmd!.text), 'The shown command leaves out --project.');
    posted.length = 0;
    await fromPage({ type: 'command', tab: 'email', values: { Host: 'smtp.example.com', From: 'noreply@example.com', Password: 'not-sent' } });
    const pw = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.ok(/--password-stdin/.test(pw?.text ?? '') && !/not-sent/.test(pw!.text), `The password goes on stdin: ${pw?.text}`);

    // Discard: izzy previews, the page lists the files, nothing is written.
    const review = async () => {
      posted.length = 0;
      const done = fromPage({ type: 'review', tab: 'email', values: { Host: 'smtp.example.com', From: 'noreply@example.com' } });
      const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
      return { r, done };
    };
    // An app from alpha.35's CRM kit sends email its own way (Email/Mailer.cs): izzy refuses to add a second sender (hand-off 63),
    // and its sentence shows by the page's bar, with nothing written and nothing shown outside the page.
    if (add && fs.existsSync(file('Email/Mailer.cs'))) {
      posted.length = 0;
      await fromPage({ type: 'review', tab: 'email', values: { Host: 'smtp.example.com', From: 'noreply@example.com' } });
      const no = posted.find((m) => (m as { type: string }).type === 'refused') as { tab: string; message: string } | undefined;
      assert.ok(no?.tab === 'email' && /EmailOptions/.test(no.message), JSON.stringify(posted));
      assert.ok(!shown.some((s) => /EmailOptions/.test(s.message)), `Nothing shown outside the page: ${shownText()}`);
      assert.deepStrictEqual(differences(), [], 'A refused change writes nothing.');
      closeConfigure();
      return;
    }
    let { r, done } = await review();
    if (add) {
      assert.ok(r.files.some((f) => f.path === 'Email/EmailSender.cs' && f.kind === 'new' && f.added > 0), JSON.stringify(r.files));
      assert.ok(r.files.some((f) => f.path === 'Program.cs' && f.kind === 'changed'));
    } else {
      assert.ok(r.files.some((f) => f.path === 'appsettings.json' && f.kind === 'changed'), JSON.stringify(r.files));
    }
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
    assert.ok(add ? changed.includes('added Email/EmailSender.cs') && changed.includes('changed Program.cs') : changed.includes('changed appsettings.json'), changed.join(', '));
    const write = izzyRuns.find((a) => a[0] === 'email' && a[1] === (add ? 'add' : 'set') && a.includes('--expect'));
    assert.ok(write && !write.includes('--password-stdin'), 'Written with --expect, no password.');
    await fromPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
    closeConfigure();
  });

  test('App in the page: what changed is sent, icons as the whole list, reviewed beside it, then undone', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'app' });
    const st = await until(() => lastState());
    const app = st.view.app!;
    assert.deepStrictEqual(app.settings.properties.Icons.default, ['wwwroot/favicon.ico', 'wwwroot/icon.svg', 'wwwroot/apple-touch-icon.png', 'wwwroot/icon-192.png', 'wwwroot/icon-512.png']);
    assert.match(st.view.images?.['wwwroot/icon-192.png'] ?? '', /^data:image\/png;base64,/, 'The icon’s picture goes to the page.');
    // The command for what changed: a boolean as a word, the icons all taken out as an empty --icon.
    const command = async (values: Record<string, unknown>) => {
      posted.length = 0;
      await fromPage({ type: 'command', tab: 'app', values });
      return (posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined)?.text ?? '';
    };
    assert.match(await command({ Name: 'Super CRM', NameInTitle: false }), /^(dotnet )?izzy app set --name ["']Super CRM["'] --name-in-title false$/);
    assert.match(await command({ Icons: [] }), /^(dotnet )?izzy app set --icon (""|'')$/);
    assert.match(await command({ Icons: ['wwwroot/favicon.ico', 'logo.svg'] }), /^(dotnet )?izzy app set --icon wwwroot\/favicon\.ico --icon logo\.svg$/);

    // The header icon, from the picker: izzy's list, and the name izzy takes.
    assert.strictEqual((app.settings.properties.BrandIcon as { 'x-kind'?: string })['x-kind'], 'icon');
    assert.match(await command({ BrandIcon: 'Brands.GitHub' }), /^(dotnet )?izzy app set --brand-icon Brands\.GitHub$/);
    posted.length = 0;
    await fromPage({ type: 'icons' });
    const icons = posted.find((m) => (m as { type: string }).type === 'icons') as { icons: { write: string }[]; used: Record<string, number> } | undefined;
    assert.ok(icons?.icons.some((i) => i.write === 'Lucide.Handshake') && icons.used['Lucide.Handshake'], 'The app’s own header icon is in the list, as used.');

    // Reviewed in the page, written with --expect, undone.
    posted.length = 0;
    const done = fromPage({ type: 'review', tab: 'app', values: { Name: 'Northwind CRM', Description: 'Customers, deals and the team.' } });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.ok(r.files.some((f) => f.path === 'Program.cs' && f.kind === 'changed'), JSON.stringify(r.files));
    await fromPage({ type: 'decide', apply: true });
    await done;
    assert.ok(posted.some((m) => (m as { type: string }).type === 'applied'), 'The page should say it was applied.');
    assert.match(fs.readFileSync(file('Program.cs'), 'utf8'), /AppName = "Northwind CRM"/);
    assert.ok(izzyRuns.some((a) => a[0] === 'app' && a[1] === 'set' && a.includes('--expect')), 'Written with --expect.');
    const after = await until(() => (lastState()?.view.app?.settings.properties.Name.default === 'Northwind CRM' ? lastState() : undefined));
    assert.ok(!after.view.app!.warnings.some((w) => /AppName/.test(w)), 'The name’s warning is gone.');
    await fromPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
    closeConfigure();
  });

  test('App in the page: pictures alone are written on Apply with no review, then undone', async () => {
    posted.length = 0;
    await vscode.commands.executeCommand('izzy.configure', { id: 'app' });
    const st = await until(() => lastState());
    const logo = path.join(os.tmpdir(), 'izzy-test-logo.svg');
    fs.writeFileSync(logo, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16"/></svg>');
    posted.length = 0;
    // izzy takes one SVG, so the page puts it in place of the app's own (their kinds match), and izzy writes over icon.svg.
    assert.deepStrictEqual([await iconKind(vscode.Uri.file(logo)), await iconKind(vscode.Uri.file(file('wwwroot/icon-192.png')))], ['svg', 'png 192x192']);
    const icons = (st.view.app!.settings.properties.Icons.default as unknown as string[]).map((x) => (x.endsWith('.svg') ? logo : x));
    await fromPage({ type: 'image', values: { Icons: icons }, what: 'Added izzy-test-logo.svg' });
    assert.ok(!posted.some((m) => (m as { type: string }).type === 'review'), 'No review for a picture.');
    const d = posted.find((m) => (m as { type: string }).type === 'imageDone') as { what?: string } | undefined;
    assert.strictEqual(d?.what, 'Added izzy-test-logo.svg');
    assert.ok(izzyRuns.some((a) => a[0] === 'app' && a[1] === 'set' && a.includes('--expect')), 'Written with --expect.');
    assert.strictEqual(fs.readFileSync(file('wwwroot/icon.svg'), 'utf8'), fs.readFileSync(logo, 'utf8'), 'izzy copies the picture into wwwroot (as icon.svg).');
    await fromPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
    fs.rmSync(logo, { force: true });
    closeConfigure();
  });

  test('Change Them to AppTitle: izzy’s fix for its page-titles warning, reviewed in the page, then undone', async () => {
    // The app's .razor files on disk (open documents may be stale after reset()).
    const razors = (dir = file('')): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (/^(bin|obj|node_modules|wwwroot)$/.test(e.name) ? [] : razors(path.join(dir, e.name))) : e.name.endsWith('.razor') ? [path.join(dir, e.name)] : []);
    const read = () => new Map(razors().map((f) => [f, fs.readFileSync(f, 'utf8')]));
    // An app already on <AppTitle> (Israel's SuperCRM since Dec 4) gets three pages back on <PageTitle>.
    if (![...read().values()].some((t) => /<PageTitle\b/.test(t))) {
      for (const [f, t] of [...read()].filter(([, t]) => /<AppTitle\b/.test(t)).slice(0, 3)) { fs.writeFileSync(f, t.replace(/<(\/?)AppTitle\b/g, '<$1PageTitle')); }
    }
    const before = read();
    const using = [...before].filter(([, t]) => /<PageTitle\b/.test(t)).map(([f]) => f);
    // izzy asked again now that the pages changed: its warning carries the fix.
    await vscode.commands.executeCommand('izzy.refresh');
    posted.length = 0;
    await vscode.commands.executeCommand('izzy.configure', { id: 'app' });
    const st = await until(() => lastState());
    const detail = st.view.app!.warningsDetail?.find((d) => d.id === 'page-titles');
    assert.deepStrictEqual(detail?.fix?.args, ['app', 'set', '--titles', 'app'], JSON.stringify(st.view.app!.warningsDetail));
    const review = async () => {
      posted.length = 0;
      const done = fromPage({ type: 'fix', tab: 'app', id: 'page-titles' });
      const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined);
      return { r, done };
    };
    const same = (msg: string) => { const now = read(); for (const [f, t] of before) { assert.strictEqual(now.get(f), t, `${msg} (${f})`); } };
    // Every page on <PageTitle>, one line each; Discard writes nothing.
    let { r, done } = await review();
    assert.strictEqual(r.files.length, using.length);
    assert.ok(r.files.every((f) => f.kind === 'changed' && f.added === 1 && f.removed === 1), JSON.stringify(r.files.slice(0, 3)));
    await fromPage({ type: 'decide', apply: false });
    await done;
    same('Discard writes nothing');
    // Apply: only the tag names change, the titles kept; Undo puts every page back.
    ({ r, done } = await review());
    await fromPage({ type: 'decide', apply: true });
    await done;
    assert.ok(posted.some((m) => (m as { type: string }).type === 'applied'));
    const now = read();
    for (const [f, t] of before) { assert.strictEqual(now.get(f), t.replace(/<(\/?)PageTitle\b/g, '<$1AppTitle'), f); }
    assert.ok(izzyRuns.some((a) => bare(a).slice(0, 4).join(' ') === 'app set --titles app' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join(' | '));
    await fromPage({ type: 'undo' });
    same('Undo should leave the pages as they were');
    closeConfigure();
  });

  test('Database in the page: only what changed is sent, reviewed beside it', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    const st = await until(() => lastState());
    // izzy's settings start at the app's values; server fields only for the kinds with a server.
    const p = st.view.database!.settings.properties;
    assert.strictEqual(p.Provider.default, 'sqlite');
    assert.match(String(st.view.database!.connection?.value), /^Data ?Source=Data\/app\.db/i, 'The app’s connection string, without a password.');
    assert.deepStrictEqual(p.Host['x-providers'], ['sqlserver', 'postgres']);
    // Another kind with its server: the command names only those.
    posted.length = 0;
    await fromPage({ type: 'command', tab: 'database', values: { Provider: 'postgres', Host: 'localhost', Name: 'crm' } });
    const cmd = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.match(cmd?.text ?? '', /izzy database set --provider postgres --host localhost --name crm --new-migrations$/, 'the CRM kit has migrations of its own');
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

  test('Another kind of database: the app’s own migrations replaced, listed in the review, and nothing written on Discard', async function () {
    this.timeout(240_000);
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    await until(() => lastState());
    posted.length = 0;
    const done = fromPage({ type: 'review', tab: 'database', values: { Provider: 'postgres', Host: 'localhost', Name: 'crm', User: 'postgres' } });
    // izzy makes the new migration in a copy of the app, which it builds.
    const r = await until(() => posted.find((m) => ['review', 'refused'].includes((m as { type: string }).type)) as PageReviewMsg | undefined, 200_000);
    assert.ok(r.files, `izzy refused: ${JSON.stringify(r)}`);
    assert.ok(r.files.some((f) => /Migrations\/\d+_InitialCreate\.cs$/.test(f.path)), JSON.stringify(r.files));
    assert.ok(r.files.some((f) => (f.kind as string) === 'deleted' && /Migrations\/0+_\w+\.cs$/.test(f.path)), 'the old migrations are listed as deleted');
    assert.ok(JSON.stringify(r).includes('izzy database copy'), 'the review has the command that copies the data');
    await fromPage({ type: 'decide', apply: false });
    await done;
    assert.deepStrictEqual(differences(), [], 'Discard writes nothing.');
    closeConfigure();
  });

  test('izzy is asked to replace migrations only when they’re the app’s own and another kind’s', () => {
    const d = (fromStarter: boolean, ids = ['1_A']) => ({ provider: 'sqlite', migrations: { folder: 'Data/Migrations', ids, provider: 'sqlite', fromStarter } }) as unknown as DatabaseState;
    assert.deepStrictEqual(newMigrationsArgs(d(false), { Provider: 'postgres' }), ['--new-migrations']);
    assert.deepStrictEqual(newMigrationsArgs(d(true), { Provider: 'postgres' }), [], 'izzy replaces the starter’s by itself');
    assert.deepStrictEqual(newMigrationsArgs(d(false, []), { Provider: 'postgres' }), []);
    assert.deepStrictEqual(newMigrationsArgs(d(false), { File: 'Data/other.db' }), []);
    const checked = checkText('database', { ok: true, migrations: { applied: ['1_A'], pending: [], notInApp: [], modelChanges: true, modelChangesNote: 'Add one.' } });
    assert.ok(!checked.ok && checked.text.endsWith('Add one.'), checked.text);
  });

  test('Sign-in’s forwarded headers: the fix reviewed in the page, applied, then undone', async function () {
    this.timeout(120_000);
    await withoutForwardedHeaders();
    const before = fs.readFileSync(file('Program.cs'), 'utf8');
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth' });
    const st = await until(() => lastState());
    assert.strictEqual((st.view.auth as unknown as { forwardedHeaders?: boolean })?.forwardedHeaders, false, 'Program.cs has no UseForwardedHeaders.');
    const detail = st.view.auth!.warningsDetail?.find((d) => d.id === 'forwarded-headers');
    assert.deepStrictEqual(detail?.fix?.args, ['auth', 'set', '--forwarded-headers'], JSON.stringify(st.view.auth!.warningsDetail));
    assert.ok(detail?.docs?.startsWith('https://'), 'izzy gives a docs link.');
    posted.length = 0;
    const done = fromPage({ type: 'fix', tab: 'auth', id: 'forwarded-headers' });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.deepStrictEqual(r.files.map((f) => f.path), ['Program.cs'], 'Only Program.cs changes.');
    await fromPage({ type: 'decide', apply: true });
    await done;
    assert.ok(/UseForwardedHeaders\(\)/.test(fs.readFileSync(file('Program.cs'), 'utf8')), 'Program.cs should call UseForwardedHeaders.');
    assert.ok(izzyRuns.some((a) => bare(a).slice(0, 3).join(' ') === 'auth set --forwarded-headers' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join(' | '));
    // Read again after the change: izzy no longer warns.
    const after = await until(() => { const s = lastState(); return s && (s.view.auth as unknown as { forwardedHeaders?: boolean })?.forwardedHeaders === true ? s : undefined; });
    assert.ok(!after.view.auth!.warnings.some((w) => /UseForwardedHeaders/.test(w)));
    await fromPage({ type: 'undo' });
    assert.strictEqual(fs.readFileSync(file('Program.cs'), 'utf8'), before, 'Undo should leave Program.cs as it was.');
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
    await fromPage({ type: 'command', tab: 'auth', way: 'google', values: { ClientId: 'test-client', ClientSecret: 'not-sent' } });
    const sec = posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined;
    assert.ok(/--client-secret-stdin/.test(sec?.text ?? '') && !/not-sent/.test(sec!.text), `The secret goes on stdin: ${sec?.text}`);
    posted.length = 0;
    const done = fromPage({ type: 'review', tab: 'auth', way: 'google', values: { ClientId: 'test-client' } });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.ok(r.files.some((f) => f.path === 'Program.cs'), JSON.stringify(r.files));
    assert.ok(izzyRuns.some((a) => bare(a).join(' ').startsWith('auth add google --client-id test-client') && a.includes('--dry-run') && !a.includes('--client-secret-stdin')));
    await fromPage({ type: 'decide', apply: false });
    await done;
    assert.deepStrictEqual(differences(), [], 'Discard writes nothing.');

    closeConfigure();
  });

  test('Accounts on the Sign-in tab: izzy’s list, roles given and an email confirmed in place, a person added, refusals in the page', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth' });
    await until(() => lastState()?.view.signIn);
    type Users = { users?: { email: string; confirmed: boolean; roles: string[] }[]; roles?: { name: string }[]; error?: string };
    const read = async () => {
      posted.length = 0;
      await fromPage({ type: 'users' });
      // The last one: the page reads the list again after each change too, and an older answer of its may come first.
      return posted.filter((m) => (m as { type: string }).type === 'users').pop() as Users;
    };
    const u = await read();
    // The sample team (Taylor's email may be confirmed already in Israel's SuperCRM: it was on Dec 6).
    assert.deepStrictEqual(u.users?.map((x) => [x.email, x.roles]), [
      ['alex@example.com', ['Manager']], ['jamie@example.com', ['Admin']], ['taylor@example.com', ['Viewer']],
    ]);
    assert.deepStrictEqual(u.roles?.map((r) => r.name), ['Admin', 'Manager', 'Viewer']);
    type Done = { op: string; result?: { rolesGiven: string[]; rolesRemoved?: string[]; emailConfirmed: boolean; created?: boolean; filled?: Record<string, unknown> }; error?: string };
    const change = async (op: 'set' | 'add', email: string, roles: string[], confirmEmail = false, removeRoles: string[] = []) => {
      posted.length = 0;
      await fromPage({ type: 'user', op, email, roles, removeRoles, confirmEmail });
      return posted.find((m) => (m as { type: string }).type === 'userDone') as Done;
    };
    // Viewer given to Alex, Taylor confirmed: run at once (the page asked), Alex keeps Manager.
    assert.deepStrictEqual((await change('set', 'alex@example.com', ['Viewer'])).result?.rolesGiven, ['Viewer']);
    assert.strictEqual((await change('set', 'taylor@example.com', [], true)).result?.emailConfirmed, true);
    const after = await read();
    assert.deepStrictEqual(after.users?.find((x) => x.email === 'alex@example.com')?.roles.sort(), ['Manager', 'Viewer']);
    assert.strictEqual(after.users?.find((x) => x.email === 'taylor@example.com')?.confirmed, true);
    // A role taken away (hand-off 60): Viewer from Alex; Admin from the only account that has it is refused.
    assert.deepStrictEqual((await change('set', 'alex@example.com', [], false, ['Viewer'])).result?.rolesRemoved, ['Viewer']);
    assert.deepStrictEqual((await read()).users?.find((x) => x.email === 'alex@example.com')?.roles, ['Manager']);
    assert.match((await change('set', 'jamie@example.com', [], false, ['Admin'])).error ?? '', /only account with the Admin role/);
    assert.ok(izzyRuns.some((a) => a[0] === 'user' && a.includes('--remove-role') && a.includes('Viewer')), 'sent as --remove-role');
    // A person added, with a role: izzy fills the CRM kit's own Created column (hand-off 61). Then its refusals: no such account, one that's there.
    const added = await change('add', 'morgan@example.com', ['Admin']);
    assert.ok(added.result?.created && added.result.rolesGiven.includes('Admin'), JSON.stringify(added));
    assert.ok(added.result?.filled && 'Created' in added.result.filled, `izzy filled Created: ${JSON.stringify(added.result?.filled)}`);
    assert.match((await change('set', 'nobody@example.com', ['Viewer'])).error ?? '', /nobody@example\.com/);
    assert.match((await change('add', 'alex@example.com', [])).error ?? '', /has an account already/);
    assert.ok(izzyRuns.every((a) => !(a[0] === 'user' && a.includes('--dry-run'))), 'The page asks first, so izzy runs once.');
    assert.ok(!shown.some((s) => /example/.test(s.message)), `Nothing shown outside the page: ${shownText()}`);
    closeConfigure();
  });

  test('Remove a way to sign in: refused for the CRM kit’s accounts; Google removed in the page, then undone', async () => {
    await vscode.commands.executeCommand('izzy.configure', { id: 'auth' });
    await until(() => lastState()?.view.signIn);
    // The CRM kit's accounts: izzy's sentence comes back to the page, nothing written, nothing shown outside.
    posted.length = 0;
    await fromPage({ type: 'removeWay', way: 'individual' });
    const no = posted.find((m) => (m as { type: string }).type === 'wayRefused') as { way: string; message: string } | undefined;
    assert.ok(no && no.way === 'individual' && /CRM kit/.test(no.message), JSON.stringify(posted));
    assert.deepStrictEqual(differences(), [], 'A refused removal writes nothing.');
    assert.ok(!shown.some((s) => /CRM kit/.test(s.message)), `Nothing shown outside the page: ${shownText()}`);

    // Google added (no secret), then removed: reviewed in the page, written with --expect, undone.
    const added = fromPage({ type: 'review', tab: 'auth', way: 'google', values: { ClientId: 'test-client' } });
    await until(() => posted.find((m) => (m as { type: string }).type === 'review'), 60_000);
    await fromPage({ type: 'decide', apply: true });
    await added;
    await until(() => (lastState()?.view.signIn?.ways.find((w) => w.id === 'google')?.has ? true : undefined));
    const withGoogle = fs.readFileSync(file('Program.cs'), 'utf8');
    posted.length = 0;
    // Removed at once (the card already said what it does), with Undo: no review in between.
    await fromPage({ type: 'removeWay', way: 'google' });
    assert.ok(!posted.some((m) => (m as { type: string }).type === 'review'), 'No review for a removal.');
    assert.ok(posted.some((m) => (m as { type: string }).type === 'applied'), 'The page says what was removed, with Undo.');
    assert.ok(izzyRuns.some((a) => bare(a).slice(0, 3).join(' ') === 'auth remove google' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join(' | '));
    assert.ok(posted.some((m) => (m as { type: string; way?: string }).type === 'wayRemoved' && (m as { way?: string }).way === 'google'), JSON.stringify(posted));
    await until(() => (lastState()?.view.signIn?.ways.find((w) => w.id === 'google')?.has === false ? true : undefined));
    await fromPage({ type: 'undo' });
    assert.strictEqual(fs.readFileSync(file('Program.cs'), 'utf8'), withGoogle, 'Undo puts Google back.');
    closeConfigure();
  });

  test('People to preview as: izzy’s list, a person added (reviewed, --expect), taken out at once, Undo; the Preview’s menu opens it', async () => {
    // The Preview's Add a Person to Preview As… opens Settings › Sign-in on the people.
    const { preview } = await extension();
    const project = (await findProjects()).find((p) => p.name === 'SuperCRM')!;
    preview.host!.addPersona(project);
    await until(() => posted.find((m) => (m as { type: string; way?: string }).type === 'way' && (m as { way?: string }).way === 'people'));
    await until(() => lastState()?.view.signIn);
    type People = { personas?: { name: string; as: string; roles: string[]; claims: Record<string, string>; source: string }[]; installed?: boolean; error?: string };
    const read = async () => {
      posted.length = 0;
      await fromPage({ type: 'personas' });
      return posted.find((m) => (m as { type: string }).type === 'personas') as People;
    };
    const before = await read();
    assert.deepStrictEqual(before.personas?.filter((p) => p.source === 'derived').map((p) => p.name), ['Admin', 'Manager', 'Viewer']);
    assert.ok(!before.personas?.some((p) => p.source === 'custom'), 'SuperCRM has none of its own.');

    const values = { name: 'Support agent', roles: ['Viewer'], claims: [{ type: 'Region', value: 'EU' }, { type: ' ', value: 'left out' }] };
    posted.length = 0;
    await fromPage({ type: 'persona', op: 'add', values, command: true });
    const cmd = posted.find((m) => (m as { type: string }).type === 'personaCommand') as { text: string };
    assert.match(cmd.text, /preview persona add .Support agent. --role Viewer --claim Region=EU$/);

    // Added: reviewed in the page, written with --expect.
    posted.length = 0;
    const adding = fromPage({ type: 'persona', op: 'add', values });
    const review = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.deepStrictEqual(review.files.map((f) => f.path), ['.izzy/preview.json']);
    await fromPage({ type: 'decide', apply: true });
    await adding;
    assert.ok(izzyRuns.some((a) => bare(a).slice(0, 4).join(' ') === 'preview persona add Support agent' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join(' | '));
    assert.ok(posted.some((m) => (m as { type: string; applied?: boolean }).type === 'personaDone' && (m as { applied?: boolean }).applied), JSON.stringify(posted));
    const mine = (await read()).personas?.find((p) => p.source === 'custom');
    assert.deepStrictEqual(mine && [mine.name, mine.as, mine.roles, mine.claims], ['Support agent', 'persona:Support agent', ['Viewer'], { Region: 'EU' }]);

    // Taken out at once, with the page's Undo line: no review.
    posted.length = 0;
    await fromPage({ type: 'persona', op: 'remove', values: { name: 'Support agent' } });
    assert.ok(!posted.some((m) => (m as { type: string }).type === 'review'), 'No review for taking someone out.');
    assert.ok(posted.some((m) => (m as { type: string; what?: string }).type === 'applied' && /^Removed Support agent from/.test((m as { what?: string }).what ?? '')), JSON.stringify(posted));
    assert.ok(!(await read()).personas?.some((p) => p.source === 'custom'));
    assert.ok(!shown.some((s) => /Support agent/.test(s.message)), `Nothing shown outside the page: ${shownText()}`);
    await fromPage({ type: 'undo' });
    assert.ok((await read()).personas?.some((p) => p.name === 'Support agent'), 'Undo puts Support agent back.');

    // An app made before izzy's preview lines (SuperCRM): Add to Program.cs, reviewed in the page, written with --expect.
    if (before.installed === false) {
      posted.length = 0;
      const adding = fromPage({ type: 'previewPiece' });
      const lines = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
      assert.ok(lines.files.some((f) => f.path === 'Program.cs'), JSON.stringify(lines.files));
      await fromPage({ type: 'decide', apply: true });
      await adding;
      assert.ok(izzyRuns.some((a) => bare(a).slice(0, 2).join(' ') === 'preview add' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join(' | '));
      assert.ok(posted.some((m) => (m as { type: string; what?: string }).type === 'applied' && (m as { what?: string }).what === 'Added the preview lines to Program.cs'), JSON.stringify(posted));
      assert.strictEqual((await read()).installed, true);
    }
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

  test('the Policies tab: who each lets in, and every place izzy says it’s used', async () => {
    await vscode.commands.executeCommand('izzy.policies');
    const view = (await until(() => lastState()?.view.policies ?? undefined))!;
    assert.ok(view, 'The page should have been shown.');
    assert.strictEqual(view.file, 'Security/Policies.cs');
    assert.deepStrictEqual(view.policies.map((p) => [p.name, p.rule, p.permission]), [
      ['ViewRecords', 'Admin, Manager or Viewer', false], ['EditRecords', 'Admin or Manager', false], ['ManageUsers', 'Admin', false], ['ViewAudit', 'Admin', false],
    ]);
    assert.deepStrictEqual(view.roles, ['Admin', 'Manager', 'Viewer']);
    const records = view.policies[0];
    // izzy's uses: a page by its [Authorize] line, with its address (no route constraints) and the line as written.
    const tasks = records.pages.find((p) => p.path === 'Components/Pages/Activities/Tasks.razor');
    assert.ok(tasks && tasks.address === '/activities' && /Authorize\(Policy = Policies\.ViewRecords\)/.test(tasks.text ?? ''), JSON.stringify(records.pages));
    assert.ok(!records.pages.some((p) => p.path.startsWith('Components/Layout/')));
    // A part: the layout's AuthorizeView.
    assert.ok(records.parts.some((p) => p.path === 'Components/Layout/MainLayout.razor' && /AuthorizeView/.test(p.text ?? '')), JSON.stringify(records.parts));
    const users = view.policies.find((p) => p.name === 'ManageUsers')!;
    assert.deepStrictEqual(users.pages.map((p) => p.address), ['/settings', '/settings/workspace']);
    closeConfigure();
  });

  test('a policy changed in place: who gets in, its name, and Remove refused while it’s used', async () => {
    await vscode.commands.executeCommand('izzy.policies');
    await until(() => lastState()?.view.policies?.desc);
    const command = async (values: Record<string, unknown>) => {
      posted.length = 0;
      await fromPage({ type: 'command', tab: 'policies', values });
      return (posted.find((m) => (m as { type: string }).type === 'command') as { text: string } | undefined)?.text ?? '';
    };
    // The whole rule when it changed; the description alone when only it did; a rename.
    assert.match(await command({ op: 'set', Name: 'EditRecords', Role: ['Admin', 'Manager', 'Viewer'], Claim: [], Authenticated: false }),
      /^(dotnet )?izzy policy set EditRecords --role Admin --role Manager --role Viewer$/);
    assert.match(await command({ op: 'set', Name: 'EditRecords', Description: 'Changing records.' }), /^(dotnet )?izzy policy set EditRecords --description ["']Changing records\.["']$/);
    assert.match(await command({ op: 'rename', Name: 'EditRecords', To: 'ChangeRecords' }), /^(dotnet )?izzy policy rename EditRecords --to ChangeRecords$/);

    // Remove, while pages use it: izzy says no, its uses go to the page, nothing is written.
    posted.length = 0;
    await fromPage({ type: 'policy', op: 'remove', values: { Name: 'ManageUsers' } });
    const no = posted.find((m) => (m as { type: string }).type === 'policyRefused') as { name: string; uses?: { path: string }[] } | undefined;
    assert.ok(no && no.name === 'ManageUsers' && (no.uses ?? []).some((u) => u.path === 'Components/Pages/Settings/Team.razor'), JSON.stringify(posted));
    assert.deepStrictEqual(differences(), [], 'A refused remove writes nothing.');

    // Viewer gets in too: reviewed in the page, written with --expect, read again, undone.
    posted.length = 0;
    const done = fromPage({ type: 'policy', op: 'set', values: { Name: 'EditRecords', Role: ['Admin', 'Manager', 'Viewer'], Claim: [], Authenticated: false } });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.deepStrictEqual(r.files.map((f) => f.path), ['Security/Policies.cs']);
    await fromPage({ type: 'decide', apply: true });
    await done;
    assert.ok(izzyRuns.some((a) => a[0] === 'policy' && a[1] === 'set' && a.includes('--expect')), 'Written with --expect.');
    await until(() => (lastState()?.view.policies?.policies.find((p) => p.name === 'EditRecords')?.roles.includes('Viewer') ? true : undefined));
    assert.ok(posted.some((m) => (m as { type: string; name?: string }).type === 'select' && (m as { name?: string }).name === 'EditRecords'));
    await fromPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');

    // A rename changes the constant and every use: many files, one review.
    posted.length = 0;
    const renamed = fromPage({ type: 'policy', op: 'rename', values: { Name: 'ViewAudit', To: 'SeeAudit' } });
    const rr = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 60_000);
    assert.ok(rr.files.some((f) => f.path === 'Security/Policies.cs') && rr.files.length >= 2, JSON.stringify(rr.files));
    await fromPage({ type: 'decide', apply: false });
    await renamed;
    assert.deepStrictEqual(differences(), [], 'Discard writes nothing.');
    closeConfigure();
  });

  test('New Policy: policy add from izzy’s settings, with its roles, written with --expect, then undone', async () => {
    // izzy's settings for policy add in this app: its roles as suggestions; a CRM kit app's leave out Authenticated and Claim.
    await vscode.commands.executeCommand('izzy.configure', { id: 'policies' });
    const st = await until(() => { const s = lastState(); return s?.view.policies?.desc ? s : undefined; });
    const desc = st.view.policies!.desc!;
    const props = desc.parameters.properties;
    assert.deepStrictEqual(props.Role.items?.['x-suggestions'], ['Admin', 'Manager', 'Viewer']);
    assert.strictEqual(props.Name['x-positional'], true);
    assert.ok(!props.Authenticated && !props.Claim, 'The CRM kit’s policies are by role only.');
    assert.deepStrictEqual(st.view.policies!.roles, ['Admin', 'Manager', 'Viewer'], 'izzy’s roles.');
    closeConfigure();
    // What the page sends: the roles picked and typed, no empty entries; a setting the schema lacks is left out.
    assert.deepStrictEqual(policyArgs(desc, { Name: 'X', Role: ['Admin', ''], Authenticated: true, Claim: ['department=Sales'], Description: ' ' }), ['policy', 'add', 'X', '--role', 'Admin']);
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.addPolicy', { values: { Name: 'ViewBilling', Role: ['Admin', 'Manager', ''], Authenticated: false, Claim: [] } });
    assert.ok(izzyRuns.some((a) => bare(a).slice(0, 7).join(' ') === 'policy add ViewBilling --role Admin --role Manager'), izzyRuns.map((a) => a.join(' ')).join(' | '));
    await shownMessage(UNDID);
    assert.ok(applied.includes('changed Security/Policies.cs'), `The policy should be added. Differences: ${applied.join(', ')}`);
    assert.ok(izzyRuns.some((a) => a[0] === 'policy' && a[1] === 'add' && a.includes('--expect')));
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('Who May Open It: the page’s access read, changed with izzy set --access, then undone', async () => {
    const tasks = file('Components/Pages/Activities/Tasks.razor');
    const manage = file('Components/Account/Pages/Manage/ChangePassword.razor');
    const root = file('');
    // The extension's reading (hand-off 49): the page's own [Authorize…], else its folder's _Imports.razor.
    assert.deepStrictEqual(pageAccess(tasks, fs.readFileSync(tasks, 'utf8'), root), { kind: 'policy', policy: 'ViewRecords' });
    const inherited = pageAccess(manage, fs.readFileSync(manage, 'utf8'), root);
    assert.strictEqual(inherited.kind, 'authenticated');
    assert.match((inherited as { from?: string }).from ?? '', /Manage[\\/]_Imports\.razor$/);
    assert.deepStrictEqual(pageAccess(tasks, '@page "/x"\n@attribute [AllowAnonymous]', root), { kind: 'everyone' });
    assert.deepStrictEqual(pageAccess(tasks, '@page "/x"\n@attribute [Authorize(Roles = "Admin, Manager")]', root), { kind: 'roles', roles: ['Admin', 'Manager'] });

    // Picking what it has now runs nothing.
    izzyRuns.length = 0;
    await vscode.commands.executeCommand('izzy.pageAccess', { uri: vscode.Uri.file(tasks), access: 'ViewRecords' });
    assert.ok(!izzyRuns.some((a) => a[0] === 'set'), 'Nothing to change.');
    // Everyone under the folder's [Authorize]: izzy writes [AllowAnonymous] on the page (hand-off 49), then Undo.
    let opened = '';
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { opened = fs.readFileSync(manage, 'utf8'); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.pageAccess', { uri: vscode.Uri.file(manage), access: 'Everyone' });
    await shownMessage(UNDID);
    assert.match(opened, /\[AllowAnonymous\]/, 'The page opens to everyone.');
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
    izzyRuns.length = 0;
    shown.length = 0;

    // A policy: the page and its nav link, reviewed, written with --expect, undone.
    let applied: string[] = [];
    answer(...ALONG, [APPLY, 'Apply'], [DONE, () => { applied = differences(); return 'Undo'; }]);
    await vscode.commands.executeCommand('izzy.pageAccess', { uri: vscode.Uri.file(tasks), access: 'EditRecords' });
    assert.ok(izzyRuns.some((a) => bare(a).slice(0, 4).join(' ') === 'set Components/Pages/Activities/Tasks.razor --access EditRecords' && a.includes('--dry-run')), izzyRuns.map((a) => a.join(' ')).join(' | '));
    await shownMessage(UNDID);
    assert.ok(applied.includes('changed Components/Pages/Activities/Tasks.razor'), applied.join(', '));
    assert.ok(izzyRuns.some((a) => a[0] === 'set' && a.includes('--expect')));
    assert.deepStrictEqual(differences(), [], 'Undo should leave the app as it was.');
  });

  test('Give a User Roles: izzy checks the account first, and nothing changes until Change', async () => {
    // No such account: izzy's sentence.
    await vscode.commands.executeCommand('izzy.giveRoles', { email: 'nobody@example.com', roles: ['Viewer'] });
    await shownMessage(/^No account has the email nobody@example\.com/);
    // The sample admin: the change is said in a modal, dismissed here.
    await vscode.commands.executeCommand('izzy.giveRoles', { email: 'jamie@example.com', roles: ['Viewer'] });
    const m = await shownMessage(/^Give jamie@example\.com the role Viewer\?$/);
    assert.ok(m.modal && /Undo can’t take it back/.test(m.detail ?? ''));
    const runs = izzyRuns.filter((a) => a[0] === 'user' && a[1] === 'set');
    assert.ok(runs.length === 2 && runs.every((a) => a.includes('--dry-run')), `Only checks should have run: ${runs.map((a) => a.join(' ')).join(' | ')}`);
  });

  test('Check the Connection on Database: izzy opens it and counts the migrations', async () => {
    answer([/^The database answered/, () => undefined]);
    await vscode.commands.executeCommand('izzy.configureCheck', { command: { arguments: [{ id: 'database' }] } });
    const m = await shownMessage(/^The database answered/);
    assert.match(m.message, /Every migration is applied\.$/);
  });

  test('the page opens again without waiting for izzy, until the app’s files change', async () => {
    const asked = () => izzyRuns.filter((a) => a[0] === 'database' && a[1] === '--project').length;
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    await until(() => lastState());
    closeConfigure();
    const before = asked();
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    assert.strictEqual(asked(), before, 'The second time, the page should open from what izzy said the first time.');
    // A change in the app (here appsettings.json, as a database set would make) and izzy is asked again.
    fs.appendFileSync(file('appsettings.json'), '\n');
    const end = Date.now() + 10_000;
    for (;;) {
      await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
      if (asked() > before || Date.now() > end) { break; }
      await wait(300);
    }
    assert.ok(asked() > before, 'After the app changed, izzy should be asked again.');
    closeConfigure();
  });

  test('a database that isn’t made yet: said before any check, then Make It Now (izzy database update) and the tab back to normal', async () => {
    // The CRM kit's app makes its database itself on start (Data/Setup.cs); reset() copies the original back.
    for (const f of fs.readdirSync(file('Data')).filter((x) => /^app\.db/.test(x))) { fs.rmSync(file(`Data/${f}`)); }
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    const missing = (await until(() => lastState()?.view.dbMissing ?? undefined))!;
    assert.deepStrictEqual(missing, { file: 'Data/app.db', migratesOnStart: true });
    assert.ok(!lastState()!.view.checks.database, 'nothing shows a check the person didn’t ask for');

    // Make It Now: izzy database update, at once (a database change: no review); the file is there and izzy checks it.
    posted.length = 0; izzyRuns.length = 0;
    await fromPage({ type: 'dbUpdate' });
    assert.ok(izzyRuns.some((a) => a[0] === 'database' && a[1] === 'update'), izzyRuns.map((a) => a.join(' ')).join(' | '));
    assert.ok(!posted.some((m) => (m as { type: string }).type === 'review'), 'no review for making the database');
    assert.ok(fs.existsSync(file('Data/app.db')), 'izzy made Data/app.db');
    const back = await until(() => { const v = lastState()?.view; return v && !v.dbMissing && v.dbMade ? v : undefined; });
    assert.ok(back.checks.database?.check?.ok, `izzy checked it: ${JSON.stringify(back.checks.database)}`);
    closeConfigure();
  });

  test('Database › Tables: izzy’s reading, models of two new tables written with --expect, then undone', async () => {
    // Two plain tables beside the app's own, in the test copy's database (reset() copies the original back).
    // node:sqlite is in VS Code's Node, not in @types/node 20.
    const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (f: string) => { exec(sql: string): void; close(): void } };
    const db = new DatabaseSync(file('Data/app.db'));
    db.exec(`CREATE TABLE Suppliers (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL);
      CREATE TABLE Products (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL, SupplierId INTEGER NOT NULL REFERENCES Suppliers(Id) ON DELETE CASCADE, WarehouseId INTEGER);`);
    db.close();
    const notDb = () => differences().filter((d) => !/Data\/app\.db/.test(d));
    await vscode.commands.executeCommand('izzy.configure', { id: 'database' });
    await until(() => lastState());
    // Read when asked (another test's check may have read them before).
    const t0 = Date.now();
    await fromPage({ type: 'tables' });
    const read = async () => (await until(() => { const v = lastState()?.view.tables; return v && v.at >= t0 ? v : undefined; }, 60_000));
    let tables = await read();
    assert.ok(tables.result, `izzy should read the tables: ${tables.error}`);
    const by = (n: string) => tables.result!.tables.find((x) => x.name === n)!;
    assert.ok(by('Suppliers').pullable && by('Products').pullable, 'The new tables can be pulled.');
    assert.ok(!by('AspNetUsers').pullable && /migrations/.test(by('AspNetUsers').notPulled ?? ''), 'The app’s own tables can’t, and say why.');
    assert.match(by('Products').notes.join(' '), /WarehouseId/, 'izzy’s note on a column with no foreign key.');
    assert.strictEqual(by('Products').foreignKeys[0]?.principal.table, 'Suppliers');

    // The command shown, then the pull reviewed in the page.
    const pick = { tables: ['Products', 'Suppliers'], remove: [], store: 'ef' as const };
    posted.length = 0;
    await fromPage({ type: 'pull', pull: pick, command: true });
    const cmd = posted.find((m) => (m as { type: string }).type === 'pullCommand') as { text: string } | undefined;
    assert.match(cmd?.text ?? '', /izzy database pull --table Products --table Suppliers$/);
    posted.length = 0;
    const done = fromPage({ type: 'pull', pull: pick });
    const r = await until(() => posted.find((m) => (m as { type: string }).type === 'review') as PageReviewMsg | undefined, 120_000);
    assert.ok(r.files.some((f) => f.path === 'Data/Generated/Product.cs' && f.kind === 'new'), JSON.stringify(r.files));
    assert.ok(r.files.some((f) => f.path === 'Program.cs' && f.kind === 'changed'), 'The context is registered in Program.cs.');
    const t1 = Date.now();
    await fromPage({ type: 'decide', apply: true });
    await done;
    assert.ok(izzyRuns.some((a) => a[0] === 'database' && a[1] === 'pull' && a.includes('--expect')), 'Written with --expect.');
    assert.ok(notDb().includes('added Data/Generated/Product.cs'), notDb().join(', '));
    // Read again after the pull: both pulled; bringing them up to date names neither, taking one out names it.
    tables = await (async () => until(() => { const v = lastState()?.view.tables; return v && v.at >= t1 ? v : undefined; }, 60_000))();
    assert.ok(by('Products').pulled && by('Suppliers').pulled, 'Read again, the tables say they were pulled.');
    posted.length = 0;
    await fromPage({ type: 'pull', pull: { tables: ['Products'], remove: ['Suppliers'] }, command: true });
    const again = posted.find((m) => (m as { type: string }).type === 'pullCommand') as { text: string } | undefined;
    assert.match(again?.text ?? '', /izzy database pull --remove Suppliers$/);

    await fromPage({ type: 'undo' });
    assert.deepStrictEqual(notDb(), [], 'Undo should leave the app as it was.');
    closeConfigure();
  });

  test('a pull names new tables, the ones taken out, and the store only the first time; CRUD pages behind say why', () => {
    const t = (name: string, pulled: string | null = null) => ({ schema: null, name, pulled, pullable: true }) as never;
    const none = { tables: [t('A'), t('B')] } as never, some = { tables: [t('A', 'AppDataContext'), t('B')] } as never;
    assert.deepStrictEqual(pullArgs(none, { tables: ['A', 'B'], remove: [], store: 'dapper' }), ['database', 'pull', '--table', 'A', '--table', 'B', '--store', 'dapper']);
    assert.deepStrictEqual(pullArgs(some, { tables: ['A', 'B'], remove: [], store: 'dapper' }), ['database', 'pull', '--table', 'B']);
    assert.deepStrictEqual(pullArgs(some, { tables: [], remove: ['A'] }), ['database', 'pull', '--remove', 'A']);
    assert.deepStrictEqual(pullArgs(some, { tables: ['A'], remove: [] }), ['database', 'pull']);
    assert.deepStrictEqual(behindText([{ model: 'Product', added: ['Sku'], removed: ['Code', 'Old'] }]), [
      'Product’s CRUD pages don’t show Sku, new in the database.',
      'Product’s CRUD pages use Code and Old, which the database no longer has. They won’t build until they’re taken out of them.',
    ]);
  });
});
