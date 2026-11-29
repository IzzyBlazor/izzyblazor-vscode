// Undo after izzy writes (test bugs 3 and 4 from docs/test-2026-11-28.md), against the real izzy.
// Usage: node harness/undo-test.js <copy of SuperCRM>   (run `npm run compile` first; the copy gets changed)
const fs = require('fs');
const path = require('path');
const stub = require('./vscode-stub');
stub.install();
stub.config.buildAfterApply = 'never';
const { Izzy, applyArgs, CliError, EXIT_STALE } = require('../out/cli');
const { reviewChanges, undoLastChange } = require('../out/review');

const app = path.resolve(process.argv[2]);
const csproj = path.join(app, 'SuperCRM.csproj');
const page = path.join(app, 'Components', 'Pages', 'Reports.razor');
const items = path.join(app, '.izzy', 'items.json');
const izzy = new Izzy(stub.vscode.window.createOutputChannel());
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : undefined);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Answers by message: Apply the change, then edit (or not), then Undo, then the given choice for edited files.
 * With `later`, the notification is dismissed and Undo Last Change is run afterwards instead.
 */
function script(edit, editedChoice, later) {
  return (message, buttons) => {
    if (buttons.includes('Apply')) { return 'Apply'; }
    if (buttons.includes('Review Changes')) { return 'Review Changes'; }
    if (/^Undo .*\?$/.test(message)) { return 'Undo'; } // Undo Last Change's confirmation
    if (buttons.includes('Undo')) { if (edit) { fs.appendFileSync(page, '\n<p>Edited after.</p>\n'); } return later ? undefined : 'Undo'; }
    if (buttons.includes('Keep My Edits')) { return editedChoice; }
    return undefined;
  };
}

async function run(name, edit, editedChoice, expect, later = false) {
  const before = { page: read(page), items: read(items) };
  stub.reset();
  for (let i = 0; i < 10; i++) { stub.answer(script(edit, editedChoice, later)); }
  const args = ['add', 'block', 'hero', '--into', 'Components/Pages/Reports.razor', '--project', csproj];
  const cs = await izzy.dryRun(args, app);
  const root = stub.vscode.Uri.file(app);
  const result = await reviewChanges(cs, {
    root, label: 'Hero', shown: true,
    rerunWithOverwrite: () => izzy.dryRun([...args, '--overwrite'], app),
    applyWithIzzy: async (preview, overwrite) => {
      try { await izzy.json(applyArgs([...args, ...(overwrite ? ['--overwrite'] : [])], preview), { cwd: app }); return 'written'; }
      catch (e) { if (e instanceof CliError && e.code === EXIT_STALE) { return 'stale'; } console.error(e); return 'failed'; }
    },
  });
  await wait(1500); // offerUndo runs on after reviewChanges returns
  if (later) { await undoLastChange(); }
  const created = cs.creates.map((c) => c.path);
  const after = { page: read(page), items: read(items) };
  const checks = {
    applied: result === 'applied',
    'new files gone': created.every((c) => !fs.existsSync(path.join(app, c))),
    'empty folders gone': !fs.existsSync(path.join(app, 'Components', 'Blocks')),
    'items.json put back': after.items === before.items,
    ...expect(before, after),
  };
  console.log(`\n== ${name}`);
  if (later) { checks['asked first'] = stub.shown.some((s) => /^Undo .*\?$/.test(s.message)); }
  for (const s of stub.shown) { console.log(`  [${s.kind}] ${s.message} ${s.buttons.length ? `(${s.buttons.join(' | ')})` : ''}${s.detail ? `\n      ${s.detail}` : ''}`); }
  for (const [k, ok] of Object.entries(checks)) { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${k}`); }
  // Leave the page as it started for the next case.
  fs.writeFileSync(page, before.page);
  return Object.values(checks).every(Boolean);
}

(async () => {
  const ok = [
    await run('Undo, nothing edited', false, undefined, (b, a) => ({ 'page put back': a.page === b.page })),
    await run('Undo after editing the page: Keep My Edits', true, 'Keep My Edits', (b, a) => ({ 'edit kept': a.page.includes('Edited after.') && a.page !== b.page })),
    await run('Undo after editing the page: Put Back Anyway', true, 'Put Back Anyway', (b, a) => ({ 'page put back': a.page === b.page })),
    await run('Notification dismissed, then Undo Last Change', false, undefined, (b, a) => ({ 'page put back': a.page === b.page }), true),
  ];
  console.log(ok.every(Boolean) ? '\nAll passed.' : '\nSome failed.');
  process.exit(ok.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
