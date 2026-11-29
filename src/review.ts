// Review and apply. The CLI's dry-run changeset becomes one WorkspaceEdit whose entries all need
// confirmation, so VS Code opens its own Refactor Preview: a file list with checkboxes and a diff
// per file. Applying through the editor keeps undo and never touches an unsaved buffer behind
// the person's back.
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ChangeSet } from './cli';
import { changed, status } from './sidebar';

export type ReviewResult = 'applied' | 'cancelled' | 'stale' | 'empty';

export interface ReviewOptions {
  /** Project folder the changeset's paths are relative to. */
  root: vscode.Uri;
  /** "Hero block", "Customers page" — used in labels. */
  label: string;
  /** Re-run the dry run with --overwrite when the person chooses to replace conflicting files. */
  rerunWithOverwrite: () => Promise<ChangeSet>;
  /** A form just showed the files and izzy's notes: don't ask again before new files, or repeat the notes. */
  shown?: boolean;
  /**
   * Contract 2: izzy writes. Runs the preview's command for real with --expect; 'stale' when izzy found the
   * files changed since the preview (exit 6). Without it, the extension writes the files itself.
   */
  applyWithIzzy?: (cs: ChangeSet, overwrite: boolean) => Promise<'written' | 'stale' | 'failed'>;
}

// The proposed text of a changed file, shown as a diff beside the Refactor Preview's list.
const PROPOSED = 'izzy-proposed';
const proposed = new Map<string, string>();
let providerRegistered = false;
function registerProposed() {
  if (providerRegistered) { return; }
  providerRegistered = true;
  vscode.workspace.registerTextDocumentContentProvider(PROPOSED, { provideTextDocumentContent: (uri) => proposed.get(uri.path) ?? '' });
}

/** Close the diffs opened for a review. */
async function closeProposed() {
  const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs)
    .filter((t) => t.input instanceof vscode.TabInputTextDiff && t.input.modified.scheme === PROPOSED);
  if (tabs.length) { await vscode.window.tabGroups.close(tabs, true); }
  proposed.clear();
}

export async function reviewChanges(cs: ChangeSet, opts: ReviewOptions): Promise<ReviewResult> {
  if (!cs.creates.length && !cs.inserts.length && !cs.packages.length) {
    void vscode.window.showInformationMessage(`${opts.label}: nothing to change. The app already has it.`);
    return 'empty';
  }

  // Conflicts: files that exist with other content. Skip them or replace them, the person decides.
  let replace = false;
  if (cs.conflicts.length) {
    const choice = await vscode.window.showWarningMessage(
      cs.conflicts.length === 1 ? `${cs.conflicts[0]} already exists with other content.` : `${cs.conflicts.length} files already exist with other content.`,
      { modal: true, detail: cs.conflicts.join('\n') + '\n\nSkip keeps your files. Replace shows them as changes in the review, so you can still uncheck them.' },
      'Skip These Files', 'Replace Them',
    );
    if (!choice) { return 'cancelled'; }
    if (choice === 'Replace Them') { cs = await opts.rerunWithOverwrite(); replace = true; }
  }

  // Stale check: never apply offsets computed against text that has changed since the dry run.
  for (const file of new Set(cs.inserts.map((i) => i.path))) {
    const uri = vscode.Uri.joinPath(opts.root, file);
    const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    if (open?.isDirty) {
      const choice = await vscode.window.showWarningMessage(
        `${file} has unsaved changes.`,
        { modal: true, detail: 'izzy works from the saved file. Save it, then review again so the changes line up with what you see.' },
        'Save and Review Again',
      );
      if (choice) { await open.save(); }
      return 'stale';
    }
    const expected = cs.inserts.find((i) => i.path === file)?.originalHash;
    const text = open?.getText() ?? Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    if (expected && expected !== '...' && !hashMatches(text, expected)) {
      void vscode.window.showWarningMessage(`${file} changed since izzy looked at it. Review again to regenerate the changes.`);
      return 'stale';
    }
  }

  if (cs.warnings.length && !opts.shown) {
    const go = await vscode.window.showWarningMessage(
      `Before you review ${opts.label}`,
      { modal: true, detail: groupWarnings(cs.warnings) },
      'Review Changes',
    );
    if (!go) { return 'cancelled'; }
  }

  if (opts.applyWithIzzy && cs.hash) { return reviewThenIzzyWrites(cs, opts, replace); }

  // Only new files, already listed in the form: nothing to compare against, so create them now (with Undo).
  // Changes to existing files go through VS Code's Refactor Preview, with the first one open as a diff.
  const onlyNew = !cs.inserts.length && !cs.packages.length && !replace && !!opts.shown;
  const edit = new vscode.WorkspaceEdit();
  const meta = (description: string): vscode.WorkspaceEditEntryMetadata => ({
    needsConfirmation: !onlyNew,
    label: opts.label,
    description,
  });

  for (const c of cs.creates) {
    if (cs.conflicts.includes(c.path) && !replace) { continue; }
    const uri = vscode.Uri.joinPath(opts.root, c.path);
    const contents = c.base64 !== undefined ? Buffer.from(c.base64, 'base64') : Buffer.from(c.text ?? '', 'utf8');
    edit.createFile(uri, { contents, overwrite: replace, ignoreIfExists: !replace }, meta('New file'));
  }

  for (const ins of cs.inserts) {
    const uri = vscode.Uri.joinPath(opts.root, ins.path);
    // Offsets are UTF-16 character positions in the file's text, the same unit TextDocument uses.
    const doc = await vscode.workspace.openTextDocument(uri);
    const range = new vscode.Range(doc.positionAt(ins.offset), doc.positionAt(ins.offset + ins.length));
    edit.replace(uri, range, ins.text, meta(ins.length ? 'Change' : 'Insert'));
  }

  if (cs.inserts.length) { await showFirstChange(cs, opts.root); }
  const folders = onlyNew ? await newFolders(opts.root, cs.creates.map((c) => c.path)) : [];
  let applied: boolean;
  try {
    applied = cs.creates.length || cs.inserts.length ? await vscode.workspace.applyEdit(edit, { isRefactoring: !onlyNew }) : true;
  } finally {
    await closeProposed();
  }
  if (!applied) { return 'cancelled'; }

  const created = cs.creates.filter((c) => !(cs.conflicts.includes(c.path) && !replace));
  await openMainFile(created, opts.root);
  if (onlyNew) { void offerUndo(opts.label, created, opts.root, folders); }

  // TODO(cli): the extension applied the edits itself, so .izzy/items.json isn't updated and the
  // item's packages aren't added (Gaps: "No way to record an item the extension applied itself").
  // Until izzy has a record command, add packages with dotnet and leave items.json to that command.
  if (cs.packages.length) { await addPackages(opts.root, cs.packages); }

  // A build can only fail where existing files changed or packages came in; new files alone don't need one.
  if (cs.inserts.length || cs.packages.length) { await afterApply(opts.root); }
  return 'applied';
}

// ---- Contract 2: the review is the extension's, the write is izzy's ----

let decide: ((apply: boolean) => void) | undefined;
/** The Apply and Discard buttons on a proposed change's diff. */
export function registerReviewCommands(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('izzy.review.apply', () => decide?.(true)),
    vscode.commands.registerCommand('izzy.review.discard', () => decide?.(false)),
    vscode.commands.registerCommand('izzy.undoLastChange', () => undoLastChange()),
  );
}

/**
 * Changes to existing files open as diffs, with Apply and Discard on them and in a notification. All or nothing:
 * izzy writes the whole changeset or none of it, so there are no per-file checkboxes. New files alone, already
 * listed in the form, are written at once with Undo.
 */
async function reviewThenIzzyWrites(cs: ChangeSet, opts: ReviewOptions, replace: boolean): Promise<ReviewResult> {
  const changed = [...new Set(cs.inserts.map((i) => i.path))];
  const onlyNew = !changed.length && !cs.packages.length && !replace && !!opts.shown;
  if (!onlyNew) {
    const ok = await askToApply(cs, opts, changed);
    if (!ok) { return 'cancelled'; }
  }
  // What Undo puts back: the changed files, the project files packages go into, and izzy's record of items.
  const snapshot = new Map<string, Uint8Array | undefined>();
  const keep = async (rel: string) => {
    if (snapshot.has(rel)) { return; }
    try { snapshot.set(rel, await vscode.workspace.fs.readFile(vscode.Uri.joinPath(opts.root, rel))); } catch { snapshot.set(rel, undefined); }
  };
  for (const f of changed) { await keep(f); }
  await keep('.izzy/items.json');
  if (cs.packages.length) {
    for (const p of await vscode.workspace.findFiles(new vscode.RelativePattern(opts.root, '*.csproj'))) { await keep(path.relative(opts.root.fsPath, p.fsPath).split(path.sep).join('/')); }
  }
  await vscode.workspace.saveAll(false);
  const folders = await newFolders(opts.root, cs.creates.map((c) => c.path));
  const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Applying ${opts.label}…` },
    () => opts.applyWithIzzy!(cs, replace));
  if (result === 'stale') {
    void vscode.window.showInformationMessage(`Since the preview, a file was edited that ${opts.label} also changes, so nothing was written. Here are the changes again.`);
    return 'stale';
  }
  if (result === 'failed') { return 'cancelled'; }
  // What izzy wrote, so Undo can tell which files were edited after.
  const written = new Map<string, Uint8Array | undefined>();
  for (const rel of snapshot.keys()) {
    try { written.set(rel, await vscode.workspace.fs.readFile(vscode.Uri.joinPath(opts.root, rel))); } catch { written.set(rel, undefined); }
  }
  const created = cs.creates.filter((c) => !(cs.conflicts.includes(c.path) && !replace));
  await openMainFile(created, opts.root);
  void offerUndo(opts.label, created, opts.root, folders, { before: snapshot, written });
  if (cs.inserts.length || cs.packages.length) { await afterApply(opts.root); }
  return 'applied';
}

async function askToApply(cs: ChangeSet, opts: ReviewOptions, changed: string[]): Promise<boolean> {
  registerProposed();
  // Every changed file as a diff (a few at most), the first one in front.
  for (const [i, file] of changed.slice(0, 6).entries()) {
    const uri = vscode.Uri.joinPath(opts.root, file);
    const doc = await vscode.workspace.openTextDocument(uri);
    let text = doc.getText();
    for (const ins of cs.inserts.filter((x) => x.path === file).sort((a, b) => b.offset - a.offset)) {
      text = text.slice(0, ins.offset) + ins.text + text.slice(ins.offset + ins.length);
    }
    const key = `/${file}`;
    proposed.set(key, text);
    await vscode.commands.executeCommand('vscode.diff', uri, vscode.Uri.from({ scheme: PROPOSED, path: key }),
      `${path.basename(file)}: proposed change`, { preview: false, preserveFocus: i > 0 });
  }
  const parts = [
    cs.creates.length ? `${cs.creates.length} new ${cs.creates.length === 1 ? 'file' : 'files'}` : '',
    changed.length ? `${changed.length} changed ${changed.length === 1 ? 'file' : 'files'}` : '',
    cs.packages.length ? `${cs.packages.map((p) => p.id).join(', ')} added` : '',
  ].filter(Boolean);
  await vscode.commands.executeCommand('setContext', 'izzy.reviewing', true);
  const answer = new Promise<boolean>((resolve) => { decide = resolve; });
  void vscode.window.showInformationMessage(`${opts.label}: ${parts.join(', ')}. Apply?`, 'Apply', 'Discard').then((c) => decide?.(c === 'Apply'));
  // Closing every diff without choosing counts as Discard.
  const sub = vscode.window.tabGroups.onDidChangeTabs(() => {
    const open = vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => t.input instanceof vscode.TabInputTextDiff && t.input.modified.scheme === PROPOSED);
    if (changed.length && !open) { decide?.(false); }
  });
  try {
    return await answer;
  } finally {
    decide = undefined;
    sub.dispose();
    await vscode.commands.executeCommand('setContext', 'izzy.reviewing', false);
    await closeProposed();
  }
}

/** The first changed file as a diff (saved text against the proposed one), so the editor shows the change. */
async function showFirstChange(cs: ChangeSet, root: vscode.Uri) {
  registerProposed();
  const file = cs.inserts[0].path;
  const uri = vscode.Uri.joinPath(root, file);
  const doc = await vscode.workspace.openTextDocument(uri);
  let text = doc.getText();
  for (const ins of cs.inserts.filter((i) => i.path === file).sort((a, b) => b.offset - a.offset)) {
    text = text.slice(0, ins.offset) + ins.text + text.slice(ins.offset + ins.length);
  }
  const key = `/${file}`;
  proposed.set(key, text);
  const right = vscode.Uri.from({ scheme: PROPOSED, path: key });
  const more = new Set(cs.inserts.map((i) => i.path)).size - 1;
  await vscode.commands.executeCommand('vscode.diff', uri, right,
    `${path.basename(file)}: proposed change${more > 0 ? ` (1 of ${more + 1} files)` : ''}`, { preview: true, preserveFocus: true });
}

/** Opens what was made: its page or component (a .razor file) first. */
async function openMainFile(created: ChangeSet['creates'], root: vscode.Uri) {
  if (!created.length) { return; }
  const main = created.find((c) => c.path.endsWith('.razor') && !/\/_|App\.razor$/.test(c.path)) ?? created[0];
  if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|zip|dll)$/i.test(main.path)) { return; }
  try { await vscode.window.showTextDocument(vscode.Uri.joinPath(root, main.path), { preview: false }); } catch { /* not a text file */ }
}

/** The folders that writing these files (relative to root) would make, deepest first. */
async function newFolders(root: vscode.Uri, files: string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const f of files) {
    for (let dir = path.posix.dirname(f); dir && dir !== '.' && !out.has(dir); dir = path.posix.dirname(dir)) {
      const exists = await vscode.workspace.fs.stat(vscode.Uri.joinPath(root, dir)).then(() => true, () => false);
      if (exists) { break; }
      out.add(dir);
    }
  }
  return [...out].sort((a, b) => b.split('/').length - a.split('/').length);
}

/** A file's text as the person sees it: the open editor's, saved or not, else the disk's. */
async function currentBytes(uri: vscode.Uri): Promise<Uint8Array | undefined> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open?.isDirty) { return Buffer.from(open.getText(), 'utf8'); }
  try { return await vscode.workspace.fs.readFile(uri); } catch { return undefined; }
}

function same(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  return a === undefined || b === undefined ? a === b : Buffer.from(a).equals(Buffer.from(b));
}

/** "SuperPage.razor"; "Hero.razor and 2 more files". */
function fileList(paths: string[]): string {
  return paths.length === 1 ? path.basename(paths[0]) : `${path.basename(paths[0])} and ${paths.length - 1} more ${paths.length === 2 ? 'file' : 'files'}`;
}

/**
 * The last change made through the extension, which Undo Last Change takes back. It stays until it's undone or
 * another change replaces it, so dismissing the notification doesn't lose it.
 */
let lastChange: { label: string; run: (confirm: boolean) => Promise<boolean> } | undefined;
let undoing = false;

function setLastChange(change: typeof lastChange) {
  lastChange = change;
  status.undo = change?.label;
  void vscode.commands.executeCommand('setContext', 'izzy.canUndo', !!change);
  changed();
}

/**
 * Undo Last Change, from the Command Palette and the Project view, asks first: it may be long after the change.
 * The notification's Undo, clicked right after it, doesn't (`confirm` false).
 */
export async function undoLastChange(confirm = true) {
  if (undoing) { return; }
  const change = lastChange;
  if (!change) { void vscode.window.showInformationMessage('There’s no change to undo.'); return; }
  undoing = true;
  try {
    const done = await change.run(confirm);
    if (done && lastChange === change) { setLastChange(undefined); }
  } finally {
    undoing = false;
  }
}

/**
 * "Created SuperPage.razor." with Undo, which removes the new files that are still as they were made, puts back
 * the changed files, and removes the folders the change made once they're empty. A file edited after the change
 * is kept unless the person says to put it back anyway.
 */
async function offerUndo(label: string, created: ChangeSet['creates'], root: vscode.Uri, folders: string[] = [],
  files?: { before: Map<string, Uint8Array | undefined>; written: Map<string, Uint8Array | undefined> }) {
  const names = created.map((c) => c.path);
  const changedFiles = [...(files?.before.keys() ?? [])].filter((k) => k !== '.izzy/items.json' && !k.endsWith('.csproj'));
  const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
  // "Created Hero.razor." "Changed Reports.razor." "Created 2 files and changed 2."
  const what = names.length && changedFiles.length
    ? `Created ${count(names.length)} and changed ${changedFiles.length}`
    : names.length ? `Created ${fileList(names)}` : `Changed ${fileList(changedFiles)}`;
  setLastChange({ label, run: (confirm) => undo(label, created, root, folders, files, changedFiles, confirm) });
  const choice = await vscode.window.showInformationMessage(`${what}.`, 'Undo');
  if (choice === 'Undo') { await undoLastChange(false); }
}

/** Takes a change back. False when the person cancelled, so it can still be undone later. */
async function undo(label: string, created: ChangeSet['creates'], root: vscode.Uri, folders: string[],
  files: { before: Map<string, Uint8Array | undefined>; written: Map<string, Uint8Array | undefined> } | undefined, changedFiles: string[],
  confirm: boolean): Promise<boolean> {
  // Changed files edited since: Undo would lose those edits, so ask.
  const edited: string[] = [];
  for (const rel of files?.before.keys() ?? []) {
    if (!same(await currentBytes(vscode.Uri.joinPath(root, rel)), files!.written.get(rel))) { edited.push(rel); }
  }
  let restoreEdited = false;
  if (edited.length) {
    const shown = edited.filter((e) => changedFiles.includes(e));
    const one = edited.length === 1;
    const pick = await vscode.window.showWarningMessage(
      `${shown.length ? fileList(shown) : fileList(edited)} ${one ? 'was' : 'were'} edited after the change.`,
      { modal: true, detail: `Undo can put ${one ? 'it' : 'them'} back as before the change, which loses those edits, or keep ${one ? 'it' : 'them'} as ${one ? 'it is' : 'they are'} and undo the rest.` },
      'Keep My Edits', 'Put Back Anyway');
    if (!pick) { return false; }
    restoreEdited = pick === 'Put Back Anyway';
  } else if (confirm) {
    // Say exactly what it does: "Deletes the 4 files it made and puts back Program.cs and MainLayout.razor as they were."
    const made: string[] = [];
    for (const c of created) { if (await vscode.workspace.fs.stat(vscode.Uri.joinPath(root, c.path)).then(() => true, () => false)) { made.push(c.path); } }
    const names = (list: string[]) => list.length <= 3
      ? list.map((p) => path.basename(p)).join(list.length === 2 ? ' and ' : ', ').replace(/, ([^,]*)$/, ' and $1')
      : `${list.length} files`;
    const parts = [
      made.length ? `deletes ${made.length === 1 ? `${path.basename(made[0])}, which it made` : `the ${made.length} files it made`}` : '',
      changedFiles.length ? `puts back ${names(changedFiles)} as ${changedFiles.length === 1 ? 'it was' : 'they were'}` : '',
    ].filter(Boolean);
    const detail = parts.length ? `${parts.join(' and ').replace(/^./, (c) => c.toUpperCase())}.` : undefined;
    const go = await vscode.window.showWarningMessage(`Undo ${label}?`, { modal: true, detail }, 'Undo');
    if (go !== 'Undo') { return false; }
  }

  // Put back what was there before: changed files, the project files and izzy's record of items.
  const kept: string[] = [];
  for (const [rel, bytes] of files?.before ?? []) {
    if (edited.includes(rel) && !restoreEdited) { continue; }
    const uri = vscode.Uri.joinPath(root, rel);
    try {
      if (bytes) { await vscode.workspace.fs.writeFile(uri, bytes); } else { await vscode.workspace.fs.delete(uri); }
      // An open editor with unsaved edits doesn't reload from disk: revert it to what was just put back.
      const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
      if (open?.isDirty) {
        await vscode.window.showTextDocument(open, { preview: false });
        await vscode.commands.executeCommand('workbench.action.files.revert');
      }
    } catch { /* leave it */ }
  }
  for (const c of created) {
    const uri = vscode.Uri.joinPath(root, c.path);
    const original = c.base64 !== undefined ? Buffer.from(c.base64, 'base64') : Buffer.from(c.text ?? '', 'utf8');
    const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    let now: Buffer;
    try { now = open ? Buffer.from(open.getText(), 'utf8') : Buffer.from(await vscode.workspace.fs.readFile(uri)); } catch { continue; }
    if ((open?.isDirty) || !now.equals(original)) { kept.push(c.path); continue; }
    const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs)
      .filter((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === uri.toString());
    if (tabs.length) { await vscode.window.tabGroups.close(tabs, true); }
    try { await vscode.workspace.fs.delete(uri, { useTrash: true }); } catch { kept.push(c.path); }
  }
  // The folders the change made, if nothing else is in them now.
  for (const dir of folders) {
    const uri = vscode.Uri.joinPath(root, dir);
    try { if (!(await vscode.workspace.fs.readDirectory(uri)).length) { await vscode.workspace.fs.delete(uri); } } catch { /* gone or not empty */ }
  }
  const yours = restoreEdited ? [] : edited.filter((e) => changedFiles.includes(e));
  void vscode.window.showInformationMessage([
    `Undid ${label}`,
    kept.length ? `, except ${kept.length === 1 ? kept[0] : `${kept.length} new files`}, edited after the change` : '',
    yours.length ? `${kept.length ? ', and' : ','} keeping your edits to ${fileList(yours)}` : '',
    '.',
  ].join(''));
  return true;
}

/** Assumed algorithm: SHA-256 of the UTF-8 text, hex. TODO(cli): document originalHash's algorithm. */
function hashMatches(text: string, expected: string): boolean {
  const hex = createHash('sha256').update(text, 'utf8').digest('hex');
  return hex.toLowerCase() === expected.toLowerCase() || Buffer.from(hex, 'hex').toString('base64') === expected;
}

async function addPackages(root: vscode.Uri, packages: ChangeSet['packages']) {
  // One task per package keeps the output readable.
  for (const p of packages) {
    const task = new vscode.Task(
      { type: 'shell', izzy: 'package' },
      vscode.TaskScope.Workspace,
      `Add ${p.id} ${p.version}`,
      'IzzyBlazor',
      new vscode.ShellExecution('dotnet', ['add', 'package', p.id, '--version', p.version], { cwd: root.fsPath }),
    );
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Silent };
    await runTask(task);
  }
}

/** After Apply, offer to build and show the result where the person is (Problems panel via $msCompile). */
async function afterApply(root: vscode.Uri) {
  const pref = vscode.workspace.getConfiguration('izzyblazor').get<string>('buildAfterApply', 'ask');
  if (pref === 'never') { return; }
  if (pref === 'ask') {
    const choice = await vscode.window.showInformationMessage('Changes applied. Build the app to check them?', 'Build', 'Not Now');
    if (choice !== 'Build') { return; }
  }
  await vscode.workspace.saveAll(false);
  const task = new vscode.Task(
    { type: 'shell', izzy: 'build' },
    vscode.TaskScope.Workspace,
    'Build',
    'IzzyBlazor',
    new vscode.ShellExecution('dotnet', ['build'], { cwd: root.fsPath }),
    '$msCompile',
  );
  const code = await runTask(task);
  void (code === 0
    ? vscode.window.showInformationMessage('Build succeeded.')
    : vscode.window.showErrorMessage('The build failed. The Problems panel lists what to fix.', 'Open Problems').then((c) => c && vscode.commands.executeCommand('workbench.actions.view.problems')));
}

function runTask(task: vscode.Task): Promise<number | undefined> {
  return new Promise(async (resolve) => {
    const execution = await vscode.tasks.executeTask(task);
    const sub = vscode.tasks.onDidEndTaskProcess((e) => {
      if (e.execution === execution) { sub.dispose(); resolve(e.exitCode); }
    });
  });
}

export function projectRoot(csproj: vscode.Uri): vscode.Uri {
  return vscode.Uri.file(path.dirname(csproj.fsPath));
}

/**
 * izzy's warnings as a short list: ones that share a reason ("Note.Contact: a related Contact (related records
 * are a Pro option): left out.") become one line naming them all.
 */
export function groupWarnings(warnings: string[]): string {
  return warningLines(warnings).map((l) => `\u2022 ${l}`).join('\n');
}

/**
 * The same, as sentences: "Left out: Contact, Deal, AssignedTo and CreatedBy (related records are a Pro
 * option)." Warnings that don't follow izzy's "X: why: left out." pattern stay as they are.
 */
export function warningLines(warnings: string[]): string[] {
  const groups = new Map<string, string[]>();
  const lines: string[] = [];
  for (const w of warnings) {
    const m = /^([\w.]+): (.*?)(?: \(([^)]+)\))?:\s*(left out|skipped|not generated)\.?$/i.exec(w.trim());
    if (!m) { lines.push(w.trim()); continue; }
    // The reason in parentheses, else the description itself ("worked out from other properties, not stored").
    const key = `${m[4].toLowerCase()}|${m[3] ?? m[2]}`;
    if (!groups.has(key)) { groups.set(key, []); lines.push(`\u0000${key}`); }
    groups.get(key)!.push(m[1].split('.').pop()!);
  }
  const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  return lines.map((l) => {
    if (!l.startsWith('\u0000')) { return l; }
    const key = l.slice(1), [outcome, reason] = key.split('|'), names = groups.get(key)!;
    const what = outcome.charAt(0).toUpperCase() + outcome.slice(1);
    return `${what}: ${and(names)}${reason ? ` (${reason})` : ''}.`;
  });
}
