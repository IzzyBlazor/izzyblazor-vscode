// Dragging components and blocks from the Components and Catalog views into a .razor page.
// The trees put the item on the drag; the drop provider places it where it's dropped, through the same
// `izzy add component --at` the + button runs. After a drop, VS Code's "Drop with…" choice switches between
// the tag and the usage example. Blocks have a settings form, so dropping one opens that form at the line.
import * as vscode from 'vscode';
import { cliReady, Izzy, ListItem, MIN_CLI } from './cli';
import { changesetEdit, noteMoved, safeLine, safePosition, where } from './components';
import { pickProject, inCodeBlock, ProjectInfo } from './project';

export const ITEM_MIME = 'application/vnd.izzyblazor.item';

/** What a tree row puts on the drag: enough to name the item again. */
type Dragged = Pick<ListItem, 'id' | 'kind' | 'name' | 'tier'>;

/** For the Components and Catalog trees: blocks and components can be dragged; nothing drops onto the trees. */
export class ItemDragController implements vscode.TreeDragAndDropController<unknown> {
  readonly dragMimeTypes = [ITEM_MIME];
  readonly dropMimeTypes: string[] = [];
  constructor(private readonly log: (line: string) => void = () => undefined) {}

  handleDrag(source: readonly unknown[], data: vscode.DataTransfer) {
    const node = source[0] as { type?: string; item?: ListItem } | undefined;
    const item = node?.type === 'item' ? node.item : undefined;
    if (!item || !['component', 'block', 'section'].includes(item.kind)) { return; }
    const dragged: Dragged = { id: item.id, kind: item.kind, name: item.name, tier: item.tier };
    data.set(ITEM_MIME, new vscode.DataTransferItem(JSON.stringify(dragged)));
    this.log(`Drag: ${item.kind} ${item.id}`);
    // VS Code drops into the text only with Shift held; without it, it tries to open what was dragged.
    vscode.window.setStatusBarMessage(`$(info) Hold Shift as you drop to insert ${item.name} into the page.`, 8000);
  }
}

const TAG = vscode.DocumentDropOrPasteEditKind.Empty.append('izzyblazor', 'component', 'tag');
const EXAMPLE = vscode.DocumentDropOrPasteEditKind.Empty.append('izzyblazor', 'component', 'example');

interface ComponentDrop extends vscode.DocumentDropEdit {
  izzy: { item: Dragged; doc: vscode.TextDocument; project: ProjectInfo; position: vscode.Position; example: boolean };
}

export class ItemDropProvider implements vscode.DocumentDropEditProvider<ComponentDrop> {
  constructor(
    private readonly log: (line: string) => void,
    private readonly izzy: Izzy,
    private readonly onError: (e: unknown, item: Dragged) => void,
    private readonly onInserted: (item: Dragged) => void,
    private readonly insertBlock: (item: Dragged) => Promise<unknown>,
  ) {}

  async provideDocumentDropEdits(doc: vscode.TextDocument, position: vscode.Position, data: vscode.DataTransfer, token: vscode.CancellationToken): Promise<ComponentDrop[] | undefined> {
    const raw = await data.get(ITEM_MIME)?.asString();
    this.log(`Drop on ${vscode.workspace.asRelativePath(doc.uri)}:${position.line + 1}:${position.character + 1}${raw ? '' : ' (nothing IzzyBlazor in it)'}`);
    if (!raw) { return undefined; }
    let item: Dragged;
    try { item = JSON.parse(raw) as Dragged; } catch { return undefined; }

    if (inCodeBlock(doc, position)) {
      void vscode.window.showWarningMessage(`That spot is inside @code. Drop ${item.name} into the markup.`);
      return undefined;
    }

    // A block has a settings form: put the cursor at the drop line and run Insert at Cursor (its form,
    // then a review). Nothing is inserted by the drop itself.
    if (item.kind !== 'component') {
      const editor = vscode.window.visibleTextEditors.find((e) => e.document === doc);
      if (editor) { editor.selection = new vscode.Selection(position, position); }
      setTimeout(() => void this.insertBlock(item), 0);
      return undefined;
    }

    if (!cliReady()) {
      void vscode.window.showInformationMessage(`Dropping components needs izzy ${MIN_CLI} or later.`, 'Update izzy').then((c) => c && vscode.commands.executeCommand('izzy.installCli'));
      return undefined;
    }
    const project = await pickProject({ requireIzzy: true, uri: doc.uri, quiet: true });
    if (!project) { return undefined; }

    // The tag is worked out now, so the drop inserts it even if VS Code never asks to resolve it. The usage
    // example (Drop with…) waits for resolve, so izzy runs for it only if it's chosen.
    const make = (example: boolean): ComponentDrop => {
      const e = new vscode.DocumentDropEdit('', example ? `Insert a ${item.name} usage example` : `Insert a ${item.name} tag`, example ? EXAMPLE : TAG) as ComponentDrop;
      e.izzy = { item, doc, project, position, example };
      return e;
    };
    const tag = await this.resolveDocumentDropEdit(make(false), token);
    if (!tag.additionalEdit) { return undefined; }
    return [tag, make(true)];
  }

  async resolveDocumentDropEdit(edit: ComponentDrop, token: vscode.CancellationToken): Promise<ComponentDrop> {
    if (edit.additionalEdit) { return edit; }
    const { item, doc, project, position, example } = edit.izzy;
    let at = position, movedOut: string | undefined;
    if (example) { const l = safeLine(doc, position.line); at = new vscode.Position(l.line, 0); movedOut = l.movedOut; }
    else { ({ pos: at, movedOut } = safePosition(doc, position)); }
    const { file, line, col } = where(project, doc, at);
    try {
      const cs = await this.izzy.addComponent(item.id, file, line, col, doc.getText(), project.root.fsPath, example);
      if (token.isCancellationRequested) { return edit; }
      edit.additionalEdit = await changesetEdit(doc, cs, project);
      noteMoved(movedOut);
      for (const w of cs.warnings) { void vscode.window.showWarningMessage(w); }
      this.onInserted(item);
      this.log(`Drop: ${item.name} ${example ? 'example' : 'tag'} ready (${cs.inserts.length} change${cs.inserts.length === 1 ? '' : 's'})`);
    } catch (e) {
      this.log(`Drop: ${item.name} failed: ${e instanceof Error ? e.message : String(e)}`);
      this.onError(e, item);
    }
    return edit;
  }
}

export function registerDrop(provider: ItemDropProvider): vscode.Disposable {
  return vscode.languages.registerDocumentDropEditProvider(
    [{ language: 'aspnetcorerazor' }, { language: 'razor' }, { pattern: '**/*.razor' }],
    provider,
    { dropMimeTypes: [ITEM_MIME], providedDropEditKinds: [TAG, EXAMPLE] },
  );
}
