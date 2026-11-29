// Check Setup: one place that says whether everything IzzyBlazor needs is in place, like `flutter doctor`.
// Each check says what it found and, when something's wrong, offers the fix. Report a Bug includes the
// result. Runs in the extension (the checks are about this machine and this editor), and adds the checks of
// `izzy doctor --json` (alpha.30) that it doesn't make itself.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { copyText, COPY_FEEDBACK_JS } from './copy';
import { Account, isSignedIn } from './account';
import { findToolManifest, isOlder, Izzy, MIN_CLI, parseVersion, resolveEnv } from './cli';
import { tabIcon } from './icons';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { findProjects } from './project';

export type Level = 'ok' | 'warn' | 'fail' | 'info';
export interface Fix { label: string; command: string; args?: unknown[] }
export interface Check { title: string; level: Level; found: string; detail?: string; fix?: Fix }

const MIN_SDK = 10;

async function run(cmd: string, args: string[], cwd?: string): Promise<string | undefined> {
  const env = await resolveEnv();
  return new Promise((resolve) => execFile(cmd, args, { env, cwd, timeout: 15000 }, (err, out) => resolve(err ? undefined : String(out))));
}

/** Chrome or Edge where the audit looks for them. */
function findBrowser(): string | undefined {
  const env = process.env;
  const candidates = process.platform === 'win32'
    ? [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [
      path.join(d!, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(d!, 'Microsoft', 'Edge', 'Application', 'msedge.exe')])
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
      : (env.PATH ?? '').split(':').flatMap((d) => ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map((n) => path.join(d, n)));
  return candidates.find((c) => existsSync(c));
}

export async function runChecks(izzy: Izzy, account: Account): Promise<Check[]> {
  const checks: Check[] = [];
  const cwd = izzy.defaultCwd();

  // .NET SDK
  const sdks = (await run('dotnet', ['--list-sdks'])) ?? '';
  const versions = [...sdks.matchAll(/^(\d+)\.(\d+)\.\S+/gm)].map((m) => ({ major: Number(m[1]), text: m[0] }));
  const best = versions.sort((a, b) => b.major - a.major)[0];
  checks.push(!versions.length
    ? { title: '.NET SDK', level: 'fail', found: 'Not found', detail: `IzzyBlazor needs the .NET ${MIN_SDK} SDK or later. If it's installed, VS Code may not see it on its PATH: restart VS Code from a terminal, or set DOTNET_ROOT.`, fix: { label: 'Download .NET', command: 'vscode.open', args: [vscode.Uri.parse('https://dotnet.microsoft.com/download')] } }
    : best.major < MIN_SDK
      ? { title: '.NET SDK', level: 'fail', found: best.text, detail: `IzzyBlazor needs .NET ${MIN_SDK} or later.`, fix: { label: 'Download .NET', command: 'vscode.open', args: [vscode.Uri.parse('https://dotnet.microsoft.com/download')] } }
      : { title: '.NET SDK', level: 'ok', found: versions.map((v) => v.text).join(', ') });

  // izzy
  const inv = izzy.invocation(cwd);
  const version = await izzy.version();
  checks.push(!version
    ? { title: 'izzy', level: 'fail', found: 'Not found', detail: 'The extension runs the izzy command-line tool for everything it does.', fix: { label: 'Install izzy', command: 'izzy.installCli' } }
    : isOlder(version, MIN_CLI)
      ? { title: 'izzy', level: 'fail', found: version, detail: `This extension needs izzy ${MIN_CLI} or later.`, fix: { label: 'Update izzy', command: 'izzy.installCli' } }
      : { title: 'izzy', level: 'ok', found: `${version}${inv.local ? ' (the app’s local tool, dotnet izzy)' : ''}` });

  // The app
  const projects = (await findProjects()).filter((p) => p.izzyVersion);
  const project = projects[0];
  if (!project) {
    checks.push({ title: 'IzzyBlazor app', level: 'info', found: 'None in this folder', detail: 'Open an app’s folder, create one, or set IzzyBlazor up in an existing Blazor app.', fix: { label: 'New App…', command: 'izzy.newApp' } });
  } else {
    const pkg = project.izzyVersion ?? '';
    const pinned = /^\d/.test(pkg);
    const mismatch = pinned && version && parseVersion(pkg) !== parseVersion(version);
    checks.push(mismatch
      ? { title: 'IzzyBlazor app', level: 'warn', found: `${project.name}: IzzyBlazor ${pkg}`, detail: `izzy is ${version} and the app uses ${pkg}. Items izzy adds are written for its own version, so keep the two the same: update the app's package, or use the izzy version that matches it.`,
        fix: { label: `Update the App to ${version}`, command: 'izzy.doctor.updatePackage', args: [project.csproj.fsPath, version] } }
      : { title: 'IzzyBlazor app', level: 'ok', found: `${project.name}${projects.length > 1 ? ` and ${projects.length - 1} more` : ''}: IzzyBlazor ${pkg || 'referenced'}` });

    // The app's local tool
    const manifestDir = findToolManifest(project.root.fsPath);
    if (manifestDir) {
      let pinnedTool: string | undefined;
      for (const f of [path.join(manifestDir, '.config', 'dotnet-tools.json'), path.join(manifestDir, 'dotnet-tools.json')]) {
        try {
          const tools = JSON.parse(readFileSync(f, 'utf8')).tools ?? {};
          const key = Object.keys(tools).find((k) => k.toLowerCase() === 'izzyblazor.cli');
          if (key) { pinnedTool = tools[key].version; break; }
        } catch { /* next */ }
      }
      const restored = inv.local ? !!version : true;
      checks.push(restored
        ? { title: 'Local izzy tool', level: 'ok', found: `Pinned to ${pinnedTool ?? 'a version'} in .config/dotnet-tools.json` }
        : { title: 'Local izzy tool', level: 'warn', found: `Pinned to ${pinnedTool ?? 'a version'}, not restored`, detail: 'The app pins its own izzy, but it hasn’t been downloaded yet.', fix: { label: 'Restore It', command: 'izzy.doctor.restoreTool', args: [manifestDir] } });
    } else {
      checks.push({ title: 'Local izzy tool', level: 'info', found: 'Not pinned', detail: 'The global izzy is used. Apps made with a recent izzy pin their own version, so everyone on the app uses the same one.' });
    }
  }

  // Account
  const plan = account.state.plan;
  const planName: Record<string, string> = { free: 'Free account', preview: 'Pro preview', pro: 'Pro', ci: 'Pro (CI key)' };
  checks.push(isSignedIn(plan)
    ? { title: 'Account', level: 'ok', found: `${planName[plan] ?? plan}${account.state.email ? ` (${account.state.email})` : ''}` }
    : plan === 'unknown'
      ? { title: 'Account', level: 'info', found: 'Not checked yet' }
      : { title: 'Account', level: 'info', found: 'Not signed in', detail: 'Open items work without an account. A free account adds starters, blocks, the CRM kit and the Properties view.', fix: { label: 'Sign In', command: 'izzy.signIn' } });

  // Browser for the audit
  const browser = findBrowser();
  checks.push(browser
    ? { title: 'Browser for the audit', level: 'ok', found: path.basename(browser).replace(/\.exe$/, '') }
    : { title: 'Browser for the audit', level: 'warn', found: 'Chrome or Edge not found', detail: 'The accessibility audit opens pages in Chrome or Edge. Everything else works without one. If it’s installed somewhere else, izzy audit takes --browser <path>.', fix: { label: 'Get Chrome', command: 'vscode.open', args: [vscode.Uri.parse('https://www.google.com/chrome/')] } });

  // Workspace Trust
  checks.push(vscode.workspace.isTrusted
    ? { title: 'Folder trusted', level: 'ok', found: 'Yes' }
    : { title: 'Folder trusted', level: 'fail', found: 'No (Restricted Mode)', detail: 'Commands that run izzy against the app or change its files need a trusted folder.', fix: { label: 'Manage Trust', command: 'workbench.trust.manage' } });

  // VS Code
  const right = !isOlder(vscode.version, '1.106.0');
  checks.push({ title: 'VS Code', level: right ? 'ok' : 'info', found: vscode.version,
    detail: right ? undefined : 'Properties opens in the IzzyBlazor side bar. VS Code 1.106 or later puts it on the right, beside your code.' });

  // Running and debugging the app (F5) is the C# extension's job, not IzzyBlazor's: say when it's missing.
  const devKit = vscode.extensions.getExtension('ms-dotnettools.csdevkit');
  const csharp = vscode.extensions.getExtension('ms-dotnettools.csharp');
  checks.push(devKit
    ? { title: 'Run and debug (F5)', level: 'ok', found: 'C# Dev Kit' }
    : csharp
      ? { title: 'Run and debug (F5)', level: 'info', found: 'C# extension', detail: 'F5 runs the app once the app has a .vscode/launch.json. C# Dev Kit finds the app for you without one.', fix: { label: 'Install C# Dev Kit', command: 'workbench.extensions.installExtension', args: ['ms-dotnettools.csdevkit'] } }
      : { title: 'Run and debug (F5)', level: 'info', found: 'No C# extension', detail: 'To run and debug the app with F5, install C# Dev Kit. Preview with Hot Reload runs the app without it.', fix: { label: 'Install C# Dev Kit', command: 'workbench.extensions.installExtension', args: ['ms-dotnettools.csdevkit'] } });

  // izzy's own checks (alpha.30): only the ones the extension doesn't already make, so nothing is listed twice.
  checks.push(...await izzyChecks(izzy, cwd, checks));
  return checks;
}

interface IzzyCheck { id?: string; title?: string; level?: string; found?: string | null; detail?: string | null; fix?: string | null; command?: string | null; url?: string | null }

const OURS = /^(sdk|dotnet|izzy|cli|tool|manifest|local-?tool|package|app|account|plan|sign-?in|browser)$/i;

export async function izzyChecks(izzy: Izzy, cwd: string | undefined, ours: Check[]): Promise<Check[]> {
  const r = await izzy.json<{ checks?: IzzyCheck[] }>(['doctor'], { cwd, quiet: true, probe: true }).catch(() => undefined);
  const titles = new Set(ours.map((c) => c.title.toLowerCase()));
  return (r?.checks ?? [])
    .filter((c) => c.title && !(c.id && OURS.test(c.id)) && !titles.has(c.title.toLowerCase()))
    .map((c): Check => {
      const level: Level = c.level === 'fail' || c.level === 'warn' || c.level === 'ok' ? c.level : 'info';
      const detail = [c.detail, c.fix].filter(Boolean).join(' ') || undefined;
      const fix: Fix | undefined = c.command ? { label: 'Run in Terminal', command: 'izzy.doctor.runCommand', args: [c.command, cwd] }
        : c.url ? { label: 'Open', command: 'vscode.open', args: [vscode.Uri.parse(c.url)] } : undefined;
      return { title: c.title!, level, found: c.found ?? (level === 'ok' ? 'OK' : ''), detail, fix };
    });
}

/** The checks as plain text, for the log and bug reports. */
export function reportText(checks: Check[]): string {
  const mark: Record<Level, string> = { ok: '[ok]  ', warn: '[warn]', fail: '[FAIL]', info: '[info]' };
  return checks.map((c) => `${mark[c.level]} ${c.title}: ${c.found}`).join('\n');
}

let panel: vscode.WebviewPanel | undefined;

export async function showSetupCheck(izzy: Izzy, account: Account, extensionVersion: string) {
  const checks = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Checking IzzyBlazor setup' }, () => runChecks(izzy, account));
  izzy.log.info(`Check Setup (extension ${extensionVersion}, ${process.platform} ${process.arch}):\n${reportText(checks)}`);
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.setup', 'IzzyBlazor Setup', vscode.ViewColumn.Active, elementsOptions());
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { panel = undefined; });
    panel.webview.onDidReceiveMessage(async (m: { type: string; index?: number }) => {
      if (m.type === 'again') { return showSetupCheck(izzy, account, extensionVersion); }
      if (m.type === 'copy') {
        const latest = await runChecks(izzy, account);
        await copyText(`IzzyBlazor setup (extension ${extensionVersion}, VS Code ${vscode.version}, ${process.platform} ${process.arch})\n${reportText(latest)}`, 'the setup report');
        return;
      }
      const fix = m.type === 'fix' && m.index !== undefined ? current[m.index]?.fix : undefined;
      if (fix) { await vscode.commands.executeCommand(fix.command, ...(fix.args ?? [])); }
    });
  } else {
    panel.reveal();
  }
  current = checks;
  panel.webview.html = html(panel.webview, checks);
}
let current: Check[] = [];

function html(webview: vscode.Webview, checks: Check[]): string {
  const nonce = Math.random().toString(36).slice(2);
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const problems = checks.filter((c) => c.level === 'fail' || c.level === 'warn').length;
  // Codicons, colored like VS Code's own status: pass, warning, error, info.
  const icon: Record<Level, string> = { ok: 'pass-filled', warn: 'warning', fail: 'error', info: 'info' };
  const rows = checks.map((c, i) => `<div class="check ${c.level}"><vscode-icon name="${icon[c.level]}" class="icon" label="${c.level}"></vscode-icon>
    <div class="body"><div><strong>${esc(c.title)}</strong> <span class="found">${esc(c.found)}</span></div>${c.detail ? `<div class="detail">${esc(c.detail)}</div>` : ''}</div>
    ${c.fix ? `<vscode-button data-fix="${i}" ${c.level === 'fail' ? '' : 'secondary'}>${esc(c.fix.label)}</vscode-button>` : '<span></span>'}</div>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<style>
  ${BASE_CSS}
  body { padding: 12px 24px 32px; max-width: 760px; line-height: 1.45; }
  h1 { font-size: 1.5em; font-weight: 600; margin: 0.3em 0 0.2em; }
  .summary { color: var(--vscode-descriptionForeground); margin-bottom: 16px; }
  .check { display: grid; grid-template-columns: 22px 1fr auto; gap: 10px; align-items: start; padding: 10px 0; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
  .icon { margin-top: 1px; }
  .ok .icon { color: var(--vscode-testing-iconPassed); }
  .warn .icon { color: var(--vscode-problemsWarningIcon-foreground); }
  .fail .icon { color: var(--vscode-problemsErrorIcon-foreground); }
  .info .icon { color: var(--vscode-problemsInfoIcon-foreground); }
  .found { color: var(--vscode-descriptionForeground); margin-left: 6px; }
  .detail { color: var(--vscode-descriptionForeground); margin-top: 2px; }
  .actions { display: flex; gap: 8px; margin-top: 18px; }
</style></head><body>
<h1>IzzyBlazor Setup</h1>
<div class="summary">${problems ? `${problems} thing${problems === 1 ? ' needs' : 's need'} attention.` : 'Everything IzzyBlazor needs is in place.'}</div>
${rows}
<div class="actions"><vscode-button data-msg="again" icon="refresh">Check Again</vscode-button><vscode-button secondary data-msg="copy" icon="copy">Copy Report</vscode-button></div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  ${COPY_FEEDBACK_JS}
  document.addEventListener('click', (e) => {
    const b = e.target.closest('vscode-button'); if (!b) return;
    if (b.dataset.fix !== undefined) vscode.postMessage({ type: 'fix', index: Number(b.dataset.fix) });
    if (b.dataset.msg) vscode.postMessage({ type: b.dataset.msg });
    if (b.dataset.msg === 'copy') izzyCopied(b);
  });
</script></body></html>`;
}
