// The app's own colors: New Color… (`izzy color add`, hand-off item 11). izzy writes the CSS variables and the
// Accent and Color members; the Appearance page's Colors tab asks for the name and colors, then reviews izzy's changes like any other.
// Rename and Remove (`izzy rename|remove token`) start where a color already shows: the Properties view, and the
// light bulb on its member in the app's C# or its variable in its CSS.
// TODO: hand-off 31 (`list tokens`, in alpha.32) for the Theme page's Your colors, Rename and Remove from a list.
import * as path from 'path';
import * as vscode from 'vscode';
import { CliError, Exit, jsonIn } from './cli';

export interface NewColor { name: string; light: string; dark?: string; }

/** A color's name as izzy takes it: lowercase letters, digits and dashes (`promo`, `sale-green`). */
export const COLOR_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Why a name can't be used, or undefined when it can. `library`: the library's color names (`primary`, …). */
export function colorNameError(value: string, library: Set<string>): string | undefined {
  const v = value.trim();
  if (!v) { return 'Give the color a name, such as promo.'; }
  if (!COLOR_NAME.test(v)) { return 'Use lowercase letters, digits and dashes, such as promo or sale-green.'; }
  if (library.has(v)) { return `IzzyBlazor already has ${v}. Pick another name, or change IzzyBlazor's on the Appearance page's Theme tab.`; }
  return undefined;
}

export function hexError(value: string, optional: boolean): string | undefined {
  const v = value.trim();
  if (!v) { return optional ? undefined : 'Type a hex color, such as #c2410c.'; }
  return HEX.test(v) ? undefined : 'Type a hex color, such as #c2410c.';
}

/** `izzy color add` for a new color. */
export function newColorArgs(c: NewColor, csproj: string): string[] {
  return ['color', 'add', c.name.trim(), '--light', c.light.trim(), ...(c.dark?.trim() ? ['--dark', c.dark.trim()] : []), '--project', csproj];
}

/** Whether a command's argument already says which color to make (the Colors tab, and the tests). */
export function isNewColor(arg: unknown): arg is { color: NewColor } {
  const c = (arg as { color?: NewColor } | undefined)?.color;
  return !!c && typeof c.name === 'string' && typeof c.light === 'string';
}

/** `izzy color rename`. */
export function renameColorArgs(name: string, to: string, csproj: string): string[] {
  return ['color', 'rename', name, to.trim(), '--project', csproj];
}

/** `izzy color remove`. */
export function removeColorArgs(name: string, csproj: string): string[] {
  return ['color', 'remove', name, '--project', csproj];
}

/** Asks for a color's new name. Undefined when the person cancels. */
export async function askColorRename(name: string, library: Set<string>): Promise<string | undefined> {
  const to = await vscode.window.showInputBox({
    title: `Rename Color ${name}`, value: name, valueSelection: [0, name.length],
    prompt: 'Its new name. izzy changes the color, its Accent and Color members, and where your app uses them.',
    validateInput: (v) => v.trim() === name ? 'That’s its name now.' : colorNameError(v, library), ignoreFocusOut: true,
  });
  return to?.trim() || undefined;
}

/** A place `color remove` says the app still uses the color: 1-based line and column, and the text there. */
export interface ColorUse { path: string; line: number; column?: number; text?: string; }

/** Where the app still uses a color izzy refused to remove (exit 7, its `--json` on stdout); else undefined. */
export function refusalUses(e: unknown): ColorUse[] | undefined {
  if (!(e instanceof CliError) || e.code !== Exit.InUse) { return undefined; }
  const found = jsonIn(e.stdout)?.value as { uses?: ColorUse[] } | undefined;
  return (found?.uses ?? []).filter((u) => typeof u?.path === 'string' && typeof u.line === 'number');
}

/**
 * The app's own color a line defines: a member written as `Accent.Token("promo")` in C#, or `--ib-color-promo:`
 * in CSS (`--ib-color-on-promo:` when the file declares promo too). The library's colors are left out.
 */
export function colorOnLine(lineText: string, fileText: string, css: boolean, library: Set<string>): string | undefined {
  if (!css) { return /\b(?:Accent|Color)\s*\.\s*Token\s*\(\s*"([a-z][a-z0-9]*(?:-[a-z0-9]+)*)"\s*\)/.exec(lineText)?.[1]; }
  const m = /--ib-color-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\s*:/.exec(lineText);
  if (!m) { return undefined; }
  let name = m[1];
  if (name.startsWith('on-') && new RegExp(`--ib-color-${name.slice(3)}\\s*:`).test(fileText)) { name = name.slice(3); }
  return library.has(name) || name.startsWith('on-') && library.has(name.slice(3)) ? undefined : name;
}

/** Rename and Remove on the light bulb, where the app's C# or CSS defines one of its colors. */
export class ColorActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.Refactor];

  constructor(private readonly library: (uri: vscode.Uri) => Promise<Set<string> | undefined>) {}

  async provideCodeActions(doc: vscode.TextDocument, range: vscode.Range): Promise<vscode.CodeAction[]> {
    if (/[\\/](bin|obj|node_modules)[\\/]|[\\/]wwwroot[\\/]lib[\\/]/i.test(doc.uri.fsPath)) { return []; }
    const css = /\.(css|scss|less)$/i.test(doc.uri.fsPath);
    const line = doc.lineAt(range.start.line).text;
    if (!(css ? line.includes('--ib-color-') : line.includes('Token'))) { return []; }
    const library = css ? await this.library(doc.uri) : new Set<string>();
    if (!library) { return []; }
    const name = colorOnLine(line, doc.getText(), css, library);
    if (!name) { return []; }
    const arg = { name, uri: doc.uri };
    const action = (title: string, command: string) => {
      const a = new vscode.CodeAction(title, ColorActions.kinds[0]);
      a.command = { title, command, arguments: [arg] };
      return a;
    };
    return [action(`Rename Color ${name}…`, 'izzy.renameColor'), action(`Remove Color ${name}`, 'izzy.removeColor')];
  }
}

/** Opens a use izzy named, relative to the app folder. */
export async function openUse(root: string, use: ColorUse) {
  const at = new vscode.Position(Math.max(0, use.line - 1), Math.max(0, (use.column ?? 1) - 1));
  await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, use.path)), { selection: new vscode.Range(at, at), preview: true });
}
