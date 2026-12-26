// The app the tests run on: izzy's CRM kit, made once per izzy version in .vscode-test/app-<version> and copied for each
// run. It's made by the global izzy, run once so the app seeds its sample accounts, and given a color of its own, so
// theme.css is there to change. Delete the folder to make it again.
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

function run(cmd: string, args: string[], cwd: string): string {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) { throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status}):\n${r.error?.message ?? ''}${r.stdout}${r.stderr}`); }
  return r.stdout.trim();
}

/** Starts the built app until it answers, which makes its sample data, then ends it. */
async function seed(app: string) {
  const url = `http://127.0.0.1:${20000 + Math.floor(Math.random() * 20000)}/`;
  const child = spawn('dotnet', [path.join('bin', 'Debug', 'net10.0', 'SuperCRM.dll'), '--urls', url],
    { cwd: app, env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development' }, stdio: 'ignore', windowsHide: true });
  const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  try {
    for (let i = 0; ; i++) {
      if (child.exitCode !== null) { throw new Error(`The test app stopped with exit ${child.exitCode} before it answered.`); }
      try { await fetch(url, { redirect: 'manual' }); break; } catch { if (i > 60) { throw new Error('The test app didn’t start.'); } }
      await new Promise((r) => setTimeout(r, 1000));
    }
  } finally {
    child.kill();
    await ended;
  }
}

export async function testApp(root: string): Promise<string> {
  const version = run('izzy', ['--version'], root);
  const home = path.join(root, '.vscode-test', `app-${version}`);
  const app = path.join(home, 'SuperCRM');
  if (fs.existsSync(app)) { return app; }
  console.log(`Making the test app with izzy ${version}: ${app}`);
  // Made beside it and moved into place at the end, so one that failed halfway is never used.
  const made = fs.mkdtempSync(path.join(root, '.vscode-test', 'making-'));
  const work = path.join(made, 'SuperCRM');
  run('izzy', ['new', 'kit', 'crm', '-n', 'SuperCRM', '-o', work], made);
  run('dotnet', ['tool', 'restore'], work);
  run('izzy', ['color', 'add', 'campaign', '--light', '#7a3cff'], work);
  run('dotnet', ['build', '-v', 'q', '--nologo'], work);
  await seed(work);
  if (fs.existsSync(home)) { fs.rmSync(made, { recursive: true, force: true }); return app; }
  fs.renameSync(made, home);
  return app;
}
