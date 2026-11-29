// Renamed and removed IzzyBlazor names in the app: `izzy check --json` (hand-off item 14). izzy finds each use of a
// name a release renamed or removed, up to the app's IzzyBlazor version, in its .razor, .cs and .css files. Each
// use is a warning in the Problems panel; a renamed one has a quick fix that writes izzy's new name in its place
// (and a renamed component's closing tag too). izzy writes nothing here: the fix is the text it gives.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { F, has } from './capabilities';
import type { Izzy } from './cli';
import { changed, status } from './sidebar';
import { findProjects, ProjectInfo } from './project';

export interface CheckUse {
  release: string;
  /** What changed: variable, component, parameter, … */
  of: string;
  name: string;
  member?: string;
  /** The new name, for a rename. */
  to?: string;
  /** What to do instead, when there's no one new name. */
  note?: string;
  path: string;
  /** 1-based. */
  line: number;
  column: number;
  offset: number;
  length: number;
}
export interface CheckResult { version?: string; files?: number; uses?: CheckUse[]; warnings?: string[]; }

/** A use as shown: where it is, and the text that was there when izzy looked. */
interface Shown { use: CheckUse; project: string; uri: vscode.Uri; range: vscode.Range; text: string; }

const WATCHED = /\.(razor|cs|css|csproj)$/i;
const KIND: Record<string, string> = { variable: 'CSS variable', component: 'Component', parameter: 'Parameter', type: 'Type', member: 'Member', class: 'CSS class', attribute: 'Attribute' };

function label(u: CheckUse): string { return u.member ? `${u.name}.${u.member}` : u.name; }
function kindOf(u: CheckUse): string { return KIND[u.of] ?? (u.of ? u.of[0].toUpperCase() + u.of.slice(1) : 'Name'); }

/** The Problems panel's sentence for a use. */
export function useMessage(u: CheckUse): string {
  const what = `${kindOf(u)} ${label(u)}`;
  if (u.to) { return `${what} was renamed to ${u.to} in IzzyBlazor ${u.release}.`; }
  return `${what} changed in IzzyBlazor ${u.release}${u.note ? `: ${u.note}` : '.'}`;
}

/**
 * Where a use is in the text: its line and column (1-based), checked against the name; else its offset.
 * The two agree for files with LF line ends; line and column hold for CRLF too.
 */
export function useSpan(text: string, u: CheckUse): { start: number; end: number } {
  const lines = text.split('\n');
  let start = -1;
  if (u.line >= 1 && u.line <= lines.length) {
    start = lines.slice(0, u.line - 1).reduce((s, l) => s + l.length + 1, 0) + Math.max(0, u.column - 1);
  }
  const fits = (s: number) => s >= 0 && text.slice(s, s + u.length) === u.name.slice(0, u.length);
  if (!fits(start) && fits(u.offset)) { start = u.offset; }
  if (start < 0) { start = Math.min(u.offset, text.length); }
  return { start, end: Math.min(text.length, start + u.length) };
}

/**
 * The closing tag that goes with a component's opening tag, whose name starts at `nameStart`: `</Name>` at the same
 * depth, or none when the tag closes itself (`<Name … />`).
 */
export function closingTag(text: string, nameStart: number, name: string): { start: number; end: number } | undefined {
  const end = tagEnd(text, nameStart);
  if (end < 0 || text[end - 1] === '/') { return undefined; }
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(/?)${esc}(?=[\\s/>])`, 'g');
  re.lastIndex = end + 1;
  let depth = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const at = m.index + m[0].length - name.length;
    if (m[1]) {
      if (depth === 0) { return { start: at, end: at + name.length }; }
      depth--;
    } else {
      const e = tagEnd(text, at);
      if (e >= 0 && text[e - 1] !== '/') { depth++; }
      if (e >= 0) { re.lastIndex = e + 1; }
    }
  }
  return undefined;
}

/** The `>` that ends the tag whose name starts at `from`, skipping quoted attribute values and @(…). */
function tagEnd(text: string, from: number): number {
  let quote = '';
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) { quote = ''; } continue; }
    if (c === '"' || c === '\'') { quote = c; continue; }
    if (c === '>') { return i; }
    if (c === '<') { return -1; }
  }
  return -1;
}

export class LibraryCheck implements vscode.Disposable, vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('izzy-check');
  private readonly shown = new Map<vscode.Diagnostic, Shown>();
  /** Uses per app folder, for the Project view. */
  private readonly counts = new Map<string, number>();
  private readonly disposables: vscode.Disposable[] = [];
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly izzy: Izzy) {
    // Files made or deleted outside the editor (a branch switched, a file removed) change what izzy finds too.
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.{razor,cs,css,csproj}', false, true, false);
    this.disposables.push(this.diagnostics, watcher, watcher.onDidCreate((u) => this.saved(u)), watcher.onDidDelete((u) => this.saved(u)),
      vscode.languages.registerCodeActionsProvider([{ pattern: '**/*.{razor,cs,css}' }], this, { providedCodeActionKinds: LibraryCheck.kinds }),
      vscode.workspace.onDidSaveTextDocument((d) => this.saved(d.uri)),
      vscode.workspace.onDidChangeTextDocument((e) => { if (e.contentChanges.length) { this.revalidate(e.document); } }),
    );
  }

  dispose() { this.disposables.forEach((d) => d.dispose()); this.timers.forEach((t) => clearTimeout(t)); }

  /** How many uses izzy found in the app, when it has looked. */
  count(project: ProjectInfo): number | undefined { return this.counts.get(project.root.fsPath); }

  /** Checks every IzzyBlazor app in the folder (on start, and when izzy changes). */
  async checkAll() {
    if (!has(F.check)) { return; }
    for (const p of (await findProjects()).filter((x) => x.izzyVersion)) { await this.check(p); }
  }

  private saved(uri: vscode.Uri) {
    if (!has(F.check) || !WATCHED.test(uri.fsPath)) { return; }
    void findProjects().then((projects) => {
      // The app the file is in: the deepest folder that holds it.
      const p = projects.filter((x) => x.izzyVersion && (uri.fsPath + path.sep).toLowerCase().startsWith((x.root.fsPath + path.sep).toLowerCase()))
        .sort((a, b) => b.root.fsPath.length - a.root.fsPath.length)[0];
      if (!p) { return; }
      clearTimeout(this.timers.get(p.root.fsPath));
      this.timers.set(p.root.fsPath, setTimeout(() => void this.check(p), 1000));
    });
  }

  /** Runs izzy check for one app and shows what it found. Undefined when izzy couldn't check. */
  async check(project: ProjectInfo, opts: { quiet?: boolean } = { quiet: true }): Promise<CheckResult | undefined> {
    let result: CheckResult;
    try {
      result = await this.izzy.json<CheckResult>(['check', '--project', project.csproj.fsPath], { cwd: project.root.fsPath, quiet: opts.quiet });
    } catch (e) {
      this.izzy.log.warn(`izzy check: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
    await this.show(project, result.uses ?? []);
    return result;
  }

  private async show(project: ProjectInfo, uses: CheckUse[]) {
    const root = project.root.fsPath;
    // Take away this app's earlier uses.
    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const [d, s] of [...this.shown]) {
      if (s.project !== root) { continue; }
      this.shown.delete(d);
      byFile.set(s.uri.toString(), []);
    }
    const uris = new Map<string, vscode.Uri>();
    for (const u of uses) {
      const uri = vscode.Uri.file(path.isAbsolute(u.path) ? u.path : path.join(root, u.path));
      const text = await textOf(uri);
      const span = useSpan(text, u);
      const range = new vscode.Range(positionAt(text, span.start), positionAt(text, span.end));
      const d = new vscode.Diagnostic(range, useMessage(u), vscode.DiagnosticSeverity.Warning);
      d.source = 'IzzyBlazor';
      d.code = u.to ? 'renamed' : 'changed';
      d.tags = [vscode.DiagnosticTag.Deprecated];
      this.shown.set(d, { use: u, project: root, uri, range, text: text.slice(span.start, span.end) });
      const key = uri.toString();
      uris.set(key, uri);
      byFile.set(key, [...(byFile.get(key) ?? []), d]);
    }
    for (const [key, list] of byFile) { this.diagnostics.set(uris.get(key) ?? vscode.Uri.parse(key), list); }
    this.counts.set(root, uses.length);
    status.renames = [...this.counts.values()].reduce((s, n) => s + n, 0);
    changed();
  }

  /** After an edit, a use whose text isn't there any more is gone (izzy looks again on save). */
  private revalidate(doc: vscode.TextDocument) {
    const list = this.diagnostics.get(doc.uri);
    if (!list?.length) { return; }
    const keep = list.filter((d) => { const s = this.shown.get(d); return s && doc.getText(d.range) === s.text; });
    if (keep.length === list.length) { return; }
    for (const d of list) { if (!keep.includes(d)) { this.shown.delete(d); } }
    this.diagnostics.set(doc.uri, keep);
  }

  // ---- Quick fixes

  provideCodeActions(doc: vscode.TextDocument, range: vscode.Range | vscode.Selection, ctx: vscode.CodeActionContext): vscode.CodeAction[] {
    const out: vscode.CodeAction[] = [];
    for (const d of ctx.diagnostics) {
      const s = this.shown.get(d);
      if (!s?.use.to) { continue; }
      const edit = new vscode.WorkspaceEdit();
      if (!this.addFix(edit, doc, s)) { continue; }
      const a = new vscode.CodeAction(`Change to ${s.use.to}`, vscode.CodeActionKind.QuickFix);
      a.edit = edit;
      a.diagnostics = [d];
      a.isPreferred = true;
      out.push(a);
    }
    if (out.length) {
      const project = this.shown.get(out[0].diagnostics![0])!.project;
      const fixable = [...this.shown.values()].filter((s) => s.project === project && s.use.to).length;
      if (fixable > 1) {
        const all = new vscode.CodeAction(`Change All ${fixable} Renamed Uses in the App`, vscode.CodeActionKind.QuickFix);
        all.command = { command: 'izzy.check.fixAll', title: all.title, arguments: [project] };
        out.push(all);
      }
    }
    return out;
  }

  /** Adds a use's fix: izzy's new name in place of the old, and a component's closing tag too. False when the text moved. */
  private addFix(edit: vscode.WorkspaceEdit, doc: vscode.TextDocument, s: Shown, taken: vscode.Range[] = []): boolean {
    const range = s.range;
    if (doc.getText(range) !== s.text || !s.use.to) { return false; }
    const free = (r: vscode.Range) => !taken.some((t) => t.intersection(r));
    if (!free(range)) { return false; }
    edit.replace(doc.uri, range, s.use.to);
    taken.push(range);
    if (s.use.of === 'component') {
      const close = closingTag(doc.getText(), doc.offsetAt(range.start), s.text);
      const r = close && new vscode.Range(doc.positionAt(close.start), doc.positionAt(close.end));
      // izzy may list the closing tag as a use of its own: then that use changes it.
      const listed = r && [...this.shown.values()].some((x) => x !== s && x.uri.toString() === doc.uri.toString() && x.range.intersection(r));
      if (r && !listed && free(r)) { edit.replace(doc.uri, r, s.use.to); taken.push(r); }
    }
    return true;
  }

  /** Change All: every renamed use in the app, in one edit (one Undo per file). */
  async fixAll(projectRoot?: string) {
    const list = [...this.shown.values()].filter((s) => s.use.to && (!projectRoot || s.project === projectRoot));
    if (!list.length) { void vscode.window.showInformationMessage('There are no renamed IzzyBlazor names to change.'); return; }
    const edit = new vscode.WorkspaceEdit();
    let n = 0;
    const taken = new Map<string, vscode.Range[]>();
    for (const s of list) {
      const doc = await vscode.workspace.openTextDocument(s.uri);
      const key = s.uri.toString();
      if (!taken.has(key)) { taken.set(key, []); }
      if (this.addFix(edit, doc, s, taken.get(key))) { n++; }
    }
    if (!n || !(await vscode.workspace.applyEdit(edit))) {
      void vscode.window.showWarningMessage('The files changed since izzy looked, so nothing was changed. Save them, and izzy looks again.');
      return;
    }
    const files = new Set(list.map((s) => s.uri.toString())).size;
    void vscode.window.showInformationMessage(`Changed ${n} renamed ${n === 1 ? 'use' : 'uses'} in ${files} ${files === 1 ? 'file' : 'files'}. Save them to keep the changes.`, 'Save All')
      .then((c) => { if (c) { void vscode.workspace.saveAll(false); } });
  }

  /** Check for Changed IzzyBlazor Names (Command Palette): checks now and says what it found. */
  async run(project?: ProjectInfo) {
    if (!has(F.check)) {
      void vscode.window.showInformationMessage('This izzy can’t check for renamed IzzyBlazor names. Update izzy.', 'Update izzy')
        .then((c) => { if (c) { void vscode.commands.executeCommand('izzy.installCli'); } });
      return;
    }
    const projects = project ? [project] : (await findProjects()).filter((p) => p.izzyVersion);
    let found = 0, fixable = 0, failed = 0;
    for (const p of projects) {
      const r = await this.check(p, { quiet: false });
      if (!r) { failed++; continue; }
      found += r.uses?.length ?? 0;
      fixable += (r.uses ?? []).filter((u) => u.to).length;
    }
    if (failed) {
      const c = await vscode.window.showErrorMessage('izzy couldn’t check the app. The log has the details.', 'Show Log');
      if (c) { void vscode.commands.executeCommand('izzy.showOutput'); }
      return;
    }
    if (!found) { void vscode.window.showInformationMessage('The app uses no renamed or removed IzzyBlazor names.'); return; }
    const actions = fixable ? ['Change All', 'Show Problems'] : ['Show Problems'];
    const c = await vscode.window.showWarningMessage(
      `The app uses ${found} renamed or removed IzzyBlazor ${found === 1 ? 'name' : 'names'}.${fixable ? ` ${fixable === found ? (found === 1 ? 'It' : 'All') : fixable} can be changed for you.` : ''}`, ...actions);
    if (c === 'Change All') { await this.fixAll(projects.length === 1 ? projects[0].root.fsPath : undefined); }
    if (c === 'Show Problems') { void vscode.commands.executeCommand('workbench.actions.view.problems'); }
  }
}

async function textOf(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) { return open.getText(); }
  try { return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8').replace(/^﻿/, ''); } catch { return ''; }
}

function positionAt(text: string, offset: number): vscode.Position {
  const before = text.slice(0, offset);
  const line = (before.match(/\n/g) ?? []).length;
  return new vscode.Position(line, offset - (before.lastIndexOf('\n') + 1));
}
