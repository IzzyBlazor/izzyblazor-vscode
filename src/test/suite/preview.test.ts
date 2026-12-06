// Preview as (hand-off 41): izzy's people in the Preview's menu, izzy's preview piece added through the review, and
// the relay sending the persona's headers to the app. The app is a stand-in that records what it was sent and
// answers as each case needs (says who it showed, says nothing, refuses), so no build or run is needed.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as vscode from 'vscode';
import { findProjects } from '../../project';
import { answer, differences, extension, file, izzyRuns, read, reset, shownText } from './helpers';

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

interface Who { kind: string; label: string; text?: string[] }
interface PreviewInside {
  loadPersonas(): Promise<void>;
  previewAs(as: string): Promise<void>;
  installPiece(): Promise<void>;
  whoView(): Who;
  needs: { as: string } | undefined;
  info: { info: { installed: boolean; personas: { as: string; user: string | null }[] } } | undefined;
  relay: { relay: { url: string } } | undefined;
  who: { want?: unknown };
  backToMe(): void;
  applyWho(reload: boolean): void;
}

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
    assert.strictEqual(inside.info?.info.installed, false, 'SuperCRM starts without izzy’s preview piece');
    const viewer = inside.info!.info.personas.find((p) => p.as === 'role:Viewer');
    assert.ok(viewer, 'Viewer is one of izzy’s people');
    assert.deepStrictEqual(inside.info!.info.personas.slice(0, 2).map((p) => p.as), ['me', 'signed-out'], 'Me and Signed out first, in izzy’s order');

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
    answer([/^Undo .*\?$/, 'Undo']);
    await vscode.commands.executeCommand('izzy.undoLastChange');
    assert.deepStrictEqual(differences(), [], 'Program.cs as it was');
  });
});
