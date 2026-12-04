// The item page: what an item is before anyone fills a form. Opens in an editor tab. Like VS Code's own preview
// tabs: a single click shows the item in one shared preview tab, which the next click reuses; a double-click, or
// Keep Open in the tab's title bar, keeps the page in a tab of its own. With izzyblazor.itemPages.reuseTab off,
// every page gets its own tab. Everything here comes from `izzy show <kind> <id> --json` (or a command's `--help --json`).
import * as vscode from 'vscode';
import { copyText, COPY_FEEDBACK_JS } from './copy';
import { tabIcon } from './icons';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { commandLine, friendlyType, itemCommand, ItemDescription, SettingSchema, settingLabel } from './cli';
// The command line lives in the settings form, where it carries the person's choices (and in the
// catalog's right-click menu). On this page a bare command would build from defaults with no form.
import { tierLabel } from './catalog';
import { exampleList, insertTarget, onDidChangeInsertTarget } from './components';
import { hasPro, isSignedIn, Plan } from './account';

interface Page { panel: vscode.WebviewPanel; desc: ItemDescription; preview: boolean }
/** Kept pages, by item id. */
const kept = new Map<string, Page>();
/** The shared preview tab, when there is one. */
let preview: Page | undefined;

const pages = () => [...kept.values(), ...(preview ? [preview] : [])];
const title = (p: Page) => (p.preview ? `Preview: ${p.desc.name}` : p.desc.name);

function setPreviewContext() {
  const active = pages().find((p) => p.panel.active);
  void vscode.commands.executeCommand('setContext', 'izzy.itemPreviewActive', !!active?.preview);
}

/** Shows an item's page. `keep` gives it a tab of its own (a double-click, Keep Open). */
export function showItemPage(desc: ItemDescription, plan: Plan, keep = false) {
  // Item pages are for clicking through, so they reuse one tab whatever workbench.editor.enablePreview says;
  // izzyblazor.itemPages.reuseTab turns that off.
  const usePreview = !keep && vscode.workspace.getConfiguration('izzyblazor').get<boolean>('itemPages.reuseTab', true);
  const own = kept.get(desc.id);
  if (own) { own.desc = desc; render(own.panel, desc, plan); own.panel.reveal(); return; }
  if (preview && (usePreview || preview.desc.id === desc.id)) {
    // Reuse the preview tab, or keep it when it already shows this item.
    const p = preview;
    p.desc = desc;
    if (!usePreview) { keepPreview(); }
    p.panel.title = title(p);
    render(p.panel, desc, plan);
    p.panel.reveal();
    setPreviewContext();
    return;
  }
  const panel = vscode.window.createWebviewPanel('izzy.item', desc.name, vscode.ViewColumn.Active, elementsOptions());
  panel.iconPath = tabIcon();
  const entry: Page = { panel, desc, preview: usePreview };
  panel.title = title(entry);
  if (usePreview) { preview = entry; } else { kept.set(desc.id, entry); }
  panel.onDidDispose(() => {
    if (preview === entry) { preview = undefined; } else { kept.delete(entry.desc.id); }
    setPreviewContext();
  });
  panel.onDidChangeViewState(() => setPreviewContext());
  panel.webview.onDidReceiveMessage((msg: string) => {
    const d = entry.desc;
    // Acting on a preview page keeps it, as editing a previewed file does.
    if (entry.preview && msg !== 'docs' && msg !== 'copy') { keepPreview(); }
    if (msg.startsWith('example:')) { void vscode.commands.executeCommand('izzy.insertExample', d, msg.slice(8)); return; }
    const creates = d.kind === 'starter' || d.kind === 'kit';
    // The blank page and component have their own forms (folder, route, render mode, navigation).
    // CRUD starts from a model class: the same form as Project › Add › CRUD Data Grid and CRUD Pages, on izzy's own mode.
    // A recipe (Email) is set up in Project › Configure, with the app's own settings.
    const run = d.id === 'page' ? 'izzy.newPage' : d.id === 'razor' ? 'izzy.newComponent' : d.id === 'crud' ? 'izzy.addCrud' : d.kind === 'recipe' ? 'izzy.configure'
      : d.kind === 'component' ? 'izzy.insertComponent' : creates ? 'izzy.newApp' : 'izzy.addItem';
    if (msg === 'run') { void vscode.commands.executeCommand(run, d); }
    if (msg === 'insertBlock') { void vscode.commands.executeCommand('izzy.insertBlock', d); return; }
    if (msg === 'example') { void vscode.commands.executeCommand('izzy.insertExample', d); }
    if (msg === 'signin') { void vscode.commands.executeCommand('izzy.signIn'); }
    if (msg === 'gate-pro') { void vscode.commands.executeCommand('izzy.showGate', 'pro', d.name); }
    if (msg === 'docs' && d.docs) { void vscode.env.openExternal(vscode.Uri.parse(d.docs)); }
    if (msg === 'copy') {
      void copyText(commandLine(itemCommand(d)));
    }
  });
  render(panel, desc, plan);
  setPreviewContext();
}

/** Keep Open: the preview tab becomes the item's own tab, and the next single click opens a new preview. */
export function keepPreview() {
  const p = preview;
  if (!p) { return; }
  preview = undefined;
  const other = kept.get(p.desc.id);
  if (other && other !== p) { other.panel.dispose(); }
  p.preview = false;
  kept.set(p.desc.id, p);
  p.panel.title = title(p);
  setPreviewContext();
}

// The insert buttons name their target page and line; keep them current without redrawing the page.
let targetTimer: NodeJS.Timeout | undefined;
onDidChangeInsertTarget(() => {
  clearTimeout(targetTimer);
  targetTimer = setTimeout(() => {
    const t = insertTarget();
    for (const { panel } of pages()) { void panel.webview.postMessage({ type: 'target', file: t?.file ?? null, line: t?.line ?? null }); }
  }, 150);
});

/** Redraws every open item page, so signing in or out updates their buttons at once. */
export function refreshItemPages(plan: Plan) {
  for (const { panel, desc } of pages()) { render(panel, desc, plan); }
}

const MODE_NAMES: Record<string, string> = {
  'Static SSR': 'Static', static: 'Static', Static: 'Static', interactive: 'Interactive', Interactive: 'Interactive',
  Server: 'Server', server: 'Server', WebAssembly: 'WebAssembly', webassembly: 'WebAssembly', Auto: 'Auto', auto: 'Auto',
};
const modeName = (k: string) => MODE_NAMES[k] ?? (k ? k[0].toUpperCase() + k.slice(1) : k);

/** One sentence for render modes: "Works in every render mode", or which modes it works in. */
function modeSentence(modes: Record<string, string>): string | undefined {
  const entries = Object.entries(modes ?? {});
  if (!entries.length) { return undefined; }
  const full = entries.filter(([, v]) => v.toLowerCase() === 'full').map(([k]) => modeName(k));
  const partly = entries.filter(([, v]) => v.toLowerCase() === 'partial').map(([k]) => modeName(k));
  const none = entries.filter(([, v]) => v.toLowerCase() === 'none').map(([k]) => modeName(k));
  if (full.length === entries.length) { return 'Works in every render mode.'; }
  const list = (xs: string[], joiner: string) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${joiner} ${xs[xs.length - 1]}`);
  const parts = [full.length ? `Works in ${list(full, 'and')}` : '', partly.length ? `partly in ${list(partly, 'and')}` : ''].filter(Boolean);
  return `${parts.join('; ')}${none.length ? `, not ${list(none, 'or')}` : ''}.`;
}

/** First sentence, and the rest (shown behind "More"). */
function splitSentence(text: string): [string, string] {
  const m = text.match(/^(.+?[.!?])(\s+[A-Z(].*)?$/s);
  return m ? [m[1], (m[2] ?? '').trim()] : [text, ''];
}

const GROUPS: Record<string, string> = { FieldBase: 'Field', LayoutItemBase: 'Layout', StyledComponentBase: 'Styling', IzzyComponentBase: 'Common' };
const groupName = (g: string) => GROUPS[g] ?? g.replace(/(Component)?Base$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');

/** Name and summary of a slot, event, part or example, whatever shape describe gives it. */
function entry(x: unknown): { name: string; type?: string; summary?: string } {
  if (typeof x === 'string') { return { name: x }; }
  const o = (x ?? {}) as Record<string, unknown>;
  return {
    name: String(o.name ?? o.title ?? o.id ?? ''),
    type: (o.type ?? o['x-type']) as string | undefined,
    summary: (o.summary ?? o.description ?? o.title) as string | undefined,
  };
}

/** Text with `backticked` code (izzy keeps the XML docs' <c> that way) shown in the editor font. */
function codeSpans(text: string, esc: (s: unknown) => string): string {
  return esc(text).replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** A type, shown as a Razor author reads it (`item => value`), with the C# type in a tooltip when they differ. */
function typeHtml(type: string | undefined, esc: (s: unknown) => string): string {
  if (!type) { return ''; }
  const short = friendlyType(type);
  return `<span class="opt-type"${short !== type ? ` title="${esc(type)}"` : ''}>${esc(short)}</span>`;
}

/** A component's page is its API reference: every option with type and default, then events, slots, parts and examples. */
function componentReference(desc: ItemDescription, esc: (s: unknown) => string): string {
  const props = Object.entries(desc.parameters.properties).filter(([, p]) => !p['x-hidden']);
  const required = new Set(desc.parameters.required ?? []);
  const opt = ([n, p]: [string, SettingSchema]) => {
    const [first, rest] = splitSentence(p.description ?? '');
    const def = p['x-default'] ?? (p.default !== undefined ? String(p.default) : '');
    return `<div class="opt" data-search="${esc(`${n} ${settingLabel(n, p)} ${p.description ?? ''}`.toLowerCase())}">
      <div class="opt-head"><span class="opt-name">${esc(n)}</span>${typeHtml(p['x-type'], esc)}${required.has(n) ? '<span class="opt-def req">Required</span>' : ''}${p.enum?.length
        ? `<span class="opt-def">${p.enum.map((v) => (v === def ? `<b>${esc(v)}</b> (default)` : esc(v))).join(' \u00b7 ')}</span>`
        : def && !required.has(n) ? `<span class="opt-def">Default <code>${esc(def)}</code></span>` : ''}</div>
      ${first ? `<p class="opt-desc">${codeSpans(first, esc)}${rest ? ` <button type="button" class="link more-link" data-more>More</button><span class="rest" hidden> ${codeSpans(rest, esc)}</span>` : ''}</p>` : ''}
    </div>`;
  };
  // Required options first, then the important ones, then the rest in izzy's order.
  const rank = ([n, p]: [string, SettingSchema]) => (required.has(n) ? 0 : p['x-priority'] === 'important' ? 1 : 2);
  props.sort((a, b) => rank(a) - rank(b));
  const own = props.filter(([, p]) => !p['x-group']);
  const groups = new Map<string, [string, SettingSchema][]>();
  for (const e of props.filter(([, p]) => p['x-group'])) {
    const g = groupName(e[1]['x-group']!);
    groups.set(g, [...(groups.get(g) ?? []), e]);
  }
  const section = (title: string, items: string[], open: boolean) =>
    items.length ? `<vscode-collapsible class="group" heading="${esc(title)}" description="${items.length}" ${open ? 'open' : ''}><div class="opts">${items.join('')}</div></vscode-collapsible>` : '';
  const list = (title: string, xs: unknown[] | undefined) => {
    const items = (xs ?? []).map(entry).filter((x) => x.name);
    return section(title, items.map((x) => `<div class="opt" data-search="${esc(`${x.name} ${x.summary ?? ''}`.toLowerCase())}"><div class="opt-head"><span class="opt-name">${esc(x.name)}</span>${typeHtml(x.type, esc)}</div>${x.summary && x.summary !== x.name ? `<p class="opt-desc">${codeSpans(x.summary, esc)}</p>` : ''}</div>`), false);
  };
  const total = props.length;
  return `<h2>Options</h2>
<div class="ref">
${total > 8 ? `<vscode-textfield class="ref-filter" placeholder="Filter ${total} options" aria-label="Filter options"><vscode-icon slot="content-before" name="filter"></vscode-icon></vscode-textfield>` : ''}
${section(`${desc.name} options`, own.map(opt), true)}
${[...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([g, es]) => section(g, es.map(opt), false)).join('')}
${list('Events', desc.events)}
${list('Slots', desc.slots)}
${list('Parts', desc.parts)}
<div id="examples"></div>${section('Examples', exampleList(desc.examples).map((x, i) => `<div class="opt"><div class="opt-head"><span class="ex-name">${esc(x.title)}</span>${i === 0 ? '<span class="opt-def">Default</span>' : ''}<button type="button" class="link needs-target" data-cmd="example:${esc(x.name)}" ${insertTarget() ? '' : 'hidden'}>Insert</button></div>${x.detail ? `<p class="opt-desc">${esc(x.detail)}</p>` : ''}${x.picture ? `<figure class="shot ex-shot"><img class="light" src="${esc(x.picture.light)}" alt="${esc(x.title)}" loading="lazy"><img class="dark" src="${esc(x.picture.dark)}" alt="${esc(x.title)}" loading="lazy"></figure>` : ''}</div>`), true)}
</div>`;
}

function render(panel: vscode.WebviewPanel, desc: ItemDescription, plan: Plan) {
  const nonce = Math.random().toString(36).slice(2);
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const webview = panel.webview;

  const creates = desc.kind === 'starter' || desc.kind === 'kit';
  const reach =
    desc.tier === 'pro' && !hasPro(plan) ? 'pro' :
    desc.tier === 'account' && !isSignedIn(plan) ? 'account' : 'ok';
  const isComponent = desc.kind === 'component';
  const target = insertTarget();
  // Insert buttons say where they insert: the page the person was last in, and the line.
  const intoLabel = (t?: { file: string }) => (t ? `Insert into ${t.file}` : 'Insert');
  const action = isComponent ? intoLabel(target) : creates ? 'Create an App' : desc.id === 'crud' ? 'Choose a Model\u2026' : desc.kind === 'recipe' ? 'Set Up\u2026' : 'Add to App';
  const exampleCount = desc.examples?.length ?? 0;
  const isBlock = desc.kind === 'block' || desc.kind === 'section';
  const blockAtCursor = isBlock
    ? `<vscode-button data-cmd="run" class="add" ${target ? 'secondary' : ''} title="Adds the block to the app: its settings say which page.">Add to App\u2026</vscode-button>` : '';
  const secondary = isComponent && exampleCount
    ? (exampleCount > 1
      ? `<vscode-button secondary class="needs-target" data-jump="examples" ${target ? '' : 'hidden'} title="Shows this component's examples below, each with its own Insert.">Insert Example\u2026</vscode-button>`
      : `<vscode-button secondary class="needs-target" data-cmd="example" ${target ? '' : 'hidden'} title="Inserts the example's markup at the cursor's line, with any @using lines and @code members it needs.">Insert Example</vscode-button>`)
    : '';
  const primary =
    reach === 'pro' ? `<vscode-button data-cmd="gate-pro">Reserve the Founding Price</vscode-button><span class="note">${esc(desc.name)} is part of IzzyBlazor Pro.</span>` :
    reach === 'account' ? `<vscode-button data-cmd="signin">Sign In to Use</vscode-button><span class="note">${esc(desc.name)} needs a free account.</span>` :
    `${isBlock
      ? `<vscode-button class="insert" data-cmd="insertBlock" ${target ? '' : 'hidden'}>${esc(intoLabel(target))}\u2026</vscode-button>`
      : `<vscode-button class="${isComponent ? 'insert' : ''}" data-cmd="run" ${isComponent && !target ? 'hidden' : ''}>${esc(action)}</vscode-button>`}${blockAtCursor}${secondary}
`;
  const label = tierLabel(desc);
  const labelTip = '';

  // "Starter" alone when the category repeats the kind; "Block · Heroes" when it adds something.
  const kind = desc.kind[0].toUpperCase() + desc.kind.slice(1);
  const category = desc.category && !desc.category.toLowerCase().startsWith(desc.kind) ? desc.category : '';
  const meta = [kind === 'Kit' ? 'App kit' : kind, category].filter(Boolean).join(' · ');

  // Pictures come from izzyblazor.com (alpha.25+): the item's card picture, or a starter's or kit's
  // screens with a strip of thumbnails. Offline, a picture that fails to load hides itself.
  const screens = desc.screens ?? [];
  const pair = (light: string, dark: string, alt: string, cls = '') =>
    `<img class="light ${cls}" src="${esc(light)}" alt="${esc(alt)}"><img class="dark ${cls}" src="${esc(dark)}" alt="${esc(alt)}">`;
  let picture = '';
  if (screens.length) {
    const first = screens[0];
    picture = `<figure class="shot screens" id="shot">${pair(first.light, first.dark, first.alt, first.phone ? 'phone' : '')}
      <figcaption><span id="caption">${esc(first.caption)}</span>${screens.length > 1 ? `<span class="step"><vscode-icon name="chevron-left" action-icon data-step="-1" label="Previous screen" title="Previous screen (Left arrow)"></vscode-icon><span id="pos" aria-live="polite">1 of ${screens.length}</span><vscode-icon name="chevron-right" action-icon data-step="1" label="Next screen" title="Next screen (Right arrow)"></vscode-icon></span>` : ''}</figcaption></figure>
      ${screens.length > 1 ? `<div class="strip" role="list" aria-label="Screens">${screens.map((sc, i) => `<button class="thumb ${sc.phone ? 'phone' : ''}" role="listitem" data-screen="${i}" aria-label="${esc(sc.caption)}" title="${esc(sc.caption)}" ${i === 0 ? 'aria-current="true"' : ''}>${pair(sc.thumbnail, sc.thumbnailDark, '')}</button>`).join('')}</div>` : ''}`;
  } else if (desc.picture) {
    picture = `<figure class="shot card${isComponent ? ' comp' : ''}">${pair(desc.picture.light, desc.picture.dark, isComponent ? `${desc.name}, as its docs page shows it` : `${desc.name}, as generated`)}</figure>`;
  }
  const screenData = JSON.stringify(screens.map((sc) => ({ light: sc.light, dark: sc.dark, alt: sc.alt, caption: sc.caption, phone: sc.phone }))).replace(/</g, '\\u003c');

  const settings = Object.entries(desc.parameters.properties).filter(([, s]) => !s['x-hidden']);
  const important = settings.filter(([, s]) => s['x-priority'] === 'important');
  const shown = important.length ? important : settings.slice(0, 3);
  const more = settings.length - shown.length;
  const modes = modeSentence(desc.modes ?? {});

  webview.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce, { img: 'https:' })}
<style>
  ${BASE_CSS}
  body { padding: 0 24px 40px; max-width: 880px; line-height: 1.5; }
  header { margin: 24px 0 16px; }
  h1 { font-size: 1.7em; font-weight: 600; margin: 0; display: flex; gap: 8px; align-items: center; line-height: 1.2; }
  .meta { color: var(--vscode-descriptionForeground); margin: 4px 0 0; }
  .lead { font-size: 1.08em; margin: 12px 0 0; max-width: 70ch; }
  .actions { display: flex; gap: 8px 12px; flex-wrap: wrap; align-items: center; margin: 20px 0 8px; }
  .note { color: var(--vscode-descriptionForeground); }
  /* Pictures at their own size or smaller, never stretched to the tab: a block's card picture is made for a
     card, a starter's screens for a page. The frame shrinks to the picture. */
  .shot { margin: 20px 0 8px; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 6px; overflow: hidden; background: var(--vscode-editorWidget-background); width: fit-content; max-width: 100%; }
  .shot img { display: block; width: auto; height: auto; max-width: 100%; margin: 0 auto; }
  /* The cap is on the frame, so the frame and the picture are the same width. */
  .shot.card { max-width: min(100%, 720px); }
  .shot.screens { max-width: min(100%, 1100px); }
  /* A component's picture is taken at 1x, 720 wide: at most 360 CSS pixels keeps it sharp on a high-DPI screen. */
  .shot.card.comp { max-width: min(100%, 360px); }
  .shot img.phone { max-height: 560px; }
  .shot figcaption { max-width: 100%; }
  .shot figcaption { padding: 6px 8px 6px 12px; color: var(--vscode-descriptionForeground); border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); display: flex; align-items: center; gap: 8px; }
  .shot figcaption #caption { flex: 1; min-width: 0; }
  .shot figcaption .step { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; }
  /* A screen fits the tab with its caption and thumbnails, on a laptop as on a large monitor. */
  .shot.screens img { max-height: max(200px, calc(100vh - 340px)); }
  body.vscode-light img.dark, body.vscode-high-contrast-light img.dark { display: none !important; }
  body.vscode-dark img.light, body.vscode-high-contrast:not(.vscode-high-contrast-light) img.light { display: none !important; }
  .strip { display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px 8px; }
  .thumb { padding: 0; border: 2px solid transparent; border-radius: 4px; background: var(--vscode-editorWidget-background); flex: 0 0 auto; width: 128px; height: 76px; overflow: hidden; cursor: pointer; }
  .thumb:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
  .thumb.phone { width: 40px; }
  /* Same height for every thumbnail; a tall capture shows its top, which is what tells pages apart. */
  .thumb img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
  .thumb[aria-current="true"] { border-color: var(--vscode-focusBorder); }
  .facts { display: grid; grid-template-columns: max-content 1fr; gap: 6px 24px; margin: 20px 0 0; }
  .facts dt { color: var(--vscode-descriptionForeground); }
  .facts dd { margin: 0; }
  h2 { font-size: 1.05em; font-weight: 600; margin: 28px 0 8px; }
  .settings { list-style: none; padding: 0; margin: 0; }
  .settings li { margin: 0 0 10px; }
  .settings b { font-weight: 600; }
  .settings span { display: block; color: var(--vscode-descriptionForeground); }
  .more { color: var(--vscode-descriptionForeground); margin: 4px 0 0; }
  ul.a11y { padding-left: 20px; margin: 0; } ul.a11y li { margin: 4px 0; }
  .ref-filter { width: 100%; max-width: 360px; margin: 0 0 8px; }
  .ref vscode-collapsible { margin: 0 0 2px; }
  .opts { padding: 2px 8px 8px 22px; }
  .opt { padding: 6px 0 6px 2px; border-top: 1px solid color-mix(in srgb, var(--vscode-widget-border, #8884) 50%, transparent); }
  .opt:first-of-type { border-top: 0; }
  .opt-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
  .opt-name { font-weight: 600; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); }
  .opt-type { font-family: var(--vscode-editor-font-family); font-size: 0.92em; color: var(--vscode-symbolIcon-typeParameterForeground, var(--vscode-descriptionForeground)); }
  .opt-def { color: var(--vscode-descriptionForeground); font-size: 0.92em; }
  .opt-def code { font-family: var(--vscode-editor-font-family); }
  .opt-desc { margin: 2px 0 0; color: var(--vscode-descriptionForeground); max-width: 90ch; }
  .opt-desc code { font-family: var(--vscode-editor-font-family); font-size: 0.95em; color: var(--vscode-foreground); }
  .ex-name { font-weight: 600; }
  .ex-shot { margin: 8px 0 4px; max-width: min(100%, 560px); }
  .target { margin: -2px 0 8px; color: var(--vscode-descriptionForeground); font-size: 0.95em; }
  .opt-def b { color: var(--vscode-foreground); font-weight: 600; }
  .opt-def.req { color: var(--vscode-foreground); font-weight: 600; }
  .rest { color: var(--vscode-descriptionForeground); }
  .cmdline { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; }
  .cmd { word-break: break-all; }
  .cmdnote { display: block; color: var(--vscode-descriptionForeground); font-size: 0.92em; margin-top: 2px; }
</style></head><body>
<header>
  <h1>${esc(desc.name)} ${label ? `<vscode-badge ${labelTip ? `title="${esc(labelTip)}"` : ''}>${esc(label)}</vscode-badge>` : ''}</h1>
  <p class="meta">${esc(meta)}</p>
  <p class="lead">${esc(desc.summary)}</p>
</header>
<div class="actions">
  ${primary}
  ${desc.docs ? `<button type="button" class="link" data-cmd="docs">View on izzyblazor.com</button>` : ''}
</div>
${isBlock || isComponent ? `<p class="target"><span class="where" ${target ? '' : 'hidden'}>At line <span class="line">${target?.line ?? ''}</span>, where your cursor was.</span><span class="nowhere" ${target ? 'hidden' : ''}>Open a .razor page to insert ${isComponent ? 'it' : 'the block'} there.</span></p>` : ''}
${picture}
<dl class="facts">
  ${modes ? `<dt>Render modes</dt><dd>${esc(modes)}${desc.modesNote ? `<div class="muted">${codeSpans(desc.modesNote, esc)}</div>` : ''}</dd>` : desc.modesNote ? `<dt>Render modes</dt><dd>${codeSpans(desc.modesNote, esc)}</dd>` : ''}
  <dt>Access</dt><dd>${desc.tier === 'pro' ? 'IzzyBlazor Pro' : desc.tier === 'account' ? 'Free account' : 'No account needed'}</dd>
  <dt>izzy command</dt><dd><span class="cmdline"><code class="cmd">${esc(commandLine(itemCommand(desc)))}</code><vscode-icon name="copy" action-icon class="copy" data-cmd="copy" label="Copy command" title="Copy command (to run in a terminal or give to a coding agent)"></vscode-icon></span><span class="cmdnote">${desc.kind === 'starter' || desc.kind === 'kit' ? 'Run it in the folder the app should go in.' : desc.kind === 'component' ? 'Run it in the app\u2019s folder; &lt;file&gt;:&lt;line&gt;:&lt;col&gt; is where the tag goes.'
    : desc.id === 'crud' ? 'Run it in the app\u2019s folder; &lt;Model&gt; is the name of your model class, such as Customer.' : 'Run it in the app\u2019s folder.'}</span></dd>
  ${desc.components?.length ? `<dt>Built from</dt><dd><button type="button" class="link" data-more>${desc.components.length} IzzyBlazor ${desc.components.length === 1 ? 'component' : 'components'}</button><span class="rest" hidden>${desc.components.map(esc).join(', ')}</span></dd>` : ''}
</dl>
${isComponent ? componentReference(desc, esc) : (shown.length ? `<h2>What you can choose</h2><ul class="settings">${shown.map(([n, s]) => `<li><b>${esc(settingLabel(n, s))}</b><span>${codeSpans(s.description ?? '', esc)}</span></li>`).join('')}</ul>${more > 0 ? `<p class="more"><button type="button" class="link" data-more>Show ${more} more ${more === 1 ? 'setting' : 'settings'}</button></p><ul class="settings" hidden>${settings.filter((e) => !shown.includes(e)).map(([n, s]) => `<li><b>${esc(settingLabel(n, s))}</b><span>${codeSpans(s.description ?? '', esc)}</span></li>`).join('')}</ul>` : ''}` : '')}
${desc.accessibility?.length ? `<h2>Accessibility</h2><ul class="a11y">${desc.accessibility.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const screens = ${screenData};
  window.addEventListener('message', ({ data }) => {
    if (data.type !== 'target') return;
    const has = !!data.file;
    document.querySelectorAll('.insert').forEach((b) => {
      b.hidden = !has;
      if (has) b.textContent = 'Insert into ' + data.file + (b.dataset.cmd === 'insertBlock' ? '\u2026' : '');
    });
    document.querySelectorAll('.needs-target').forEach((b) => { b.hidden = !has; });
    document.querySelectorAll('.where').forEach((w) => { w.hidden = !has; });
    document.querySelectorAll('.nowhere').forEach((w) => { w.hidden = has; });
    document.querySelectorAll('.where .line').forEach((l) => { l.textContent = data.line ?? ''; });
    // With a page to insert into, Insert is the main button and Add to App steps back.
    const add = document.querySelector('[data-cmd="run"].add');
    if (add) add.toggleAttribute('secondary', has);
  });
  document.body.addEventListener('click', (e) => {
    const j = e.target.closest('[data-jump]');
    if (j) {
      const anchor = document.getElementById(j.dataset.jump);
      const d = anchor && anchor.nextElementSibling;
      if (d && d.tagName === 'VSCODE-COLLAPSIBLE') {
        d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const first = d.querySelector('[data-cmd^="example:"]'); if (first) first.focus({ preventScroll: true });
      }
      return;
    }
    const m = e.target.closest('[data-more]');
    if (m) {
      e.preventDefault();
      // The hidden part follows the link, or (Show N more settings) its paragraph.
      const wrap = m.parentElement && m.parentElement.classList.contains('more') ? m.parentElement : null;
      const rest = m.nextElementSibling || (wrap && wrap.nextElementSibling);
      if (rest) rest.hidden = false;
      (wrap || m).remove();
      return;
    }
    const b = e.target.closest('[data-cmd]');
    if (b) {
      e.preventDefault();
      vscode.postMessage(b.dataset.cmd);
      if (b.classList.contains('copy')) izzyCopied(b);
      return;
    }
    const t = e.target.closest('[data-screen]');
    if (t) { showScreen(Number(t.dataset.screen)); return; }
    const st = e.target.closest('[data-step]');
    if (st) { showScreen(current + Number(st.dataset.step)); }
  });
  // The screens: by thumbnail, by the arrows in the caption, or by the Left and Right keys.
  let current = 0;
  function showScreen(i) {
    if (!screens.length) return;
    current = (i + screens.length) % screens.length;
    const sc = screens[current];
    const [light, dark] = document.querySelectorAll('#shot img');
    light.src = sc.light; dark.src = sc.dark; light.alt = dark.alt = sc.alt;
    light.classList.toggle('phone', sc.phone); dark.classList.toggle('phone', sc.phone);
    document.getElementById('caption').textContent = sc.caption;
    const pos = document.getElementById('pos'); if (pos) pos.textContent = (current + 1) + ' of ' + screens.length;
    document.querySelectorAll('[data-screen]').forEach((x) => x.removeAttribute('aria-current'));
    const th = document.querySelector('[data-screen="' + current + '"]');
    if (th) {
      th.setAttribute('aria-current', 'true');
      // Scroll the strip sideways only, never the page.
      const strip = th.parentElement;
      strip.scrollTo({ left: th.offsetLeft - strip.offsetLeft - (strip.clientWidth - th.offsetWidth) / 2, behavior: 'smooth' });
    }
  }
  ${COPY_FEEDBACK_JS}
  document.addEventListener('keydown', (e) => {
    if (screens.length < 2 || e.target.closest('vscode-textfield, input, textarea')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); showScreen(current + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); showScreen(current - 1); }
  });
  const rf = document.querySelector('.ref-filter');
  if (rf) rf.addEventListener('input', () => {
    const q = String(rf.value || '').trim().toLowerCase();
    document.querySelectorAll('.ref .opt').forEach((o) => { o.hidden = !!q && !o.dataset.search.includes(q); });
    document.querySelectorAll('.ref vscode-collapsible.group').forEach((d) => {
      const any = [...d.querySelectorAll('.opt')].some((o) => !o.hidden);
      d.hidden = !any; if (q && any) d.open = true;
    });
  });
  document.querySelectorAll('img').forEach((img) => img.addEventListener('error', () => {
    const f = img.closest('figure, .strip'); if (f) f.hidden = true;
  }));
</script></body></html>`;
}
