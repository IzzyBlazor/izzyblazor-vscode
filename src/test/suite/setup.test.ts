// Set Up IzzyBlazor in This App (setupPage.ts, media/setup) against the real izzy, on a small Razor Pages app made
// beside SuperCRM: what the app is, izzy init's settings, the command and preview, the review in the page, Apply with
// --expect and Undo. And Get Started's step 2 for each kind of folder (sidebar.ts).
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { appFacts, kindPhrase } from '../../appKind';
import { closeSetup, fromSetupPage, SetupView, setupPosted as posted } from '../../setupPage';
import { GetStartedProvider, status } from '../../sidebar';
import { APP, extension, izzyRuns, shownText, wait } from './helpers';

const type = (m: unknown) => (m as { type: string }).type;
const lastOf = <T>(t: string, pred: (m: T) => boolean = () => true) => [...posted].reverse().find((m) => type(m) === t && pred(m as T)) as T | undefined;
async function until<T>(fn: () => T | undefined, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) { return v; } if (Date.now() > end) { throw new Error(`Timed out waiting. Posted: ${posted.map(type).join(', ')}\nShown:\n${shownText()}`); } await wait(100); }
}
interface Summary { key: string; created?: string[]; changed?: string[]; packages?: string[]; error?: string }

const OLD = path.join(path.dirname(APP), 'OldCrm');
const FILES: Record<string, string> = {
  'OldCrm.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web">\n  <PropertyGroup>\n    <TargetFramework>net10.0</TargetFramework>\n    <Nullable>enable</Nullable>\n    <ImplicitUsings>enable</ImplicitUsings>\n  </PropertyGroup>\n</Project>\n',
  'Program.cs': 'var builder = WebApplication.CreateBuilder(args);\nbuilder.Services.AddRazorPages();\n\nvar app = builder.Build();\napp.UseStaticFiles();\napp.UseRouting();\napp.MapRazorPages();\napp.Run();\n',
  'Pages/Shared/_Layout.cshtml': '<!DOCTYPE html>\n<html>\n<head>\n    <link rel="stylesheet" href="~/lib/bootstrap/dist/css/bootstrap.min.css" />\n</head>\n<body>\n    @RenderBody()\n</body>\n</html>\n',
};
/** Every file under the folder, by path, with its text. */
function snapshot(dir: string, at = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
    const rel = at ? `${at}/${e.name}` : e.name;
    if (e.isDirectory()) { if (e.name !== 'bin' && e.name !== 'obj') { Object.assign(out, snapshot(dir, rel)); } } else { out[rel] = fs.readFileSync(path.join(dir, rel), 'utf8'); }
  }
  return out;
}

suite('Set Up IzzyBlazor', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(() => {
    posted.length = 0; izzyRuns.length = 0;
    fs.rmSync(OLD, { recursive: true, force: true });
    for (const [rel, text] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(OLD, rel)), { recursive: true }); fs.writeFileSync(path.join(OLD, rel), text); }
  });
  teardown(() => { closeSetup(); fs.rmSync(OLD, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

  test('what kind of app a folder has, and Get Started’s steps and the start view for it', async () => {
    // izzy's `app` (init --help --json, hand-off 59) in the page's words.
    const facts = appFacts({ kind: 'razor-pages', framework: 'net10.0', styles: [{ name: 'Bootstrap', version: '5.3.3', file: 'Pages/Shared/_Layout.cshtml' }], login: false, reason: null });
    assert.deepStrictEqual(facts, { kind: 'Razor Pages', framework: 'net10.0', styles: 'Bootstrap 5.3.3, linked in Pages/Shared/_Layout.cshtml', bootstrap: false, login: false });
    assert.ok(appFacts({ kind: 'blazor-web-app', framework: 'net10.0', styles: [{ name: 'Bootstrap', version: null, file: 'Components/App.razor' }], login: true, reason: null }).bootstrap, 'Keep Bootstrap applies to a Blazor app’s App.razor');
    assert.strictEqual(kindPhrase('MVC'), 'an MVC app');
    assert.strictEqual(kindPhrase('ASP.NET Core'), 'an ASP.NET Core app');
    assert.strictEqual(appFacts({ kind: 'other', framework: null, styles: [], login: false, reason: 'No.' }).reason, 'No.');

    const was = status.folder;
    try {
      const step = () => new GetStartedProvider().steps().find((s) => s.id === 'app')!;
      status.folder = { kind: 'app', name: 'OldCrm', phrase: kindPhrase('Razor Pages') };
      assert.strictEqual(step().line, 'OldCrm is a Razor Pages app without IzzyBlazor.');
      assert.deepStrictEqual(step().buttons.map((b) => [b.label, b.command, !!b.primary]), [['Set Up IzzyBlazor in This App…', 'izzy.init', true]]);
      assert.strictEqual(step().foot?.link.command, 'izzy.newApp');
      status.folder = { kind: 'none' };
      assert.deepStrictEqual(step().buttons.map((b) => b.command), ['izzy.newApp'], 'no folder: New App only');
      assert.match(step().line, /No folder is open/);
      status.folder = { kind: 'empty' };
      assert.deepStrictEqual(step().buttons.map((b) => b.command), ['izzy.newApp'], 'an empty folder: New App only');

      // The order by what each needs first; Sign in can be skipped.
      const gs = new GetStartedProvider();
      assert.deepStrictEqual(gs.steps().map((s) => s.id), ['cli', 'signin', 'app', 'agent', 'added']);
      assert.strictEqual(gs.steps().find((s) => s.id === 'signin')!.foot?.link.command, 'izzy.skipSignIn');
      // The start view: worded for the folder, exactly one primary button, Recent only where there's no app.
      status.folder = { kind: 'app', name: 'OldCrm', phrase: kindPhrase('Razor Pages') };
      let home = gs.start();
      assert.strictEqual(home.line, 'OldCrm is a Razor Pages app without IzzyBlazor.');
      assert.deepStrictEqual(home.buttons.filter((b) => b.primary).map((b) => b.command), ['izzy.init']);
      assert.deepStrictEqual(home.recent, []);
      status.folder = { kind: 'none' };
      home = gs.start();
      assert.match(home.line, /^There’s no IzzyBlazor app here/);
      assert.ok(home.buttons.some((b) => b.command === 'workbench.action.files.openFolder'), 'Open Folder…');
      assert.strictEqual(home.buttons.filter((b) => b.primary).length, 1);
      assert.ok(home.recent.length <= 5);
      // Hidden, it stays hidden; Show Get Started brings it back.
      await vscode.commands.executeCommand('izzy.dismissGetStarted');
      assert.ok(gs.finished(), 'hidden');
      assert.strictEqual(gs.emptyView(), 'home', 'hidden: an empty window shows the start view');
      await vscode.commands.executeCommand('izzy.getStarted');
      assert.ok(!gs.finished(), 'shown again');
      assert.strictEqual(gs.emptyView(), 'steps', 'asked for: the steps, even in an empty window');
      // The test window has an IzzyBlazor app, so the Create step is done: once hidden again, an empty window is home.
      await vscode.commands.executeCommand('izzy.dismissGetStarted');
      status.folder = { kind: 'none' };
      assert.strictEqual(gs.emptyView(), 'home');
    } finally { status.folder = was; }
  });

  test('the page: what the app is, izzy’s settings, the preview, the review in the page, Apply with --expect and Undo', async function () {
    this.timeout(240_000);
    const before = snapshot(OLD);
    await vscode.commands.executeCommand('izzy.init');
    const view = (await until(() => lastOf<{ view: SetupView }>('state'))).view;
    assert.ok(!view.error, `izzy’s settings: ${view.error}`);
    assert.strictEqual(view.name, 'OldCrm');
    assert.strictEqual(view.facts.kind, 'Razor Pages', 'izzy’s app.kind');
    assert.match(view.facts.styles ?? '', /^Bootstrap.*linked in Pages\/Shared\/_Layout\.cshtml$/);
    assert.ok(!view.facts.bootstrap, 'Keep Bootstrap doesn’t apply in Razor Pages: the layout keeps it either way');
    assert.ok(view.settings.Interactivity && view.settings.Preset && view.settings.KeepCss, `izzy init’s settings: ${Object.keys(view.settings)}`);

    // The command and izzy's preview.
    const values = { Interactivity: 'Server' };
    let sum: Summary | undefined, text = '';
    for (let i = 0; i < 20 && !sum; i++) {
      await fromSetupPage({ type: 'values', values, preview: true });
      const cmd = lastOf<{ key: string; text: string }>('command', (m) => m.key === JSON.stringify(values))!;
      text = cmd.text;
      const end = Date.now() + 4000;
      while (Date.now() < end && !sum) { sum = lastOf<Summary>('summary', (m) => m.key === cmd.key); await wait(100); }
    }
    assert.match(text, /init --interactivity Server --no-build$/);
    assert.ok(sum && !sum.error, `izzy’s preview: ${sum?.error}`);
    assert.ok(sum!.created!.includes('Components/App.razor') && sum!.changed!.includes('Program.cs'), `what izzy would change: ${JSON.stringify(sum)}`);

    // The review in the page; Apply writes with --expect.
    const review = fromSetupPage({ type: 'review', values });
    const r = await until(() => lastOf<{ files: { path: string }[] }>('review'));
    assert.ok(r.files.some((f) => f.path === 'Program.cs'), 'Program.cs is in the review');
    await fromSetupPage({ type: 'decide', apply: true });
    await until(() => lastOf('applied'), 180_000);
    await review;
    const write = izzyRuns.find((a) => a[0] === 'init' && a.includes('--expect'));
    assert.ok(write, `izzy wrote with --expect: ${izzyRuns.map((a) => a.join(' ')).join('\n')}`);
    assert.ok(fs.existsSync(path.join(OLD, 'Components', 'App.razor')), 'App.razor was made');
    assert.match(fs.readFileSync(path.join(OLD, 'Program.cs'), 'utf8'), /AddIzzyBlazor/);

    // Undo puts the app back as it was.
    await fromSetupPage({ type: 'undo' });
    await until(() => lastOf<{ done: boolean }>('undone'));
    assert.deepStrictEqual(Object.keys(snapshot(OLD)).sort(), Object.keys(before).sort(), `the files are as they were. Shown:\n${shownText()}`);
    for (const [rel, t] of Object.entries(before)) { assert.strictEqual(fs.readFileSync(path.join(OLD, rel), 'utf8'), t, rel); }
  });
});
