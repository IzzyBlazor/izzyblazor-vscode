// What the tests share: the app copy, scripted answers to messages, a record of what was shown, izzy's calls,
// and putting the app back as it started.
import type { ThemeEditor } from '../../theme';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Izzy } from '../../cli';
import type { Preview } from '../../preview';
import type { PagesProvider } from '../../pagesView';
import { testHooks } from '../../testHooks';

export const APP = process.env.IZZY_TEST_APP!;
const PRISTINE = process.env.IZZY_TEST_PRISTINE!;
export const CSPROJ = path.join(APP, 'SuperCRM.csproj');

export const file = (rel: string) => path.join(APP, ...rel.split('/'));
export const read = (rel: string) => (fs.existsSync(file(rel)) ? fs.readFileSync(file(rel), 'utf8') : undefined);
export const original = (rel: string) => fs.readFileSync(path.join(PRISTINE, ...rel.split('/')), 'utf8');

// ---- Messages

export interface Shown {
  kind: 'info' | 'warning' | 'error' | 'quickPick' | 'input';
  message: string;
  buttons: string[];
  detail?: string;
  modal?: boolean;
}
/** Every message, picker and input box shown since the test began. */
export const shown: Shown[] = [];

/** How a message is answered: a button's title, undefined to dismiss it, or a promise of either. */
type Answer = string | undefined | ((s: Shown) => string | undefined | Promise<string | undefined>);
let rules: [RegExp, Answer][] = [];

/**
 * Answers messages by their text: the first rule whose pattern matches the message wins. A message no rule
 * matches is dismissed (a modal one is cancelled).
 */
export function answer(...r: [RegExp, Answer][]) { rules = r; }

function reply(s: Shown): Promise<string | undefined> {
  shown.push(s);
  const rule = rules.find(([re]) => re.test(s.message));
  const a = rule?.[1];
  return Promise.resolve(typeof a === 'function' ? a(s) : a);
}

/** The extension's vscode.window is the one these files get, so replacing its functions answers its messages. */
export function hookMessages() {
  const w = vscode.window as unknown as Record<string, unknown>;
  for (const [name, kind] of [['showInformationMessage', 'info'], ['showWarningMessage', 'warning'], ['showErrorMessage', 'error']] as const) {
    const hook = (message: string, ...rest: unknown[]) => {
      const first = rest[0];
      const options = first && typeof first === 'object' && !('title' in first) ? (rest.shift() as vscode.MessageOptions) : undefined;
      const title = (i: unknown) => (typeof i === 'string' ? i : (i as vscode.MessageItem).title);
      return reply({ kind, message, buttons: rest.map(title), detail: options?.detail, modal: options?.modal })
        .then((a) => (a === undefined ? undefined : rest.find((i) => title(i) === a)));
    };
    w[name] = hook;
    assert.strictEqual(w[name], hook, `vscode.window.${name} can't be replaced, so the tests can't answer messages.`);
  }
  // A Quick Pick's items are its buttons (separators as "# label"): an answer picks the item with that label.
  w.showQuickPick = async (items: unknown, options?: vscode.QuickPickOptions) => {
    const list = (await items) as (string | vscode.QuickPickItem)[];
    const label = (i: string | vscode.QuickPickItem) => (typeof i === 'string' ? i : i.kind === vscode.QuickPickItemKind.Separator ? `# ${i.label}` : i.label);
    const a = await reply({ kind: 'quickPick', message: options?.title ?? options?.placeHolder ?? '', buttons: list.map(label) });
    return a === undefined ? undefined : list.find((i) => label(i) === a);
  };
  w.showInputBox = async (options?: vscode.InputBoxOptions) => { await reply({ kind: 'input', message: options?.title ?? options?.prompt ?? '', buttons: [] }); return undefined; };
}

/** Waits until a message matching the pattern has been shown, and returns it. */
export async function shownMessage(re: RegExp, ms = 60_000): Promise<Shown> {
  const end = Date.now() + ms;
  for (;;) {
    const s = shown.find((x) => re.test(x.message));
    if (s) { return s; }
    if (Date.now() > end) { assert.fail(`No message like ${re} was shown. Shown:\n${shownText()}`); }
    await new Promise((r) => setTimeout(r, 100));
  }
}

export const shownText = () => shown.map((s) => `  [${s.kind}] ${s.message}${s.buttons.length ? ` (${s.buttons.join(' | ')})` : ''}`).join('\n') || '  (nothing)';

// ---- The extension and izzy

type Api = { izzy: Izzy; appProvider: vscode.TreeDataProvider<unknown>; preview: Preview; pages: PagesProvider; theme: ThemeEditor; audit: vscode.TreeDataProvider<unknown> };
let api: Api | undefined;
/** izzy's arguments for every run since the test began. */
export const izzyRuns: string[][] = [];

export async function extension(): Promise<Api> {
  if (api) { return api; }
  const ext = vscode.extensions.getExtension<Api>('izzyblazor.izzyblazor');
  assert.ok(ext, 'The extension isn’t loaded.');
  api = await ext.activate();
  assert.ok(api?.izzy, 'The extension didn’t hand the tests its izzy (IZZY_TEST unset?).');
  const izzy = api.izzy;
  const run = izzy.run.bind(izzy);
  izzy.run = (args, opts) => { izzyRuns.push(args); return run(args, opts); };
  const capture = izzy.capture.bind(izzy);
  izzy.capture = (args, opts) => { izzyRuns.push(args); return capture(args, opts); };
  hookMessages();
  return api;
}

// ---- Putting the app back

const SKIP = /^(bin|obj)$/i;

function walk(dir: string, rel = ''): { files: string[]; dirs: string[] } {
  const out = { files: [] as string[], dirs: [] as string[] };
  if (!fs.existsSync(dir)) { return out; }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.test(e.name)) { continue; }
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { out.dirs.push(r); const sub = walk(path.join(dir, e.name), r); out.files.push(...sub.files); out.dirs.push(...sub.dirs); } else { out.files.push(r); }
  }
  return out;
}

/** What differs from the app as it started: files added, changed or removed, and folders added. */
export function differences(): string[] {
  const now = walk(APP), was = walk(PRISTINE);
  const wasFiles = new Set(was.files), wasDirs = new Set(was.dirs);
  const out: string[] = [];
  // SQLite's own side files come and go with its connections (a check that opened the database): not the app's.
  const sqlite = (f: string) => /\.db-(shm|wal|journal)$/.test(f);
  for (const f of now.files) {
    if (sqlite(f)) { continue; }
    if (!wasFiles.has(f)) { out.push(`added ${f}`); } else if (!fs.readFileSync(path.join(APP, f)).equals(fs.readFileSync(path.join(PRISTINE, f)))) { out.push(`changed ${f}`); }
  }
  for (const f of was.files) { if (!sqlite(f) && !fs.existsSync(path.join(APP, f))) { out.push(`removed ${f}`); } }
  for (const d of now.dirs) { if (!wasDirs.has(d)) { out.push(`added folder ${d}`); } }
  return out.sort();
}

/** Puts the app back as it started, closes every editor and clears the answers, hooks and records. */
export async function reset() {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  const now = walk(APP);
  for (const f of now.files) {
    const p = path.join(PRISTINE, f);
    if (!fs.existsSync(p)) { fs.rmSync(path.join(APP, f), { force: true, recursive: true, maxRetries: 10, retryDelay: 200 }); }
  }
  for (const d of now.dirs.sort((a, b) => b.length - a.length)) { if (!fs.existsSync(path.join(PRISTINE, d))) { fs.rmSync(path.join(APP, d), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } }
  for (const f of walk(PRISTINE).files) {
    const from = path.join(PRISTINE, f), to = path.join(APP, f);
    if (!fs.existsSync(to) || !fs.readFileSync(to).equals(fs.readFileSync(from))) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }
  }
  shown.length = 0;
  izzyRuns.length = 0;
  rules = [];
  testHooks.form = undefined;
}

/** The labels of the open diff tabs that show a proposed change. */
export function proposedTabs(): vscode.Tab[] {
  return vscode.window.tabGroups.all.flatMap((g) => g.tabs)
    .filter((t) => t.input instanceof vscode.TabInputTextDiff && t.input.modified.scheme === 'izzy-proposed');
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
