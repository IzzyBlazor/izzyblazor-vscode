// The Add page (addPage.ts, media/add) against the real izzy on a copy of SuperCRM: New Blank Page and New Component
// open the page on their item, the page's messages are sent as a click would send them, and the app is checked on disk.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { addPanelColumn, addPanelTitle, addPosted as posted, AddItemId, AddView, closeAdd, fromAddPage } from '../../addPage';
import { answer, differences, extension, file, izzyRuns, read, reset, shown, shownText, wait } from './helpers';

interface ReviewMsg { files: { path: string; kind: string; added: number }[]; stale?: boolean }
const type = (m: unknown) => (m as { type: string }).type;
const lastOf = <T>(t: string) => [...posted].reverse().find((m) => type(m) === t) as T | undefined;
/** The arguments without `--project <path>` (its drive letter's case varies). */
const bare = (args: string[]) => args.filter((a, i) => a !== '--project' && args[i - 1] !== '--project');
/** Waits until fn gives something. */
async function until<T>(fn: () => T | undefined | Promise<T | undefined>, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) { return v; } if (Date.now() > end) { throw new Error(`Timed out waiting. Posted: ${posted.map(type).join(', ')}
Shown:
${shownText()}`); } await wait(100); }
}
/** The page's view once izzy's settings for the item and the app's facts are in. */
const ready = (item: AddItemId) => until(() => { const v = lastOf<{ view: AddView }>('state')?.view; return v?.settings[item] && v.app ? v : undefined; }, 60_000);

/** Review Changes, then Apply or Discard; resolves with the review shown. */
async function review(item: AddItemId, values: Record<string, unknown>, apply: boolean) {
  posted.length = 0;
  const done = fromAddPage({ type: 'review', item, values });
  const r = await until(() => lastOf<ReviewMsg>('review'), 60_000);
  assert.ok(!shown.some((s) => /Apply\?$|^Before you review/.test(s.message)), `Nothing asked outside the page: ${shownText()}`);
  await fromAddPage({ type: 'decide', apply });
  await done;
  return r;
}

suite('Add page', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => { posted.length = 0; return reset(); });
  teardown(() => { closeAdd(); return reset(); });

  test('New Blank Page: the page’s settings and checks, a link in the navigation by default, Discard, Apply, Undo', async () => {
    await vscode.commands.executeCommand('izzy.newPage');
    const view = await ready('page');
    assert.ok(posted.some((m) => type(m) === 'item' && (m as { item: string }).item === 'page'), 'It opens on New Blank Page.');
    // What the page checks before izzy runs: SuperCRM's addresses, its menu, its policies.
    assert.strictEqual(view.app!.nav, true, 'SuperCRM has an AppShell: the link should be on.');
    assert.ok(view.app!.routes.some((r) => r.address === '/'), JSON.stringify(view.app!.routes));
    assert.ok(view.app!.signIn && view.app!.policies.length > 0, `SuperCRM has sign-in and policies: ${JSON.stringify(view.app)}`);
    assert.ok(['Name', 'Title', 'Description', 'Route', 'Mode', 'Nav', 'Access', 'Folder'].every((k) => view.settings.page![k]), `izzy’s settings: ${Object.keys(view.settings.page!).join(', ')}`);

    // The command as typed, and what izzy would make. The page sends its own values first (no name yet), which
    // would cancel a preview still waiting: let it.
    await until(() => lastOf('command'));
    const values = { Name: 'TestPage', Nav: true };
    await fromAddPage({ type: 'values', item: 'page', values, preview: true });
    assert.match(lastOf<{ text: string }>('command')?.text ?? '', /^(dotnet )?izzy add page --name TestPage --nav( true)?$/);
    const sum = await until(() => lastOf<{ created?: string[]; changed?: string[]; error?: string; settings?: Record<string, unknown> }>('summary'));
    assert.strictEqual(sum.settings?.Title, 'Test page', 'izzy’s title for the name, which the Title field shows.');
    assert.ok(sum.created?.includes('Components/Pages/TestPage.razor'), JSON.stringify(sum));
    assert.ok(sum.changed?.some((f) => /Layout\.razor$/.test(f)), `The layout gets the link: ${JSON.stringify(sum)}`);
    assert.deepStrictEqual(differences(), [], 'Typing writes nothing.');

    // Discard: nothing is written.
    const r = await review('page', values, false);
    assert.ok(r.files.some((f) => f.path === 'Components/Pages/TestPage.razor' && f.kind === 'new' && f.added > 0), JSON.stringify(r.files));
    assert.ok(posted.some((m) => type(m) === 'reviewEnd'));
    assert.deepStrictEqual(differences(), [], 'Discard writes nothing.');

    // Apply: izzy writes with --expect, the page says what it made, Undo puts the app back.
    izzyRuns.length = 0;
    await review('page', values, true);
    const applied = lastOf<{ what: string; created: string[]; changed: string[] }>('applied');
    assert.ok(applied?.created.includes('Components/Pages/TestPage.razor'), JSON.stringify(applied));
    // The page says where the link went: the changed files come with the result.
    assert.ok(applied?.changed.some((f) => /Layout\.razor$/.test(f)), JSON.stringify(applied));
    const changed = differences();
    assert.ok(changed.includes('added Components/Pages/TestPage.razor') && changed.some((d) => /^changed .*Layout\.razor$/.test(d)), changed.join(', '));
    const write = izzyRuns.find((a) => a[0] === 'add' && a[1] === 'page' && a.includes('--expect'));
    assert.ok(write && bare(write).includes('--nav'), `Written with --expect and --nav: ${izzyRuns.map((a) => a.join(' ')).join('\n')}`);
    // The new page's address is taken now: the page knows it for the next one.
    await until(() => lastOf<{ app: AddView['app'] }>('app')?.app?.routes.some((x) => /test-page/i.test(x.address)));
    await fromAddPage({ type: 'undo' });
    assert.deepStrictEqual(lastOf<{ done: boolean }>('undone'), { type: 'undone', done: true });
    assert.deepStrictEqual(differences(), [], 'Undo leaves the app as it was.');
  });

  test('New Component: parameters, child content and scoped CSS; izzy’s refusal said in the page', async () => {
    await vscode.commands.executeCommand('izzy.newComponent');
    const view = await ready('razor');
    const params = view.settings.razor!.Parameters;
    const types = [...(params?.items?.['x-suggestions'] ?? []), ...(params?.items?.['x-app-types'] ?? [])];
    assert.ok(types.includes('int') && types.includes('UserRow'), `The types include int and the app’s models: ${types.join(', ')}`);

    // As the page sends them: a string parameter is its name alone.
    const values = { Name: 'OrderCard', Parameters: ['Title', 'Count:int'], ChildContent: true, Css: true };
    izzyRuns.length = 0;
    await review('razor', values, true);
    const write = izzyRuns.find((a) => a[0] === 'add' && a[1] === 'razor' && a.includes('--expect'));
    assert.deepStrictEqual(bare(write ?? []).slice(0, 12), ['add', 'razor', '--name', 'OrderCard', '--parameter', 'Title', '--parameter', 'Count:int', '--child-content', 'true', '--css', 'true']);
    const changed = differences();
    assert.ok(changed.includes('added Components/OrderCard.razor') && changed.includes('added Components/OrderCard.razor.css'), changed.join(', '));
    const card = read('Components/OrderCard.razor') ?? '';
    assert.ok(/public string\? Title/.test(card) && /public int Count/.test(card) && /@ChildContent/.test(card), card);

    // The same name again: izzy refuses (the file is there), and the page says izzy's sentence; nothing else changes.
    posted.length = 0;
    await fromAddPage({ type: 'review', item: 'razor', values: { Name: 'OrderCard' } });
    assert.match(lastOf<{ message: string }>('refused')?.message ?? '', /OrderCard\.razor is already there/, JSON.stringify(posted));
    assert.ok(!posted.some((m) => type(m) === 'review'), 'No review for a refusal.');
    assert.deepStrictEqual(differences().sort(), changed.sort(), 'A refusal writes nothing.');

    await fromAddPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo leaves the app as it was.');
  });

  test('Page templates: each an item under Pages with izzy’s tags, what a CRM kit app can take, the commands, Legal applied with --expect and undone', async () => {
    await vscode.commands.executeCommand('izzy.newPage');
    await fromAddPage({ type: 'item', item: 'tpl:legal' });
    const view = await ready('tpl:legal');
    const ids = (view.templates ?? []).map((t) => t.id);
    // The list: New Blank Page, then each template under Pages with its tags and its own settings, then the rest.
    const listed = view.items.map((x) => x.id);
    assert.deepStrictEqual(listed.slice(0, ids.length + 1), ['page', ...ids.map((x) => `tpl:${x}`)], listed.join(', '));
    assert.ok(view.items.filter((x) => x.id.startsWith('tpl:')).every((x) => x.group === 'Page templates' && x.tags?.length), JSON.stringify(view.items));
    assert.ok(view.settings['tpl:legal']?.Route, 'Legal’s settings are its item’s.');
    assert.ok(['users', 'roles', 'audit-log', 'access-denied', 'legal', 'maintenance'].every((x) => ids.includes(x)), `izzy’s page templates: ${ids.join(', ')}`);
    assert.ok(!ids.includes('page') && !ids.includes('razor') && !ids.includes('crud'), 'Not the blank page, the component or CRUD.');
    const legal = view.templates!.find((t) => t.id === 'legal')!;
    assert.ok(legal.settings.Route && legal.settings.Title && legal.considerations.length, JSON.stringify(legal));
    // izzy in the app (hand-off 52, 53): SuperCRM is the CRM kit, so Users, Roles and the audit log don't fit, with
    // izzy's reason; Access denied is the login starter's own; the admin pages say who may open them; Users lists Admins.
    const tpl = (id: string) => view.templates!.find((t) => t.id === id)!;
    for (const id of ['users', 'roles', 'audit-log']) {
      assert.ok(tpl(id).fits === false && /CRM kit/.test(tpl(id).reason ?? ''), JSON.stringify(tpl(id)));
      assert.ok(tpl(id).access?.policy && tpl(id).access!.roles.length, JSON.stringify(tpl(id).access));
    }
    assert.ok(tpl('legal').fits && !tpl('legal').has?.length, JSON.stringify(tpl('legal')));
    assert.ok(tpl('access-denied').has?.[0]?.starter, JSON.stringify(tpl('access-denied').has));
    assert.strictEqual(tpl('users').settings.Admins?.['x-option'], 'admin');

    // The commands as the page sends them: izzy's settings (Admins as --admin), and the extension's --overwrite.
    const command = async (id: string, values: Record<string, unknown>) => {
      posted.length = 0;
      await fromAddPage({ type: 'values', item: `tpl:${id}`, values, preview: false });
      return lastOf<{ text: string }>('command')?.text ?? '';
    };
    assert.match(await command('users', { Mode: 'Pages', Admins: ['a@example.com', 'b@example.com'] }), /izzy add page users --mode Pages --admin a@example\.com --admin b@example\.com$/);
    assert.match(await command('access-denied', { Overwrite: true }), /izzy add page access-denied --overwrite$/);
    assert.match(await command('maintenance', { StatusPage: 'https://status.example.com' }), /izzy add page maintenance --status-page https:\/\/status\.example\.com$/);

    // Reports: the model is a word of the command, and izzy's preview says what it settled on. Sample data needs none.
    assert.match(await command('reports', { Model: 'Deal', By: 'Owner', Nav: 'false' }), /izzy add page reports Deal --by Owner --nav false$/);
    assert.match(await command('reports', { Sample: 'true' }), /izzy add page reports --sample true$/);
    await wait(1000);
    posted.length = 0;
    await fromAddPage({ type: 'values', item: 'tpl:reports', values: { Model: 'Deal' }, preview: true });
    const rep = await until(() => lastOf<{ created?: string[]; settings?: Record<string, unknown>; error?: string }>('summary'));
    assert.ok(rep.created?.some((f) => /Reports\.razor$/.test(f)), JSON.stringify(rep));
    assert.deepStrictEqual([rep.settings?.Route, rep.settings?.Date, rep.settings?.By], ['reports/deals', 'ExpectedClose', 'Stage']);

    // Legal: what izzy would make, then the review, Apply with --expect, Undo. The page sends its own values as it
    // draws, which would cancel a preview still waiting: let it.
    await wait(1000);
    const values = { Title: 'Terms of use', Route: 'terms', Name: 'Terms' };
    posted.length = 0;
    await fromAddPage({ type: 'values', item: 'tpl:legal', values, preview: true });
    assert.match(lastOf<{ text: string }>('command')?.text ?? '', /izzy add page legal --title .Terms of use. --route terms --name Terms$/);
    const sum = await until(() => lastOf<{ created?: string[]; error?: string }>('summary'));
    assert.ok(sum.created?.some((f) => /Terms\.razor$/.test(f)), JSON.stringify(sum));
    assert.deepStrictEqual(differences(), [], 'Typing writes nothing.');
    izzyRuns.length = 0;
    const r = await review('tpl:legal', values, true);
    assert.ok(r.files.some((f) => /Terms\.razor$/.test(f.path) && f.kind === 'new'), JSON.stringify(r.files));
    const applied = lastOf<{ created: string[] }>('applied');
    assert.ok(applied?.created.some((f) => /Terms\.razor$/.test(f)), JSON.stringify(applied));
    assert.ok(izzyRuns.some((a) => a[0] === 'add' && a[1] === 'page' && a[2] === 'legal' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join('\n'));
    assert.ok(differences().some((d) => /^added .*Terms\.razor$/.test(d)), differences().join(', '));
    // izzy is asked again after Apply: the app has a legal page now, and the list's check says so.
    const after = await until(() => lastOf<{ templates?: AddView['templates'] }>('app')?.templates?.find((t) => t.id === 'legal')?.has?.length);
    assert.ok(after, 'Legal is in the app.');
    await fromAddPage({ type: 'undo' });
    assert.deepStrictEqual(lastOf<{ done: boolean }>('undone'), { type: 'undone', done: true });
    assert.deepStrictEqual(differences(), [], 'Undo puts the app back.');
  });

  test('Blocks: each an item under Blocks by name, the place as --into or --at, izzy’s heading warning, Hero applied with --expect and undone', async () => {
    // Catalog › Blocks opens the page on Hero the first time.
    await vscode.commands.executeCommand('izzy.catalog', { kind: 'blocks' });
    assert.strictEqual((await until(() => lastOf<{ item: string }>('item'))).item, 'blk:hero');
    const view = await ready('blk:hero');
    const ids = (view.blocks ?? []).map((b) => b.id);
    assert.ok(['hero', 'features', 'pricing', 'testimonials', 'team', 'faq', 'articles', 'signup', 'contact', 'empty-state', 'footer', 'cookies'].every((x) => ids.includes(x)), `izzy’s blocks: ${ids.join(', ')}`);
    assert.deepStrictEqual(ids, [...ids].sort((a, b) => view.blocks!.find((x) => x.id === a)!.name.localeCompare(view.blocks!.find((x) => x.id === b)!.name)), 'By name.');
    // The list ends with the blocks, each with its tags and its own settings.
    const listed = view.items.map((x) => x.id);
    assert.deepStrictEqual(listed.slice(-ids.length), ids.map((x) => `blk:${x}`), listed.join(', '));
    assert.ok(view.items.filter((x) => x.id.startsWith('blk:')).every((x) => x.group === 'Blocks' && x.tags?.length), JSON.stringify(view.items));
    assert.ok(view.settings['blk:hero']?.HeadingLevel && view.settings['blk:footer']?.Into, 'Each block’s settings are its item’s.');
    assert.ok(view.app!.layoutFiles?.includes('Components/Layout/MainLayout.razor'), JSON.stringify(view.app!.layoutFiles));

    // A picture for each layout, at izzy's size; none for a block with one look.
    const cta = view.blocks!.find((x) => x.id === 'cta')!;
    const looks = cta.settings.Layout['x-pictures']!;
    assert.deepStrictEqual(Object.keys(looks), cta.settings.Layout.enum, JSON.stringify(looks));
    assert.ok(looks.Split.light !== cta.picture!.light && looks.Split.light2x && looks.Split.dark2x && looks.Split.width === cta.picture!.width, JSON.stringify(looks.Split));
    assert.ok(Object.values(view.blocks!.find((x) => x.id === 'team')!.settings).every((s) => !s['x-pictures']));

    // The commands as the page sends them: an emptied text is sent empty; a line is --at; a layout is --into.
    const command = async (id: string, values: Record<string, unknown>) => {
      posted.length = 0;
      await fromAddPage({ type: 'values', item: `blk:${id}`, values, preview: false });
      return lastOf<{ text: string }>('command')?.text ?? '';
    };
    assert.match(await command('hero', { SecondaryText: '', HeadingLevel: '1' }), /izzy add block hero --secondary-text (''|"") --heading-level 1$/);
    assert.match(await command('hero', { Eyebrow: 'New', EyebrowVariant: 'Text' }), /izzy add block hero --eyebrow New --eyebrow-variant Text$/);
    assert.match(await command('pricing', { Into: 'Components/Pages/Home.razor', __line: '3' }), /izzy add block pricing --at Components\/Pages\/Home\.razor:3$/);
    assert.match(await command('footer', { ShowBrand: false, Into: 'Components/Layout/MainLayout.razor' }), /izzy add block footer --show-brand false --into Components\/Layout\/MainLayout\.razor$/);

    // Footer in a layout that has no footer, then in one that has: izzy refuses until it's told to replace it.
    const LAYOUT = 'Components/Layout/MainLayout.razor';
    const footer = async (values: Record<string, unknown>) => {
      await wait(500);
      posted.length = 0;
      await fromAddPage({ type: 'values', item: 'blk:footer', values: { Into: LAYOUT, ...values }, preview: true });
      return until(() => lastOf<{ changed?: string[]; warnings?: string[]; error?: string; details?: { id: string | null; path?: string }[] }>('summary'));
    };
    assert.ok((await footer({})).changed?.includes(LAYOUT));
    const layout = read(LAYOUT)!;
    fs.writeFileSync(file(LAYOUT), layout.replace('</AppMain>', '</AppMain>\n    <AppFooter>Old</AppFooter>'));
    const there = await footer({});
    assert.ok(there.error && there.details?.some((d) => d.id === 'footer-exists' && d.path === LAYOUT), `The page knows it by its id: ${JSON.stringify(there)}`);
    assert.match(await command('footer', { Into: LAYOUT, Overwrite: true }), /--into Components\/Layout\/MainLayout\.razor --overwrite$/);
    await review('blk:footer', { Into: LAYOUT, Overwrite: true }, true);
    const replaced = read(LAYOUT)!;
    assert.ok(replaced.split('<AppFooter').length === 2 && !replaced.includes('>Old<'), replaced);
    await fromAddPage({ type: 'undo' });
    assert.ok(read(LAYOUT)!.includes('<AppFooter>Old</AppFooter>'), 'Undo brings the old footer back.');
    fs.writeFileSync(file(LAYOUT), layout);
    assert.deepStrictEqual(differences(), []);

    // Hero on Home.razor: izzy's preview warns about a second level-1 heading, which the page puts by Heading level.
    await wait(1000);
    posted.length = 0;
    await fromAddPage({ type: 'values', item: 'blk:hero', values: { HeadingLevel: '1' }, preview: true });
    const hero = await until(() => lastOf<{ changed?: string[]; warnings?: string[]; error?: string }>('summary'));
    assert.ok(hero.changed?.some((f) => /Home\.razor$/.test(f)) && hero.warnings?.some((w) => /HeadingLevel|--heading-level/.test(w)), JSON.stringify(hero));

    // Hero into Reports.razor: the review, Apply with --expect, Undo, which also removes the folder it made.
    const values = { Into: 'Components/Pages/Reports.razor' };
    izzyRuns.length = 0;
    const r = await review('blk:hero', values, true);
    assert.ok(r.files.some((f) => /Reports\.razor$/.test(f.path) && f.kind === 'changed'), JSON.stringify(r.files));
    assert.ok(izzyRuns.some((a) => a[0] === 'add' && a[1] === 'block' && a[2] === 'hero' && a.includes('--into') && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join('\n'));
    const applied = differences();
    assert.ok(applied.includes('changed Components/Pages/Reports.razor') && applied.includes('changed .izzy/items.json'), applied.join(', '));
    assert.ok(applied.some((d) => d.startsWith('added folder ')), `Hero makes a folder, to check that Undo removes it: ${applied.join(', ')}`);
    await fromAddPage({ type: 'undo' });
    assert.deepStrictEqual(lastOf<{ done: boolean }>('undone'), { type: 'undone', done: true });
    assert.deepStrictEqual(differences(), [], 'Undo puts the app back.');
  });

  test('After Apply a block’s page is shown in the tab it has: no second one', async () => {
    const uri = vscode.Uri.file(file('Components/Pages/Reports.razor'));
    const isIt = (t: vscode.Tab) => t.input instanceof vscode.TabInputText && /[\\/]Reports\.razor$/i.test(t.input.uri.fsPath);
    const where = () => vscode.window.tabGroups.all.filter((g) => g.tabs.some(isIt)).map((g) => g.viewColumn);
    const closeIt = async () => { for (const t of vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter(isIt)) { await vscode.window.tabGroups.close(t); } };
    const add = async () => { await review('blk:hero', { Into: 'Components/Pages/Reports.razor' }, true); await wait(1500); };
    const undo = async () => { await fromAddPage({ type: 'undo' }); assert.deepStrictEqual(differences(), []); };
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    try {
      // The page is behind the Add page, in the same group: left there.
      await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.One, preview: false });
      await vscode.commands.executeCommand('izzy.catalog', { kind: 'blocks' });
      await ready('blk:hero');
      const own = await until(() => addPanelColumn());
      assert.deepStrictEqual(where(), [own], 'The two share a group.');
      await add();
      assert.deepStrictEqual(where(), [own], 'No second tab beside.');
      await undo();
      // In another group: shown there.
      await closeIt();
      await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.Beside, preview: false });
      const other = await until(() => where()[0]);
      assert.notStrictEqual(other, own);
      await add();
      assert.deepStrictEqual(where(), [other]);
      await undo();
      // Its Open button goes to the same tab.
      await fromAddPage({ type: 'openFile', path: 'Components/Pages/Reports.razor' });
      assert.deepStrictEqual(where(), [other]);
      // Not open: one tab, beside.
      await closeIt();
      await add();
      assert.strictEqual(where().length, 1);
      assert.notStrictEqual(where()[0], own);
      await undo();
    } finally { await vscode.commands.executeCommand('workbench.action.closeAllEditors'); }
  });

  test('Catalog › Pages and Blocks open on the one last used (the first template at first); Add… on the last item; the tab says which', async () => {
    await vscode.commands.executeCommand('izzy.catalog', { kind: 'pages' });
    // The first time: izzy's first page template, once izzy has listed them.
    const first = await until(() => { const i = lastOf<{ item: string }>('item')?.item; return i && i !== 'tpl:' ? i : undefined; }, 60_000);
    assert.match(first, /^tpl:[a-z]/);
    assert.strictEqual(addPanelTitle(), 'Catalog · Pages');
    await fromAddPage({ type: 'item', item: 'tpl:legal' });
    await vscode.commands.executeCommand('izzy.newComponent');
    await until(() => lastOf<{ item: string }>('item')?.item === 'razor' || undefined);
    assert.match(addPanelTitle() ?? '', /^Add · /);
    await vscode.commands.executeCommand('izzy.catalog', { kind: 'blocks' });
    await until(() => lastOf<{ item: string }>('item')?.item === 'blk:hero' || undefined);
    assert.strictEqual(addPanelTitle(), 'Catalog · Blocks');
    closeAdd();
    posted.length = 0;
    await vscode.commands.executeCommand('izzy.add');
    assert.strictEqual((await until(() => lastOf<{ item: string }>('item'))).item, 'blk:hero');
    posted.length = 0;
    await vscode.commands.executeCommand('izzy.catalog', { kind: 'pages' });
    assert.strictEqual((await until(() => lastOf<{ item: string }>('item'))).item, 'tpl:legal');
  });

  test('A block made for a newer IzzyBlazor than the app has: izzy’s warning with its fix, and the update reviewed from the page', async () => {
    const PROJECT = 'SuperCRM.csproj', now = read(PROJECT)!;
    const version = /Include="IzzyBlazor" Version="([^"]+)"/.exec(now)![1];
    const values = { Into: 'Components/Pages/Reports.razor' };
    type Older = { details?: { id: string | null; message: string; fix?: { args: string[] } }[] };
    const older = async () => {
      // Asked again when the page's own values took its place.
      for (let i = 0; i < 5; i++) {
        posted.length = 0;
        await fromAddPage({ type: 'values', item: 'blk:contact', values, preview: true });
        const s = await until(() => lastOf<Older & { key: string }>('summary'), 6_000).catch(() => undefined);
        if (s?.key === JSON.stringify(values)) { return s.details?.find((d) => d.id === 'package-older'); }
      }
      throw new Error(`izzy didn't answer. ${shownText()}`);
    };
    await vscode.commands.executeCommand('izzy.newPage');
    await fromAddPage({ type: 'item', item: 'blk:contact' });
    await ready('blk:contact');
    await wait(500);
    assert.strictEqual(await older(), undefined, 'The app is up to date.');

    fs.writeFileSync(file(PROJECT), now.replace(`Version="${version}"`, 'Version="0.1.0-alpha.46"'));
    const d = await older();
    // The words the page takes off, since it has a button for them.
    assert.match(d?.message ?? '', /^contact: it's made for IzzyBlazor .* Update IzzyBlazor first: /);
    const to = d!.fix!.args[d!.fix!.args.indexOf('--to') + 1];
    assert.strictEqual(to, version);
    answer([/^IzzyBlazor \d.*Apply\?$/, 'Apply']);
    posted.length = 0;
    await fromAddPage({ type: 'update', to });
    assert.ok(lastOf('updated'), shownText());
    assert.ok(read(PROJECT)!.includes(`Include="IzzyBlazor" Version="${version}"`), `${read(PROJECT)}\n${shownText()}`);
    assert.strictEqual(await older(), undefined, 'Updated, so izzy has nothing to say.');
  });

  test('Page layouts: a group in Catalog › Pages with New Blank Page’s settings, izzy’s tier, the command, applied with --expect and undone', async () => {
    await vscode.commands.executeCommand('izzy.newPage');
    await fromAddPage({ type: 'item', item: 'lay:record-tabs' });
    assert.strictEqual(addPanelTitle(), 'Catalog · Pages');
    const view = await ready('lay:record-tabs');
    const lays = view.items.filter((x) => x.id.startsWith('lay:'));
    assert.ok(lays.length >= 11 && lays.every((x) => x.group === 'Page layouts' && x.tags?.length), JSON.stringify(lays));
    // Free or a free account: izzy says which, and the page asks to sign in from that.
    assert.ok(view.layouts!.every((x) => (x.tier === 'free' ? undefined : x.tier) === lays.find((y) => y.id === `lay:${x.id}`)?.tier), JSON.stringify(lays));
    assert.deepStrictEqual(lays.map((x) => x.id), view.layouts!.map((x) => `lay:${x.id}`));
    assert.ok(view.layouts!.every((x) => x.picture?.light && x.picture.width && x.docs && x.summary), JSON.stringify(view.layouts!.map((x) => [x.id, x.picture])));
    // The form is New Blank Page's: a setting izzy adds to one only would be missing from it.
    for (const x of lays) { assert.deepStrictEqual(Object.keys(view.settings[x.id]!).sort(), Object.keys(view.settings.page!).sort(), x.id); }
    assert.ok(view.settings['lay:record-tabs']!.Name['x-required'], 'Name is required.');

    await wait(500);
    posted.length = 0;
    const values = { Name: 'OrderRecord', Title: 'Order', Description: 'One order', Nav: true };
    await fromAddPage({ type: 'values', item: 'lay:record-tabs', values, preview: true });
    assert.match(lastOf<{ text: string }>('command')?.text ?? '', /izzy add layout record-tabs --name OrderRecord --title Order --description ('|")One order('|") --nav( true)?$/);
    const sum = await until(() => lastOf<{ created?: string[]; error?: string }>('summary'));
    assert.ok(sum.created?.includes('Components/Pages/OrderRecord.razor'), JSON.stringify(sum));
    izzyRuns.length = 0;
    await review('lay:record-tabs', values, true);
    assert.ok(izzyRuns.some((a) => a[0] === 'add' && a[1] === 'layout' && a[2] === 'record-tabs' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join('\n'));
    const page = read('Components/Pages/OrderRecord.razor') ?? '';
    assert.ok(/<Tabs/.test(page) && /Title="Order" Description="One order"/.test(page) && /<Skeleton/.test(page), page);
    await fromAddPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo puts the app back.');
  });

  test('Catalog › Components: izzy’s list and a component’s API, Where it goes from the cursor, @code refused, Insert into the editor, Recent', async () => {
    const REPORTS = 'Components/Pages/Reports.razor';
    const text = read(REPORTS)!;
    const lineOf = (re: RegExp) => text.split(/\r?\n/).findIndex((l) => re.test(l)) + 1;
    const markup = lineOf(/^<Column\b/), code = lineOf(/^@code\s*\{/) + 2, inTag = lineOf(/^\s+ChangeStatus=/);
    assert.ok(markup > 0 && code > 2 && inTag > 0, 'Reports.razor should have a <Column>, a Stat over several lines and an @code block.');
    const doc = await vscode.workspace.openTextDocument(file(REPORTS));
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(markup - 1, 0, markup - 1, 0);
    await vscode.commands.executeCommand('izzy.catalog', { kind: 'components' });
    const view = await until(() => { const v = lastOf<{ view: AddView }>('state')?.view; return v?.components ? v : undefined; }, 60_000);
    assert.strictEqual(addPanelTitle(), 'Catalog · Components');
    assert.strictEqual(lastOf<{ item: string }>('item')?.item, 'cmp:button', 'The first time, Button.');
    // izzy list's order: its categories as the site has them, Layout first.
    assert.ok(view.components!.length > 100, `izzy’s components: ${view.components!.length}`);
    assert.strictEqual(view.components![0].category, 'Layout');
    assert.deepStrictEqual(view.target, { file: REPORTS, line: markup }, 'Where it goes starts at the cursor.');
    // A component's API, asked for as it's picked.
    await fromAddPage({ type: 'component', id: 'button' });
    const info = (await until(() => lastOf<{ component: { id: string; parameters: { properties: Record<string, unknown> }; events: { name: string }[] } }>('component'))).component;
    assert.ok('Variant' in info.parameters.properties && info.events.some((e) => e.name === 'OnClick'), 'Button’s options and events.');
    const preview = async (line: number) => {
      posted.length = 0;
      await fromAddPage({ type: 'cmpPreview', id: 'button', file: REPORTS, line });
      // The answer for this line: one for the line before can still arrive late.
      return (await until(() => { const a = lastOf<{ preview: { line: number; text?: string; error?: string; movedOut?: string; command: string } }>('cmpPreview'); return a && (a.preview.line === line || a.preview.movedOut) ? a : undefined; }, 60_000)).preview;
    };
    const p = await preview(markup);
    assert.match(p.text ?? '', /^<Button\b/);
    assert.match(p.command, new RegExp(`add component button --at ${REPORTS}:${markup}$`));
    // izzy refuses a line in @code, with its sentence (hand-off 56).
    const refused = await preview(code);
    assert.ok(!refused.text && /@code/.test(refused.error ?? ''), JSON.stringify(refused));
    const moved = await preview(inTag);
    assert.strictEqual(moved.movedOut, 'Stat', 'A line inside a tag’s attributes goes below the tag.');
    assert.ok(moved.line > inTag);
    // Insert: into the editor's buffer, not the file on disk; Ctrl+Z takes it back.
    posted.length = 0;
    await fromAddPage({ type: 'cmpInsert', id: 'button', file: REPORTS, line: markup });
    const done = await until(() => lastOf<{ done: boolean; recent: string[]; line: number }>('cmpInserted'), 60_000);
    assert.ok(done.done, shownText());
    assert.match(doc.lineAt(markup - 1).text, /^<Button\b/);
    assert.strictEqual(done.recent[0], 'button', 'Button goes first in Recent.');
    assert.deepStrictEqual(differences(), [], 'Nothing is saved.');
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    assert.strictEqual(doc.getText(), text);
  });

  test('a folder right-clicked in the Explorer fills in Folder', async () => {
    const folder = vscode.Uri.file(file('Components/Pages'));
    await vscode.commands.executeCommand('izzy.newPage', folder);
    const item = await until(() => lastOf<{ initial?: Record<string, unknown> }>('item'));
    assert.deepStrictEqual(item.initial, { Folder: 'Components/Pages' });
  });

  test('CRUD: izzy’s models with their modes and reasons, each model’s own defaults, one page alone, Apply and Undo', async () => {
    await vscode.commands.executeCommand('izzy.addCrudGrid');
    const view = await ready('crudGrid');
    assert.strictEqual((lastOf<{ item: string }>('item'))?.item, 'crudGrid');
    const models = view.crud!.models;
    // izzy's list (add crud --help --json), with the columns the page offers.
    for (const n of ['Note', 'UserRow', 'CompanyLogo']) { assert.ok(models.some((m) => m.name === n), `izzy’s models: ${models.map((m) => m.name).join(', ')}`); }
    const userRow = models.find((m) => m.name === 'UserRow')!;
    assert.deepStrictEqual(userRow.modes, ['Pages'], 'UserRow’s key is typed by people: Pages only.');
    assert.match(userRow.note ?? '', /typed by people/);
    assert.ok(models.find((m) => m.name === 'Note')!.columns?.some((c) => c.name === 'Title' && c.searchable), 'The columns come with the model.');
    assert.ok(view.account.signedIn, 'The tests need izzy signed in.');

    // Each model's own settings: UserRow has no DbSet, so izzy's store for it is Memory; Note's is Ef.
    const settingsOf = async (model: string) => {
      posted.length = 0;
      await fromAddPage({ type: 'crudModel', model });
      return lastOf<{ settings: Record<string, { default?: unknown }> }>('crudModel')!.settings;
    };
    assert.strictEqual((await settingsOf('UserRow')).Store.default, 'Memory');
    assert.strictEqual((await settingsOf('Note')).Store.default, 'Ef');

    // The command: the model's own defaults aren't sent; a changed choice is; one page alone is izzy's add page list.
    const command = async (values: Record<string, unknown>) => {
      await fromAddPage({ type: 'values', item: 'crudGrid', values, preview: false });
      return lastOf<{ text: string }>('command')!.text;
    };
    assert.match(await command({ Model: 'Note', Mode: 'Grid' }), /izzy add crud Note$/);
    assert.match(await command({ Model: 'Note', Mode: 'Grid', Store: 'Memory' }), /izzy add crud Note --store Memory$/);
    assert.match(await command({ Model: 'Note', Mode: 'Pages', Part: 'List' }), /izzy add page list Note$/);
    assert.match(await command({ Model: 'Note', Mode: 'Grid', Columns: ['Title,Body'], Search: ['none'] }), /--fields Title,Body --search none/);
    // Several at once (Pro): the models as words, each one's own choices as Model=value.
    const several = await command({ Models: ['Note', 'Deal'], Mode: 'Grid', Columns: ['Note=Title,Body'], Search: ['Deal=none'] });
    assert.match(several, /izzy add crud Note Deal /);
    assert.match(several, /--fields Note=Title,Body/);
    assert.match(several, /--search Deal=none/);
    assert.doesNotMatch(several, /--model|--route|--plural/, 'Nothing one model’s own is sent for all of them.');
    // A model's own address and words with several (hand-off 51): Model=value, once a model.
    const words = await command({ Models: ['Note', 'Deal'], Mode: 'Grid', Route: ['Deal=sales/deals'], Plural: ['Deal=Opportunities', 'Note=Jottings'], Singular: ['Deal=Opportunity'] });
    for (const f of ['--route Deal=sales/deals', '--plural Deal=Opportunities --plural Note=Jottings', '--singular Deal=Opportunity']) { assert.ok(words.includes(f), words); }

    // The link's icon: one name for one model, one entry with every model's own for several (izzy refuses a bare one there).
    assert.match(await command({ Model: 'Note', Mode: 'Grid', Icon: 'Bell' }), /izzy add crud Note --icon Bell$/);
    posted.length = 0;
    await fromAddPage({ type: 'icons' });
    assert.ok(lastOf<{ icons: { write: string }[] }>('icons')!.icons.some((i) => i.write === 'Lucide.Bell'), 'The picker gets izzy’s icons.');

    // An address another page has (hand-off 40): izzy's note on the model, and its preview refuses it until the address changes.
    assert.match(models.find((m) => m.name === 'Activity')?.note ?? '', /\/activities is already the route of .*Tasks\.razor: set Route/);
    // izzy's model list says which addresses are taken, per mode (hand-off 58): the page checks them before any preview.
    const taken = (n: string) => (models.find((m) => m.name === n) as { routeTaken?: { route: string; modes: string[] }[] } | undefined)?.routeTaken ?? [];
    assert.deepStrictEqual(taken('Activity').map((t) => [t.route, t.modes]), [['/activities', ['Grid', 'Pages']], ['/activities/{id}', ['Pages']]]);
    assert.deepStrictEqual(taken('Note').map((t) => [t.route, t.modes]), [['/notes/{id}', ['Pages']]]);
    // The page sends its own values as it draws, which cancels a preview still waiting: send again until one answers.
    const preview = async (values: Record<string, unknown>) => {
      for (let i = 0; ; i++) {
        posted.length = 0;
        await fromAddPage({ type: 'values', item: 'crudGrid', values, preview: true });
        const s = await until(() => lastOf<{ created?: string[]; error?: string }>('summary'), 10_000).catch((e) => { if (i < 4) { return undefined; } throw e; });
        if (s) { return s; }
      }
    };
    assert.match((await preview({ Model: 'Activity', Mode: 'Grid' })).error ?? '', /\/activities is already the route of .*Tasks\.razor\. Choose another --route/);
    const free = await preview({ Model: 'Activity', Mode: 'Grid', Route: 'activity-log' });
    assert.ok(!free.error && free.created?.length, JSON.stringify(free));
    // With several, the taken address is moved for Activity alone.
    const both = await preview({ Models: ['Note', 'Activity'], Mode: 'Grid', Route: ['Activity=activity-log'] });
    assert.ok(!both.error && both.created?.some((f) => /Note/.test(f)) && both.created?.some((f) => /Activit/.test(f)), JSON.stringify(both));
    const icons = await preview({ Models: ['Note', 'Activity'], Mode: 'Grid', Route: ['Activity=activity-log'], Icon: 'Note=Bell,Activity=Brands.GitHub' });
    assert.ok(!icons.error && icons.created?.length, JSON.stringify(icons));
    assert.deepStrictEqual(differences(), [], 'Previews write nothing.');

    // Apply: izzy writes with --expect; Undo puts the app back.
    izzyRuns.length = 0;
    await review('crudGrid', { Model: 'Note', Mode: 'Grid' }, true);
    const applied = lastOf<{ created: string[] }>('applied');
    assert.ok(applied?.created.some((f) => /Note.*\.razor$/.test(f)), JSON.stringify(applied));
    const changed = differences();
    assert.ok(changed.some((d) => /^added .*EfNoteStore\.cs$/.test(d)) && changed.includes('changed Program.cs'), changed.join(', '));
    assert.ok(izzyRuns.some((a) => a[0] === 'add' && a[1] === 'crud' && a[2] === 'Note' && a.includes('--expect')), izzyRuns.map((a) => a.join(' ')).join('\n'));
    await fromAddPage({ type: 'undo' });
    assert.deepStrictEqual(differences(), [], 'Undo leaves the app as it was.');
  });

  test('CRUD › The list: views, bulk actions, a board, import and sample data, each as izzy’s flag; what the pages have read back, a setting turned off, Undo', async () => {
    await vscode.commands.executeCommand('izzy.addCrudPages');
    const view = await ready('crudPages');
    // What the page's four settings offer comes from izzy's model list (hand-off 70).
    const columns = (v: AddView, n: string) => v.crud!.models.find((m) => m.name === n)!.columns! as unknown as { name: string; view?: string; bulk?: boolean; board?: boolean; values?: { name: string }[] }[];
    const stage = columns(view, 'Deal').find((c) => c.name === 'Stage')!;
    assert.ok(stage.view && stage.bulk && stage.board && stage.values?.some((x) => x.name === 'Won'), JSON.stringify(stage));
    assert.ok(!view.crud!.models.find((m) => m.name === 'Deal')!.made, 'The CRM kit’s own pages aren’t CRUD’s.');

    await until(() => lastOf('crudModel'));
    await fromAddPage({ type: 'crudModel', model: 'Deal' });
    const command = async (values: Record<string, unknown>) => {
      await fromAddPage({ type: 'values', item: 'crudPages', values, preview: false });
      return lastOf<{ text: string }>('command')!.text;
    };
    // The page sends its own values as it draws, which cancels a preview still waiting: send again until one answers.
    const preview = async (values: Record<string, unknown>) => {
      for (let i = 0; ; i++) {
        posted.length = 0;
        await fromAddPage({ type: 'values', item: 'crudPages', values, preview: true });
        const s = await until(() => lastOf<{ created?: string[]; error?: string }>('summary'), 10_000).catch((e) => { if (i < 4) { return undefined; } throw e; });
        if (s) { return s; }
      }
    };
    const deal = { Model: 'Deal', Mode: 'Pages', Route: 'zz-deals', Name: 'ZzDeals' };
    const list = { ...deal, Views: ['Open=Stage:Discovery+Qualified,All'], Bulk: ['Stage,Delete'], Board: ['Stage'], BoardAsk: ['Lost:Scope'], Import: ['Name'] };
    const text = await command(list);
    for (const f of [/--views \S*Open=Stage:Discovery\+Qualified,All/, /--bulk Stage,Delete/, /--board Stage/, /--board-ask Lost:Scope/, /--import Name/, /--mode Pages/]) { assert.match(text, f); }
    assert.match(await command({ Models: ['Deal', 'Note'], Mode: 'Pages', Bulk: ['Deal=Stage'], Board: ['Deal=Stage'] }), /izzy add crud Deal Note .*--bulk Deal=Stage --board Deal=Stage/);
    assert.match(await command({ Sample: true, Mode: 'Grid' }), /izzy add crud --sample$/);
    // The list alone names what people can do: izzy turns Add, Edit and Delete off without it.
    assert.match(await command({ ...deal, Part: 'List', Bulk: ['Delete'], Actions: 'View,Add,Edit,Delete' }), /izzy add page list Deal .*--actions View,Add,Edit,Delete/);

    // izzy takes them, and its refusal comes back as a sentence.
    const ok = await preview(list);
    assert.ok(!ok.error && ok.created?.length, JSON.stringify(ok));
    assert.match((await preview({ ...deal, Board: ['Name'] })).error ?? '', /--board/);
    const sample = await preview({ Sample: true, Mode: 'Grid' });
    assert.ok(sample.created?.some((f) => /Customer\.cs$/.test(f)), JSON.stringify(sample));
    assert.deepStrictEqual(differences(), [], 'Previews write nothing.');

    // Applied: the model list then says what the pages were made with, for the next run to start from.
    await review('crudPages', list, true);
    const made = await until(() => (lastOf<{ crud?: AddView['crud'] }>('app')?.crud?.models.find((m) => m.name === 'Deal') as { made?: Record<string, unknown> } | undefined)?.made, 60_000);
    assert.deepStrictEqual([made.name, made.board, String(made.bulk).toLowerCase()], ['ZzDeals', 'Stage', 'stage,delete'], JSON.stringify(made));
    // The next run turns the board off and keeps the rest.
    const off = await preview({ ...deal, Board: ['none'] });
    assert.ok(!off.error, JSON.stringify(off));
    // The pages izzy made are there: said before the review, then reviewed as changed files, and Undo puts them back.
    const index = 'Components/Pages/ZzDeals/Index.razor';
    assert.ok((off as { conflicts?: string[] }).conflicts?.includes(index), JSON.stringify(off));
    const first = read(index)!;
    const again = await review('crudPages', { ...deal, Board: ['none'] }, true);
    assert.ok(again.files.some((x) => x.path === index && x.kind === 'changed'), JSON.stringify(again.files));
    assert.ok(izzyRuns.some((r) => r.includes('--overwrite') && r.includes('--expect')), 'Written with --overwrite and --expect.');
    assert.ok(/board/i.test(first) && read(index) !== first, 'The board is gone from the list page.');
    await fromAddPage({ type: 'undo' });
    assert.strictEqual(read(index), first, 'Undo puts the page back as the first run made it.');
    await reset();
  });

  test('CRUD Pages opens the same page on Pages; a model’s .cs file picks that model', async () => {
    await vscode.commands.executeCommand('izzy.addCrudPages', vscode.Uri.file(file('Data/Note.cs')));
    const item = await until(() => lastOf<{ item: string; initial?: Record<string, unknown> }>('item'));
    assert.deepStrictEqual([item.item, item.initial], ['crudPages', { ModelPath: 'Data/Note.cs' }]);
    assert.deepStrictEqual(differences(), [], 'Opening writes nothing.');
  });
});
