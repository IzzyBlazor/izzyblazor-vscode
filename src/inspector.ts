// The Properties view: the options of the component under the cursor in a .razor page.
// Reading uses `izzy inspect` (free account); changing an option uses `izzy set` (Pro). Both run against
// the editor's buffer with --stdin, and changes are applied through the editor so undo works.
import * as vscode from 'vscode';
import { Account, isSignedIn } from './account';
import * as path from 'node:path';
import { CliError, cliReady, ComponentCatalog, friendlyType, Inspection, isOlder, ItemDescription, Izzy, kebab, MIN_CLI, SettingSchema, settingLabel, TokenChoice } from './cli';
import { applyToBuffer, ComponentData, where } from './components';
import { ancestors, findTag } from './markup';
import { BASE_CSS, elementsHead, elementsOptions, iconPicker } from './elements';
import { IconLists, iconValue } from './iconList';
import { pickProject, ProjectInfo } from './project';
import { COLOR_GROUPS } from './colorsTab';

type State =
  | { kind: 'idle'; message: string }
  | { kind: 'signedOut' }
  | { kind: 'error'; message: string }
  | { kind: 'component'; inspection: Inspection; desc?: ItemDescription; catalog: ComponentCatalog; project: ProjectInfo; doc: vscode.TextDocument; version: number; groups?: Map<string, string> };

/**
 * An attribute's value as the page writes it: Gap="new Responsive<int>() { Base = 8 }" gives
 * new Responsive<int>() { Base = 8 }. Shown for C# and bound values, rather than inspect's reading of them.
 */
function writtenValue(a: { name?: string; written: string; expression: string | null; value: string | null }): string {
  let raw = a.written.trim();
  // `written` may be the whole attribute (Gap="...") or just its value ("..."); strip the name only when it's there.
  if (a.name && raw.toLowerCase().startsWith(a.name.toLowerCase())) {
    const rest = raw.slice(a.name.length).trimStart();
    if (rest.startsWith('=')) { raw = rest.slice(1).trim(); }
  }
  const quoted = raw.match(/^(["'])([\s\S]*)\1$/);
  if (quoted) { raw = quoted[2]; }
  raw = raw.replace(/^@\(([\s\S]*)\)$/, '$1').replace(/^@/, '').trim();
  return raw || a.expression || a.written;
}

/** One entry in an Accent or Color option's list. A heading is a dimmed entry that can't be picked. */
export interface ChoiceEntry { value: string; label: string; selected?: boolean; heading?: boolean; }

/** Whether the tag's value is this choice: `Accent.Promo`, `Accent.Token("promo")`, or the bare name. */
export function isChoice(c: TokenChoice, value: string, type: string): boolean {
  const v = value.replace(/\s+/g, '');
  if (v === c.write || v === c.name) { return true; }
  return !!c.token && (v === `${type}.Token("${c.token}")` || v === `${type}.Token('${c.token}')`);
}


/**
 * A library color's group from `list tokens` (CSS variable → group), by name: `SurfaceSunken` is
 * `--ib-color-surface-sunken`. Undefined for one with no CSS variable (Transparent, CurrentColor).
 * TODO(cli): a `group` on inspect's choices would say it directly.
 */
export function colorGroupOf(groups: Map<string, string>, name: string): string | undefined {
  return groups.get(`--ib-color-${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`);
}

/**
 * The list for an option with izzy's choices (inspect's `choices`, keyed by the option's type): Default, the library's
 * values, then the app's own under "Your app". A long list (Color's 38) is in the Colors tab's groups when `groups`
 * (CSS variable → group) is given, with the rest under "Other". A value the list doesn't have
 * (`Accent.Of("#0d9488")`) is kept as written.
 */
export function choiceEntries(choices: TokenChoice[], type: string, value: string, fallback: string, groups?: Map<string, string>): ChoiceEntry[] {
  const word = (v: string) => (v.startsWith(`${type}.`) ? v.slice(type.length + 1) : v);
  const hit = value ? choices.find((c) => isChoice(c, value, type)) : undefined;
  const entry = (c: TokenChoice): ChoiceEntry => ({ value: c.write, label: c.name, selected: c === hit });
  const lib = choices.filter((c) => !c.own), own = choices.filter((c) => c.own);
  const out: ChoiceEntry[] = [{ value: '', label: fallback ? `${word(fallback)} (default)` : 'Default', selected: !value }];
  if (groups?.size && lib.length > 8) {
    const by = new Map<string, TokenChoice[]>();
    for (const c of lib) { const g = colorGroupOf(groups, c.name) ?? 'Other'; by.set(g, [...(by.get(g) ?? []), c]); }
    for (const g of [...COLOR_GROUPS, ...[...by.keys()].filter((k) => !COLOR_GROUPS.includes(k) && k !== 'Other'), 'Other']) {
      const list = by.get(g);
      if (list?.length) { out.push({ value: '', label: g, heading: true }, ...list.map(entry)); }
    }
    if (own.length) { out.push({ value: '', label: 'Your app', heading: true }, ...own.map(entry)); }
    if (value && !hit) { out.push({ value, label: value, selected: true }); }
    return out;
  }
  if (own.length) { out.push({ value: '', label: 'IzzyBlazor', heading: true }); }
  out.push(...lib.map(entry));
  if (own.length) { out.push({ value: '', label: 'Your app', heading: true }, ...own.map(entry)); }
  if (value && !hit) { out.push({ value, label: value, selected: true }); }
  return out;
}

/** The choices izzy gave for an option's type (`Accent?` uses Accent's). */
export function choicesFor(inspection: Inspection, p: SettingSchema): { type: string; list: TokenChoice[] } | undefined {
  const type = p['x-type']?.replace(/\?$/, '');
  const list = type ? inspection.choices?.[type] : undefined;
  return type && list?.length ? { type, list } : undefined;
}

/** Shared bases as words: FieldBase → Field, LayoutItemBase → Layout. */
/** Whether this editor lets extensions put views in the secondary side bar (VS Code 1.106 and later). */
export function secondarySidebarSupported(): boolean {
  return !isOlder(vscode.version, '1.106.0');
}

/** The Properties view's id where it lives in this editor. */
export function viewId(): string {
  return secondarySidebarSupported() ? 'izzy.properties' : 'izzy.inspectorLeft';
}

function groupName(group: string): string {
  const known: Record<string, string> = {
    FieldBase: 'Field', LayoutItemBase: 'Layout', StyledComponentBase: 'Styling', IzzyComponentBase: 'Common',
  };
  if (known[group]) { return known[group]; }
  const words = group.replace(/(Component)?Base$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  return words ? words[0].toUpperCase() + words.slice(1).toLowerCase() : group;
}

export class Inspector implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private state: State = { kind: 'idle', message: 'Click a component in a .razor page to see its options.' };
  private timer: NodeJS.Timeout | undefined;
  private pending: vscode.CancellationTokenSource | undefined;
  private readonly subs: vscode.Disposable[] = [];
  /** none: no page yet (or VS Code discarded the hidden view's page). loading: the page is set but its script
   *  hasn't said it's listening, so an update posted now would be lost. ready: it takes in-place updates. */
  private page: 'none' | 'loading' | 'ready' = 'none';

  constructor(private readonly izzy: Izzy, private readonly account: Account, private readonly data: ComponentData, private readonly icons: IconLists,
    /** The library's CSS variables and their groups (list tokens), for the Color list's groups. */
    private readonly colorGroups?: (project: ProjectInfo) => Promise<Map<string, string>>) {
    this.subs.push(
      vscode.window.onDidChangeTextEditorSelection((e) => this.onSelection(e)),
      vscode.workspace.onDidChangeTextDocument((e) => this.onEdit(e)),
      account.onDidChange(() => this.render()),
    );
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    this.page = 'none';
    view.webview.options = elementsOptions();
    view.webview.onDidReceiveMessage((m) => this.onMessage(m));
    view.onDidChangeVisibility(() => {
      // A hidden view's page is discarded; reload it in full when it shows again.
      if (!view.visible) { this.page = 'none'; return; }
      this.render();
      if (!this.locked) { this.inspectActive(); }
    });
    this.render();
    this.inspectActive();
  }

  /**
   * Locked: the view stays on its component while the cursor moves, until it's unlocked or asked for another
   * component (Show Component Properties, a double-click on a tag, a breadcrumb). Edits still refresh it.
   */
  private locked = false;
  setLocked(on: boolean) {
    this.locked = on;
    void vscode.commands.executeCommand('setContext', 'izzy.properties.locked', on);
    if (this.view) { this.view.description = on ? 'Locked' : undefined; }
    if (!on) { this.inspectActive(); }
  }

  /** Command: show the Properties view for the component at the cursor. */
  async showForCursor() {
    await vscode.commands.executeCommand(`${viewId()}.focus`);
    await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
    this.inspectActive();
  }

  private inspectActive() {
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.fileName.endsWith('.razor')) { void this.inspect(editor, false); }
  }

  /**
   * When the view opens by itself (izzyblazor.inspector.open): on a double-click on a component's name (the
   * default), any click on its tag, or never (Show Component Properties only). Once the view shows, it follows
   * the cursor, unless it's locked.
   */
  private openMode(): 'click' | 'doubleClick' | 'manual' {
    const config = vscode.workspace.getConfiguration('izzyblazor');
    const mode = config.get<string>('inspector.open');
    if (mode === 'click' || mode === 'doubleClick' || mode === 'manual') { return mode; }
    return config.get<boolean>('inspector.openOnClick', true) ? 'click' : 'manual'; // the 0.x setting
  }

  private onSelection(e: vscode.TextEditorSelectionChangeEvent) {
    if (!e.textEditor.document.fileName.endsWith('.razor')) { return; }
    const mouse = e.kind === vscode.TextEditorSelectionChangeKind.Mouse;
    const mode = this.openMode();
    // VS Code reports no double-click as such; a double-click selects the word under the pointer.
    const sel = e.selections[0];
    const doubleClick = mouse && !!sel && !sel.isEmpty && sel.isSingleLine
      && /^[A-Za-z_][\w.]*$/.test(e.textEditor.document.getText(sel));
    const reveal = mode === 'click' ? mouse : mode === 'doubleClick' ? doubleClick : false;
    if (!reveal && !this.view?.visible) { return; }
    // Locked: only a double-click asks for another component.
    if (this.locked && !doubleClick) { return; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.inspect(e.textEditor, reveal), mouse ? 50 : 250);
  }

  private editTimer: NodeJS.Timeout | undefined;
  /** Where the shown tag starts, kept up to date as the page is edited. */
  private tracked: { doc: vscode.TextDocument; start: number } | undefined;

  /**
   * Any edit to the page (from Properties, Set an Option, a light bulb fix, undo, typing, a formatter): read the
   * shown tag again, so its values, the bars and "only set" match the file.
   */
  private onEdit(e: vscode.TextDocumentChangeEvent) {
    const t = this.tracked;
    if (!t || e.document !== t.doc || !e.contentChanges.length) { return; }
    let covered = false;
    for (const c of e.contentChanges) {
      if (c.rangeOffset + c.rangeLength <= t.start) { t.start += c.text.length - c.rangeLength; }
      else if (c.rangeOffset <= t.start) { covered = true; } // the tag's start itself was rewritten (a formatter, a paste)
    }
    // Check the tag is still where we think, and if not, find it again by name near there. Never guess: a wrong
    // spot shows another tag's options, or none.
    const name = this.state.kind === 'component' ? this.state.inspection.component : '';
    const found = name ? findTag(e.document.getText(), name, t.start) : undefined;
    if (found === undefined) { this.tracked = undefined; return; }
    if (covered || found !== t.start) { t.start = found; }
    if (!this.view?.visible) { return; }
    clearTimeout(this.editTimer);
    this.editTimer = setTimeout(() => {
      const editor = vscode.window.visibleTextEditors.find((x) => x.document === t.doc);
      if (editor && !t.doc.isClosed) { void this.inspect(editor, false, t.doc.positionAt(t.start + 1), 'after an edit'); }
    }, 300);
  }

  private async inspect(editor: vscode.TextEditor, click: boolean, at?: vscode.Position, why?: string) {
    try { await this.inspectNow(editor, click, at, why); } catch (e) {
      this.izzy.log.error(`Properties: showing the component failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
      this.state = { kind: 'idle', message: `The Properties view couldn't show this component: ${e instanceof Error ? e.message : String(e)}` };
      this.render();
    }
  }

  private async inspectNow(editor: vscode.TextEditor, click: boolean, at?: vscode.Position, why?: string) {
    if (!cliReady()) {
      this.state = { kind: 'idle', message: `The Properties view needs izzy ${MIN_CLI} or later.` };
      this.render();
      return;
    }
    const signedIn = isSignedIn(this.account.state.plan);
    if (!signedIn && this.account.state.plan !== 'unknown') {
      // inspect needs a free account; say so in the view, but don't open it on every click.
      this.state = { kind: 'signedOut' };
      this.render();
      return;
    }
    const doc = editor.document, version = doc.version;
    const project = await pickProject({ requireIzzy: true, uri: doc.uri, quiet: true });
    if (!project) { return; }
    this.pending?.cancel();
    const cts = (this.pending = new vscode.CancellationTokenSource());
    const { file, line, col } = where(project, doc, at ?? editor.selection.active);
    let inspection: Inspection;
    try {
      inspection = await this.izzy.inspect(file, line, col, doc.getText(), project.root.fsPath, cts.token);
    } catch (e) {
      if (cts.token.isCancellationRequested) { return; }
      if (e instanceof CliError && e.needsAccount) { this.state = { kind: 'signedOut' }; }
      // No component at this position is an ordinary answer, not an error worth a popup. Anything else is shown
      // as it is and logged, so a failure never looks like "nothing clicked yet".
      else {
        if (!(e instanceof CliError)) { this.izzy.log.warn(`Properties: reading the tag at ${file}:${line}:${col} failed: ${e instanceof Error ? e.message : String(e)}`); }
        else { this.izzy.log.info(`Properties: ${file}:${line}:${col}: ${e.message}`); }
        this.state = { kind: 'idle', message: e instanceof Error ? e.message : String(e) };
      }
      this.render();
      return;
    }
    if (cts.token.isCancellationRequested || doc.version !== version) { return; }
    let catalog: ComponentCatalog;
    try { catalog = await this.data.get(project); } catch (e) {
      if (cts.token.isCancellationRequested) { return; }
      this.state = { kind: 'error', message: e instanceof Error ? e.message : String(e) };
      this.render();
      return;
    }
    // A newer inspection started while this one waited: it wins.
    if (cts.token.isCancellationRequested || doc.version !== version) { return; }
    const desc = catalog.components.find((c) => c.id === inspection.component || c.name === inspection.component);
    const groups = inspection.choices && this.colorGroups ? await this.colorGroups(project).catch(() => undefined) : undefined;
    if (cts.token.isCancellationRequested || doc.version !== version) { return; }
    this.state = { kind: 'component', inspection, desc, catalog, project, doc, version, groups };
    this.tracked = { doc, start: inspection.start };
    if (why) {
      const set = inspection.attributes.map((a) => a.parameter ?? a.name);
      this.izzy.log.info(`Properties: read ${inspection.component} (line ${doc.positionAt(inspection.start).line + 1}) again ${why}; it sets ${set.length ? set.join(', ') : 'nothing'}.`);
    }
    this.render();

    // A click on the component's own tag (not just somewhere in its content) brings the view up.
    const offset = doc.offsetAt(editor.selection.active);
    const tagEnd = Math.max(inspection.start + inspection.component.length + 1, ...inspection.attributes.map((a) => a.end)) + 1;
    const onTag = offset >= inspection.start && offset <= tagEnd;
    if (click && onTag && !this.view?.visible) {
      await vscode.commands.executeCommand(`${viewId()}.focus`);
      await vscode.window.showTextDocument(doc, { viewColumn: editor.viewColumn, selection: editor.selection, preserveFocus: false });
    }
  }

  private async onMessage(m: { type: string; option?: string; value?: string | boolean | number; unset?: boolean; at?: number; line?: number; name?: string }) {
    if (m.type === 'ready') {
      // The page is listening: bring it up to date (the state may have changed while it loaded).
      const was = this.page;
      this.page = 'ready';
      if (was === 'loading') { this.render(); }
      return;
    }
    if (m.type === 'icons') {
      // The icon picker's list, for the app shown.
      if (this.state.kind === 'component') { void this.view?.webview.postMessage(await this.icons.message(this.state.project)); }
      return;
    }
    if (m.type === 'signin') { void vscode.commands.executeCommand('izzy.signIn'); return; }
    if (m.type === 'feedback') { void vscode.commands.executeCommand('izzy.feedback', `Properties view (${this.state.kind === 'component' ? this.state.inspection.component : 'no component'})`); return; }
    if (m.type === 'pro') { void vscode.commands.executeCommand('izzy.showGate', 'pro', 'Changing options from the Properties view'); return; }
    if (m.type === 'docs' && this.state.kind === 'component' && this.state.inspection.docs) {
      void vscode.env.openExternal(vscode.Uri.parse(this.state.inspection.docs));
      return;
    }
    if (m.type === 'open' && this.state.kind === 'component' && typeof m.value === 'string') {
      // Where the app defines its own color, beside the page (the page keeps its column).
      const uri = vscode.Uri.file(path.isAbsolute(m.value) ? m.value : path.join(this.state.project.root.fsPath, m.value));
      const at = new vscode.Position(Math.max(0, (m.line ?? 1) - 1), 0);
      await vscode.window.showTextDocument(uri, { selection: new vscode.Range(at, at), preview: true, viewColumn: vscode.ViewColumn.Beside });
      return;
    }
    if (m.type === 'color' && this.state.kind === 'component' && typeof m.name === 'string') {
      // Rename or Remove one of the app's own colors: izzy changes every file, so it's reviewed like other changes.
      void vscode.commands.executeCommand(m.value === 'remove' ? 'izzy.removeColor' : 'izzy.renameColor', { name: m.name, project: this.state.project });
      return;
    }
    if (m.type === 'crumb' && this.state.kind === 'component' && typeof m.value === 'number') {
      // A parent in the breadcrumbs: put the cursor in its tag; Properties follows.
      const doc = this.state.doc;
      const editor = vscode.window.visibleTextEditors.find((e) => e.document === doc)
        ?? await vscode.window.showTextDocument(doc, { preserveFocus: true, preview: false });
      const at = doc.positionAt(m.value + 1);
      editor.selection = new vscode.Selection(at, at);
      editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      await this.inspect(editor, false);
      return;
    }
    if (m.type !== 'set' || this.state.kind !== 'component' || !m.option) { return; }
    const { inspection, project, doc, desc } = this.state;
    // The change must be for the tag the panel shows. If the panel fell behind, show the current tag instead.
    if (m.at !== inspection.start) {
      this.render();
      void vscode.window.showWarningMessage(`The Properties view was showing another component and now shows ${inspection.component}. Make the change again.`);
      return;
    }
    if (doc.isClosed || doc.version !== this.state.version) {
      void vscode.window.showWarningMessage('The page changed. Click the component again to edit it.');
      return;
    }
    const schema = desc?.parameters.properties[m.option];
    const flag = schema?.['x-option'] ?? kebab(m.option);
    const flags = m.unset ? ['--unset', flag] : [`--${flag}`, String(m.value)];
    // Aim at the component's tag, wherever the cursor has gone since.
    const pos = doc.positionAt(inspection.start + 1);
    const { file, line, col } = where(project, doc, pos);
    try {
      const cs = await this.izzy.set(file, line, col, flags, doc.getText(), project.root.fsPath);
      if (!(await applyToBuffer(doc, this.state.version, cs, project))) {
        void vscode.window.showWarningMessage('The page changed while izzy was working. Try again.');
        return;
      }
      for (const w of cs.warnings) { void vscode.window.showWarningMessage(w); }
      // With the preview running, saving lets hot reload show the change right away.
      if (vscode.workspace.getConfiguration('izzyblazor').get<boolean>('inspector.saveAfterChange')) { await doc.save(); }
    } catch (e) {
      // izzy alpha.30 asks for Pro (exit 3); later ones for a free account (exit 4).
      if (e instanceof CliError && e.needsPro) { void vscode.commands.executeCommand('izzy.showGate', 'pro', 'Changing options from the Properties view'); }
      else if (e instanceof CliError && e.needsAccount) { void vscode.commands.executeCommand('izzy.showGate', 'account', 'Changing options from the Properties view'); }
      else { void vscode.window.showErrorMessage(e instanceof Error ? e.message : String(e)); }
    }
    // Read it again from the edited buffer.
    const editor = vscode.window.visibleTextEditors.find((e) => e.document === doc);
    if (editor) {
      const at = doc.positionAt(inspection.start + 1);
      editor.selection = new vscode.Selection(at, at);
      clearTimeout(this.editTimer);
      await this.inspect(editor, false, at, 'after the change');
    }
  }

  private render() {
    if (!this.view) { return; }
    const nonce = Math.random().toString(36).slice(2);
    const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    // Changing options needs a free account, like viewing them (it was Pro until Nov 26).
    const pro = isSignedIn(this.account.state.plan);
    let body: string;
    const s = this.state;
    if (s.kind === 'signedOut') {
      body = `<p class="empty">Seeing a component's options needs a free IzzyBlazor account.</p><vscode-button data-msg="signin">Sign In</vscode-button>`;
    } else if (s.kind === 'idle' || s.kind === 'error') {
      body = `<p class="empty">${esc(s.message)}</p>`;
    } else {
      body = this.renderComponent(s, pro, esc);
    }
    // After the first load, swap the content in place: replacing the page would drop focus, the cursor in a
    // field, the scroll position, open groups and the filter (the page restores them around the swap).
    if (this.page === 'ready') {
      void this.view.webview.postMessage({ type: 'body', html: body });
      return;
    }
    // Still loading: the page asks for the latest state once it's listening.
    if (this.page === 'loading') { return; }
    this.page = 'loading';
    this.view.webview.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(this.view.webview, nonce)}
${iconPicker(this.view.webview, nonce)}
<style>
  ${BASE_CSS}
  body { padding: 4px 8px 16px 12px; }
  header { display: flex; align-items: center; gap: 8px; margin: 6px 0 6px; }
  /* One line; the outermost parents fold into "…" when it doesn't fit (fitCrumbs), which shows them all, wrapped. */
  .crumbs { display: flex; flex-wrap: nowrap; align-items: baseline; gap: 2px 4px; margin: 6px 0 0; overflow: hidden; white-space: nowrap; color: var(--vscode-descriptionForeground); }
  .crumbs.open { flex-wrap: wrap; }
  .crumbs .ci { display: inline-flex; align-items: baseline; gap: 4px; flex: none; }
  .crumbs .ci[hidden] { display: none; }
  .crumbs .ci:last-child { max-width: 100%; overflow: hidden; }
  .crumbs .sep { opacity: 0.7; }
  h2 { font-size: var(--vscode-font-size); font-weight: 600; margin: 0; }
  header .link { margin-left: auto; }
  .summary { color: var(--vscode-descriptionForeground); margin: 0 0 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .empty { margin: 12px 0; color: var(--vscode-descriptionForeground); }
  .notice { background: var(--vscode-inputValidation-warningBackground); border: 1px solid var(--vscode-inputValidation-warningBorder); padding: 4px 8px; border-radius: 3px; margin: 0 0 8px; }
  .tools { display: flex; gap: 8px; align-items: center; margin: 4px 0 8px; }
  .filter { flex: 1; min-width: 0; }
  .setonly { border-radius: 3px; border: 1px solid transparent; }
  .setonly.on { background: var(--vscode-inputOption-activeBackground); border-color: var(--vscode-inputOption-activeBorder); color: var(--vscode-inputOption-activeForeground); }
  vscode-collapsible { margin: 0 -8px 2px -12px; }
  .group { padding: 2px 8px 4px 12px; }
  .row { position: relative; display: grid; grid-template-columns: var(--label-w, minmax(80px, 42%)) minmax(0, 1fr); column-gap: 8px; align-items: center;
    min-height: 28px; padding: 2px 4px 2px 12px; margin: 0 -8px 0 -12px; box-sizing: border-box; }
  .row:hover { background: var(--vscode-list-hoverBackground); }
  /* VS Code's Settings editor marks a changed setting with a bar in the margin: the same for options this tag sets. */
  .row.set::before { content: ''; position: absolute; left: 5px; top: 4px; bottom: 4px; width: 2px; background: var(--vscode-settings-modifiedItemIndicator, var(--vscode-focusBorder)); }
  .row label, .row .name, .row .val { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row .def { color: var(--vscode-descriptionForeground); }
  .row vscode-textfield, .row vscode-single-select { width: 100%; min-width: 0; }
  .row .icofield { height: 24px; }
  /* A checkbox in an inline span gets a line box under it, which made its rows taller than the others. */
  .row .check { display: flex; align-items: center; }
  .row vscode-checkbox { margin: 0; }
  /* Reset sits at the end of the name, shown on hover or focus: it takes no width from the values. */
  .row .lab { display: flex; align-items: center; gap: 2px; min-width: 0; }
  .row .lab label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row .lab vscode-icon[data-unset], .row .lab vscode-icon[data-color] { display: none; flex: none; }
  .row:hover .lab vscode-icon[data-unset], .row:focus-within .lab vscode-icon[data-unset],
  .row:hover .lab vscode-icon[data-color], .row:focus-within .lab vscode-icon[data-color] { display: inline-flex; }
  #desc .reset { margin-left: 2px; }
  .code-row { min-height: 28px; }
  .code-row .val { color: var(--vscode-descriptionForeground); font-family: var(--vscode-editor-font-family); font-size: min(var(--vscode-editor-font-size), var(--vscode-font-size)); }
  .bound { font-family: var(--vscode-editor-font-family); font-size: min(var(--vscode-editor-font-size), var(--vscode-font-size)); }
  .bound::before { content: '\\21C4  '; color: var(--vscode-descriptionForeground); }
  code.expr { font-size: min(var(--vscode-editor-font-size), var(--vscode-font-size)); background: var(--vscode-textCodeBlock-background); padding: 1px 4px; border-radius: 3px; }
  body.resizing, body.resizing * { cursor: col-resize !important; user-select: none; }
  body.near-split .row label, body.near-split .row .name { cursor: col-resize; }
  .row.extra { display: none; }
  vscode-collapsible.all .row.extra, body.searching .row.extra { display: grid; }
  body.searching .more { display: none; }
  .more { display: block; margin: 2px 0 0; line-height: 22px; }
  .previewbar, .pro { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); color: var(--vscode-descriptionForeground); }
  /* One fixed height whatever it describes: a pane that grew and shrank with each option moved the rows under
     the pointer, which then described another option, and the view flickered between the two. Five lines: the
     name, the meta line, three of the description (the rest in its tooltip). */
  html, body { overflow-anchor: none; }
  #desc { position: sticky; bottom: 0; margin: 10px -8px -16px -12px; padding: 6px 8px 8px 12px; line-height: 1.4;
    box-sizing: border-box; height: calc(7em + 15px); overflow: hidden;
    background: var(--vscode-sideBar-background, var(--vscode-editor-background)); border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
  code { font-size: min(var(--vscode-editor-font-size), var(--vscode-font-size)); }
  #desc .t { font-weight: 600; } #desc .meta, #desc .hint { color: var(--vscode-descriptionForeground); }
  #desc > div:not(.d) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #desc .d { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
</style></head><body><div id="root">${body}</div><footer id="desc" hidden></footer>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  // Which tag this panel shows (its start in the file); every change names it, so a stale panel can't edit another tag.
  const at = () => { const m = document.getElementById('target'); return m ? Number(m.dataset.at) : undefined; };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-msg]'); if (b) { e.preventDefault(); vscode.postMessage({ type: b.dataset.msg }); return; }
    const fo = e.target.closest('[data-fold]'); if (fo) { fo.closest('.crumbs').classList.add('open'); fitCrumbs(); return; }
    const c = e.target.closest('[data-crumb]'); if (c) { vscode.postMessage({ type: 'crumb', value: Number(c.dataset.crumb) }); return; }
    const o = e.target.closest('[data-open]'); if (o) { vscode.postMessage({ type: 'open', value: o.dataset.open, line: Number(o.dataset.line) }); return; }
    const k = e.target.closest('[data-color]'); if (k) { vscode.postMessage({ type: 'color', value: k.dataset.color, name: k.dataset.name }); return; }
    const r = e.target.closest('[data-unset]'); if (r) { vscode.postMessage({ type: 'set', at: at(), option: r.dataset.unset, unset: true }); return; }
    const m = e.target.closest('[data-more]');
    if (m) { const d = m.closest('vscode-collapsible'); d.classList.toggle('all'); moreText(d); }
  });
  const moreText = (d) => {
    const b = d.querySelector('.more'); if (!b) return;
    const n = d.querySelectorAll('.row.extra').length;
    b.textContent = d.classList.contains('all') ? 'Show Fewer' : 'Show ' + n + ' More';
  };
  // Elements' controls fire change on their own element: a checkbox's checked, a dropdown's or field's value.
  // Listen while capturing: Elements' dropdowns and text fields fire change without bubbling.
  // Mark the row at once; the extension's reply (the tag read back from the file) has the final say.
  const mark = (el, on) => { const r = el.closest('.row'); if (r) r.classList.toggle('set', on); };
  document.addEventListener('change', (e) => {
    const el = e.target; if (!el.dataset || !el.dataset.option) return;
    mark(el, el.tagName === 'VSCODE-CHECKBOX' || el.value !== '');
    if (el.tagName === 'VSCODE-CHECKBOX') { vscode.postMessage({ type: 'set', at: at(), option: el.dataset.option, value: el.checked ? 'true' : 'false' }); return; }
    if (el.value === '') vscode.postMessage({ type: 'set', at: at(), option: el.dataset.option, unset: true });
    else vscode.postMessage({ type: 'set', at: at(), option: el.dataset.option, value: el.value });
  }, true);
  // Icon options: a pick is a change like any other; '' is the default again.
  IzzyIcons.start({
    ask: () => vscode.postMessage({ type: 'icons' }),
    pick: (n, v) => {
      const b = document.querySelector('[data-icofield="' + CSS.escape(n) + '"]'); if (b) mark(b, v !== '');
      vscode.postMessage(v === '' ? { type: 'set', at: at(), option: n, unset: true } : { type: 'set', at: at(), option: n, value: v });
    },
  });
  const apply = () => {
    const filter = document.querySelector('.filter'), setOnly = document.querySelector('.setonly');
    // The controls may not have upgraded yet on first run: their value can still be undefined.
    const q = filter && filter.value ? String(filter.value).trim().toLowerCase() : '';
    const only = !!(setOnly && setOnly.classList.contains('on'));
    document.body.classList.toggle('searching', !!q || only);
    document.querySelectorAll('.row').forEach((r) => {
      r.hidden = (!!q && !r.dataset.search.includes(q)) || (only && !r.classList.contains('set'));
    });
    document.querySelectorAll('vscode-collapsible').forEach((d) => {
      const any = [...d.querySelectorAll('.row')].some((r) => !r.hidden);
      d.hidden = !any; if ((q || only) && any) d.open = true;
    });
    const desc = document.getElementById('desc');
    if (desc) { desc.hidden = !document.querySelector('#root .row'); }
  };

  // The description pane: the option under the pointer, else the one with focus.
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const describe = (r) => {
    const desc = document.getElementById('desc'); if (!desc || !r) return;
    const d = r.dataset;
    // The pane's Reset link: the same action as the icon, for keyboard and screen reader use too.
    const setNote = r.classList.contains('set') ? 'Set on this tag' + (d.resettable !== undefined ? ' <button type="button" class="link reset" data-unset="' + esc(d.attr) + '">Reset</button>' : '') : '';
    const meta = [setNote, d.type ? esc(d.type) : '', d.default ? 'Default: ' + esc(d.default) : '', d.code ? 'Set in C# only' : ''].filter(Boolean).join(' \u00b7 ');
    const same = (d.label || '').replace(/\\s+/g, '').toLowerCase() === (d.attr || '').toLowerCase();
    desc.innerHTML = '<div><span class="t">' + esc(d.label || '') + '</span>' + (same ? '' : ' <code class="meta">' + esc(d.attr || '') + '</code>') + '</div>'
      + (meta ? '<div class="meta">' + meta + '</div>' : '')
      + '<div class="d"' + (d.desc ? ' title="' + esc(d.desc) + '"' : '') + '>' + (d.desc ? esc(d.desc) : '<span class="hint">No description.</span>') + '</div>';
  };
  const hint = () => {
    const desc = document.getElementById('desc');
    if (desc) desc.innerHTML = '<span class="hint">Point to an option to see what it does.</span>';
  };
  // Pointing at an option shows it for as long as the pointer is there; otherwise the pane belongs to the option
  // with focus, or shows the hint when none has it. Moving into the pane itself keeps it, so its Reset link
  // doesn't change under the pointer.
  const rowOf = (el) => (el && el.closest ? el.closest('.row[data-label]') : null);
  const inPane = (el) => !!(el && el.closest && el.closest('#desc'));
  let pointed = null;
  const home = () => {
    const a = document.activeElement;
    if (inPane(a)) return;
    const r = rowOf(a);
    if (r) describe(r); else hint();
  };
  document.addEventListener('mouseover', (e) => {
    if (inPane(e.target)) return;
    const r = rowOf(e.target);
    if (r === pointed) return;
    pointed = r;
    if (r) describe(r); else home();
  });
  document.documentElement.addEventListener('mouseleave', () => { pointed = null; home(); });
  // Moving focus (Tab, or a click into a field) is deliberate: it shows that option even under a resting pointer.
  document.addEventListener('focusin', (e) => { const r = rowOf(e.target); if (r) describe(r); });
  // Focus leaving the options (to the filter, or nowhere) while the pointer isn't on one: back to the hint.
  document.addEventListener('focusout', () => setTimeout(() => { if (!pointed) home(); }, 0));

  // The divider between names and values: drag the right edge of the names.
  const state = vscode.getState() || {};
  if (state.labelW) document.documentElement.style.setProperty('--label-w', state.labelW + 'px');
  let drag = null;
  const edge = (e) => {
    const r = e.target.closest && e.target.closest('.row'); if (!r) return null;
    const l = r.firstElementChild.getBoundingClientRect();
    return Math.abs(e.clientX - (l.right + 3)) <= 4 ? l.left : null;
  };
  document.addEventListener('mousemove', (e) => {
    if (drag !== null) {
      const w = Math.max(60, Math.min(e.clientX - drag, document.body.clientWidth - 120));
      document.documentElement.style.setProperty('--label-w', w + 'px');
      state.labelW = w; return;
    }
    document.body.classList.toggle('near-split', edge(e) !== null);
  });
  document.addEventListener('mousedown', (e) => {
    const left = edge(e); if (left === null) return;
    e.preventDefault(); drag = left; document.body.classList.add('resizing');
  });
  document.addEventListener('mouseup', () => {
    if (drag === null) return;
    drag = null; document.body.classList.remove('resizing'); vscode.setState(state);
  });
  document.addEventListener('dblclick', (e) => {
    if (edge(e) === null) return;
    document.documentElement.style.removeProperty('--label-w'); delete state.labelW; vscode.setState(state);
  });
  document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('.filter')) apply(); });
  // The "only set" toggle inside the filter box, like the toggles in VS Code's Find box.
  const toggleOnly = (el, on) => { el.classList.toggle('on', on); el.setAttribute('aria-pressed', String(on)); };
  document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('.setonly'); if (t) { toggleOnly(t, !t.classList.contains('on')); apply(); } });
  document.addEventListener('keydown', (e) => {
    const t = e.target.closest && e.target.closest('.setonly');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleOnly(t, !t.classList.contains('on')); apply(); }
  });

  // In-place updates: keep focus, the cursor in a field, scroll, open groups, the filter and In use.
  const key = (el) => el && el.dataset && (el.dataset.option ? 'o:' + el.dataset.option : el.classList.contains('filter') ? 'filter' : el.classList.contains('setonly') ? 'inuse' : null);
  const find = (k) => {
    if (k === 'filter') return document.querySelector('.filter');
    if (k === 'inuse') return document.querySelector('.setonly');
    return k && k.startsWith('o:') ? document.querySelector('[data-option="' + CSS.escape(k.slice(2)) + '"]') : null;
  };
  const groupName = (d) => d.getAttribute('heading') || '';
  // The parents on one line: hide the outermost ones behind "…" until the rest fit. All of them once "…" is clicked.
  const fitCrumbs = () => {
    const n = document.querySelector('.crumbs'); if (!n) return;
    const fold = n.querySelector('.fold'), items = [...n.querySelectorAll('.ci:not(.fold)')];
    items.forEach((c) => { c.hidden = false; }); fold.hidden = true;
    if (n.classList.contains('open')) return;
    for (let i = 0; i < items.length - 1 && n.scrollWidth > n.clientWidth; i++) { items[i].hidden = true; fold.hidden = false; }
  };
  new ResizeObserver(() => fitCrumbs()).observe(document.body);
  window.addEventListener('message', ({ data }) => {
    if (data.type !== 'body') return;
    const root = document.getElementById('root');
    // The same tag again (after a change), not just another tag of the same component.
    const next = new DOMParser().parseFromString(data.html, 'text/html').getElementById('target');
    const sameComponent = !!next && at() === Number(next.dataset.at);
    const active = key(document.activeElement);
    // Text being typed in the focused field isn't saved until Enter or leaving it: keep it.
    const typing = document.activeElement && document.activeElement.tagName === 'VSCODE-TEXTFIELD' ? document.activeElement.value : null;
    const scroll = document.scrollingElement.scrollTop;
    const open = new Map([...document.querySelectorAll('vscode-collapsible')].map((d) => [groupName(d), d.open]));
    const all = new Set([...document.querySelectorAll('vscode-collapsible.all')].map(groupName));
    const filterEl = document.querySelector('.filter'), inuseEl = document.querySelector('.setonly');
    const filterText = filterEl ? filterEl.value : '', inuse = !!(inuseEl && inuseEl.classList.contains('on'));
    const crumbsOpen = !!document.querySelector('.crumbs.open');
    // Another tag: its options aren't the ones the picker was opened for.
    if (!sameComponent) IzzyIcons.close();
    root.innerHTML = data.html;
    IzzyIcons.refresh();
    if (sameComponent && crumbsOpen) { const n = document.querySelector('.crumbs'); if (n) n.classList.add('open'); }
    fitCrumbs();
    if (sameComponent) {
      // The same component again (after a change): put everything back as the person left it.
      const f = document.querySelector('.filter'); if (f) f.value = filterText;
      const u = document.querySelector('.setonly'); if (u) toggleOnly(u, inuse);
      apply();
      document.querySelectorAll('vscode-collapsible').forEach((d) => { const g = groupName(d); if (open.has(g)) d.open = open.get(g); if (all.has(g)) { d.classList.add('all'); moreText(d); } });
      const el = find(active);
      if (el && typing !== null) { el.value = typing; }
      if (el) { (el.updateComplete || Promise.resolve()).then(() => el.focus({ preventScroll: true })); }
      document.scrollingElement.scrollTop = scroll;
    } else {
      apply(); hint();
    }
  });
  apply(); hint(); fitCrumbs(); IzzyIcons.refresh();
  vscode.postMessage({ type: 'ready' });
  // Run again once the controls are ready.
  customElements.whenDefined('vscode-textfield').then(() => apply());
</script></body></html>`;
  }

  private renderComponent(s: Extract<State, { kind: 'component' }>, pro: boolean, esc: (x: unknown) => string): string {
    const { inspection, desc, catalog } = s;
    const name = inspection.component;
    const byParam = new Map(inspection.attributes.filter((a) => a.parameter).map((a) => [a.parameter!, a]));
    const props = Object.entries(desc?.parameters.properties ?? {}).filter(([, p]) => !p['x-hidden']);
    const settable = (p: SettingSchema) => ['bool', 'enum', 'string', 'number', 'icon'].includes(p['x-kind'] ?? '') || !!choicesFor(inspection, p);
    // An Accent or Color option set to one of its choices: izzy reads `Accent.Danger` as C#, but the list can show it.
    const listed = (n: string, p: SettingSchema): string | undefined => {
      const a = byParam.get(n), c = choicesFor(inspection, p);
      if (!a || a.bound || !c) { return undefined; }
      const v = a.value ?? a.expression ?? writtenValue(a);
      return a.value !== null || c.list.some((x) => isChoice(x, v, c.type)) ? v : undefined;
    };
    // An icon option that names one of izzy's icons (izzy reads Lucide.Pencil as C#). IconData? can go back to none.
    const iconOf = (n: string, p: SettingSchema) => (p['x-kind'] === 'icon' ? iconValue(byParam.get(n)) : undefined);
    const search = (n: string, p?: SettingSchema) => esc(`${n} ${p ? settingLabel(n, p) : ''}`.toLowerCase());

    const valueCell = (n: string, p: SettingSchema) => {
      const attr = byParam.get(n);
      // x-default "computed": the component works it out (from the layout, the parent...).
      let fallback = p['x-default'] === 'computed' ? 'Automatic' : p['x-default'] ?? (p.default !== undefined ? String(p.default) : '');
      if (attr?.bound) { return `<span class="val bound" title="Bound: ${esc(attr.written)}">${esc(writtenValue(attr))}</span>`; }
      if (attr && attr.value === null && listed(n, p) === undefined && !iconOf(n, p)) { return `<span class="val"><code class="expr" title="Set in C#: ${esc(writtenValue(attr))}">${esc(writtenValue(attr))}</code></span>`; }
      const value = String(listed(n, p) ?? iconOf(n, p) ?? attr?.value ?? '');
      if (!pro) {
        // Read-only on a free account: values as text, defaults dimmed.
        const word = (v: string) => (p['x-kind'] === 'bool' ? (v.toLowerCase() === 'true' ? 'On' : 'Off') : v);
        return value !== '' ? `<span class="val">${esc(word(value))}</span>` : `<span class="val def">${esc(fallback ? word(fallback) : '—')}</span>`;
      }
      const id = `o-${esc(n)}`;
      const label = esc(settingLabel(n, p));
      if (p['x-kind'] === 'icon') {
        return `<button type="button" class="icofield" id="${id}" data-option="${esc(n)}" data-icofield="${esc(n)}" data-value="${esc(value)}" data-def="" data-empty="${esc(fallback || 'None')}" data-label="${label}" ${p['x-type']?.endsWith('?') ? 'data-clear' : ''} aria-haspopup="dialog" aria-expanded="false"></button>`;
      }
      const choices = choicesFor(inspection, p);
      if (choices) {
        return `<vscode-single-select id="${id}" data-option="${esc(n)}" aria-label="${label}">${choiceEntries(choices.list, choices.type, value, fallback, this.state.kind === 'component' ? this.state.groups : undefined)
          .map((c) => (c.heading
            ? `<vscode-option value="" disabled data-heading="1">${esc(c.label)}</vscode-option>`
            : `<vscode-option value="${esc(c.value)}" ${c.selected ? 'selected' : ''}>${esc(c.label)}</vscode-option>`)).join('')}</vscode-single-select>`;
      }
      switch (p['x-kind']) {
        case 'bool': {
          // Shows the value in effect: the tag's, else the default (a bool with none is off). The bar in the
          // margin says whether the tag sets it, as in VS Code's Settings editor.
          const on = (value !== '' ? value : fallback || 'false').toLowerCase() === 'true';
          return `<span class="check"><vscode-checkbox id="${id}" data-option="${esc(n)}" aria-label="${label}" ${on ? 'checked' : ''}></vscode-checkbox></span>`;
        }
        case 'enum':
          return `<vscode-single-select id="${id}" data-option="${esc(n)}" aria-label="${label}"><vscode-option value="" ${value === '' ? 'selected' : ''}>${esc(fallback ? `${fallback} (default)` : 'Default')}</vscode-option>${(p.enum ?? [])
            .map((v) => `<vscode-option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(v)}</vscode-option>`).join('')}</vscode-single-select>`;
        case 'number':
          return `<vscode-textfield type="number" id="${id}" data-option="${esc(n)}" aria-label="${label}" value="${esc(value)}" placeholder="${esc(fallback)}"></vscode-textfield>`;
        default:
          return `<vscode-textfield id="${id}" data-option="${esc(n)}" aria-label="${label}" value="${esc(value)}" placeholder="${esc(fallback)}"></vscode-textfield>`;
      }
    };

    // What the description pane at the bottom shows for a row.
    const info = (n: string, p: SettingSchema, extra = '') => {
      const def = p['x-default'] === 'computed' ? 'Automatic' : p['x-default'] ?? (p.default !== undefined ? String(p.default) : '');
      return `data-label="${esc(settingLabel(n, p))}" data-attr="${esc(n)}" data-type="${esc(p['x-type'] ? friendlyType(p['x-type']) : p['x-kind'] ?? '')}" data-default="${esc(def)}" data-desc="${esc(p.description ?? '')}"${extra}`;
    };
    const row = ([n, p]: [string, SettingSchema], hiddenByDefault: boolean) => {
      const attr = byParam.get(n);
      const label = esc(settingLabel(n, p));
      const canReset = pro && attr && !attr.bound && (attr.value !== null || listed(n, p) !== undefined || (!!iconOf(n, p) && !!p['x-type']?.endsWith('?')));
      const reset = canReset ? `<vscode-icon name="discard" action-icon data-unset="${esc(n)}" label="Reset ${label} to its default" title="Reset to default"></vscode-icon>` : '';
      // The app's own color: where its C# defines it.
      const c = choicesFor(inspection, p);
      const v = listed(n, p);
      const mine = c && v ? c.list.find((x) => x.own && x.path && isChoice(x, v, c.type)) : undefined;
      const open = mine ? `<vscode-icon name="go-to-file" action-icon data-open="${esc(mine.path)}" data-line="${mine.line ?? 1}" label="Open where ${esc(mine.name)} is defined" title="Open where ${esc(mine.name)} is defined"></vscode-icon>` : '';
      // Rename and Remove for a color made with izzy color add (written as Token("promo")).
      const edit = mine?.token
        ? `<vscode-icon name="edit" action-icon data-color="rename" data-name="${esc(mine.token)}" label="Rename ${esc(mine.name)}" title="Rename ${esc(mine.name)}…"></vscode-icon>`
          + `<vscode-icon name="trash" action-icon data-color="remove" data-name="${esc(mine.token)}" label="Remove ${esc(mine.name)}" title="Remove ${esc(mine.name)}"></vscode-icon>`
        : '';
      return `<div class="row ${attr ? 'set' : ''}${hiddenByDefault ? ' extra' : ''}" data-search="${search(n, p)}" ${info(n, p, canReset ? ' data-resettable' : '')}><div class="lab"><label for="o-${esc(n)}">${label}</label>${open}${edit}${reset}</div>${valueCell(n, p)}</div>`;
    };
    const codeRow = ([n, p]: [string, SettingSchema], hiddenByDefault: boolean) =>
      `<div class="row code-row${hiddenByDefault ? ' extra' : ''}" data-search="${search(n, p)}" ${info(n, p, ' data-code="1"')}><span class="name">${esc(settingLabel(n, p))}</span><span class="val" title="${esc(p['x-type'] ?? '')}">${esc(p['x-type'] ? friendlyType(p['x-type']) : 'C#')}</span></div>`;

    // Every option stays in its own group (the component's, or the shared base it comes from); options the
    // tag sets are marked there, and the group says how many. Options only C# can set close their group.
    const groupOf = (p: SettingSchema) => (p['x-group'] ? groupName(p['x-group']) : `${name} options`);
    const groups = new Map<string, [string, SettingSchema][]>();
    for (const e of props) {
      const g = groupOf(e[1]);
      groups.set(g, [...(groups.get(g) ?? []), e]);
    }
    for (const [g, es] of groups) {
      groups.set(g, [...es.filter(([, p]) => settable(p)), ...es.filter(([, p]) => !settable(p))]);
    }
    const own = `${name} options`;
    const ordered = [...groups.entries()].sort(([a], [b]) => (a === own ? -1 : b === own ? 1 : a.localeCompare(b)));
    const unknown = inspection.attributes.filter((a) => !a.parameter);
    // Long groups show what matters first, like Unreal's Details panel: options in use and the ones marked
    // important (else the first few), with the rest behind "Show N more". Filtering and In use show everything.
    const SHORT = 8, FIRST = 6;
    const groupHtml = ([g, es]: [string, [string, SettingSchema][]]) => {
      const setHere = es.filter(([n]) => byParam.has(n)).length;
      const anyImportant = es.some(([, p]) => p['x-priority'] === 'important');
      let shown = 0;
      const rows = es.map((e) => {
        const [n, p] = e;
        const isSet = byParam.has(n);
        const canSet = settable(p) || isSet;
        let visible = es.length <= SHORT || isSet;
        if (!visible && canSet) { visible = anyImportant ? p['x-priority'] === 'important' : shown < FIRST; }
        if (visible && canSet && !isSet) { shown++; }
        return canSet ? row(e, !visible) : codeRow(e, !visible);
      });
      const extra = rows.filter((r) => r.includes(' extra"')).length;
      const more = extra ? `<button type="button" class="link more" data-more="1">Show ${extra} More</button>` : '';
      return `<vscode-collapsible heading="${esc(g)}" description="${es.length}${setHere ? ` \u00b7 ${setHere} in use` : ''}" ${g === own || setHere ? 'open' : ''}><div class="group">${rows.join('')}${more}</div></vscode-collapsible>`;
    };
    const anySet = byParam.size + unknown.length > 0;

    const notice = catalog.source === 'tool' && catalog.projectVersion && catalog.projectVersion !== catalog.version
      ? `<p class="notice">The options shown are from IzzyBlazor ${esc(catalog.version)}, but this app uses ${esc(catalog.projectVersion)}.</p>` : '';
    // Breadcrumbs: the components this one sits in, outermost first. Components are links; named child
    // content (<Columns>, <EmptyContent>) is shown as text, since it has no options of its own.
    const known = new Set(catalog.components.flatMap((c) => [c.name, c.id]));
    const chain = s.doc.isClosed ? [] : ancestors(s.doc.getText(), inspection.start);
    // Parents only: the heading under them names this one. "\u2026" stands for the outermost ones when they don't fit (fitCrumbs).
    const sep = '<span class="sep" aria-hidden="true">\u203a</span>';
    const crumbs = chain.length ? `<nav class="crumbs" aria-label="Where ${esc(name)} sits"><span class="ci fold" hidden><button type="button" class="link" data-fold="1" title="${esc(chain.map((a) => a.name).join(' \u203a '))}">\u2026</button></span>${chain.map((a, i) => `<span class="ci">${i ? sep : ''}${known.has(a.name)
      ? `<button type="button" class="link crumb" data-crumb="${a.start}" title="Show ${esc(a.name)}'s options">${esc(a.name)}</button>`
      : `<span class="crumb plain">${esc(a.name)}</span>`}</span>`).join('')}</nav>` : '';
    return `<span id="target" data-at="${inspection.start}" hidden></span>${crumbs}<header><h2>${esc(name)}</h2>${inspection.docs ? `<button type="button" class="link" data-msg="docs" title="Open the docs for ${esc(name)}">Docs</button>` : ''}</header>
${desc?.summary ? `<p class="summary" title="${esc(desc.summary)}">${esc(desc.summary)}</p>` : ''}
${notice}
${props.length > 8 || anySet ? `<div class="tools"><vscode-textfield class="filter" placeholder="Filter options" aria-label="Filter options"><vscode-icon slot="content-before" name="filter"></vscode-icon>${anySet ? `<vscode-icon slot="content-after" class="setonly" name="diff-modified" action-icon role="button" aria-pressed="false" label="Show only options set on this tag" title="Show only options set on this tag"></vscode-icon>` : ''}</vscode-textfield></div>` : ''}
${ordered.map(groupHtml).join('')}
${unknown.length ? `<vscode-collapsible heading="Other attributes" description="${unknown.length}" open><div class="group">${unknown.map((a) => `<div class="row set" data-search="${esc(a.name.toLowerCase())}"><span class="name">${esc(a.name)}</span><span class="val"><code class="expr" title="${esc(a.written)}">${esc(writtenValue(a))}</code></span></div>`).join('')}</div></vscode-collapsible>` : ''}
${!desc ? `<p class="empty">This version of IzzyBlazor has no details for ${esc(name)}.</p>` : ''}
`;
  }

  dispose() {
    clearTimeout(this.timer);
    this.pending?.cancel();
    this.subs.forEach((d) => d.dispose());
  }
}
