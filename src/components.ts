// Components: inserting one at the cursor (the + button), and applying a changeset that targets the
// open buffer (add component and set both run with --stdin against the editor's text).
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ChangeSet, ComponentCatalog, Izzy, ListItem } from './cli';
import { tagAt } from './markup';
import { pickProject, ProjectInfo } from './project';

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

/** The same for things placed at a line (blocks, examples): the line after the tag when the line is inside one. */
export function safeLine(doc: vscode.TextDocument, line: number): { line: number; movedOut?: string } {
  const text = doc.lineAt(Math.min(line, doc.lineCount - 1));
  const t = tagAt(doc.getText(), doc.offsetAt(new vscode.Position(text.lineNumber, text.firstNonWhitespaceCharacterIndex)));
  return t ? { line: doc.positionAt(t.end).line + 1, movedOut: t.name } : { line };
}

/** Says, briefly, that an insert moved out of a tag's attributes. */
export function noteMoved(tag: string | undefined) {
  if (tag) { vscode.window.setStatusBarMessage(`$(info) Placed after <${tag}>: the cursor was inside its attributes.`, 6000); }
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
 * The + button on a component: its tag at the cursor (`--tag`), or the docs' usage example at the cursor's
 * line. No form and no review: the change is one tag in the open page, and undo takes it back.
 */
export async function insertComponent(izzy: Izzy, item: Pick<ListItem, 'id' | 'name'>, example: boolean, onError: (e: unknown) => Promise<unknown>, exampleName?: string): Promise<boolean> {
  if (!item?.id) {
    void vscode.window.showErrorMessage('The extension lost track of which component to insert. Pick it from the catalog again.');
    return false;
  }
  const editor = await razorEditor();
  if (!editor) {
    void vscode.window.showInformationMessage(`Open a .razor page and put the cursor where ${item.name} should go.`);
    return false;
  }
  const project = await pickProject({ requireIzzy: true, uri: editor.document.uri });
  if (!project) { return false; }
  return insertComponentAt(izzy, item, editor, project, editor.selection.active, example, onError, exampleName);
}

/** Inserts a component's tag (or example) at `at` in `editor`'s page, moving out of any tag it's inside. */
export async function insertComponentAt(izzy: Izzy, item: Pick<ListItem, 'id' | 'name'>, editor: vscode.TextEditor, project: ProjectInfo,
  at: vscode.Position, example: boolean, onError: (e: unknown) => Promise<unknown>, exampleName?: string): Promise<boolean> {
  const doc = editor.document, version = doc.version;
  let target = at, movedOut: string | undefined;
  if (example) { const l = safeLine(doc, at.line); target = new vscode.Position(l.line, 0); movedOut = l.movedOut; }
  else { ({ pos: target, movedOut } = safePosition(doc, at)); }
  const { file, line, col } = where(project, doc, target);
  let cs: ChangeSet;
  try {
    cs = await izzy.addComponent(item.id, file, line, col, doc.getText(), project.root.fsPath, example, exampleName);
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

/** A component's usage examples, whatever shape describe gives them: a name to pass to --example and a title to show. */
export function exampleList(examples: unknown[] | undefined): { name: string; title: string; detail?: string; picture?: { light: string; dark: string } }[] {
  return (examples ?? []).map((x) => {
    if (typeof x === 'string') { return { name: x, title: x }; }
    const o = (x ?? {}) as Record<string, unknown>;
    const name = String(o.name ?? o.id ?? '');
    const pic = o.picture as { light?: unknown; dark?: unknown } | null | undefined;
    const picture = pic && typeof pic.light === 'string' && typeof pic.dark === 'string' ? { light: pic.light, dark: pic.dark } : undefined;
    return { name, title: String(o.title ?? o.caption ?? name), detail: (o.summary ?? o.description) as string | undefined, picture };
  }).filter((e) => e.name);
}

/** Which example to insert: the only one, or the person's pick. Undefined when cancelled. */
export async function pickExample(name: string, examples: unknown[] | undefined): Promise<string | null | undefined> {
  const list = exampleList(examples);
  if (list.length <= 1) { return list[0]?.name ?? null; } // null: none listed, let izzy use its default
  const pick = await vscode.window.showQuickPick(
    list.map((e, i) => ({ label: e.title, description: i === 0 ? 'Default' : undefined, detail: e.detail, name: e.name })),
    { title: `Insert a ${name} example`, placeHolder: 'The markup goes at the cursor\u2019s line, with any @using lines and @code members it needs' },
  );
  return pick?.name;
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
