// Review and apply. izzy's dry run says what would change; changes to existing files open as diffs with
// Apply and Discard, and on Apply izzy writes exactly what was previewed (--expect), or refuses if a file
// changed since. New files alone, already listed in the form, are written at once. Undo puts it all back.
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
   * izzy writes: runs the preview's command for real with --expect. 'stale' when izzy found the files changed
   * since the preview (exit 6).
   */
  apply: (cs: ChangeSet, overwrite: boolean) => Promise<'written' | 'stale' | 'failed'>;
  /** False: don't offer the build after Apply, because another change follows (an update's renames). */
  build?: boolean;
  /**
   * Written at once, without the diffs or a notification (the Appearance page's Colors tab, where the page shows
   * the change and its own Undo). Undo Last Change still takes it back. Warnings are the caller's to show.
   */
  direct?: boolean;
  /**
   * The page the change was started from decides: it lists the files with Apply and Discard, and each file's diff
   * opens in VS Code's diff editor beside it. No notification; after Apply the page says what changed (with Undo).
   */
  page?: ReviewPage;
}

/** A file in a page's review: made, or changed with its added and removed lines. */
export interface ReviewFile { path: string; kind: 'new' | 'changed' | 'deleted'; added: number; removed: number }

/** What a page shows to review a change, and the diff a click on a file opens. */
export interface PageReview { files: ReviewFile[]; packages: string[]; open: (path: string) => void;
  /** The user-secrets key a secret goes to (Email:Password), when the change sets one. */
  secret?: string;
  /** izzy's warnings, as sentences: the page shows them above the files (no modal first). */
  warnings: string[] }

export interface ReviewPage {
  /** Shows the review; resolves true on Apply, false on Discard. */
  decide: (review: PageReview) => Promise<boolean>;
  /** After Apply: "Changed 3 files", for the page to say with Undo, the files izzy made and the ones it changed. */
  applied?: (what: string, created: string[], changed: string[]) => void;
  /** A file changed after the review, so nothing was written and izzy looks again: the page says so with the new review. */
  stale?: () => void;
}

// The proposed text of a changed file, shown as a diff against the file as it is.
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
  if (!cs.creates.length && !cs.inserts.length && !cs.deletes.length && !cs.packages.length && !cs.secrets) {
    void vscode.window.showInformationMessage(`${opts.label}: nothing to change. The app already has it.`);
    return 'empty';
  }

  // Conflicts: files that exist with other content. Skip them or replace them, the person decides.
  let replace = false;
  if (cs.conflicts.length) {
    const choice = await vscode.window.showWarningMessage(
      cs.conflicts.length === 1 ? `${cs.conflicts[0]} already exists with other content.` : `${cs.conflicts.length} files already exist with other content.`,
      { modal: true, detail: cs.conflicts.join('\n') + '\n\nSkip keeps your files. Replace shows them in the review, and nothing is written until you apply.' },
      'Skip These Files', 'Replace Them',
    );
    if (!choice) { return 'cancelled'; }
    if (choice === 'Replace Them') { cs = await opts.rerunWithOverwrite(); replace = true; }
  }

  // izzy works from the saved files: a changed file with unsaved edits is saved and previewed again.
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
  }

  if (cs.warnings.length && !opts.shown && !opts.direct && !opts.page) {
    const go = await vscode.window.showWarningMessage(
      `Before you review ${opts.label}, read izzy’s notes.`,
      { modal: true, detail: groupWarnings(cs.warnings) },
      'Review Changes',
    );
    if (!go) { return 'cancelled'; }
  }

  return reviewThenIzzyWrites(cs, opts, replace);
}

// ---- The review is the extension's, the write is izzy's ----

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
  const onlyNew = !changed.length && !cs.packages.length && !replace && !!opts.shown && !opts.page;
  if (!onlyNew && !opts.direct) {
    const ok = opts.page ? await askInPage(cs, opts, changed, opts.page) : await askToApply(cs, opts, changed);
    if (!ok) { return 'cancelled'; }
  }
  // What Undo puts back: the changed files, the project files packages go into, and izzy's record of items.
  const snapshot = new Map<string, Uint8Array | undefined>();
  const keep = async (rel: string) => {
    if (snapshot.has(rel)) { return; }
    try { snapshot.set(rel, await vscode.workspace.fs.readFile(vscode.Uri.joinPath(opts.root, rel))); } catch { snapshot.set(rel, undefined); }
  };
  for (const f of changed) { await keep(f); }
  // Deleted files too: Undo writes them back.
  for (const f of cs.deletes) { await keep(f); }
  // And a file izzy writes whole over one that's there (an icon in place of the app's own).
  const over = await writtenOver(cs, opts.root);
  for (const f of over) { if (replace || !cs.conflicts.includes(f)) { await keep(f); } }
  await keep('.izzy/items.json');
  if (cs.packages.length) {
    for (const p of await vscode.workspace.findFiles(new vscode.RelativePattern(opts.root, '*.csproj'))) { await keep(path.relative(opts.root.fsPath, p.fsPath).split(path.sep).join('/')); }
  }
  await vscode.workspace.saveAll(false);
  const folders = await newFolders(opts.root, cs.creates.map((c) => c.path));
  const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Applying ${opts.label}…` },
    () => opts.apply(cs, replace));
  if (result === 'stale' && opts.page?.stale) { opts.page.stale(); return 'stale'; }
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
  const made = cs.creates.filter((c) => !(cs.conflicts.includes(c.path) && !replace));
  const created = made.filter((c) => !over.has(c.path));
  const changedAll = [...changed, ...made.filter((c) => over.has(c.path)).map((c) => c.path)];
  if (!opts.direct && !opts.page) { await openMainFile(created, opts.root); }
  const what = await offerUndo(opts.label, created, opts.root, folders, { before: snapshot, written }, changedAll, opts.direct || !!opts.page, cs.deletes);
  // A page says it itself, with Undo and Build the App beside it.
  if (opts.page) { opts.page.applied?.(what, created.map((c) => c.path), changedAll); return 'applied'; }
  if ((cs.inserts.length || cs.deletes.length || cs.packages.length) && opts.build !== false && !opts.direct) { await afterApply(opts.root); }
  return 'applied';
}

/** The files izzy writes whole that are in the app already: changed files to the person, not new ones. */
async function writtenOver(cs: ChangeSet, root: vscode.Uri): Promise<Set<string>> {
  const there = await Promise.all(cs.creates.map((c) => vscode.workspace.fs.stat(vscode.Uri.joinPath(root, c.path)).then(() => true, () => false)));
  return new Set(cs.creates.filter((_, i) => there[i]).map((c) => c.path));
}

/** The text a changed file will have: its saved text with izzy's inserts. */
async function proposedText(cs: ChangeSet, root: vscode.Uri, file: string): Promise<{ before: string; after: string }> {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, file));
  const before = doc.getText();
  let after = before;
  for (const ins of cs.inserts.filter((x) => x.path === file).sort((a, b) => b.offset - a.offset)) {
    after = after.slice(0, ins.offset) + ins.text + after.slice(ins.offset + ins.length);
  }
  return { before, after };
}

/** Lines added and removed between two texts: the lines of each not matched in the other, as a diff counts them. */
export function lineCounts(before: string, after: string): { added: number; removed: number } {
  const a = before.split(/\r?\n/), b = after.split(/\r?\n/);
  // Common start and end, then the longest common subsequence of the middle (small: a change's region).
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) { s++; }
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) { e++; }
  const x = a.slice(s, a.length - e), y = b.slice(s, b.length - e);
  if (x.length * y.length > 4_000_000) { return { added: y.length, removed: x.length }; }
  let prev = new Array<number>(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    const row = new Array<number>(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) { row[j] = x[i - 1] === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]); }
    prev = row;
  }
  const common = prev[y.length];
  return { added: y.length - common, removed: x.length - common };
}

/**
 * The page decides: it gets the files (new, and changed with their line counts) and the packages, and a file's
 * click opens its diff beside the page. The first changed file's diff opens by itself, the page keeping the focus.
 */
async function askInPage(cs: ChangeSet, opts: ReviewOptions, changed: string[], page: ReviewPage): Promise<boolean> {
  registerProposed();
  const files: ReviewFile[] = [];
  for (const file of changed) {
    const { before, after } = await proposedText(cs, opts.root, file);
    proposed.set(`/${file}`, after);
    files.push({ path: file, kind: 'changed', ...lineCounts(before, after) });
  }
  const over = await writtenOver(cs, opts.root);
  for (const c of cs.creates) {
    if (cs.conflicts.includes(c.path)) { continue; }
    if (over.has(c.path)) {
      let counts = { added: 0, removed: 0 };
      if (c.text !== undefined) {
        counts = lineCounts(Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(opts.root, c.path))).toString('utf8'), c.text);
        proposed.set(`/${c.path}`, c.text);
      }
      files.push({ path: c.path, kind: 'changed', ...counts });
      continue;
    }
    files.push({ path: c.path, kind: 'new', added: c.text !== undefined ? c.text.split(/\r?\n/).length : 0, removed: 0 });
  }
  for (const d of cs.deletes) {
    let lines = 0;
    try { lines = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(opts.root, d))).toString('utf8').split(/\r?\n/).length; } catch { /* gone already */ }
    files.push({ path: d, kind: 'deleted', added: 0, removed: lines });
  }
  const open = (file: string) => {
    const uri = vscode.Uri.joinPath(opts.root, file);
    if (cs.deletes.includes(file)) {
      // Still there until izzy deletes it: the file as it is.
      void vscode.window.showTextDocument(uri, { preview: true, preserveFocus: true, viewColumn: vscode.ViewColumn.Beside });
    } else if (over.has(file) && cs.creates.find((x) => x.path === file)?.text === undefined) {
      // A picture has no diff: the one it replaces.
      void vscode.commands.executeCommand('vscode.open', uri, { preview: true, preserveFocus: true, viewColumn: vscode.ViewColumn.Beside });
    } else if (changed.includes(file) || over.has(file)) {
      void vscode.commands.executeCommand('vscode.diff', uri, vscode.Uri.from({ scheme: PROPOSED, path: `/${file}` }),
        `${path.basename(file)}: proposed change`, { preview: true, preserveFocus: true, viewColumn: vscode.ViewColumn.Beside });
    } else {
      // A new file isn't written yet: its text, read-only.
      const c = cs.creates.find((x) => x.path === file);
      proposed.set(`/new/${file}`, c?.text ?? '');
      void vscode.window.showTextDocument(vscode.Uri.from({ scheme: PROPOSED, path: `/new/${file}` }), { preview: true, preserveFocus: true, viewColumn: vscode.ViewColumn.Beside });
    }
  };
  if (changed.length) { open(changed[0]); }
  try {
    return await page.decide({ files, packages: cs.packages.map((p) => `${p.id} ${p.version ?? ''}`.trim()), open, secret: cs.secrets?.key, warnings: warningLines(cs.warnings) });
  } finally {
    await closeProposed();
  }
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
    cs.deletes.length ? `${cs.deletes.length} deleted ${cs.deletes.length === 1 ? 'file' : 'files'}` : '',
    cs.packages.length ? `${cs.packages.map((p) => p.id).join(', ')} added` : '',
    cs.secrets ? 'the secret to user secrets on this machine' : '',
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
/** What Undo Last Change would take back now ("the color promo"), or undefined. */
export function lastChangeLabel(): string | undefined { return lastChange?.label; }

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
  files?: { before: Map<string, Uint8Array | undefined>; written: Map<string, Uint8Array | undefined> }, changedPaths: string[] = [], quiet = false, deleted: string[] = []) {
  const names = created.map((c) => c.path);
  // The files the change edits, as the review showed them; not the project files kept only for added packages.
  const changedFiles = changedPaths;
  const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
  // "Created Hero.razor." "Changed Reports.razor." "Created 2 files and changed 2."
  const what = deleted.length
    ? `Deleted ${deleted.length === 1 ? path.basename(deleted[0]) : count(deleted.length)}${changedFiles.length && names.length ? ',' : changedFiles.length ? ' and' : ''}${changedFiles.length ? ` changed ${changedFiles.length === 1 ? path.basename(changedFiles[0]) : changedFiles.length}` : ''}${names.length ? ` and created ${names.length}` : ''}`
    : names.length && changedFiles.length
      ? `Created ${count(names.length)} and changed ${changedFiles.length}`
      : names.length ? `Created ${fileList(names)}` : changedFiles.length ? `Changed ${fileList(changedFiles)}` : `Added ${label} to the app`;
  setLastChange({ label, run: (confirm) => undo(label, created, root, folders, files, changedFiles, confirm, deleted) });
  if (quiet) { return what; }
  void vscode.window.showInformationMessage(`${what}.`, 'Undo').then((choice) => { if (choice === 'Undo') { void undoLastChange(false); } });
  return what;
}

/** Takes a change back. False when the person cancelled, so it can still be undone later. */
async function undo(label: string, created: ChangeSet['creates'], root: vscode.Uri, folders: string[],
  files: { before: Map<string, Uint8Array | undefined>; written: Map<string, Uint8Array | undefined> } | undefined, changedFiles: string[],
  confirm: boolean, deleted: string[] = []): Promise<boolean> {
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
      deleted.length ? `brings back ${deleted.length === 1 ? `the deleted ${path.basename(deleted[0])}` : `the ${deleted.length} deleted files`}` : '',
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
      if (bytes) {
        // A deleted file's folder may have gone with it.
        await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, '..'));
        await vscode.workspace.fs.writeFile(uri, bytes);
      } else { await vscode.workspace.fs.delete(uri); }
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

/** After Apply, offer to build and show the result where the person is (Problems panel via $msCompile). */
async function afterApply(root: vscode.Uri) {
  const pref = vscode.workspace.getConfiguration('izzyblazor').get<string>('buildAfterApply', 'ask');
  if (pref === 'never') { return; }
  if (pref === 'ask') {
    const choice = await vscode.window.showInformationMessage('izzy applied the changes. Build the app to check them?', 'Build the App', 'Not Now');
    if (choice !== 'Build the App') { return; }
  }
  await buildApp(root);
}

/** Builds the app as a task (errors in the Problems panel), then says how it went. */
export async function buildApp(root: vscode.Uri) {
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
    ? vscode.window.showInformationMessage('The build succeeded.')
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
