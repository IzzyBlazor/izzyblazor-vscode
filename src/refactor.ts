// Wrap, Unwrap and Extract (izzy alpha.30, Pro): from the light bulb menu (Ctrl+.) and the right-click
// IzzyBlazor menu. Each asks izzy for a changeset against the open buffer (--stdin --dry-run), then applies it
// in the editor, so Undo works. Extract also makes a new .razor file, which opens afterwards.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Account, handleCliError } from './account';
import { changeset, ChangeSet, CliError, Izzy, ListItem } from './cli';
import { applyToBuffer, where } from './components';
import { tagAt } from './markup';
import { pickProject, ProjectInfo } from './project';

/** izzy's position for a selection: file:l:c, or file:l:c-l:c for a range. */
function position(project: ProjectInfo, doc: vscode.TextDocument, sel: vscode.Selection | vscode.Range): string {
  const a = where(project, doc, sel.start);
  if (sel.isEmpty) { return `${a.file}:${a.line}:${a.col}`; }
  const b = where(project, doc, sel.end);
  return `${a.file}:${a.line}:${a.col}-${b.line}:${b.col}`;
}

interface Target { editor: vscode.TextEditor; doc: vscode.TextDocument; sel: vscode.Selection; }

/** The editor and selection a command acts on: the one passed from the light bulb, else the active one. */
function target(uri?: vscode.Uri | string, range?: vscode.Range): Target | undefined {
  const u = typeof uri === 'string' ? vscode.Uri.parse(uri) : uri;
  const editor = (u && vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === u.toString())) || vscode.window.activeTextEditor;
  if (!editor || !editor.document.fileName.endsWith('.razor')) {
    void vscode.window.showInformationMessage('Open a .razor page and put the cursor on an element first.');
    return undefined;
  }
  // From a right-click VS Code passes other things after the file; only a real Range counts.
  const sel = range instanceof vscode.Range ? new vscode.Selection(range.start, range.end) : editor.selection;
  return { editor, doc: editor.document, sel };
}

/** The element under a selection's start, for labels ("Unwrap Card"). */
function elementName(doc: vscode.TextDocument, at: vscode.Position): string | undefined {
  const text = doc.getText();
  const o = doc.offsetAt(at);
  const t = tagAt(text, o) ?? (text[o] === '<' ? tagAt(text, o + 1) : undefined);
  return t && text[t.start + 1] !== '/' ? t.name : undefined;
}

export class Refactors {
  constructor(private readonly izzy: Izzy, private readonly account: Account, private readonly components: () => Promise<ListItem[]>) {}

  /** Runs one of them as a dry run on the buffer and applies the result in the editor. */
  private async run(t: Target, label: string, args: (project: ProjectInfo) => string[], after?: (cs: ChangeSet, project: ProjectInfo) => Promise<void>) {
    const project = await pickProject({ requireIzzy: true, uri: t.doc.uri });
    if (!project) { return; }
    const version = t.doc.version;
    let cs: ChangeSet;
    try {
      cs = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: label }, () =>
        this.izzy.json<ChangeSet>([...args(project), '--project', project.csproj.fsPath, '--stdin', '--dry-run'], { cwd: project.root.fsPath, input: t.doc.getText() }).then(changeset));
    } catch (e) {
      if (e instanceof CliError && /unrecogni[sz]ed|unknown (command|option|argument)|not a valid|did you mean/i.test(e.stderr + e.message)) {
        void vscode.window.showWarningMessage(`${label} needs izzy 0.1.0-alpha.30 or later.`, 'Update izzy').then((c) => { if (c) { void vscode.commands.executeCommand('izzy.installCli'); } });
        return;
      }
      await handleCliError(this.account, e);
      return;
    }
    if (!(await applyToBuffer(t.doc, version, cs, project))) {
      void vscode.window.showWarningMessage(`${label}: the page changed while izzy was working. Try again.`);
      return;
    }
    for (const w of cs.warnings ?? []) { void vscode.window.showWarningMessage(w); }
    await after?.(cs, project);
  }

  /** Wrap with…: izzy's suggestions for this spot first, then any component. */
  async wrap(uri?: vscode.Uri | string, range?: vscode.Range) {
    const t = target(uri, range);
    if (!t) { return; }
    const project = await pickProject({ requireIzzy: true, uri: t.doc.uri });
    if (!project) { return; }
    type Item = vscode.QuickPickItem & { with?: string };
    const qp = vscode.window.createQuickPick<Item>();
    const what = t.sel.isEmpty ? elementName(t.doc, t.sel.start) ?? 'the element' : 'the selection';
    qp.title = `Wrap ${what} with…`;
    qp.placeholder = 'Choose a component, or type to search all of them';
    qp.busy = true;
    qp.show();
    const suggest = this.izzy.json<{ suggestions?: { component: string; title?: string; why?: string }[] }>(
      ['wrap', position(project, t.doc, t.sel), '--suggest', '--project', project.csproj.fsPath, '--stdin'], { cwd: project.root.fsPath, input: t.doc.getText(), quiet: true })
      .then((r) => r.suggestions ?? []).catch(() => []);
    const [suggested, all] = await Promise.all([suggest, this.components().catch(() => [] as ListItem[])]);
    const items: Item[] = [];
    if (suggested.length) {
      items.push({ label: 'Suggested here', kind: vscode.QuickPickItemKind.Separator });
      items.push(...suggested.map((s) => ({ label: s.title ?? s.component, description: s.title && s.title !== s.component ? s.component : undefined, detail: s.why, with: s.component })));
    }
    const seen = new Set(suggested.map((s) => s.component));
    items.push({ label: 'All components', kind: vscode.QuickPickItemKind.Separator });
    items.push(...all.filter((c) => c.kind === 'component' && !seen.has(c.name)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ label: c.name, description: c.category, with: c.name })));
    items.push({ label: 'HTML', kind: vscode.QuickPickItemKind.Separator }, { label: 'div', description: 'A plain HTML element', with: 'div' });
    qp.items = items;
    qp.busy = false;
    const chosen = await new Promise<string | undefined>((resolve) => {
      qp.onDidAccept(() => { resolve(qp.selectedItems[0]?.with); qp.hide(); });
      qp.onDidHide(() => resolve(undefined));
    });
    qp.dispose();
    if (!chosen) { return; }
    await this.run(t, `Wrap with ${chosen}`, (p) => ['wrap', position(p, t.doc, t.sel), '--with', chosen]);
  }

  async unwrap(uri?: vscode.Uri | string, range?: vscode.Range) {
    const t = target(uri, range);
    if (!t) { return; }
    const name = elementName(t.doc, t.sel.start) ?? 'the element';
    await this.run(t, `Unwrap ${name}`, (p) => ['unwrap', position(p, t.doc, new vscode.Range(t.sel.start, t.sel.start))]);
  }

  async extract(uri?: vscode.Uri | string, range?: vscode.Range) {
    const t = target(uri, range);
    if (!t) { return; }
    const name = await vscode.window.showInputBox({
      title: `Extract ${t.sel.isEmpty ? elementName(t.doc, t.sel.start) ?? 'the element' : 'the selection'} to a new component`,
      prompt: 'The new component’s name, such as OrderSummary. It becomes the file name and the tag. The file goes beside this page.',
      validateInput: (v) => (/^[A-Z][A-Za-z0-9_]*$/.test(v) ? undefined : 'Start with a capital letter; use letters, digits and underscores.'),
    });
    if (!name) { return; }
    await this.run(t, `Extract to ${name}`, (p) => ['extract', position(p, t.doc, t.sel), '--name', name], async (cs, project) => {
      // Open the new component beside the page.
      const made = cs.creates?.[0]?.path;
      if (made) {
        const uri = vscode.Uri.file(path.isAbsolute(made) ? made : path.join(project.root.fsPath, made));
        await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.Beside, preview: false }).then(undefined, () => undefined);
      }
    });
  }
}

/** The light bulb's entries for an element, or a selection. */
export class RefactorActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.RefactorRewrite, vscode.CodeActionKind.RefactorExtract];

  provideCodeActions(doc: vscode.TextDocument, range: vscode.Range): vscode.CodeAction[] {
    const name = range.isEmpty ? elementName(doc, range.start) : undefined;
    if (range.isEmpty && !name) { return []; }
    const what = range.isEmpty ? name! : 'Selection';
    const act = (title: string, kind: vscode.CodeActionKind, command: string) => {
      const a = new vscode.CodeAction(title, kind);
      a.command = { command, title, arguments: [doc.uri, range] };
      return a;
    };
    const out = [act(`Wrap ${what} with…`, vscode.CodeActionKind.RefactorRewrite, 'izzy.wrap')];
    if (range.isEmpty) { out.push(act(`Unwrap ${what}`, vscode.CodeActionKind.RefactorRewrite, 'izzy.unwrap')); }
    out.push(act(`Extract ${what} to a Component…`, vscode.CodeActionKind.RefactorExtract, 'izzy.extract'));
    return out;
  }
}
