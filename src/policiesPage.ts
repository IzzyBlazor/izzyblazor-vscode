// Project › Configure › Policies: the app's policies as a list beside the selected one's details: who it lets in,
// the pages behind it and the parts checked in code. New Policy fills the details side with a form, sent as
// `policy add` and reviewed like any change. izzy can't change or remove a policy yet (hand-off 45), so the details
// are read-only and point at the policies file. One tab, reused.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { AuthState, policyRoles, policyRule, policyUses } from './configure';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { tabIcon } from './icons';
import { pageTitle, plainAddress } from './pages';
import { ProjectInfo } from './project';

/** What the page shows, sent to it whole each time. */
export interface PoliciesView {
  app: string;
  file?: string;
  signIn: boolean;
  roles: string[];
  policies: {
    name: string; summary?: string; rule: string; roles: string[]; claims: string[]; authenticated: boolean; path?: string; line?: number;
    pages: { title: string; address?: string; path: string; line: number }[];
    parts: { path: string; line: number }[];
  }[];
}

export interface PoliciesDeps {
  /** izzy's `auth --json`, asked fresh (the page follows edits to the files). */
  read: (project: ProjectInfo) => Promise<AuthState>;
  /** `policy add` reviewed; true when it was applied. */
  add: (project: ProjectInfo, values: Record<string, unknown>) => Promise<boolean>;
  signIn: (project: ProjectInfo) => void;
}

let panel: vscode.WebviewPanel | undefined;
let current: { project: ProjectInfo; deps: PoliciesDeps; view?: PoliciesView; ready: boolean; pending?: unknown[] } | undefined;
let watcher: vscode.Disposable | undefined;

/** The page's last state, for the tests. */
export const shownPolicies = () => current?.view;

export async function showPolicies(project: ProjectInfo, deps: PoliciesDeps, opts: { select?: string; create?: boolean } = {}) {
  if (!panel || current?.project.root.fsPath !== project.root.fsPath) {
    if (!panel) {
      panel = vscode.window.createWebviewPanel('izzy.policies', 'Policies', vscode.ViewColumn.Active, { ...elementsOptions(), retainContextWhenHidden: true });
      panel.iconPath = tabIcon();
      panel.onDidDispose(() => { panel = undefined; current = undefined; watcher?.dispose(); watcher = undefined; });
      panel.webview.onDidReceiveMessage((m: { type: string; [k: string]: unknown }) => void onMessage(m));
    }
    current = { project, deps, ready: false };
    panel.title = `Policies · ${project.name}`;
    panel.webview.html = html(panel.webview);
    watch(project);
  }
  panel.reveal();
  await load({ select: opts.select, create: opts.create });
}

function post(msg: unknown) {
  if (!current) { return; }
  if (!current.ready) { (current.pending ??= []).push(msg); return; }
  void panel?.webview.postMessage(msg);
}

/** The app's .razor and .cs files changed: read again, a moment later (several saves come together). */
function watch(project: ProjectInfo) {
  watcher?.dispose();
  const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(project.root, '**/*.{razor,cs}'));
  let timer: NodeJS.Timeout | undefined;
  const again = (uri: vscode.Uri) => {
    if (/[\\/](bin|obj)[\\/]/.test(uri.fsPath)) { return; }
    clearTimeout(timer);
    timer = setTimeout(() => void load({}), 600);
  };
  w.onDidChange(again); w.onDidCreate(again); w.onDidDelete(again);
  watcher = w;
}

async function load(opts: { select?: string; create?: boolean }) {
  const c = current;
  if (!c) { return; }
  try {
    c.view = await policiesViewOf(c.project, await c.deps.read(c.project));
    post({ type: 'state', view: c.view, ...opts });
  } catch (e) {
    post({ type: 'error', text: `izzy couldn’t read the app’s sign-in: ${e instanceof Error ? e.message : String(e)}` });
  }
}

export async function policiesViewOf(project: ProjectInfo, a: AuthState): Promise<PoliciesView> {
  const policies = a.policies ?? [];
  const found = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.{razor,cs}'), '**/{bin,obj,node_modules}/**', 5000);
  const files = await Promise.all(found.map(async (u) => ({
    path: path.relative(project.root.fsPath, u.fsPath).split(path.sep).join('/'),
    text: Buffer.from(await vscode.workspace.fs.readFile(u)).toString('utf8'),
  })));
  const own = a.policiesFile?.path;
  const uses = policyUses(files.filter((f) => f.path !== own), policies.map((p) => p.name), (p, t) => pageTitle(p, t));
  return {
    app: project.name,
    file: own,
    signIn: a.providers.length > 0,
    roles: policyRoles(a),
    policies: policies.map((p) => ({
      name: p.name, summary: p.summary ?? undefined, rule: policyRule(p), roles: p.roles, claims: p.claims, authenticated: p.authenticated,
      path: p.path, line: p.line,
      pages: (uses.get(p.name)?.pages ?? []).map((u) => ({ title: u.page!.title, address: u.page!.address && plainAddress(u.page!.address), path: u.path, line: u.line })),
      parts: uses.get(p.name)?.parts ?? [],
    })),
  };
}

async function onMessage(m: { type: string; [k: string]: unknown }) {
  const c = current;
  if (!c) { return; }
  switch (m.type) {
    case 'ready': {
      c.ready = true;
      for (const p of c.pending ?? []) { void panel?.webview.postMessage(p); }
      c.pending = undefined;
      return;
    }
    case 'open': {
      const uri = vscode.Uri.joinPath(c.project.root, ...String(m.path).split('/'));
      const line = Math.max(0, Number(m.line ?? 1) - 1);
      await vscode.window.showTextDocument(uri, { selection: new vscode.Range(line, 0, line, 0), viewColumn: vscode.ViewColumn.Beside });
      return;
    }
    case 'add': {
      const values = m.values as Record<string, unknown>;
      const applied = await c.deps.add(c.project, values).catch(() => false);
      if (applied) { await load({ select: String(values.Name) }); } else { post({ type: 'idle' }); }
      return;
    }
    case 'signIn': c.deps.signIn(c.project); return;
  }
}

export function html(webview: vscode.Webview): string {
  const nonce = Math.random().toString(36).slice(2);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${BASE_CSS}
html, body { height: 100%; margin: 0; padding: 0; }
body { display: flex; flex-direction: column; }
header { display: flex; align-items: flex-start; gap: 16px; padding: 16px 20px 12px; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); }
header .text { flex: 1; min-width: 0; }
h1 { font-size: 1.5em; font-weight: 600; margin: 0 0 4px; }
header p { margin: 0; }
.cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(200px, 280px) 1fr; }
.list { overflow: auto; border-right: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); padding: 6px 0; }
.item { display: block; width: 100%; text-align: left; background: none; border: 0; color: inherit; font: inherit; padding: 6px 16px; cursor: pointer; outline-offset: -1px; }
.item:hover { background: var(--vscode-list-hoverBackground); }
.item:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
.item[aria-selected="true"] { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
.item[aria-selected="true"] .rule { color: inherit; opacity: .85; }
.item .name { font-weight: 600; display: block; }
.item .rule { display: block; color: var(--vscode-descriptionForeground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item.new { color: var(--vscode-textLink-foreground); display: flex; align-items: center; gap: 6px; }
.empty-list { padding: 6px 16px; }
.detail { overflow: auto; padding: 16px 24px 32px; max-width: 760px; }
h2 { font-size: 1.3em; font-weight: 600; margin: 0 0 4px; }
h3 { font-size: 1em; font-weight: 600; margin: 24px 0 8px; display: flex; align-items: baseline; gap: 8px; }
h3 .count { font-weight: normal; color: var(--vscode-descriptionForeground); }
.summary { margin: 0; }
.who { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.chip { border: 1px solid var(--vscode-widget-border, var(--vscode-contrastBorder, var(--vscode-descriptionForeground))); border-radius: 10px; padding: 1px 8px; white-space: nowrap; }
.or { color: var(--vscode-descriptionForeground); }
.note { display: flex; gap: 6px; align-items: flex-start; margin: 12px 0 0; color: var(--vscode-descriptionForeground); }
.note vscode-icon { flex: none; margin-top: 1px; }
.uses { list-style: none; margin: 0; padding: 0; }
.uses li button { display: flex; width: 100%; gap: 12px; align-items: baseline; background: none; border: 0; color: inherit; font: inherit; text-align: left; padding: 4px 6px; margin: 0 -6px; cursor: pointer; border-radius: 3px; }
.uses li button:hover { background: var(--vscode-list-hoverBackground); }
.uses li button:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
.uses .addr, .uses .at { color: var(--vscode-descriptionForeground); font-family: var(--vscode-editor-font-family); font-size: .95em; }
.uses .t { min-width: 0; }
form .field { margin: 0 0 16px; }
form vscode-label { display: block; margin-bottom: 4px; }
form vscode-textfield { width: 100%; max-width: 420px; }
form .help { margin: 4px 0 0; color: var(--vscode-descriptionForeground); }
.roles { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 8px; }
.bad { color: var(--vscode-errorForeground); margin: 4px 0 0; }
.buttons { display: flex; gap: 8px; margin-top: 20px; }
.blank { padding: 40px 24px; }
</style></head><body>
<header><div class="text"><h1>Policies</h1><p class="muted" id="sub">Who may open a page, or use a part of one.</p></div></header>
<div class="cols" id="cols" hidden>
  <nav class="list" id="list" role="listbox" aria-label="Policies"></nav>
  <main class="detail" id="detail"></main>
</div>
<div class="blank" id="blank" hidden></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
let view; let selected = (vscode.getState() || {}).selected; let creating = false; let busy = false; let draft = {};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const NAME = /^[A-Z][A-Za-z0-9]*$/;

window.addEventListener('message', (e) => {
  const m = e.data;
  if (m.type === 'state') {
    view = m.view;
    if (m.create) { creating = true; draft = {}; }
    if (m.select) { selected = m.select; creating = false; }
    busy = false;
    render();
  } else if (m.type === 'idle') { busy = false; renderDetail(); }
  else if (m.type === 'error') { $('cols').hidden = true; $('blank').hidden = false; $('blank').textContent = m.text; }
});

function render() {
  $('sub').innerHTML = 'Who may open a page, or use a part of one.' + (view.file ? ' In <button class="link" data-open="' + esc(view.file) + '" data-line="1">' + esc(view.file) + '</button>.' : '');
  if (!view.signIn) {
    $('cols').hidden = true; $('blank').hidden = false;
    $('blank').innerHTML = '<p>A policy lets in people by their roles or claims, so the app needs sign-in first.</p><vscode-button id="signIn">Set Up Sign-in…</vscode-button>';
    $('signIn').addEventListener('click', () => vscode.postMessage({ type: 'signIn' }));
    return;
  }
  $('blank').hidden = true; $('cols').hidden = false;
  if (!creating && !view.policies.some((p) => p.name === selected)) { selected = view.policies[0]?.name; }
  if (!view.policies.length) { creating = true; }
  vscode.setState({ selected });
  renderList(); renderDetail();
}

function renderList() {
  const items = view.policies.map((p) =>
    '<button class="item" role="option" data-name="' + esc(p.name) + '" aria-selected="' + (!creating && p.name === selected) + '" tabindex="' + (!creating && p.name === selected ? 0 : -1) + '">'
    + '<span class="name">' + esc(p.name) + '</span><span class="rule">' + esc(p.rule) + '</span></button>').join('');
  $('list').innerHTML = items + (view.policies.length ? '' : '<p class="muted empty-list">No policies yet.</p>')
    + '<button class="item new" id="new" aria-selected="' + creating + '"><vscode-icon name="add"></vscode-icon>New Policy</button>';
}

$('list').addEventListener('click', (e) => {
  const b = e.target.closest('.item');
  if (!b || busy) { return; }
  if (b.id === 'new') { creating = true; draft = {}; } else { creating = false; selected = b.dataset.name; vscode.setState({ selected }); }
  renderList(); renderDetail();
  (document.querySelector('.item[aria-selected="true"]') || b).focus();
});
$('list').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') { return; }
  const all = [...document.querySelectorAll('#list .item')];
  const i = all.indexOf(document.activeElement);
  const next = all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
  if (next) { e.preventDefault(); next.click(); }
});

document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]');
  if (o) { vscode.postMessage({ type: 'open', path: o.dataset.open, line: Number(o.dataset.line || 1) }); }
});

function renderDetail() {
  if (creating) { return renderForm(); }
  const p = view.policies.find((x) => x.name === selected);
  if (!p) { $('detail').innerHTML = ''; return; }
  const who = [];
  if (p.roles.length) { who.push('<span>People with ' + (p.roles.length > 1 ? 'any of the roles' : 'the role') + '</span>' + p.roles.map((r) => '<span class="chip">' + esc(r) + '</span>').join('<span class="or">or</span>')); }
  for (const c of p.claims) { who.push('<span>People with the claim</span><span class="chip">' + esc(c.replace('=', ' = ')) + '</span>'); }
  if (p.authenticated) { who.push('<span>Anyone signed in</span>'); }
  const list = (uses, row) => '<ul class="uses">' + uses.map((u) => '<li><button data-open="' + esc(u.path) + '" data-line="' + u.line + '" title="Open ' + esc(u.path) + ':' + u.line + '">' + row(u) + '</button></li>').join('') + '</ul>';
  $('detail').innerHTML = '<h2>' + esc(p.name) + '</h2>'
    + (p.summary ? '<p class="summary">' + esc(p.summary) + '</p>' : '')
    + '<h3>Who gets in</h3>' + (who.length ? who.map((w) => '<div class="who">' + w + '</div>').join('<div class="or" style="margin:4px 0">or</div>') : '<div>Anyone</div>')
    + '<p class="note"><vscode-icon name="info"></vscode-icon><span>izzy can’t change a policy yet. To change who gets in, edit it in ' + (p.path ? '<button class="link" data-open="' + esc(p.path) + '" data-line="' + (p.line || 1) + '">' + esc(p.path) + '</button>' : 'the policies file') + '.</span></p>'
    + '<h3>Pages behind it <span class="count">' + p.pages.length + '</span></h3>'
    + (p.pages.length ? list(p.pages, (u) => '<span class="t">' + esc(u.title) + '</span><span class="addr">' + esc(u.address ?? '') + '</span>') : '<p class="muted">No page names it. Pages are put behind a policy when they’re made, or with an [Authorize] attribute.</p>')
    + '<h3>Also checked in <span class="count">' + p.parts.length + '</span></h3>'
    + (p.parts.length ? '<p class="muted" style="margin:0 0 6px">Parts shown or allowed only to its people.</p>' + list(p.parts, (u) => '<span class="t">' + esc(u.path) + '</span><span class="at">line ' + u.line + '</span>') : '<p class="muted">Nowhere else.</p>');
}

function renderForm() {
  const roles = view.roles.map((r) => '<vscode-checkbox data-role="' + esc(r) + '" label="' + esc(r) + '"' + ((draft.Roles || []).includes(r) ? ' checked' : '') + '></vscode-checkbox>').join('');
  $('detail').innerHTML = '<h2>New Policy</h2><p class="summary muted">It goes in ' + esc(view.file || 'Security/Policies.cs') + ', registered in Program.cs. Pages name it to let in only these people.</p>'
    + '<form id="form" style="margin-top:20px" novalidate>'
    + '<div class="field"><vscode-label for="name">Name</vscode-label><vscode-textfield id="name" placeholder="EditInvoices" value="' + esc(draft.Name || '') + '"></vscode-textfield><p class="help">The name pages use, in C#: a capital letter, then letters and digits.</p><p class="bad" id="nameBad" hidden></p></div>'
    + '<div class="field"><vscode-label for="desc">What it allows</vscode-label><vscode-textfield id="desc" placeholder="Editing invoices" value="' + esc(draft.Description || '') + '"></vscode-textfield></div>'
    + '<div class="field"><vscode-label>Who gets in</vscode-label>'
    + (roles ? '<p class="help" style="margin:0 0 4px">People with any of these roles:</p><div class="roles">' + roles + '</div>' : '')
    + '<vscode-textfield id="moreRoles" placeholder="' + (roles ? 'Other roles, separated by commas' : 'Roles, separated by commas: Admin, Billing') + '" value="' + esc(draft.more || '') + '"></vscode-textfield>'
    + '<p class="help">With Individual accounts, a new role adds Identity’s roles.</p>'
    + '<div class="roles" style="margin-top:12px"><vscode-checkbox id="auth" label="Anyone signed in"' + (draft.Authenticated ? ' checked' : '') + '></vscode-checkbox></div>'
    + '<vscode-textfield id="claims" placeholder="Claims: department=Sales, team" value="' + esc(draft.claims || '') + '"></vscode-textfield>'
    + '<p class="help">A claim as type=value, or a type alone.</p><p class="bad" id="whoBad" hidden></p></div>'
    + '<div class="buttons"><vscode-button id="review"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Reviewing…' : 'Review Changes') + '</vscode-button>'
    + (view.policies.length ? '<vscode-button secondary id="cancel"' + (busy ? ' disabled' : '') + '>Cancel</vscode-button>' : '') + '</div></form>';
  $('review').addEventListener('click', submit);
  $('cancel')?.addEventListener('click', () => { creating = false; renderList(); renderDetail(); });
  $('form').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id !== 'review') { e.preventDefault(); submit(); } });
  $('form').addEventListener('input', (e) => { keep(); if (e.composedPath()[0]?.closest?.('#name') || e.target.id === 'name') { checkName(false); } });
  $('form').addEventListener('change', keep);
  if (!busy) { $('name').focus(); }
}

const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
function keep() {
  if (!$('name')) { return; }
  draft = {
    Name: $('name').value.trim(), Description: $('desc').value.trim(),
    Roles: [...document.querySelectorAll('[data-role]')].filter((c) => c.checked).map((c) => c.dataset.role),
    more: $('moreRoles').value, Authenticated: $('auth').checked, claims: $('claims').value,
  };
}
function checkName(final) {
  const n = $('name').value.trim();
  const why = !n ? (final ? 'Name the policy.' : '')
    : !NAME.test(n) ? 'A C# name: a capital letter, then letters and digits.'
    : view.policies.some((p) => p.name.toLowerCase() === n.toLowerCase()) ? 'The app has a policy named ' + n + ' already.' : '';
  $('nameBad').hidden = !why; $('nameBad').textContent = why;
  return !why;
}
function submit() {
  if (busy) { return; }
  keep();
  const okName = checkName(true);
  const roles = [...new Set([...draft.Roles, ...split(draft.more)])];
  const claims = split(draft.claims);
  const none = !roles.length && !claims.length && !draft.Authenticated;
  $('whoBad').hidden = !none; $('whoBad').textContent = none ? 'Choose who gets in: a role, a claim or anyone signed in.' : '';
  if (!okName || none) { return; }
  busy = true; renderForm();
  vscode.postMessage({ type: 'add', values: { Name: draft.Name, Roles: roles, Authenticated: draft.Authenticated, Claims: claims, Description: draft.Description } });
}
vscode.postMessage({ type: 'ready' });
</script></body></html>`;
}
