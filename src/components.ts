// Components: inserting one at the cursor (the + button), and applying a changeset that targets the
// open buffer (add component and set both run with --stdin against the editor's text).
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ChangeSet, CliError, ComponentCatalog, Izzy, ListItem } from './cli';
import { tagAt } from './markup';
import { pickProject, ProjectInfo } from './project';
import { openColumn } from './showFile';

/** The last .razor page the person was in, and where the cursor was: the item pages are editor tabs too. */
let lastRazor: { doc: vscode.TextDocument; selection: vscode.Selection } | undefined;
const targetChanged = new vscode.EventEmitter<void>();
/** Fires when the page or line an insert would go to changes. */
export const onDidChangeInsertTarget = targetChanged.event;

/** Where Insert at Cursor would go, for labels: "Contact.razor", line 12. Undefined when no .razor page is known. */
export function insertTarget(): { file: string; line: number } | undefined {
  if (!lastRazor || lastRazor.doc.isClosed) { return undefined; }
  return { file: lastRazor.doc.fileName.split(/[\\/]/).pop()!, line: lastRazor.selection.active.line + 1 };
}

/** The last .razor page's cursor as the Components page fills Where it goes: the file relative to the app, a 1-based line. */
export function razorCursor(project: ProjectInfo): { file: string; line: number } | undefined {
  if (!lastRazor || lastRazor.doc.isClosed) { return undefined; }
  const rel = path.relative(project.root.fsPath, lastRazor.doc.uri.fsPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) { return undefined; }
  return { file: rel.split(path.sep).join('/'), line: lastRazor.selection.active.line + 1 };
}

export function trackRazorEditors(): vscode.Disposable {
  const note = (e?: vscode.TextEditor) => {
    if (e && e.document.fileName.endsWith('.razor')) {
      const before = insertTarget();
      lastRazor = { doc: e.document, selection: e.selection };
      const after = insertTarget();
      if (before?.file !== after?.file || before?.line !== after?.line) { targetChanged.fire(); }
    }
  };
  note(vscode.window.activeTextEditor);
  return vscode.Disposable.from(
    vscode.window.onDidChangeActiveTextEditor(note),
    vscode.window.onDidChangeTextEditorSelection((e) => note(e.textEditor)),
    vscode.workspace.onDidCloseTextDocument((d) => { if (d === lastRazor?.doc) { lastRazor = undefined; targetChanged.fire(); } }),
  );
}

/**
 * The .razor editor something goes into: the active one, else the only visible one, else the last one the
 * person was in (opened again with its cursor where it was).
 */
export async function razorEditor(): Promise<vscode.TextEditor | undefined> {
  const isRazor = (e?: vscode.TextEditor) => !!e && e.document.fileName.endsWith('.razor');
  if (isRazor(vscode.window.activeTextEditor)) { return vscode.window.activeTextEditor; }
  const visible = vscode.window.visibleTextEditors.filter(isRazor);
  if (visible.length === 1) { return visible[0]; }
  if (lastRazor && !lastRazor.doc.isClosed) {
    const shown = visible.find((e) => e.document === lastRazor!.doc);
    if (shown) { return shown; }
    return vscode.window.showTextDocument(lastRazor.doc, { selection: lastRazor.selection, preview: false });
  }
  return undefined;
}

/** The page's path as izzy takes it (relative to the project, forward slashes) and a 1-based line and column. */
export function where(project: ProjectInfo, doc: vscode.TextDocument, pos: vscode.Position) {
  const file = path.relative(project.root.fsPath, doc.uri.fsPath).split(path.sep).join('/');
  return { file, line: pos.line + 1, col: pos.character + 1 };
}

/**
 * Where a tag can go near `pos`: `pos` itself, or just after the tag whose attributes it's inside (a new tag
 * there would break that tag: RZ1035, missing close angle). `movedOut` names that tag.
 */
export function safePosition(doc: vscode.TextDocument, pos: vscode.Position): { pos: vscode.Position; movedOut?: string } {
  const t = tagAt(doc.getText(), doc.offsetAt(pos));
  return t ? { pos: doc.positionAt(t.end), movedOut: t.name } : { pos };
}

/** The same for things placed at a line (blocks): the line after the tag when the line is inside one. */
export function safeLine(doc: vscode.TextDocument, line: number): { line: number; movedOut?: string } {
  const text = doc.lineAt(Math.min(line, doc.lineCount - 1));
  const t = tagAt(doc.getText(), doc.offsetAt(new vscode.Position(text.lineNumber, text.firstNonWhitespaceCharacterIndex)));
  return t ? { line: doc.positionAt(t.end).line + 1, movedOut: t.name } : { line };
}

/** Says, briefly, that an insert moved out of a tag's attributes. */
export function noteMoved(tag: string | undefined) {
  if (tag) { vscode.window.setStatusBarMessage(`$(info) The cursor was inside <${tag}>’s attributes, so the insert went after the tag.`, 6000); }
}

/**
 * Applies a changeset computed against `doc` at `version`. The edit goes through the editor, so undo works
 * and the buffer stays unsaved. Returns false (and changes nothing) if the text moved on meanwhile.
 */
export async function applyToBuffer(doc: vscode.TextDocument, version: number, cs: ChangeSet, project: ProjectInfo): Promise<boolean> {
  if (doc.version !== version) { return false; }
  return vscode.workspace.applyEdit(await changesetEdit(doc, cs, project));
}

/** A changeset computed against `doc`'s text, as a WorkspaceEdit (inserts into the open buffer, new files). */
export async function changesetEdit(doc: vscode.TextDocument, cs: ChangeSet, project: ProjectInfo): Promise<vscode.WorkspaceEdit> {
  const edit = new vscode.WorkspaceEdit();
  for (const ins of cs.inserts) {
    const uri = vscode.Uri.joinPath(project.root, ins.path);
    if (uri.fsPath !== doc.uri.fsPath) {
      // Not the open page (izzy shouldn't do this with --stdin): apply against that file as it is.
      const other = await vscode.workspace.openTextDocument(uri);
      edit.replace(uri, new vscode.Range(other.positionAt(ins.offset), other.positionAt(ins.offset + ins.length)), ins.text);
      continue;
    }
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(ins.offset), doc.positionAt(ins.offset + ins.length)), ins.text);
  }
  for (const c of cs.creates) {
    const contents = c.base64 !== undefined ? Buffer.from(c.base64, 'base64') : Buffer.from(c.text ?? '', 'utf8');
    edit.createFile(vscode.Uri.joinPath(project.root, c.path), { contents, ignoreIfExists: true });
  }
  return edit;
}

/**
 * The + button on a component: its tag at the cursor. No form and no review: the change is one tag in
 * the open page, and undo takes it back.
 */
export async function insertComponent(izzy: Izzy, item: Pick<ListItem, 'id' | 'name'>, onError: (e: unknown) => Promise<unknown>): Promise<boolean> {
  if (!item?.id) {
    void vscode.window.showErrorMessage('The extension lost track of which component to insert. Pick it in the Catalog again.');
    return false;
  }
  const editor = await razorEditor();
  if (!editor) {
    void vscode.window.showInformationMessage(`Open a .razor page and put the cursor where ${item.name} should go.`);
    return false;
  }
  const project = await pickProject({ requireIzzy: true, uri: editor.document.uri });
  if (!project) { return false; }
  return insertComponentAt(izzy, item, editor, project, editor.selection.active, onError);
}

/** Inserts a component's tag at `at` in `editor`'s page, moving out of any tag it's inside. */
export async function insertComponentAt(izzy: Izzy, item: Pick<ListItem, 'id' | 'name'>, editor: vscode.TextEditor, project: ProjectInfo,
  at: vscode.Position, onError: (e: unknown) => Promise<unknown>): Promise<boolean> {
  const doc = editor.document, version = doc.version;
  const { pos: target, movedOut } = safePosition(doc, at);
  const { file, line, col } = where(project, doc, target);
  let cs: ChangeSet;
  try {
    cs = await izzy.addComponent(item.id, file, line, col, doc.getText(), project.root.fsPath);
  } catch (e) {
    await onError(e);
    return false;
  }
  if (!(await applyToBuffer(doc, version, cs, project))) {
    void vscode.window.showWarningMessage('The page changed while izzy was working. Try again.');
    return false;
  }
  // Put the cursor in the new tag's name, so the property inspector shows it. The id can be kebab case
  // (bullet-chart) while the tag is BulletChart, so look for the first component tag in the markup.
  const tag = /<[A-Z][A-Za-z0-9_.]*/;
  const first = cs.inserts.filter((i) => tag.test(i.text)).sort((a, b) => a.offset - b.offset)[0];
  if (first) {
    const before = cs.inserts.filter((i) => i.offset < first.offset).reduce((n, i) => n + i.text.length - i.length, 0);
    const at = doc.positionAt(first.offset + before + first.text.search(tag) + 1);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(new vscode.Range(at, at));
  }
  await vscode.window.showTextDocument(doc, { viewColumn: editor.viewColumn, preserveFocus: false });
  noteMoved(movedOut);
  for (const w of cs.warnings) { void vscode.window.showWarningMessage(w); }
  return true;
}

/** Where a component from the Catalog's Components page goes, and izzy's change for it (`--at <file>:<line>`, the tag on
 *  its own line above that line). `past`: the page has fewer lines, and nothing is asked of izzy. A line inside a tag's
 *  attributes moves below the tag (`movedOut`): izzy would refuse it, and below the tag is where it can go. A line in
 *  @code or @functions is izzy's to refuse, with its sentence (hand-off 56). */
export interface ComponentPlace {
  doc?: vscode.TextDocument; version?: number; cs?: ChangeSet;
  line: number; past?: number; movedOut?: string; missing?: boolean;
}
export async function componentPlace(izzy: Izzy, project: ProjectInfo, id: string, file: string, line: number, token?: vscode.CancellationToken): Promise<ComponentPlace> {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(project.root, ...file.split('/'))).then((d) => d, () => undefined);
  if (!doc) { return { line, missing: true }; }
  // A line one past the end puts the tag at the end.
  if (line < 1 || line > doc.lineCount + 1) { return { doc, line, past: doc.lineCount }; }
  const safe = line > doc.lineCount ? { line: line - 1 } : safeLine(doc, line - 1);
  const at = safe.line + 1;
  const version = doc.version;
  const cs = await izzy.addComponent(id, file, at, undefined, doc.getText(), project.root.fsPath, token);
  return { doc, version, cs, line: at, movedOut: safe.movedOut };
}

/** Writes a place's change into the page's buffer (Ctrl+Z in the editor takes it back), the page open beside with the
 *  cursor in the new tag. False when the page changed while izzy worked. */
export async function insertAtPlace(place: ComponentPlace, project: ProjectInfo, own?: vscode.ViewColumn): Promise<boolean> {
  const { doc, version, cs } = place;
  if (!doc || !cs || version === undefined || !(await applyToBuffer(doc, version, cs, project))) { return false; }
  const tag = /<[A-Z][A-Za-z0-9_.]*/;
  const first = cs.inserts.filter((i) => tag.test(i.text)).sort((a, b) => a.offset - b.offset)[0];
  const pos = first ? doc.positionAt(first.offset + first.text.search(tag) + 1) : new vscode.Position(place.line - 1, 0);
  // In the tab it has. One only in the Add page's own group opens beside: the page would be covered, and the tag's cursor
  // is what the page and Show in Properties go by.
  const at = openColumn(doc.uri, own);
  await vscode.window.showTextDocument(doc, { viewColumn: at !== undefined && at !== own ? at : vscode.ViewColumn.Beside, preserveFocus: true, preview: false, selection: new vscode.Range(pos, pos) });
  return true;
}

/** `describe component --all`, cached per app folder and izzy version (the data follows the app's IzzyBlazor). */
export class ComponentData {
  private readonly cache = new Map<string, Promise<ComponentCatalog>>();
  constructor(private readonly izzy: Izzy) {}

  get(project: ProjectInfo): Promise<ComponentCatalog> {
    const key = `${project.root.fsPath}|${project.izzyVersion ?? ''}`;
    let hit = this.cache.get(key);
    if (!hit) {
      hit = this.izzy.components(project.root.fsPath);
      hit.catch(() => this.cache.delete(key));
      this.cache.set(key, hit);
    }
    return hit;
  }

  clear() { this.cache.clear(); }
}

/**
 * The Icons tab's Insert at Cursor: izzy puts `<Icon />` at the last .razor editor's cursor (`add component icon`),
 * then sets its Name on that text (`set --name`), both with --stdin against the open page. Ctrl+Z takes it back.
 * `add component` takes no options, hence the two steps.
 */
export async function insertIcon(izzy: Pick<Izzy, 'addComponent' | 'set'>, write: string): Promise<{ ok: boolean; text: string }> {
  const editor = await razorEditor();
  if (!editor) { return { ok: false, text: 'Open a .razor page and put the cursor where you want the icon.' }; }
  const project = await pickProject({ requireIzzy: true, uri: editor.document.uri });
  if (!project) { return { ok: false, text: 'This page isn’t in an IzzyBlazor app.' }; }
  const doc = editor.document, version = doc.version;
  const { pos, movedOut } = safePosition(doc, editor.selection.active);
  const { file, line, col } = where(project, doc, pos);
  let tag: ChangeSet;
  // izzy refuses a cursor in @code with its own sentence (hand-off 56).
  try { tag = await izzy.addComponent('icon', file, line, col, doc.getText(), project.root.fsPath); } catch (e) {
    if (e instanceof CliError && e.code === 1) { return { ok: false, text: e.message }; }
    throw e;
  }
  // The page as it will be with the tag, for izzy to set the name on.
  let text = doc.getText();
  for (const i of [...tag.inserts].filter((x) => x.path === file).sort((a, b) => b.offset - a.offset)) { text = text.slice(0, i.offset) + i.text + text.slice(i.offset + i.length); }
  const first = tag.inserts.filter((i) => i.path === file && /<Icon\b/.test(i.text)).sort((a, b) => a.offset - b.offset)[0];
  if (!first) { return { ok: false, text: 'izzy couldn’t add the icon there. The IzzyBlazor log has the details.' }; }
  const shift = tag.inserts.filter((i) => i.path === file && i.offset < first.offset).reduce((n, i) => n + i.text.length - i.length, 0);
  const at = first.offset + shift + first.text.search(/<Icon\b/) + 1;
  const before = text.slice(0, at).split('\n');
  const name = await izzy.set(file, before.length, before[before.length - 1].length + 1, ['--name', write], text, project.root.fsPath);
  if (!(await applyToBuffer(doc, version, tag, project)) || !(await applyToBuffer(doc, doc.version, name, project))) {
    return { ok: false, text: 'The page changed while izzy was working. Try again.' };
  }
  const caret = doc.positionAt(at);
  await vscode.window.showTextDocument(doc, { viewColumn: editor.viewColumn, preserveFocus: true, selection: new vscode.Range(caret, caret) });
  noteMoved(movedOut);
  const page = path.basename(doc.fileName);
  return { ok: true, text: `Inserted <Icon Name="${write}" /> in ${page} at line ${caret.line + 1}. Press Ctrl+Z in the editor to undo it.` };
}

/** How often the app's own .razor and .cs files name each icon (`Lucide.Pencil`, `Brands.GitHub`), outside bin and obj. */
export async function iconsUsed(project: ProjectInfo): Promise<Record<string, number>> {
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.{razor,cs}'), '**/{bin,obj,node_modules}/**', 3000);
  const used: Record<string, number> = {};
  for (const f of files) {
    const text = Buffer.from(await vscode.workspace.fs.readFile(f)).toString('utf8');
    for (const m of text.matchAll(/\b(Lucide|Brands)\.([A-Z][A-Za-z0-9]*)\b/g)) { used[m[0]] = (used[m[0]] ?? 0) + 1; }
  }
  return used;
}
