// npm test: copies SuperCRM to a temp folder and opens its parent folder in a VS Code downloaded to .vscode-test,
// with the extension loaded from here, then runs the suites in ./suite against the real izzy.
//
//   IZZY_TEST_SOURCE  the app to copy (default D:\Development\Dev\SuperCRM)
//   IZZY_TEST_KEEP=1  keep the temp folder afterwards, to look at what was left
//   IZZY_TEST_GREP    run only the tests whose names match
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

const SOURCE = process.env.IZZY_TEST_SOURCE ?? 'D:\\Development\\Dev\\SuperCRM';

/** The app without its build output. */
function copyApp(from: string, to: string) {
  fs.cpSync(from, to, { recursive: true, filter: (src) => !/^(bin|obj)$/i.test(path.basename(src)) });
}

async function main() {
  if (!fs.existsSync(path.join(SOURCE, 'SuperCRM.csproj'))) {
    throw new Error(`No SuperCRM at ${SOURCE}. Set IZZY_TEST_SOURCE to a copy of it.`);
  }
  const root = path.resolve(__dirname, '..', '..');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'izzy-vscode-test-'));
  // VS Code opens the app's parent folder, as Israel did: the app's own izzy must answer from there.
  const parent = path.join(work, 'Dev');
  const app = path.join(parent, path.basename(SOURCE));
  const pristine = path.join(work, 'pristine');
  copyApp(SOURCE, app);
  copyApp(SOURCE, pristine);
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
