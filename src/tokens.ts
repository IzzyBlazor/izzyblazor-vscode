// Help with the library's CSS variables in .css (also .scss, .less) and .razor files, from `izzy describe tokens
// --json` (hand-off item 10): completion for `--ib-*`, a hover with the description and light and dark values (a
// swatch for colors), and a warning on a name the library doesn't have (with a fix to a close one) or an internal one.
// Names the app sets itself (`--ib-color-promo: …`, as `izzy add token` writes) are the app's own, not mistakes;
// renamed and removed names are `izzy check`'s (check.ts), so they get no second warning here.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { F, has } from './capabilities';
import type { Izzy } from './cli';
import { pickProject, ProjectInfo } from './project';
import {
  internalMessage, nearest, otherMarkdown, SetIn, Token, tokenMarkdown, TokenList, TokenRename, typedPrefix,
  unknownMessage, variableUses,
} from './tokenText';

const FILES = '**/*.{css,scss,less,razor}';
const SELECTOR: vscode.DocumentSelector = [{ scheme: 'file', pattern: FILES }];
const EXCLUDE = '**/{bin,obj,node_modules,.git}/**';
const NAME = /--ib-[\w-]*\w/;

interface Loaded {
  list: TokenList;
  byName: Map<string, Token>;
  renamed: Map<string, TokenRename>;
  publicNames: string[];
}
/** Where a name is set in one file: name → 1-based line. */
type Declared = Map<string, number>;

const isRazor = (doc: { uri: vscode.Uri }) => doc.uri.fsPath.toLowerCase().endsWith('.razor');
const inLib = (fsPath: string) => /[\\/]wwwroot[\\/]lib[\\/]/i.test(fsPath);

export class TokenHelp implements vscode.Disposable, vscode.CompletionItemProvider, vscode.HoverProvider, vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('izzy-tokens');
  private readonly disposables: vscode.Disposable[] = [];
  /** The list per app folder and library version. */
  private lists = new Map<string, Promise<Loaded | undefined>>();
  /** Per app folder: the names each of its files sets. */
  private declared = new Map<string, Promise<Map<string, Declared>>>();
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly izzy: Izzy) {
    const watcher = vscode.workspace.createFileSystemWatcher(FILES);
    this.disposables.push(this.diagnostics, watcher,
      vscode.languages.registerCompletionItemProvider(SELECTOR, this, '-'),
      vscode.languages.registerHoverProvider(SELECTOR, this),
      vscode.languages.registerCodeActionsProvider(SELECTOR, this, { providedCodeActionKinds: TokenHelp.kinds }),
      vscode.workspace.onDidOpenTextDocument((d) => this.later(d, 0)),
      vscode.workspace.onDidChangeTextDocument((e) => { if (e.contentChanges.length) { this.later(e.document, 300); } }),
      vscode.workspace.onDidCloseTextDocument((d) => { this.diagnostics.delete(d.uri); }),
      vscode.workspace.onDidSaveTextDocument((d) => void this.fileChanged(d.uri)),
      watcher.onDidCreate((u) => void this.fileChanged(u)),
      watcher.onDidChange((u) => void this.fileChanged(u)),
      watcher.onDidDelete((u) => void this.fileChanged(u, true)),
    );
    this.lintOpen();
  }

  dispose() { this.disposables.forEach((d) => d.dispose()); this.timers.forEach((t) => clearTimeout(t)); }

  /** izzy or the app's library changed: read the list again and look at the open files again. */
  refresh() {
    this.lists.clear();
    this.lintOpen();
  }

  /** The library's color names for an app (`primary` for `--ib-color-primary`), which the app's own can't take. */
  async libraryColors(project: ProjectInfo): Promise<Set<string>> {
    const ctx = await this.context(project.csproj);
    return new Set((ctx?.loaded.list.tokens ?? []).filter((t) => t.name.startsWith('--ib-color-')).map((t) => t.name.slice('--ib-color-'.length)));
  }

  /** The library's colors by CSS variable → group (describe tokens), for the Accent and Color lists' groups. */
  async colorGroups(project: ProjectInfo): Promise<Map<string, string>> {
    return new Map((await this.libraryTokens(project)).filter((t) => t.type === 'color' && t.group).map((t) => [t.name, t.group!]));
  }

  /** The library's CSS variables for an app (describe tokens), or none outside an IzzyBlazor app. */
  async libraryTokens(project: ProjectInfo): Promise<Token[]> {
    const ctx = await this.context(project.csproj);
    return ctx?.loaded.list.tokens ?? [];
  }

  private lintOpen() { for (const d of vscode.workspace.textDocuments) { this.later(d, 0); } }

  private later(doc: vscode.TextDocument, ms: number) {
    if (doc.uri.scheme !== 'file' || !/\.(css|scss|less|razor)$/i.test(doc.uri.fsPath)) { return; }
    const key = doc.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(key, setTimeout(() => { this.timers.delete(key); void this.lint(doc); }, ms));
  }

  // ---- The list and the app's own names

  /** The app a file is in, and the library's list for it. Undefined outside an IzzyBlazor app, or without the list. */
  private async context(uri: vscode.Uri): Promise<{ project: ProjectInfo; loaded: Loaded } | undefined> {
    if (!has(F.tokens) || inLib(uri.fsPath)) { return undefined; }
    const project = await pickProject({ requireIzzy: true, uri, quiet: true });
    if (!project || !(uri.fsPath.toLowerCase() + path.sep).startsWith(project.root.fsPath.toLowerCase() + path.sep)) { return undefined; }
    const key = `${project.root.fsPath}|${project.izzyVersion ?? ''}`;
    let p = this.lists.get(key);
    if (!p) { p = this.load(project); this.lists.set(key, p); }
    const loaded = await p;
    return loaded && { project, loaded };
  }

  private async load(project: ProjectInfo): Promise<Loaded | undefined> {
    try {
      const list = await this.izzy.json<TokenList>(['describe', 'tokens', '--project', project.csproj.fsPath], { cwd: project.root.fsPath, quiet: true });
      const tokens = list.tokens ?? [];
      return {
        list,
        byName: new Map(tokens.map((t) => [t.name, t])),
        renamed: new Map((list.renamed ?? []).filter((r) => r.of === 'variable').map((r) => [r.name, r])),
        publicNames: tokens.filter((t) => t.public).map((t) => t.name),
      };
    } catch (e) {
      this.izzy.log.warn(`izzy describe tokens: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  }

  /** The names each of the app's files sets, read once and kept up to date as files change. */
  private declaredIn(project: ProjectInfo): Promise<Map<string, Declared>> {
    const root = project.root.fsPath;
    let p = this.declared.get(root);
    if (!p) {
      p = (async () => {
        const files = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, FILES), EXCLUDE, 5000);
        const out = new Map<string, Declared>();
        for (const uri of files) {
          if (inLib(uri.fsPath)) { continue; }
          const names = await readDeclared(uri);
          if (names.size) { out.set(uri.toString(), names); }
        }
        return out;
      })();
      this.declared.set(root, p);
    }
    return p;
  }

  private async fileChanged(uri: vscode.Uri, deleted = false) {
    if (!/\.(css|scss|less|razor)$/i.test(uri.fsPath) || inLib(uri.fsPath)) { return; }
    for (const [root, p] of this.declared) {
      if (!(uri.fsPath.toLowerCase() + path.sep).startsWith(root.toLowerCase() + path.sep)) { continue; }
      const map = await p;
      const names = deleted ? new Map<string, number>() : await readDeclared(uri);
      if (names.size) { map.set(uri.toString(), names); } else { map.delete(uri.toString()); }
    }
    // A name set in one file is the app's own in the others too.
    if (this.declared.size) { this.lintOpen(); }
  }

  /** Where the app sets each name: its files as last saved, with the open file as it is now. */
  private async setIn(project: ProjectInfo, doc?: vscode.TextDocument): Promise<Map<string, SetIn[]>> {
    const files = new Map(await this.declaredIn(project));
    if (doc) { files.set(doc.uri.toString(), declaredInText(doc.getText(), isRazor(doc))); }
    const out = new Map<string, SetIn[]>();
    for (const [key, names] of files) {
      const uri = vscode.Uri.parse(key);
      const rel = path.relative(project.root.fsPath, uri.fsPath).split(path.sep).join('/');
      for (const [name, line] of names) {
        const link = uri.with({ fragment: `L${line}` }).toString();
        out.set(name, [...(out.get(name) ?? []), { label: `${rel}:${line}`, link }]);
      }
    }
    return out;
  }

  // ---- Warnings

  private async lint(doc: vscode.TextDocument) {
    if (doc.isClosed) { return; }
    const ctx = await this.context(doc.uri);
    if (!ctx) { this.diagnostics.delete(doc.uri); return; }
    const { loaded } = ctx;
    const own = await this.setIn(ctx.project, doc);
    const text = doc.getText();
    const out: vscode.Diagnostic[] = [];
    for (const u of variableUses(text, isRazor(doc))) {
      const t = loaded.byName.get(u.name);
      if (t?.public || (!t && (loaded.renamed.has(u.name) || own.has(u.name)))) { continue; }
      const range = new vscode.Range(doc.positionAt(u.start), doc.positionAt(u.end));
      const d = t
        ? new vscode.Diagnostic(range, internalMessage(u.name), vscode.DiagnosticSeverity.Warning)
        : new vscode.Diagnostic(range, unknownMessage(u.name, nearest(u.name, loaded.publicNames)), vscode.DiagnosticSeverity.Warning);
      d.source = 'IzzyBlazor';
      d.code = t ? 'internal-variable' : 'unknown-variable';
      out.push(d);
    }
    if (doc.isClosed) { return; }
    this.diagnostics.set(doc.uri, out);
  }

  provideCodeActions(doc: vscode.TextDocument, _range: vscode.Range, ctx: vscode.CodeActionContext): vscode.CodeAction[] | Promise<vscode.CodeAction[]> {
    const ours = ctx.diagnostics.filter((d) => d.source === 'IzzyBlazor' && d.code === 'unknown-variable');
    if (!ours.length) { return []; }
    return this.context(doc.uri).then((c) => {
      if (!c) { return []; }
      const out: vscode.CodeAction[] = [];
      for (const d of ours) {
        const near = nearest(doc.getText(d.range), c.loaded.publicNames);
        near.forEach((name, i) => {
          const a = new vscode.CodeAction(`Change to ${name}`, vscode.CodeActionKind.QuickFix);
          a.edit = new vscode.WorkspaceEdit();
          a.edit.replace(doc.uri, d.range, name);
          a.diagnostics = [d];
          a.isPreferred = i === 0 && near.length === 1;
          out.push(a);
        });
      }
      return out;
    });
  }

  // ---- Hover

  async provideHover(doc: vscode.TextDocument, pos: vscode.Position): Promise<vscode.Hover | undefined> {
    const range = doc.getWordRangeAtPosition(pos, NAME);
    if (!range) { return undefined; }
    const ctx = await this.context(doc.uri);
    if (!ctx) { return undefined; }
    const name = doc.getText(range);
    const { loaded } = ctx;
    const version = loaded.list.version;
    const setIn = (await this.setIn(ctx.project, doc)).get(name) ?? [];
    const t = loaded.byName.get(name);
    const text = t
      ? tokenMarkdown(t, version, setIn)
      : otherMarkdown(name, version, { renamed: loaded.renamed.get(name), setIn, near: nearest(name, loaded.publicNames) });
    return new vscode.Hover(markdown(text), range);
  }

  // ---- Completion

  async provideCompletionItems(doc: vscode.TextDocument, pos: vscode.Position): Promise<vscode.CompletionItem[] | undefined> {
    const line = doc.lineAt(pos.line).text;
    const typed = typedPrefix(line.slice(0, pos.character));
    if (typed === undefined) { return undefined; }
    const ctx = await this.context(doc.uri);
    if (!ctx) { return undefined; }
    const after = line.slice(pos.character).match(/^[\w-]*/)![0];
    const range = {
      inserting: new vscode.Range(pos.translate(0, -typed.length), pos),
      replacing: new vscode.Range(pos.translate(0, -typed.length), pos.translate(0, after.length)),
    };
    const { loaded } = ctx;
    const version = loaded.list.version;
    const own = await this.setIn(ctx.project, doc);
    const items: vscode.CompletionItem[] = [];
    loaded.list.tokens.filter((t) => t.public).forEach((t, i) => {
      const item = new vscode.CompletionItem({ label: t.name, description: t.group ?? undefined },
        t.type === 'color' ? vscode.CompletionItemKind.Color : vscode.CompletionItemKind.Variable);
      item.detail = t.description ?? undefined;
      item.documentation = markdown(tokenMarkdown(t, version, own.get(t.name)));
      item.sortText = `1${String(i).padStart(4, '0')}`;
      item.range = range;
      items.push(item);
    });
    // The app's own, after the library's. The name being typed in this very spot isn't offered back.
    for (const [name, setIn] of own) {
      if (loaded.byName.has(name) || name === typed + after) { continue; }
      const item = new vscode.CompletionItem({ label: name, description: 'Your app' }, vscode.CompletionItemKind.Variable);
      item.documentation = markdown(otherMarkdown(name, version, { setIn }));
      item.sortText = `2${name}`;
      item.range = range;
      items.push(item);
    }
    return items;
  }
}

function markdown(text: string): vscode.MarkdownString {
  const md = new vscode.MarkdownString(text);
  md.isTrusted = false;
  return md;
}

function declaredInText(text: string, razor: boolean): Declared {
  const out: Declared = new Map();
  let line = 1, at = 0;
  for (const u of variableUses(text, razor)) {
    if (!u.declared || out.has(u.name)) { continue; }
    for (; at < u.start; at++) { if (text.charCodeAt(at) === 10) { line++; } }
    out.set(u.name, line);
  }
  return out;
}

async function readDeclared(uri: vscode.Uri): Promise<Declared> {
  try {
    const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    return declaredInText(text, uri.fsPath.toLowerCase().endsWith('.razor'));
  } catch { return new Map(); }
}
