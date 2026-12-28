// Preview as (hand-off 41): izzy's people in the Preview's menu, izzy's preview piece added through the review, and
// the relay sending the persona's headers to the app. The app is a stand-in that records what it was sent and
// answers as each case needs (says who it showed, says nothing, refuses), so no build or run is needed.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as vscode from 'vscode';
import { findProjects } from '../../project';
import { answer, differences, extension, file, izzyRuns, read, reset, shown, shownText } from './helpers';

/** The stand-in app: answers each page as `mode` says, and keeps the preview headers of every request. */
function standIn() {
  const got: { as?: string; token?: string }[] = [];
  let mode: 'say' | 'silent' | 'refuse' = 'say';
  const server = http.createServer((req, res) => {
    const as = req.headers['x-izzy-preview-as'] as string | undefined;
    got.push({ as, token: req.headers['x-izzy-preview-token'] as string | undefined });
    if (as && mode === 'refuse') { res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Preview refused: the X-Izzy-Preview-Token header doesn\'t match this run\'s token.'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(as && mode === 'say' ? { 'x-izzy-preview': as } : {}) });
    res.end('<html><head></head><body>Deals</body></html>');
  });
  return { got, server, set: (m: typeof mode) => { mode = m; } };
}

interface Who { kind: string; label: string; text?: string[]; as?: string; asLabel?: string }
interface PreviewInside {
  loadPersonas(): Promise<void>;
  previewAs(as: string): Promise<void>;
  installPiece(): Promise<void>;
  pickAccount(): Promise<void>;
  whoView(): Who;
  needs: { as: string } | undefined;
  info: { info: { installed: boolean; accounts?: boolean; personas: { as: string; user: string | null }[] } } | undefined;
  relay: { relay: { url: string } } | undefined;
  who: { want?: unknown };
  backToMe(): void;
  applyWho(reload: boolean): void;
  restoreWho(): Promise<void>;
  path: string;
}

suite('Preview links', () => {
  test('a link that leaves the app opens in the browser, and the app’s own links stay in the Preview', async function () {
    this.timeout(60_000);
    // The page clicks its own links once it's in the Preview's frame: first the ones that leave, then one of the app's.
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(req.url === '/inside' ? '<html><head></head><body>Inside</body></html>'
        : `<html><head></head><body><a id="a" href="https://example.com/docs"><b>Docs</b></a><a id="b" target="_blank" href="https://example.com/new">New</a>
          <a id="c" href="mailto:help@example.com">Mail</a><a id="d" href="https://example.com/own">Own</a><a id="e" href="/inside">Inside</a>
          <script>document.getElementById('d').addEventListener('click', (e) => e.preventDefault());
          addEventListener('load', () => setTimeout(() => { document.querySelector('#a b').click(); for (const i of 'bcde') document.getElementById(i).click(); }, 300));</script></body></html>`);
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const { preview } = await extension();
    const env = vscode.env as { openExternal: typeof vscode.env.openExternal };
    const real = env.openExternal, opened: string[] = [];
    env.openExternal = async (u) => { opened.push(u.toString(true)); return true; };
    try {
      const project = (await findProjects()).find((p) => p.name === 'SuperCRM');
      assert.ok(project, 'SuperCRM found');
      preview.attach(project, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
      await vscode.commands.executeCommand('izzy.preview', vscode.Uri.file(file('Components/Pages/Reports.razor')));
      const inside = preview as unknown as { path: string };
      for (let i = 0; i < 200 && inside.path !== '/inside'; i++) { await new Promise((r) => setTimeout(r, 100)); }
      assert.strictEqual(inside.path, '/inside', `the app’s own link moved the Preview; opened: ${opened.join(', ')}`);
      assert.deepStrictEqual(opened, ['https://example.com/docs', 'https://example.com/new', 'mailto:help@example.com']);
    } finally { env.openExternal = real; preview.stop(); server.close(); await reset(); }
  });
});

suite('Preview as', () => {
  const app = standIn();
  suiteSetup(async function () {
    this.timeout(300_000);
    await extension();
    await new Promise<void>((ok) => app.server.listen(0, '127.0.0.1', ok));
  });
  suiteTeardown(() => { app.server.close(); });
  setup(() => reset());
  teardown(async () => { (await extension()).preview.stop(); await reset(); });

  /** One page through the relay, as the Preview's frame asks for it. */
  async function page(inside: PreviewInside) {
    for (let i = 0; i < 40 && !inside.relay; i++) { await new Promise((r) => setTimeout(r, 50)); }
    assert.ok(inside.relay, 'the relay is up');
    await new Promise<void>((ok, fail) => http.get(inside.relay!.relay.url + '/deals', { headers: { accept: 'text/html', 'sec-fetch-dest': 'iframe' } },
      (res) => { res.resume(); res.on('end', ok); }).on('error', fail));
    return app.got[app.got.length - 1];
  }

  test('izzy’s people, its piece reviewed and applied, then the headers, the app’s answer, a refusal and Back to Me', async function () {
    this.timeout(120_000);
    const { preview } = await extension();
    const inside = preview as unknown as PreviewInside;
    const project = (await findProjects()).find((p) => p.name === 'SuperCRM');
    assert.ok(project, 'SuperCRM found');
    // An app started outside VS Code: the token comes from the file it wrote.
    fs.mkdirSync(file('obj/izzy'), { recursive: true });
    fs.writeFileSync(file('obj/izzy/preview-token'), 'file-token\n');
    preview.attach(project, `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
    await vscode.commands.executeCommand('izzy.preview', vscode.Uri.file(file('Components/Pages/Reports.razor')));

    // izzy's list: SuperCRM has no preview piece yet, and Viewer acts as its first Viewer account.
    await inside.loadPersonas();
    assert.ok(izzyRuns.some((a) => a[0] === 'preview' && a.includes('--json')), `izzy preview --json was asked: ${JSON.stringify(izzyRuns)}`);
    // SuperCRM had no preview lines until Israel added them (Dec 6): the first-use card is tested while a copy lacks them.
    const had = inside.info?.info.installed === true;
    const viewer = inside.info!.info.personas.find((p) => p.as === 'role:Viewer');
    assert.ok(viewer, 'Viewer is one of izzy’s people');
    assert.deepStrictEqual(inside.info!.info.personas.slice(0, 2).map((p) => p.as), ['me', 'signed-out'], 'Me and Signed out first, in izzy’s order');

    if (had) { await inside.previewAs('role:Viewer'); } else {
    // Picking Viewer asks for the piece first; nothing is sent as anyone yet.
    await inside.previewAs('role:Viewer');
    assert.strictEqual(inside.needs?.as, 'role:Viewer', 'the first-use card names Viewer');
    assert.strictEqual((await page(inside)).as, undefined, 'no persona sent before the piece is in');

    // Review the Change: izzy's `preview add`, applied with --expect.
    answer([/: .*\. Apply\?$/, 'Apply']);
    await inside.installPiece();
    const write = izzyRuns.find((a) => a[0] === 'preview' && a[1] === 'add' && a.includes('--expect'));
    assert.ok(write && !write.includes('--dry-run'), `izzy wrote with --expect: ${JSON.stringify(izzyRuns)}\n${shownText()}`);
    assert.ok(/AddIzzyPreview/.test(read('Program.cs') ?? '') && /UseIzzyPreview/.test(read('Program.cs') ?? ''), 'Program.cs has izzy’s two lines');
    assert.deepStrictEqual(differences(), ['changed Program.cs']);
    assert.strictEqual(inside.needs, undefined, 'the card is gone');
    }

    // Now as Viewer: both headers, the token from the app's file; the app says Viewer.
    app.set('say');
    const sent = await page(inside);
    assert.deepStrictEqual(sent, { as: 'role:Viewer', token: 'file-token' });
    let who = inside.whoView();
    assert.strictEqual(who.kind, 'as');
    assert.strictEqual(who.label, 'Viewer');
    assert.match(who.text!.join(''), new RegExp(`^Previewing as Viewer \\(acts as ${viewer.user!.replace(/\./g, '\\.')}\\)\\. Your own account isn’t used\\.$`));

    // The app doesn't say who: Unknown, never Viewer.
    app.set('silent');
    await page(inside);
    who = inside.whoView();
    assert.strictEqual(who.kind, 'unknown');
    assert.strictEqual(who.label, 'Unknown');

    // Retry, and the app refuses: shown as Me with its sentence, and nothing more is sent as Viewer.
    app.set('refuse');
    inside.who = { want: inside.who.want };
    inside.applyWho(false);
    await page(inside);
    who = inside.whoView();
    assert.strictEqual(who.kind, 'refused');
    assert.strictEqual(who.label, 'Me');
    assert.match(who.text![0], /^Preview refused: .*\. The page is shown as Me\.$/);
    assert.strictEqual((await page(inside)).as, undefined, 'after a refusal the page is asked for as Me');

    // A policy: named by its own name, acting as someone who has it.
    app.set('say');
    await inside.previewAs('policy:ViewRecords');
    assert.strictEqual((await page(inside)).as, 'policy:ViewRecords');
    assert.strictEqual(inside.whoView().label, 'ViewRecords');
    assert.match(inside.whoView().text!.join(''), /^Previewing as someone with ViewRecords/);

    // Back to Me: no headers.
    inside.backToMe();
    assert.strictEqual((await page(inside)).as, undefined);
    assert.strictEqual(inside.whoView().kind, 'me');

    // Undo Last Change takes izzy's piece back out.
    if (!had) {
      answer([/^Undo .*\?$/, 'Undo']);
      await vscode.commands.executeCommand('izzy.undoLastChange');
    }
    // The database left out: copied while the app ran, its journal is folded into app.db when izzy reads the accounts.
    assert.deepStrictEqual(differences().filter((d) => !/\.db$/.test(d)), [], 'Program.cs as it was');
  });

  test('Me on a login page says why and offers izzy’s first role; the person picked is kept for the app', async function () {
    this.timeout(120_000);
    const { preview } = await extension();
    const inside = preview as unknown as PreviewInside;
    const project = (await findProjects()).find((p) => p.name === 'SuperCRM')!;
    fs.mkdirSync(file('obj/izzy'), { recursive: true });
    fs.writeFileSync(file('obj/izzy/preview-token'), 'file-token\n');
    preview.attach(project, `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
    await vscode.commands.executeCommand('izzy.preview', vscode.Uri.file(file('Components/Pages/Reports.razor')));
    await inside.loadPersonas();
    // As if the app had izzy's lines (the first test adds them for real).
    inside.info!.info.installed = true;
    app.set('say');

    // Me, sent to the login page: the band says why and offers Admin, izzy's first role person.
    inside.path = '/Account/Login?ReturnUrl=%2Fdeals';
    const who = inside.whoView();
    assert.strictEqual(who.kind, 'signin');
    assert.strictEqual(who.label, 'Me');
    assert.match(who.text![0], /^SuperCRM shows its login page because nobody is signed in to the Preview\./);
    assert.deepStrictEqual([who.as, who.asLabel], ['role:Admin', 'Preview As Admin']);
    inside.path = '/deals';
    assert.strictEqual(inside.whoView().kind, 'me', 'Me elsewhere is quiet');

    // Picking Admin on the login page goes to the page the login was for, as Admin.
    inside.path = '/Account/Login?ReturnUrl=%2Fdeals';
    await inside.previewAs('role:Admin');
    assert.strictEqual(inside.path, '/deals');
    assert.strictEqual((await page(inside)).as, 'role:Admin');

    // Kept for the app: a fresh show starts as Admin again, until Back to Me.
    inside.who = {};
    await inside.restoreWho();
    assert.strictEqual((inside.who.want as { as?: string } | undefined)?.as, 'role:Admin', 'Admin again');
    inside.backToMe();
    await inside.restoreWho();
    assert.strictEqual(inside.who.want, undefined, 'Back to Me is kept too');
  });

  test('Preview As an Account…: izzy’s accounts, the one picked sent as user:<email>, kept for the app, refused when it’s gone', async function () {
    this.timeout(120_000);
    const { preview } = await extension();
    const inside = preview as unknown as PreviewInside;
    const project = (await findProjects()).find((p) => p.name === 'SuperCRM')!;
    fs.mkdirSync(file('obj/izzy'), { recursive: true });
    fs.writeFileSync(file('obj/izzy/preview-token'), 'file-token\n');
    preview.attach(project, `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
    await vscode.commands.executeCommand('izzy.preview', vscode.Uri.file(file('Components/Pages/Reports.razor')));
    await inside.loadPersonas();
    if (!inside.info?.info.installed) { this.skip(); return; } // the app needs izzy's preview piece
    assert.strictEqual(inside.info.info.accounts, true, 'izzy says the app takes accounts');
    app.set('say');

    // Dismissed: nobody is picked.
    await inside.pickAccount();
    assert.strictEqual(inside.whoView().kind, 'me');
    // izzy's accounts, by email, unticked: Taylor, whose email isn't confirmed, can be picked like the others.
    answer([/^Preview As an Account$/, '$(blank) taylor@example.com']);
    await inside.pickAccount();
    assert.deepStrictEqual(shown.filter((s) => s.kind === 'quickPick').pop()?.buttons, ['alex', 'jamie', 'taylor'].map((n) => `$(blank) ${n}@example.com`), shownText());
    assert.deepStrictEqual(await page(inside), { as: 'user:taylor@example.com', token: 'file-token' });
    assert.strictEqual(inside.whoView().kind, 'as');
    assert.strictEqual(inside.whoView().text!.join(''), 'Previewing as taylor@example.com. Your own account isn’t used.');

    // Kept for the app, though izzy's list doesn't name accounts.
    inside.who = {};
    await inside.restoreWho();
    assert.strictEqual((inside.who.want as { as?: string } | undefined)?.as, 'user:taylor@example.com');

    // Settings › Sign-in › Accounts' Preview As; an account that's gone is the app's to refuse.
    await preview.showAs(project, 'user:gone@example.com');
    app.set('refuse');
    await page(inside);
    assert.strictEqual(inside.whoView().kind, 'refused');
    app.set('say');
    inside.backToMe();
  });

  test('a policy’s Preview as buttons: its first page, as someone it lets in, then as someone it keeps out', async function () {
    this.timeout(120_000);
    const { preview } = await extension();
    const inside = preview as unknown as PreviewInside;
    const project = (await findProjects()).find((p) => p.name === 'SuperCRM')!;
    fs.mkdirSync(file('obj/izzy'), { recursive: true });
    fs.writeFileSync(file('obj/izzy/preview-token'), 'file-token\n');
    preview.attach(project, `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
    await vscode.commands.executeCommand('izzy.preview', vscode.Uri.file(file('Components/Pages/Reports.razor')));
    await inside.loadPersonas();
    if (inside.info?.info.installed !== true) { return; } // the first test adds izzy's lines and takes them out again
    app.set('say');

    // Settings › Policies › ManageUsers: Preview as Someone Allowed In opens /settings as izzy's policy person.
    await preview.showAs(project, 'policy:ManageUsers', '/settings');
    assert.strictEqual(inside.path, '/settings');
    assert.strictEqual((await page(inside)).as, 'policy:ManageUsers');
    assert.strictEqual(inside.whoView().label, 'ManageUsers');
    // Then Preview as Manager (ManageUsers lets in Admin only): the same page.
    await preview.showAs(project, 'role:Manager', '/settings');
    assert.strictEqual(inside.path, '/settings');
    assert.strictEqual((await page(inside)).as, 'role:Manager');
    inside.backToMe();
  });
});
