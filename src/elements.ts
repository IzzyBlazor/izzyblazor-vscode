// VS Code Elements (@vscode-elements/elements): web components that copy VS Code's own controls (text
// fields, dropdowns, checkboxes, collapsible sections, buttons, icons), so the extension's web views look
// and behave like the rest of VS Code. Microsoft's Webview UI Toolkit, which did this before, is deprecated.
// The bundle and the codicon font are copied into media/vendor (the extension ships without node_modules).
import * as vscode from 'vscode';

let root: vscode.Uri | undefined;

/** Call once on activation. */
export function initElements(extensionUri: vscode.Uri) { root = vscode.Uri.joinPath(extensionUri, 'media', 'vendor'); iconsRoot = vscode.Uri.joinPath(extensionUri, 'media', 'icons'); }
let iconsRoot: vscode.Uri | undefined;

/** The icon picker's script and styles (media/icons), for a page built as text. */
export function iconPicker(webview: vscode.Webview, nonce: string): string {
  const src = (f: string) => (iconsRoot ? webview.asWebviewUri(vscode.Uri.joinPath(iconsRoot, f)).toString() : '');
  return `<link rel="stylesheet" href="${src('icons.css')}"><script nonce="${nonce}" src="${src('icons.js')}"></script>`;
}

/** Webview options that let a page load the controls. */
export function elementsOptions(): vscode.WebviewOptions {
  return { enableScripts: true, localResourceRoots: root && iconsRoot ? [root, iconsRoot] : [] };
}

/**
 * The page's Content-Security-Policy and the tags that load the controls, for the <head>.
 * Styles allow 'unsafe-inline' because the components set styles on themselves; scripts need the nonce.
 */
export function elementsHead(webview: vscode.Webview, nonce: string, extra: { img?: string; frame?: string; font?: string; style?: string } = {}): string {
  const src = (f: string) => (root ? webview.asWebviewUri(vscode.Uri.joinPath(root, f)).toString() : '');
  const csp = [
    "default-src 'none'",
    `font-src ${webview.cspSource} ${extra.font ?? ''}`.trim(),
    `style-src ${webview.cspSource} 'unsafe-inline' ${extra.style ?? ''}`.trim(),
    `script-src 'nonce-${nonce}' ${webview.cspSource}`,
    `img-src ${webview.cspSource} data: ${extra.img ?? ''}`.trim(),
    ...(extra.frame ? [`frame-src ${extra.frame}`] : []),
  ].join('; ');
  return `<meta http-equiv="Content-Security-Policy" content="${csp};">
<link rel="stylesheet" href="${src('codicon.css')}" id="vscode-codicon-stylesheet">
<script type="module" nonce="${nonce}" src="${src('elements.js')}"></script>`;
}

/**
 * Base styles shared by every page: VS Code's font and colors, and the few layout rules the controls don't
 * cover. Pages add their own on top.
 */
export const BASE_CSS = `
  body.vscode-dark, body.vscode-high-contrast:not(.vscode-high-contrast-light) { color-scheme: dark; }
  body.vscode-light, body.vscode-high-contrast-light { color-scheme: light; }
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); font-weight: var(--vscode-font-weight); color: var(--vscode-foreground); }
  a, .link { color: var(--vscode-textLink-foreground); text-decoration: none; cursor: pointer; background: none; border: 0; padding: 0; font: inherit; }
  a:hover, .link:hover { color: var(--vscode-textLink-activeForeground); text-decoration: underline; }
  .link:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .muted { color: var(--vscode-descriptionForeground); }
  /* Code in the font, size and weight you chose for the editor. */
  code, pre { font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); font-weight: var(--vscode-editor-font-weight); }
  [hidden] { display: none !important; }
`;
