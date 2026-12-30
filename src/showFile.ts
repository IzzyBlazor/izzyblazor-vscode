// Opening one of the app's files from a page (Add, Settings, Set Up, Appearance) or the Properties view: where it's
// open already, else beside. VS Code's ViewColumn.Beside alone opens a second tab of a file that's open in another group.
import * as path from 'node:path';
import * as vscode from 'vscode';

/** The group with a tab of the file: one other than the page's own (`own`) first, and there one that shows it. */
export function openColumn(uri: vscode.Uri, own?: vscode.ViewColumn): vscode.ViewColumn | undefined {
  const isIt = (t?: vscode.Tab) => t?.input instanceof vscode.TabInputText && t.input.uri.scheme === uri.scheme && path.relative(t.input.uri.fsPath, uri.fsPath) === '';
  const has = vscode.window.tabGroups.all.filter((g) => g.tabs.some(isIt));
  const rank = (g: vscode.TabGroup) => (g.viewColumn !== own ? 2 : 0) + (isIt(g.activeTab) ? 1 : 0);
  return has.sort((a, b) => rank(b) - rank(a))[0]?.viewColumn;
}

/** Shows the file in the tab it has, else beside. */
export function showFile(uri: vscode.Uri, own?: vscode.ViewColumn, options: Omit<vscode.TextDocumentShowOptions, 'viewColumn'> = {}): Thenable<vscode.TextEditor> {
  return vscode.window.showTextDocument(uri, { ...options, viewColumn: openColumn(uri, own) ?? vscode.ViewColumn.Beside });
}

/** The same without being asked to (after Apply): the page keeps the focus, and a file whose only tab is in the page's own
 *  group is left there, since showing it would cover the page and its Undo. */
export function showChanged(uri: vscode.Uri, own?: vscode.ViewColumn): void {
  const at = openColumn(uri, own);
  if (at !== undefined && at === own) { return; }
  void vscode.window.showTextDocument(uri, { viewColumn: at ?? vscode.ViewColumn.Beside, preserveFocus: true, preview: false });
}
