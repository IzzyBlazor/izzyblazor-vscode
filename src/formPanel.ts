// The settings form as an editor tab, for items with many settings. Styled only with VS Code's
// theme variables so it follows light, dark and high contrast. As values change it runs a dry run
// and shows what would change (Nx Console's model); the full review happens in reviewChanges().
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { copyText, COPY_FEEDBACK_JS } from './copy';
import { tabIcon } from './icons';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { ChangeSet, CliError, commandLine, currentShell, ItemDescription, izzyWords, lineContinuation, settingLabel, shellQuote } from './cli';
import { Values, visibleSettings } from './form';
import { hasPro, Plan } from './account';
import { warningLines } from './review';
import { testHooks } from './testHooks';

export interface PanelOptions {
  title: string;
  plan: Plan;
  initial?: Values;
  /** The primary button. "Review Changes" when a diff review follows; "Create App…" for a new folder. */
  submitLabel?: string;
  /** Builds the izzy arguments for these values (without --dry-run / --json). */
  args: (values: Values) => string[];
  dryRun: (args: string[], token: vscode.CancellationToken) => Promise<ChangeSet>;
  /** Not enough to ask izzy yet (no name): a sentence saying what's missing, shown instead of the summary. */
  ready?: (values: Values) => string | undefined;
  /** A plain sentence of what these values make, shown above the buttons as they change. */
  intent?: (values: Values) => string;
  /** A friendlier message for an error than izzy's own (a command this izzy doesn't have yet). */
  explainError?: (e: unknown) => string | undefined;
  /** Paths under this folder are shown relative to it in the command line. */
  cwd?: string;
  /** The line under the title. Default: the item's summary. */
  subtitle?: string;
  /** Placeholders that follow the other values (Pages for a Model: names from the chosen model). */
  placeholders?: (values: Values) => Record<string, string> | Promise<Record<string, string>>;
  /**
   * Values for choices and checkboxes that follow the other values (Pages for a Model: the store izzy picks for
   * the chosen model). Fields the person has changed keep their value.
   */
  defaults?: (values: Values) => Promise<Record<string, string | boolean | number>>;
  /**
   * Extra entries at the end of a dropdown that do something rather than pick a value (New model…). `run`
   * returns the value to add to the list and select, or undefined to leave it as it was.
   */
  actions?: Record<string, { field: string; label: string; run: (values: Values) => Promise<string | undefined> }>;
}

/**
 * The command as a person reads it: one option per line, paths shortened (relative to the app, or ~), and an
 * empty value shown as <name>. Copy still copies the full one-line command.
 */
export function displayCommand(args: string[], cwd?: string): string {
  const shell = currentShell();
  const home = os.homedir();
  const short = (a: string) => {
    if (!path.isAbsolute(a)) { return a; }
    if (cwd && (a === cwd || a.startsWith(cwd + path.sep))) { return path.relative(cwd, a) || '.'; }
    if (a.startsWith(home + path.sep)) { return '~' + a.slice(home.length); }
    return a;
  };
  const quote = (a: string) => shellQuote(a, shell);
  const lines: string[] = [];
  let line = izzyWords(cwd).join(' ');
  args.forEach((a, i) => {
    const flag = /^--?[A-Za-z]/.test(a);
    if (flag && i > 0) { lines.push(line); line = '  ' + a; return; }
    if (!flag && a === '' && /^--?[A-Za-z]/.test(args[i - 1] ?? '')) { line += ' <' + args[i - 1].replace(/^-+/, '') + '>'; return; }
    line += ' ' + quote(short(a));
  });
  lines.push(line);
  return lines.join(` ${lineContinuation(shell)}\n`);
}

/** When a form was last submitted: its file list was the review, so a review that follows right away needn't repeat it. */
let submittedAt = 0;
export function formJustSubmitted(): boolean { const recent = Date.now() - submittedAt < 60_000; submittedAt = 0; return recent; }

export function collectWithPanel(desc: ItemDescription, opts: PanelOptions): Promise<Values | undefined> {
  if (testHooks.form) {
    return testHooks.form({ kind: 'panel', desc, initial: opts.initial, panel: opts }).then((v) => { if (v) { submittedAt = Date.now(); } return v; });
  }
  const panel = vscode.window.createWebviewPanel('izzy.form', opts.title, vscode.ViewColumn.Active, { ...elementsOptions(), retainContextWhenHidden: false });
  panel.iconPath = tabIcon();
  const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  panel.webview.html = html(panel.webview, nonce, desc, opts);

  let values: Values = { ...(opts.initial ?? {}) };
  let pending: vscode.CancellationTokenSource | undefined;
  let timer: NodeJS.Timeout | undefined;
  /** Resolves when the form has taken the defaults: whether any field moved. */
  let defaultsTaken: ((moved: boolean) => void) | undefined;
  /** The values the last preview asked izzy about. */
  let previewed: string | undefined;

  const preview = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      pending?.cancel();
      const mine = pending = new vscode.CancellationTokenSource();
      if (opts.placeholders) { void Promise.resolve(opts.placeholders(values)).then((map) => panel.webview.postMessage({ type: 'placeholders', map }), () => undefined); }
      // Defaults first (another model's store, say): previewing before they're in the form would show the
      // last model's choices. If a field moves, the form reports the change and that preview runs instead.
      if (opts.defaults) {
        const map = await opts.defaults(values).catch(() => ({}));
        if (mine.token.isCancellationRequested) { return; }
        const moved = await new Promise<boolean>((resolve) => {
          defaultsTaken?.(true); // an earlier preview still waiting: it stops, this one runs
          defaultsTaken = resolve;
          void panel.webview.postMessage({ type: 'defaults', map });
        });
        if (moved || mine.token.isCancellationRequested) { return; }
      }
      const args = opts.args(values);
      void panel.webview.postMessage({ type: 'command', text: displayCommand(args, opts.cwd) });
      if (opts.intent) { void panel.webview.postMessage({ type: 'intent', text: opts.intent(values) }); }
      const missing = opts.ready?.(values);
      if (missing) { void panel.webview.postMessage({ type: 'wait', message: missing }); return; }
      previewed = JSON.stringify(values);
      try {
        const cs = await opts.dryRun(args, mine.token);
        void panel.webview.postMessage({
          type: 'summary',
          creates: cs.creates.length,
          changes: cs.inserts.length,
          created: cs.creates.map((c) => c.path),
          changed: [...new Set(cs.inserts.map((i) => i.path))],
          packages: cs.packages.map((p) => p.id),
          conflicts: cs.conflicts,
          warnings: warningLines(cs.warnings),
        });
      } catch (e) {
        // TODO(cli): with structured errors, post { setting, message } and mark that field.
        const tier = e instanceof CliError && (e.needsPro || e.needsAccount);
        if (!tier) { void panel.webview.postMessage({ type: 'error', message: opts.explainError?.(e) ?? (e instanceof Error ? e.message : String(e)) }); }
      }
    }, 300);
  };

  return new Promise((resolve) => {
    panel.webview.onDidReceiveMessage((msg) => {
      // A text field reports the same values twice (as you type, then on leaving it): preview once.
      if (msg.type === 'change') {
        const same = JSON.stringify(msg.values) === JSON.stringify(values) && previewed === JSON.stringify(values);
        values = msg.values;
        if (!same) { preview(); }
      }
      if (msg.type === 'defaultsTaken') { const r = defaultsTaken; defaultsTaken = undefined; r?.(!!msg.moved); }
      if (msg.type === 'proChoice') { void vscode.commands.executeCommand('izzy.showGate', 'pro', msg.label); }
      if (msg.type === 'copy') { void copyText(commandLine(opts.args(values), opts.cwd)); }
      if (msg.type === 'browse' && typeof msg.name === 'string') {
        // A folder inside the app ('x-relative') is typed relative to it, and comes back that way.
        const setting = desc.parameters.properties[msg.name] as ({ 'x-relative'?: boolean; 'x-format'?: string } & Parameters<typeof pathKind>[1]) | undefined;
        // Inside the app unless the setting says otherwise: izzy's settings are relative to the app it runs in.
        const relative = !!opts.cwd && (setting?.['x-relative'] ?? (setting?.['x-format'] !== 'folder'));
        const kind = setting ? pathKind(msg.name, setting) ?? 'folder' : 'folder';
        const typed = msg.value ? String(msg.value) : '';
        const start = typed ? (path.isAbsolute(typed) ? typed : path.join(opts.cwd ?? '', typed)) : opts.cwd;
        void vscode.window.showOpenDialog({ canSelectFolders: kind === 'folder', canSelectFiles: kind === 'file', openLabel: 'Choose', defaultUri: start ? vscode.Uri.file(start) : undefined })
          .then((u) => {
            if (!u?.[0]) { return; }
            let value = u[0].fsPath;
            if (relative) {
              const rel = path.relative(opts.cwd!, value);
              if (rel.startsWith('..') || path.isAbsolute(rel)) {
                void vscode.window.showWarningMessage(`Choose a ${kind} inside the app.`);
                return;
              }
              value = rel.split(path.sep).join('/') || '.';
            }
            void panel.webview.postMessage({ type: 'setField', name: msg.name, value });
          });
      }
      if (msg.type === 'action' && opts.actions?.[msg.id]) {
        const a = opts.actions[msg.id];
        void a.run(values).then((v) => { if (v) { void panel.webview.postMessage({ type: 'addOption', name: a.field, value: v }); } });
      }
      if (msg.type === 'submit') { values = msg.values; submittedAt = Date.now(); resolve(values); panel.dispose(); }
      if (msg.type === 'cancel') { panel.dispose(); }
    });
    panel.onDidDispose(() => { pending?.cancel(); clearTimeout(timer); resolve(undefined); });
    preview();
  });
}

/**
 * Whether a text setting is a folder or a file, so the form gives it Browse rather than leaving a path to be
 * typed: 'x-format' when the setting says so, else its name ("Folder", "OutputDir", "Path", "Location",
 * "File"). Routes and addresses are paths too, but in the app's URL, not on disk.
 */
export function pathKind(name: string, s: { title?: string; enum?: unknown[]; type?: string; 'x-format'?: string; 'x-option'?: string }): 'folder' | 'file' | undefined {
  if (s['x-format'] === 'folder' || s['x-format'] === 'file') { return s['x-format']; }
  if (s.enum || (s.type && s.type !== 'string')) { return undefined; }
  const words = `${name} ${s.title ?? ''} ${s['x-option'] ?? ''}`.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  if (/\b(route|url|uri|href|address|endpoint|namespace)\b/.test(words)) { return undefined; }
  if (/\b(file|filename)\b/.test(words) || /\b(logo|image|icon|picture|favicon)\b.*\bpath\b/.test(words)) { return 'file'; }
  if (/\b(folder|dir|directory|path|location|output|out)\b/.test(words)) { return 'folder'; }
  return undefined;
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function html(webview: vscode.Webview, nonce: string, desc: ItemDescription, opts: PanelOptions): string {
  const settings = visibleSettings(desc);
  // Help text names other settings by their labels, as the form does: "--singular" reads "Singular".
  const byFlag = new Map(settings.map(([n, s]) => [(s['x-option'] ?? n.replace(/([a-z0-9])([A-Z])/g, '$1-$2')).toLowerCase(), settingLabel(n, s)]));
  const withLabels = (text: string) => text.replace(/--([a-z][a-z0-9-]*)/gi, (m, f: string) => byFlag.get(f.toLowerCase()) ?? m);
  const field = ([name, s]: (typeof settings)[number]) => {
    const value = opts.initial?.[name] ?? s.default ?? '';
    const pro = new Set(desc.proChoices?.[name] ?? []);
    const help = s.description ? `<p class="help" id="h-${esc(name)}">${esc(withLabels(s.description))}</p>` : '';
    let control: string;
    const req = (s as { 'x-required'?: boolean })['x-required'];
    if (s.enum) {
      control = `<vscode-single-select id="f-${esc(name)}" name="${esc(name)}" aria-describedby="h-${esc(name)}">${s.enum
        .map((v) => {
          const locked = pro.has(v) && !hasPro(opts.plan);
          const tag = locked ? ' (Pro)' : pro.has(v) && opts.plan === 'preview' ? ' (Pro preview)' : '';
          return `<vscode-option value="${esc(v)}" ${v === value ? 'selected' : ''} ${locked ? 'data-pro="1"' : ''}>${esc(v)}${tag}</vscode-option>`;
        })
        .join('')}${Object.entries(opts.actions ?? {}).filter(([, a]) => a.field === name)
        .map(([id, a]) => `<vscode-option value="action:${esc(id)}" data-action="${esc(id)}">${esc(a.label)}</vscode-option>`).join('')}</vscode-single-select>`;
    } else if (s.type === 'boolean') {
      // Checkbox before its name, as in VS Code's Settings editor; returned whole so the layout differs.
      return `<div class="field check"><vscode-checkbox id="f-${esc(name)}" name="${esc(name)}" label="${esc(settingLabel(name, s))}" ${value === true ? 'checked' : ''} aria-describedby="h-${esc(name)}"></vscode-checkbox>${help}</div>`;
    } else if (pathKind(name, s as Parameters<typeof pathKind>[1])) {
      // A folder or file: Browse, or type it.
      control = `<div class="folder"><vscode-textfield id="f-${esc(name)}" name="${esc(name)}" value="${esc(String(value).includes('{{') ? '' : value)}" placeholder="${esc(s.default ?? '')}" ${req ? 'data-required="1"' : ''} aria-describedby="h-${esc(name)}"></vscode-textfield><vscode-button secondary data-browse="${esc(name)}" icon="${pathKind(name, s as Parameters<typeof pathKind>[1]) === 'file' ? 'file' : 'folder-opened'}">Browse…</vscode-button></div>`;
    } else {
      control = `<vscode-textfield ${s.type === 'integer' ? 'type="number"' : ''} id="f-${esc(name)}" name="${esc(name)}" value="${esc(String(value).includes('{{') ? '' : value)}" placeholder="${esc(s.default)}" ${s.pattern ? `data-pattern="${esc(s.pattern)}"` : ''} ${req ? 'data-required="1"' : ''} aria-describedby="h-${esc(name)}"></vscode-textfield>`;
    }
    return `<div class="field"><vscode-label for="f-${esc(name)}">${esc(settingLabel(name, s))}</vscode-label>${control}${help}</div>`;
  };
  const important = settings.filter(([, s]) => s['x-priority'] === 'important');
  const rest = settings.filter(([, s]) => s['x-priority'] !== 'important');
  // A closed More settings says what's in it: the choices first (dropdowns and checkboxes), which matter
  // more than names and addresses. "Render mode, Store, Pages and 11 more".
  const restNames = [...rest.filter(([, s]) => s.enum || s.type === 'boolean'), ...rest.filter(([, s]) => !(s.enum || s.type === 'boolean'))]
    .map(([n, s]) => settingLabel(n, s));
  const restSummary = restNames.length <= 4 ? restNames.join(', ') : `${restNames.slice(0, 3).join(', ')} and ${restNames.length - 3} more`;
  const types = JSON.stringify(Object.fromEntries(settings.map(([n, s]) => [n, s.type])));

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  ${BASE_CSS}
  body { padding: 0 20px 32px; max-width: 760px; }
  h1 { font-size: 1.4em; font-weight: 600; margin: 20px 0 4px; }
  .summary { color: var(--vscode-descriptionForeground); margin: 0 0 20px; }
  .field { display: grid; gap: 4px; margin: 0 0 16px; }
  .field vscode-label { padding: 0; font-weight: 600; }
  .field vscode-textfield, .field vscode-single-select { width: 100%; max-width: 480px; }
  .field.check .help { margin-left: 26px; }
  .help { margin: 0; color: var(--vscode-descriptionForeground); }
  vscode-collapsible { margin: 8px 0 16px; }
  .more { padding: 12px 0 0; }
  .bar { position: sticky; bottom: 0; background: var(--vscode-editor-background); padding: 12px 0; border-top: 1px solid var(--vscode-widget-border, transparent); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  #dry { color: var(--vscode-descriptionForeground); margin: 0; }
  .cmdbox pre { margin: 0; padding: 8px 12px; white-space: pre-wrap; word-break: break-all; color: var(--vscode-foreground); }
  .folder { display: flex; gap: 6px; max-width: 480px; } .folder vscode-textfield { flex: 1; }
  #dry .files { margin: 4px 0; }
  #dry ul { list-style: none; margin: 0; padding: 4px 0; }
  #dry li { display: flex; align-items: center; gap: 6px; line-height: 22px; white-space: nowrap; }
  #dry li span { overflow: hidden; text-overflow: ellipsis; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); }
  #dry li.dir { color: var(--vscode-foreground); }
  #dry li.dir span { font-family: inherit; font-size: inherit; }
  #dry li.in { padding-left: 20px; }
  #dry li vscode-icon { flex: none; }
  #error { color: var(--vscode-errorForeground); }
  .intent { font-weight: 600; margin: 4px 0 12px; } .intent:empty { display: none; }
  .warn { color: var(--vscode-editorWarning-foreground); }
  .notes { display: flex; gap: 8px; align-items: flex-start; padding: 6px 0 8px; }
  .notes vscode-icon { color: var(--vscode-editorWarning-foreground); flex: none; margin-top: 2px; }
  .notes p { margin: 0 0 4px; } .notes p:last-child { margin: 0; }
  .bar { margin-top: 8px; }
  code { background: var(--vscode-textCodeBlock-background); padding: 2px 4px; word-break: normal; overflow-wrap: break-word; }
</style></head><body>
<h1>${esc(opts.title)}</h1>
<p class="summary">${esc(opts.subtitle ?? desc.summary)}</p>
<form id="form" novalidate>
  ${important.map(field).join('')}
  ${rest.length ? (important.length ? `<vscode-collapsible id="more" heading="More settings" description="${esc(restSummary)}"><div class="more">${rest.map(field).join('')}</div></vscode-collapsible>` : rest.map(field).join('')) : ''}
  <p id="intent" class="intent" aria-live="polite"></p>
  <div id="dry" role="status" aria-live="polite"></div>
  <vscode-collapsible heading="Command line" class="cmdbox">
    <vscode-icon slot="actions" id="copy" name="copy" action-icon label="Copy command" title="Copy command (one line, full paths)"></vscode-icon>
    <pre id="cmd"></pre>
  </vscode-collapsible>
  <div class="bar">
    <vscode-button id="submit" data-review="${opts.submitLabel === undefined || opts.submitLabel === 'Review Changes' ? '1' : ''}">${esc(opts.submitLabel ?? 'Review Changes')}</vscode-button>
    <vscode-button secondary id="cancel">Cancel</vscode-button>
    <p id="error" role="alert"></p>
  </div>
</form>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const types = ${types};
  const form = document.getElementById('form');
  let applyingDefaults = false;
  // Elements' controls carry their own values: a checkbox's checked, a field's or dropdown's value.
  const read = () => {
    const v = {};
    for (const el of form.querySelectorAll('[name]')) {
      if (el.tagName === 'VSCODE-CHECKBOX') v[el.getAttribute('name')] = !!el.checked;
      else if (el.value !== '' && el.value !== undefined) { const n = el.getAttribute('name'); v[n] = types[n] === 'integer' ? Number(el.value) : el.value; }
    }
    return v;
  };
  // Capture: Elements' dropdowns and text fields fire change without bubbling.
  form.addEventListener('change', (e) => {
    const el = e.target;
    if (!applyingDefaults && el.getAttribute && el.getAttribute('name')) el.dataset.touched = '1';
    // An action entry (New model…): run it, and keep the choice that was there until it says otherwise.
    if (el.tagName === 'VSCODE-SINGLE-SELECT' && String(el.value).startsWith('action:')) {
      e.stopPropagation();
      const id = String(el.value).slice(7);
      const keep = el.dataset.prev || (el.querySelector('vscode-option[selected]') || el.querySelector('vscode-option:not([data-action])') || { getAttribute: () => '' }).getAttribute('value');
      el.value = keep;
      vscode.postMessage({ type: 'action', id });
      return;
    }
    if (el.tagName === 'VSCODE-SINGLE-SELECT') el.dataset.prev = el.value;
    if (el.tagName === 'VSCODE-SINGLE-SELECT') {
      const opt = [...el.querySelectorAll('vscode-option')].find((o) => o.getAttribute('value') === el.value);
      if (opt && opt.dataset.pro) {
        const label = form.querySelector('vscode-label[for="' + el.id + '"]');
        vscode.postMessage({ type: 'proChoice', label: (label ? label.textContent : el.getAttribute('name')) + ': ' + el.value });
        const free = el.querySelector('vscode-option:not([data-pro])'); if (free) el.value = free.getAttribute('value');
      }
    }
    vscode.postMessage({ type: 'change', values: read() });
  }, true);
  form.addEventListener('input', () => vscode.postMessage({ type: 'change', values: read() }));
  // Required fields and patterns, checked before submitting; the field is marked and the reason shown.
  const valid = () => {
    for (const el of form.querySelectorAll('vscode-textfield')) {
      const val = String(el.value || '');
      const label = (form.querySelector('vscode-label[for="' + el.id + '"]') || {}).textContent || 'This field';
      let why = '';
      if (el.dataset.required && !val) why = label + ' is required.';
      else if (val && el.dataset.pattern && !new RegExp('^(?:' + el.dataset.pattern + ')$').test(val)) why = label + ' isn\u2019t in the expected form.';
      el.invalid = !!why;
      if (why) { document.getElementById('error').textContent = why; el.focus(); return false; }
    }
    return true;
  };
  document.getElementById('submit').addEventListener('click', () => { if (valid()) vscode.postMessage({ type: 'submit', values: read() }); });
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'VSCODE-TEXTFIELD') { e.preventDefault(); document.getElementById('submit').click(); } });
  document.getElementById('cancel').onclick = () => vscode.postMessage({ type: 'cancel' });
  document.getElementById('copy').addEventListener('click', (e) => { e.stopPropagation(); vscode.postMessage({ type: 'copy' }); izzyCopied(e.currentTarget); });
  ${COPY_FEEDBACK_JS}
  form.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-browse]'); if (!b) return; const f = document.getElementById('f-' + b.dataset.browse); vscode.postMessage({ type: 'browse', name: b.dataset.browse, value: f ? String(f.value || '') : '' }); });
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'command') document.getElementById('cmd').textContent = data.text;
    if (data.type === 'setField') { const f = document.getElementById('f-' + data.name); if (f) { f.value = data.value; vscode.postMessage({ type: 'change', values: read() }); } }
    if (data.type === 'error') { document.getElementById('error').textContent = data.message; document.getElementById('dry').textContent = ''; }
    if (data.type === 'intent') document.getElementById('intent').textContent = data.text;
    if (data.type === 'placeholders') for (const [n, v] of Object.entries(data.map)) { const f = document.getElementById('f-' + n); if (f) f.placeholder = v; }
    if (data.type === 'defaults') {
      // Untouched choices and checkboxes take the new defaults; a change is reported only if something moved,
      // since each report asks for the defaults again.
      let moved = false;
      applyingDefaults = true;
      for (const [n, v] of Object.entries(data.map)) {
        const f = document.getElementById('f-' + n);
        if (!f || f.dataset.touched) continue;
        if (f.tagName === 'VSCODE-CHECKBOX') { if (!!f.checked !== !!v) { f.checked = !!v; moved = true; } }
        else if (f.tagName === 'VSCODE-SINGLE-SELECT' && String(f.value) !== String(v)) { f.value = String(v); f.dataset.prev = String(v); moved = true; }
      }
      setTimeout(() => { applyingDefaults = false; }, 0);
      vscode.postMessage({ type: 'defaultsTaken', moved });
      if (moved) vscode.postMessage({ type: 'change', values: read() });
    }
    if (data.type === 'addOption') {
      const f = document.getElementById('f-' + data.name);
      if (f) {
        const o = document.createElement('vscode-option'); o.setAttribute('value', data.value); o.textContent = data.value;
        const first = f.querySelector('vscode-option[data-action]');
        f.insertBefore(o, first);
        setTimeout(() => { f.value = data.value; f.dataset.prev = data.value; vscode.postMessage({ type: 'change', values: read() }); }, 0);
      }
    }
    if (data.type === 'wait') { document.getElementById('error').textContent = ''; document.getElementById('dry').textContent = data.message; }
    if (data.type === 'summary' && (data.created || data.changed)) {
      // Name the files: "Creates Components/Pages/Orders.razor. Changes Components/Layout/NavMenu.razor."
      document.getElementById('error').textContent = '';
      const dry = document.getElementById('dry'); dry.textContent = '';
      // The files as a list grouped by folder, like the Explorer: top-level files first, then each folder.
      const list = (label, files, icon) => {
        if (!files.length) return;
        const box = document.createElement('vscode-collapsible');
        box.className = 'files';
        box.setAttribute('heading', label);
        box.setAttribute('description', files.length + (files.length === 1 ? ' file' : ' files'));
        box.setAttribute('open', '');
        const groups = new Map();
        for (const f of [...files].sort((x, y) => x.localeCompare(y))) {
          const i = f.lastIndexOf('/'), dir = i < 0 ? '' : f.slice(0, i);
          if (!groups.has(dir)) groups.set(dir, []);
          groups.get(dir).push(f.slice(i + 1));
        }
        const ul = document.createElement('ul');
        ul.setAttribute('aria-label', label + ' ' + files.length + ' files');
        const row = (text, name, cls) => {
          const li = document.createElement('li'); li.className = cls;
          const ic = document.createElement('vscode-icon'); ic.setAttribute('name', name); li.append(ic);
          const t = document.createElement('span'); t.textContent = text; li.append(t);
          ul.append(li);
        };
        for (const [dir, names] of [...groups.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))) {
          if (dir) row(dir, 'folder', 'dir');
          for (const n of names) row(n, icon, dir ? 'file in' : 'file');
        }
        box.append(ul);
        dry.append(box);
      };
      // Only new files: the list above is the review, so the button creates them. Changes to existing files
      // still get a review first.
      const submit = document.getElementById('submit');
      if (submit.dataset.review) {
        const onlyNew = !(data.changed || []).length && !(data.packages || []).length && !(data.conflicts || []).length;
        submit.textContent = onlyNew ? 'Create' : 'Review Changes';
      }
      list('Creates', data.created || [], 'new-file');
      list('Changes', data.changed || [], 'diff-modified');
      if (data.packages.length) { const p = document.createElement('div'); p.textContent = 'Adds ' + data.packages.join(', '); dry.append(p); }
      (data.conflicts || []).forEach((c) => { const p = document.createElement('div'); p.className = 'warn'; p.textContent = (c.path || c) + ' already exists with other content.'; dry.append(p); });
      // izzy's notes (what the pages leave out, and why) are part of the result: a section after the files.
      if ((data.warnings || []).length) {
        const box = document.createElement('vscode-collapsible');
        box.className = 'files notes-box';
        // "Left out" when every note says what the pages leave out; "Notes" when izzy said other things too.
        // izzy alpha.31's linked-records note ("Contact and Deal link to other records, so the pages leave them out.") counts too.
        const allOut = data.warnings.every((w) => /^Left out: |links? to other records/.test(w));
        box.setAttribute('heading', allOut ? 'Left out' : 'Notes');
        box.setAttribute('open', '');
        const inner = document.createElement('div'); inner.className = 'notes';
        const ic = document.createElement('vscode-icon'); ic.setAttribute('name', 'warning'); inner.append(ic);
        const list = document.createElement('div'); inner.append(list);
        for (const w of data.warnings) {
          const p = document.createElement('p'); p.textContent = (allOut ? w.replace(/^Left out: /, '') : w) + ' ';
          // A note about a setting that's in the form links to it.
          const plain = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
          const f = [...form.querySelectorAll('[name]')].find((el) => {
            const n = plain(el.getAttribute('name')).replace(/s$/, '');
            return n.length > 5 && plain(w).includes(n);
          });
          if (f) {
            const a = document.createElement('button'); a.type = 'button'; a.className = 'link';
            const label = (form.querySelector('vscode-label[for="' + f.id + '"]') || {}).textContent || f.getAttribute('label') || f.getAttribute('name');
            a.textContent = 'Change ' + label;
            a.addEventListener('click', () => { const more = document.getElementById('more'); if (more && more.contains(f)) more.open = true; f.scrollIntoView({ block: 'center' }); f.focus(); });
            p.append(a);
          }
          list.append(p);
        }
        box.setAttribute('description', data.warnings.length === 1 ? '1 note' : data.warnings.length + ' notes');
        box.append(inner);
        dry.append(box);
      }
      if (!dry.childNodes.length) dry.textContent = 'Nothing to change.';
      return;
    }
    if (data.type === 'summary') {
      document.getElementById('error').textContent = '';
      const parts = [];
      if (data.creates) parts.push(data.creates + (data.creates === 1 ? ' new file' : ' new files'));
      if (data.changes) parts.push(data.changes + (data.changes === 1 ? ' change' : ' changes') + ' to existing files');
      if (data.packages.length) parts.push('adds ' + data.packages.join(', '));
      if (data.conflicts.length) parts.push(data.conflicts.length + ' existing ' + (data.conflicts.length === 1 ? 'file' : 'files') + ' with other content');
      document.getElementById('dry').textContent = parts.length ? 'Would make: ' + parts.join(' · ') + '.' : 'Nothing to change.';
    }
  });
  customElements.whenDefined('vscode-single-select').then(() => { for (const s of form.querySelectorAll('vscode-single-select')) s.dataset.prev = s.value; });
  customElements.whenDefined('vscode-textfield').then(() => vscode.postMessage({ type: 'change', values: read() }));
</script></body></html>`;
}
