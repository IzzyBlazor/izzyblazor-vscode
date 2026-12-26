// npm test: copies the test app (izzy's CRM kit, testApp.ts) to a temp folder and opens its parent folder in a VS Code downloaded to .vscode-test,
// with the extension loaded from here, then runs the suites in ./suite against the real izzy.
//
//   IZZY_TEST_SOURCE  another SuperCRM to copy
//   IZZY_TEST_KEEP=1  keep the temp folder afterwards, to look at what was left
//   IZZY_TEST_GREP    run only the tests whose names match
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { testApp } from './testApp';

/** The app without its build output. */
function copyApp(from: string, to: string) {
  fs.cpSync(from, to, { recursive: true, filter: (src) => !/^(bin|obj)$/i.test(path.basename(src)) });
}

/**
 * SQLite's journal folded into each database of a copy. Copied while the app runs, a database comes with an -wal file
 * that the first reader (izzy reading the accounts) folds into the .db, so the app would differ from its pristine copy.
 */
function foldJournals(dir: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { foldJournals(f); continue; }
    if (!/\.db-wal$/i.test(e.name)) { continue; }
    // node:sqlite (Node 22.5 and later; @types/node here is older).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (file: string) => { exec(sql: string): void; close(): void } };
    const db = new DatabaseSync(f.slice(0, -4));
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    db.close();
  }
}

async function main() {
  const root = path.resolve(__dirname, '..', '..');
  const SOURCE = process.env.IZZY_TEST_SOURCE || await testApp(root);
  if (!fs.existsSync(path.join(SOURCE, 'SuperCRM.csproj'))) {
    throw new Error(`No SuperCRM at ${SOURCE}. Set IZZY_TEST_SOURCE to a copy of it.`);
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'izzy-vscode-test-'));
  // VS Code opens the app's parent folder, as Israel did: the app's own izzy must answer from there.
  const parent = path.join(work, 'Dev');
  const app = path.join(parent, path.basename(SOURCE));
  const pristine = path.join(work, 'pristine');
  copyApp(SOURCE, app);
  foldJournals(app);
  // The pristine copy from the folded one, so the two match byte for byte.
  copyApp(app, pristine);
  fs.mkdirSync(path.join(parent, '.vscode'), { recursive: true });
  fs.writeFileSync(path.join(parent, '.vscode', 'settings.json'), JSON.stringify({ 'izzyblazor.buildAfterApply': 'never' }, null, 2));
  console.log(`Test app: ${app}`);
  let code = 0;
  try {
    await runTests({
      extensionDevelopmentPath: root,
      extensionTestsPath: path.join(__dirname, 'suite', 'index'),
      launchArgs: [parent, '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
        '--user-data-dir', path.join(work, 'user')],
      extensionTestsEnv: { IZZY_TEST: '1', IZZY_TEST_APP: app, IZZY_TEST_PRISTINE: pristine, IZZY_TEST_GREP: process.env.IZZY_TEST_GREP ?? '' },
    });
  } catch {
    code = 1;
  } finally {
    if (process.env.IZZY_TEST_KEEP) { console.log(`Kept ${work}`); } else { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }); }
  }
  process.exit(code);
}

main().catch((e) => { console.error(e); process.exit(1); });
