// Update IzzyBlazor (Pro): what moving the app to a newer release takes, before it moves (`izzy upgrade --plan
// --json`, hand-off item 15), on a page of its own. Then the move itself, reviewed once: `izzy upgrade --apply
// --to` (the package versions, the app's izzy and the renames izzy can make). What's left for the person stays on
// the page and in the Problems panel (`izzy upgrade --json`'s uses, check.ts).
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Account, handleCliError, hasPro, showGate } from './account';
import { commandLine, Izzy, ListItem } from './cli';
import { copyText, COPY_FEEDBACK_JS } from './copy';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { tabIcon } from './icons';
import { pickProject, ProjectInfo } from './project';
import { ReviewResult } from './review';

/** A place in the app; paths are relative to the solution's folder (or the app's, with no solution). */
interface Place { path: string | null; line: number | null }
export interface PlanPackage extends Place { kind: 'package' | 'tool'; id: string; version: string; to: string | null }
export interface PlanRequirement { kind: 'framework' | 'package'; name: string; version?: string; reason: string; met: boolean; have: (Place & { value: string })[] }
export interface PlanFinding extends Place { kind: string; message: string }
export interface LibraryChange { release: string; of: string; name: string; member?: string; to?: string; note?: string }
export interface LibraryUse extends LibraryChange, Place { column?: number; renamed?: boolean }
export interface UpgradePlan {
  from: string;
  to: string;
  izzy: string;
  packages: PlanPackage[];
  requires: PlanRequirement[];
  needsYou: PlanFinding[];
  unchecked: PlanFinding[];
  restored: boolean | null;
  changes: LibraryChange[];
  uses: LibraryUse[];
  warnings: string[];
  /** What the update adds to the app besides versions: the Preview as lines, when it has a login and lacks them. */
  adds: { id: string; paths: string[]; message: string }[];
}

/** Every list present: izzy may leave out an empty one. */
export function planOf(raw: Partial<UpgradePlan>): UpgradePlan {
  return {
    from: raw.from ?? '', to: raw.to ?? '', izzy: raw.izzy ?? '',
    packages: raw.packages ?? [], requires: raw.requires ?? [], needsYou: raw.needsYou ?? [], unchecked: raw.unchecked ?? [],
    restored: raw.restored ?? null, changes: raw.changes ?? [], uses: raw.uses ?? [], warnings: raw.warnings ?? [], adds: raw.adds ?? [],
  };
}

/** Whether anything would move: a package or the app's izzy on another version than the plan's. */
export function moves(plan: UpgradePlan): boolean {
  return plan.packages.some((p) => p.to !== null && p.to !== p.version);
}

/** "Table.Filters", "--ib-font-sans", "Color.SurfaceRaised". */
export function changeName(c: LibraryChange): string {
  return c.member ? `${c.name}.${c.member}` : c.name;
}

/** "renamed to X", or the note, or "removed". */
export function changeText(c: LibraryChange): string {
  const kind: Record<string, string> = { variable: 'CSS variable', component: 'Component', type: 'Type' };
  const what = c.member ? (c.of === 'component' ? 'Parameter' : 'Member') : (kind[c.of] ?? 'Name');
  return c.to ? `${what} renamed to ${c.to}${c.note ? `. ${c.note}` : '.'}` : `${what} removed.${c.note ? ` ${c.note}` : ''}`;
}

const NEEDS_YOU: Record<string, string> = {
  'global.json': '.NET SDK in global.json', docker: 'Docker image', ci: 'CI', package: 'Package', restore: 'Restore', sdk: '.NET SDK',
  hosting: 'Hosting', feed: 'Package feed', framework: 'Target framework', requirements: 'Requirements',
};

/** The review flow the extension's other changes use; `build: false` leaves the build for later. */
export type Review = (args: string[], project: ProjectInfo, label: string, opts?: { build?: boolean; item?: ListItem }) => Promise<ReviewResult | undefined>;

const GATE: ListItem = { name: 'Update IzzyBlazor' } as ListItem;

export class Upgrades implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private project: ProjectInfo | undefined;
  private plan: UpgradePlan | undefined;
  private busy = false;

  constructor(private readonly izzy: Izzy, private readonly account: Account, private readonly review: Review) {}

  dispose() { this.panel?.dispose(); }

  /** Maintain › Update IzzyBlazor…: the plan for the newest release. */
  async open(project?: ProjectInfo) {
    // Known not to be Pro: say so before izzy runs. Otherwise izzy decides (exit 3 shows the same prompt).
    const plan = this.account.state.plan;
    if (plan !== 'unknown' && !hasPro(plan)) { await showGate(this.account, 'pro', GATE); return; }
    project ??= await pickProject({ requireIzzy: true });
    if (!project) { return; }
    this.project = project;
    const loaded = await this.load(project);
    if (!loaded) { return; }
    this.plan = loaded;
    this.show();
  }

  private async load(project: ProjectInfo): Promise<UpgradePlan | undefined> {
    try {
      const raw = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Checking what the update takes…', cancellable: true },
        (_p, token) => this.izzy.json<Partial<UpgradePlan>>(['upgrade', '--plan', '--project', project.csproj.fsPath], { cwd: project.root.fsPath, token }));
      return planOf(raw);
    } catch (e) {
      if (await handleCliError(this.account, e, GATE)) { return this.load(project); }
      return undefined;
    }
  }

  private show() {
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel('izzy.upgrade', 'Update IzzyBlazor', vscode.ViewColumn.Active, { ...elementsOptions(), retainContextWhenHidden: true });
      this.panel.iconPath = tabIcon();
      this.panel.onDidDispose(() => { this.panel = undefined; });
      this.panel.webview.onDidReceiveMessage((m: { type: string; path?: string; line?: number; column?: number }) => this.message(m));
    } else {
      this.panel.reveal();
    }
    this.panel.webview.html = html(this.panel.webview, this.project!, this.plan!, this.busy);
  }

  private async message(m: { type: string; path?: string; line?: number; column?: number }) {
    const project = this.project;
    if (!project || !this.plan) { return; }
    if (m.type === 'open' && m.path) { return openPlace(project, m.path, m.line, m.column); }
    if (m.type === 'again') { const plan = await this.load(project); if (plan) { this.plan = plan; this.show(); } return; }
    if (m.type === 'copy') {
      // In a terminal izzy builds the app itself.
      await copyText(commandLine(updateArgs(this.plan, project).filter((a) => a !== '--no-build'), project.root.fsPath), 'the update command');
      return;
    }
    if (m.type === 'update') { await this.updateNow(); }
  }

  /** The page's Update button (`izzy.upgrade.update`, which the tests run too): the plan shown, then the page again. */
  async updateNow() {
    const project = this.project, plan = this.plan;
    if (!project || !plan || this.busy || !moves(plan)) { return; }
    this.busy = true; this.show();
    try { await this.update(project, plan); } finally { this.busy = false; }
    if (this.panel) { const again = await this.load(project); if (again) { this.plan = again; } this.show(); }
  }

  /** The move: the versions and izzy's renames in one change (`upgrade --apply --to`), reviewed as one. */
  private async update(project: ProjectInfo, plan: UpgradePlan) {
    const moved = await this.review(updateArgs(plan, project), project, `IzzyBlazor ${plan.to}`, { item: GATE });
    if (moved !== 'applied') { return; }
    // The app's own izzy may have moved too: ask it again, and show the app's new version.
    await vscode.commands.executeCommand('izzy.refresh');
    await vscode.commands.executeCommand('izzy.refreshApp');
    // What's left for the person: as warnings where it's used.
    await vscode.commands.executeCommand('izzy.check.run', { project });
    const left = plan.uses.filter((u) => !u.renamed).length;
    if (left) {
      void vscode.window.showInformationMessage(`Your app is on IzzyBlazor ${plan.to}. ${left} ${left === 1 ? 'use needs' : 'uses need'} a change by you. The Problems panel lists ${left === 1 ? 'it' : 'them'}.`, 'Open Problems')
        .then((c) => c && vscode.commands.executeCommand('workbench.actions.view.problems'));
    }
  }
}

function updateArgs(plan: UpgradePlan, project: ProjectInfo): string[] {
  // The review offers the build afterwards, so izzy doesn't build.
  return ['upgrade', '--apply', '--to', plan.to, '--no-build', '--project', project.csproj.fsPath];
}

/** A plan's path, found from the app's folder up (izzy's are relative to the solution's folder). */
export function resolvePlace(root: string, rel: string): string {
  for (let dir = root; ; dir = path.dirname(dir)) {
    const full = path.join(dir, rel);
    if (fs.existsSync(full)) { return full; }
    if (path.dirname(dir) === dir) { return path.join(root, rel); }
  }
}

async function openPlace(project: ProjectInfo, rel: string, line?: number, column?: number) {
  const uri = vscode.Uri.file(resolvePlace(project.root.fsPath, rel));
  const at = new vscode.Position(Math.max(0, (line ?? 1) - 1), Math.max(0, (column ?? 1) - 1));
  try {
    await vscode.window.showTextDocument(uri, { selection: new vscode.Range(at, at), preview: true });
  } catch {
    void vscode.window.showWarningMessage(`${rel} couldn’t be opened.`);
  }
}

// ---------------------------------------------------------------- the page

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "SuperCRM.csproj, line 13" as a link that opens it there. */
function place(p: Place & { column?: number }): string {
  if (!p.path) { return ''; }
  const text = `${p.path}${p.line ? `:${p.line}` : ''}`;
  return `<button class="link place" data-path="${esc(p.path)}" data-line="${p.line ?? ''}" data-column="${p.column ?? ''}" title="Open ${esc(p.path)}">${esc(text)}</button>`;
}

function row(icon: string, cls: string, title: string, detail: string, where = '', label = ''): string {
  return `<div class="row ${cls}"><vscode-icon name="${icon}" class="icon"></vscode-icon>
    <div class="body">${label ? `<div class="kind">${esc(label)}</div>` : ''}<div>${title}</div>${detail ? `<div class="detail">${detail}</div>` : ''}</div>
    <div class="where">${where}</div></div>`;
}

export function html(webview: vscode.Webview, project: ProjectInfo, plan: UpgradePlan, busy: boolean): string {
  const nonce = Math.random().toString(36).slice(2);
  const moving = moves(plan);
  const renamed = plan.uses.filter((u) => u.renamed);
  const yours = plan.uses.filter((u) => !u.renamed);
  const unmet = plan.requires.filter((r) => !r.met);

  const summary = !moving
    ? `${esc(project.name)} is on the newest IzzyBlazor, ${esc(plan.to)}.`
    : [
      plan.needsYou.length + unmet.length ? `${plan.needsYou.length + unmet.length} ${plan.needsYou.length + unmet.length === 1 ? 'thing needs' : 'things need'} you before the app builds on ${esc(plan.to)}.` : 'Nothing outside IzzyBlazor needs to change.',
      plan.uses.length
        ? `The app uses ${plan.uses.length} ${plan.uses.length === 1 ? 'name' : 'names'} the releases in between renamed or removed. ${renamed.length ? `izzy changes ${renamed.length === plan.uses.length ? (renamed.length === 1 ? 'it' : 'them all') : `${renamed.length} of them`} for you` : 'izzy can’t change them for you'}${yours.length && renamed.length ? `, and ${yours.length} ${yours.length === 1 ? 'is' : 'are'} left for you` : ''}.`
        : 'The app uses nothing the releases in between renamed or removed.',
    ].join(' ');

  const packages = plan.packages.map((p) => row(p.kind === 'tool' ? 'terminal' : 'package', 'info',
    `<strong>${esc(p.kind === 'tool' ? 'izzy' : p.id)}</strong> <span class="muted">${esc(p.version)}${p.to === null ? '' : p.to === p.version ? ' (up to date)' : ` → ${esc(p.to)}`}</span>`,
    p.to === null ? 'A range or a property sets this version, so the update leaves it as it is.' : p.kind === 'tool' ? 'This is the app’s own izzy, from its tool manifest.' : '',
    place(p))).join('');

  const needs = [
    ...unmet.map((r) => row('error', 'fail', `<strong>${esc(r.name)}${r.version ? ` ${esc(r.version)}` : ''}</strong>`, esc(r.reason) + (r.have.length ? ` The app has ${r.have.map((h) => esc(h.value)).join(', ')}.` : ''),
      r.have.map(place).join('<br>'), r.kind === 'framework' ? 'Target framework' : 'Package')),
    ...plan.needsYou.map((n) => row('warning', 'warn', esc(n.message), '', place(n), NEEDS_YOU[n.kind] ?? n.kind)),
  ].join('');

  const met = plan.requires.filter((r) => r.met).map((r) => row('pass-filled', 'ok', `<strong>${esc(r.name)}${r.version ? ` ${esc(r.version)}` : ''}</strong>`, esc(r.reason),
    r.have.map((h) => `${place(h)}${h.value === r.name ? '' : ` <span class="muted">${esc(h.value)}</span>`}`).join('<br>'))).join('');

  const use = (u: LibraryUse) => row(u.renamed ? 'replace' : 'edit', u.renamed ? 'info' : 'warn',
    `<code>${esc(changeName(u))}</code>${u.renamed && u.to ? ` → <code>${esc(u.to)}</code>` : ''}`,
    u.renamed ? `IzzyBlazor ${esc(u.release)} renamed it, and izzy changes it for you.${u.note ? ` ${esc(u.note)}` : ''}` : `${esc(changeText(u))} <span class="muted">(${esc(u.release)})</span>`, place(u));

  const byRelease = new Map<string, LibraryChange[]>();
  for (const c of plan.changes) { byRelease.set(c.release, [...(byRelease.get(c.release) ?? []), c]); }
  // <details> rather than Elements' collapsible, which capitalizes its heading (a version reads badly that way).
  const changes = [...byRelease].map(([release, list]) => `<details><summary>${esc(release)} <span class="muted">${list.length} ${list.length === 1 ? 'change' : 'changes'}</span></summary>
    <ul class="changes">${list.map((c) => `<li><code>${esc(changeName(c))}</code> ${esc(changeText(c))}</li>`).join('')}</ul></details>`).join('');

  const section = (title: string, body: string, note = '') => body ? `<h2>${title}</h2>${note ? `<div class="note">${note}</div>` : ''}${body}` : '';

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<style>
  ${BASE_CSS}
  body { padding: 12px 24px 32px; max-width: 860px; line-height: 1.45; }
  h1 { font-size: 1.5em; font-weight: 600; margin: 0.3em 0 0.2em; }
  h2 { font-size: 1.1em; font-weight: 600; margin: 24px 0 4px; }
  .summary { margin-bottom: 12px; }
  .note { color: var(--vscode-descriptionForeground); margin-bottom: 6px; }
  .row { display: grid; grid-template-columns: 22px 1fr auto; gap: 10px; align-items: start; padding: 8px 0; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
  .icon { margin-top: 1px; }
  .ok .icon { color: var(--vscode-testing-iconPassed); }
  .warn .icon { color: var(--vscode-problemsWarningIcon-foreground); }
  .fail .icon { color: var(--vscode-problemsErrorIcon-foreground); }
  .info .icon { color: var(--vscode-problemsInfoIcon-foreground); }
  .detail { color: var(--vscode-descriptionForeground); margin-top: 2px; }
  .kind { color: var(--vscode-descriptionForeground); font-size: 0.92em; }
  .where { text-align: right; white-space: nowrap; }
  .actions { display: flex; gap: 8px; margin: 16px 0 4px; align-items: center; }
  ul.changes { margin: 4px 0 8px; padding-left: 20px; }
  ul.changes li { margin: 3px 0; }
  details { padding: 4px 0; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
  summary { cursor: pointer; padding: 2px 0; }
  summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
</style></head><body>
<h1>Update IzzyBlazor</h1>
${moving ? `<div class="muted">${esc(project.name)}: ${esc(plan.from)} → ${esc(plan.to)}</div>` : ''}
<p class="summary">${summary}</p>
<div class="actions">
  ${moving ? `<vscode-button data-msg="update" icon="cloud-download" ${busy ? 'disabled' : ''}>${busy ? 'Updating…' : `Update to ${esc(plan.to)}…`}</vscode-button>` : ''}
  <vscode-button secondary data-msg="again" icon="refresh" ${busy ? 'disabled' : ''}>Check Again</vscode-button>
  ${moving ? '<vscode-button secondary data-msg="copy" icon="copy">Copy Commands</vscode-button>' : ''}
</div>
${moving ? `<div class="note">You review the new versions${renamed.length ? ' and the names izzy changes' : ''} in one change before anything is written. The build comes after.</div>` : ''}
${section('Needs you', needs, 'izzy doesn’t change these. Fix them so the app builds on the new version.')}
${section('Names to change', [...renamed.map(use), ...yours.map(use)].join(''), renamed.length ? 'izzy changes the renamed ones for you after the update. The rest show in the Problems panel.' : 'These show in the Problems panel after the update.')}
${section(moving ? 'What moves' : 'Versions', packages)}
${moving ? section('What izzy adds', plan.adds.map((a) => row('add', 'info', a.id === 'preview' ? 'izzy adds the lines that let the Preview show your app as another person. They run only in Development.' : esc(a.message), '', a.paths.map(esc).join('<br>'))).join('')) : ''}
${section(moving ? 'What the new version needs' : 'What IzzyBlazor needs', met)}
${section('Not checked', plan.unchecked.map((n) => row('question', 'info', esc(n.message), '', place(n), NEEDS_YOU[n.kind] ?? n.kind)).join(''))}
${section('Notes from izzy', plan.warnings.map((w) => row('info', 'info', esc(w), '')).join(''))}
${moving && changes ? section(`Everything that changed from ${esc(plan.from)} to ${esc(plan.to)}`, changes, `The releases renamed or removed ${plan.changes.length} ${plan.changes.length === 1 ? 'name' : 'names'}, including ones the app doesn’t use.`) : ''}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  ${COPY_FEEDBACK_JS}
  document.addEventListener('click', (e) => {
    const p = e.target.closest('.place');
    if (p) { vscode.postMessage({ type: 'open', path: p.dataset.path, line: Number(p.dataset.line) || undefined, column: Number(p.dataset.column) || undefined }); return; }
    const b = e.target.closest('vscode-button'); if (!b || b.disabled) return;
    if (b.dataset.msg) vscode.postMessage({ type: b.dataset.msg });
    if (b.dataset.msg === 'copy') izzyCopied(b);
  });
</script></body></html>`;
}
