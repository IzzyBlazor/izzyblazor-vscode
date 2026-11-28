import * as vscode from 'vscode';

let root: vscode.Uri | undefined;
export function setExtensionUri(uri: vscode.Uri) { root = uri; }

/** The "ib" monogram for editor tabs the extension opens (item pages, forms). */
export function tabIcon(): { light: vscode.Uri; dark: vscode.Uri } | undefined {
  if (!root) { return undefined; }
  return { light: vscode.Uri.joinPath(root, 'media', 'tab-light.svg'), dark: vscode.Uri.joinPath(root, 'media', 'tab-dark.svg') };
}
