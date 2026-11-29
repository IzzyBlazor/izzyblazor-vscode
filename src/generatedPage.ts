// The page for one item in Project › Maintain › Generated: what izzy made, at which version, with which settings,
// and what can be done with it (open its file, its catalog page, its documentation). One tab, reused for each row.
// Update and Make Again come here once izzy can do them (hand-off item 30).
import * as vscode from 'vscode';
import { ListItem, settingLabel } from './cli';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { tabIcon } from './icons';
import { ProjectInfo } from './project';
import { GeneratedItem, generatedRow } from './sidebar';

/** What a row in the Generated list hands the page. */
export interface GeneratedEntry { project: ProjectInfo; item: GeneratedItem; catalog?: ListItem; file?: vscode.Uri }

let panel: vscode.WebviewPanel | undefined;
let current: { entry: GeneratedEntry; title: string; html: string } | undefined;

/** The page as last shown, for the tests. */
export const shownGenerated = () => current && { title: current.title, html: current.html };

const creates = (c?: ListItem) => c?.kind === 'starter' || c?.kind === 'kit';

/** The file the page's Open button opens: the item's main file, or for an app kit or starter, the app's project file. */
const fileOf = (e: GeneratedEntry) => e.file ?? (creates(e.catalog) ? e.project.csproj : undefined);

export function showGenerated(entry: GeneratedEntry) {
  const row = generatedRow(entry.item, entry.catalog);
  if (!panel) {
    panel = vscode.window.createWebviewPanel('izzy.generated', row.label, vscode.ViewColumn.Active, elementsOptions());
    panel.iconPath = tabIcon();
    panel.onDidDispose(() => { panel = undefined; current = undefined; });
    panel.webview.onDidReceiveMessage((msg: string) => {
      const e = current?.entry;
      if (!e) { return; }
      const file = fileOf(e);
      if (msg === 'open' && file) { void vscode.commands.executeCommand('vscode.open', file); }
      if (msg === 'catalog' && e.catalog) { void vscode.commands.executeCommand('izzy.openItem', e.catalog); }
      if (msg === 'docs' && e.catalog?.docs) { void vscode.env.openExternal(vscode.Uri.parse(e.catalog.docs)); }
    });
  }
  const html = page(panel.webview, entry);
  current = { entry, title: row.label, html };
  panel.title = row.label;
  panel.webview.html = html;
  panel.reveal();
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A component parameter as recorded ("Age:int") as people read it ("Age (int)"); a bare name is a string. */
const parameter = (p: string) => { const at = p.indexOf(':'); return at > 0 ? `${p.slice(0, at)} (${p.slice(at + 1)})` : p; };

/** A setting's value as people read it: Yes/No for flags, one line per entry for lists, "None" for an empty list. */
function valueHtml(name: string, v: unknown): string {
  if (Array.isArray(v)) {
    const show = (x: unknown) => (name === 'Parameters' ? parameter(String(x)) : String(x));
    return v.length ? v.map((x) => `<div class="entry">${esc(show(x))}</div>`).join('') : '<span class="muted">None</span>';
  }
  const s = String(v);
  if (s === 'true') { return 'Yes'; }
  if (s === 'false') { return 'No'; }
  return esc(s);
}

function page(webview: vscode.Webview, e: GeneratedEntry): string {
  const nonce = Math.random().toString(36).slice(2);
  const row = generatedRow(e.item, e.catalog);
  const file = fileOf(e);
  const kit = creates(e.catalog);
  const buttons = [
    file ? `<vscode-button data-cmd="open">${kit ? 'Open Project File' : 'Open File'}</vscode-button>` : '',
    // A kit's or starter's catalog page is for making a new app, so it isn't offered for the app you have.
    e.catalog && !kit ? `<vscode-button secondary data-cmd="catalog" title="Its page in the catalog: what it is, its settings, and Add to App.">Show in Catalog</vscode-button>` : '',
    e.catalog?.docs ? `<vscode-button secondary data-cmd="docs" title="${esc(e.catalog.docs)}">Documentation</vscode-button>` : '',
  ].filter(Boolean).join('\n');
  // The shown settings, with their values as recorded (lists stay lists).
  const shown = new Set(row.settings.map(([k]) => k));
  const settings = Object.entries(e.item.settings).filter(([k]) => shown.has(k));
  const rel = file ? vscode.workspace.asRelativePath(file) : undefined;
  // One line under the name: what it is, the version it was made with, and its file.
  const facts = [row.what && esc(row.what), e.item.version && `IzzyBlazor ${esc(e.item.version)}`,
    rel && `<button class="link" data-cmd="open" title="Open ${esc(rel)}">${esc(rel)}</button>`].filter(Boolean);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<style>
${BASE_CSS}
  body { padding: 16px 24px; max-width: 760px; }
  h1 { font-size: 1.6em; font-weight: 600; margin: 0 0 4px; }
  h2 { font-size: 1.1em; font-weight: 600; margin: 24px 0 8px; }
  .facts { margin: 0; }
  .facts .sep { margin: 0 6px; }
  .gone { margin: 8px 0 0; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; margin: 16px 0; }
  table { border-collapse: collapse; }
  th, td { text-align: left; vertical-align: top; padding: 4px 16px 4px 0; line-height: 1.4; }
  .entry + .entry { margin-top: 4px; }
  th { font-weight: normal; color: var(--vscode-descriptionForeground); white-space: nowrap; }
</style></head><body>
<h1>${esc(row.label)}</h1>
${facts.length ? `<p class="facts muted">${facts.join('<span class="sep">\u00b7</span>')}</p>` : ''}
${e.catalog ? '' : `<p class="gone muted">izzy\u2019s catalog doesn\u2019t list ${esc(e.item.id)} any more.</p>`}
${buttons ? `<div class="actions">${buttons}</div>` : ''}
<h2>Settings it was made with</h2>
${settings.length
    ? `<table>${settings.map(([k, v]) => `<tr><th scope="row">${esc(settingLabel(k))}</th><td>${valueHtml(k, v)}</td></tr>`).join('')}</table>`
    : '<p class="muted">None.</p>'}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-cmd]');
    if (b) { ev.preventDefault(); vscode.postMessage(b.dataset.cmd); }
  });
</script>
</body></html>`;
}
