// The app's own colors: New Color… (`izzy add token`, hand-off item 11). izzy writes the CSS variables and the
// Accent and Color members; the extension asks for the name and colors, then reviews izzy's changes like any other.
// TODO(cli): hand-off 33 (`describe token` for the form, the dark color worked out); 31 (`list token`) for the
// Theme page's Your colors, Rename and Remove from a list.
import * as vscode from 'vscode';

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
