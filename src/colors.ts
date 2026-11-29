// The app's own colors: New Color… (`izzy add token`, hand-off item 11). izzy writes the CSS variables and the
// Accent and Color members; the extension asks for the name and colors, then reviews izzy's changes like any other.
// Rename and Remove (`izzy rename|remove token`) start where a color already shows: the Properties view, and the
// light bulb on its member in the app's C# or its variable in its CSS.
// TODO(cli): hand-off 33 (`describe token` for the form, the dark color worked out); 31 (`list tokens`) for the
// Theme page's Your colors, Rename and Remove from a list; 34 (remove's refusal as JSON, `var()` in .razor).
import * as path from 'path';
import * as vscode from 'vscode';
import { F, has } from './capabilities';

export interface NewColor { name: string; light: string; dark?: string; }

/** A color's name as izzy takes it: lowercase letters, digits and dashes (`promo`, `sale-green`). */
export const COLOR_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Why a name can't be used, or undefined when it can. `library`: the library's color names (`primary`, …). */
export function colorNameError(value: string, library: Set<string>): string | undefined {
  const v = value.trim();
  if (!v) { return 'Give the color a name, such as promo.'; }
  if (!COLOR_NAME.test(v)) { return 'Use lowercase letters, digits and dashes, such as promo or sale-green.'; }
  if (library.has(v)) { return `IzzyBlazor already has ${v}. Pick another name, or change IzzyBlazor's in Edit Theme or your stylesheet.`; }
  return undefined;
}

export function hexError(value: string, optional: boolean): string | undefined {
  const v = value.trim();
  if (!v) { return optional ? undefined : 'Type a hex color, such as #c2410c.'; }
  return HEX.test(v) ? undefined : 'Type a hex color, such as #c2410c.';
}

/** `izzy add token` for a new color. */
export function newColorArgs(c: NewColor, csproj: string): string[] {
  return ['add', 'token', c.name.trim(), '--light', c.light.trim(), ...(c.dark?.trim() ? ['--dark', c.dark.trim()] : []), '--project', csproj];
}

/** Whether a command's argument already says which color to make (the tests, and later the Theme page). */
export function isNewColor(arg: unknown): arg is { color: NewColor } {
  const c = (arg as { color?: NewColor } | undefined)?.color;
  return !!c && typeof c.name === 'string' && typeof c.light === 'string';
}

/** Asks for the name, the light color and the dark one. Undefined when the person cancels. */
export async function askNewColor(library: Set<string>): Promise<NewColor | undefined> {
  const title = 'New Color';
  const name = await vscode.window.showInputBox({
    title: `${title} (1/3)`, prompt: 'Its name in your app, such as promo. Pages use it as Accent.Promo and Color.Promo.',
    placeHolder: 'promo', validateInput: (v) => colorNameError(v, library), ignoreFocusOut: true,
  });
  if (name === undefined) { return undefined; }
  const light = await vscode.window.showInputBox({
    title: `${title} (2/3)`, prompt: `The color of ${name.trim()} in light mode, as hex.`,
    placeHolder: '#c2410c', validateInput: (v) => hexError(v, false), ignoreFocusOut: true,
  });
  if (light === undefined) { return undefined; }
  const dark = await vscode.window.showInputBox({
    title: `${title} (3/3)`, prompt: `The color in dark mode, as hex. Leave it empty to use ${light.trim()} in dark mode too.`,
    placeHolder: light.trim(), validateInput: (v) => hexError(v, true), ignoreFocusOut: true,
  });
  if (dark === undefined) { return undefined; }
  return { name: name.trim(), light: light.trim(), dark: dark.trim() || undefined };
}

/** `izzy rename token`. */
export function renameColorArgs(name: string, to: string, csproj: string): string[] {
  return ['rename', 'token', name, to.trim(), '--project', csproj];
}

/** `izzy remove token`. */
export function removeColorArgs(name: string, csproj: string): string[] {
  return ['remove', 'token', name, '--project', csproj];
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

/**
 * Where izzy's refusal to remove a color says the app uses it: "The app still uses promo, so nothing was removed:
 * Components/Pages/A.razor:2, wwwroot/a.css:1. Change those first, …". Stopgap until hand-off 34 (the uses as JSON).
 */
export function usesInRefusal(message: string): { path: string; line: number }[] | undefined {
  if (!/still uses/i.test(message)) { return undefined; }
  return [...message.matchAll(/([^\s,:]+\.[A-Za-z]+):(\d+)/g)].map((m) => ({ path: m[1], line: Number(m[2]) }));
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
    if (!has(F.tokenEdit) || /[\\/](bin|obj|node_modules)[\\/]|[\\/]wwwroot[\\/]lib[\\/]/i.test(doc.uri.fsPath)) { return []; }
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
export async function openUse(root: string, use: { path: string; line: number }) {
  const at = new vscode.Position(Math.max(0, use.line - 1), 0);
  await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, use.path)), { selection: new vscode.Range(at, at), preview: true });
}
