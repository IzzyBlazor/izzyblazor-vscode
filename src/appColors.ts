// The app's own colors as the Appearance page's Colors tab lists them, read from the app's files: the CSS variables
// `izzy color add` writes in wwwroot/theme.css (`--ib-color-promo: light-dark(#c2410c, #fb923c)` and its
// `--ib-color-on-promo`), and the Accent and Color members its C# declares (`Accent.Token("promo")`).
// Reading only: every change goes through izzy. TODO(cli): hand-off 31 (`izzy list tokens --json`) replaces this.
// No vscode here, so it can be checked on its own.

export interface SchemeColors { light: string; dark: string; }

export interface AppColor {
  /** As izzy takes it: `promo`. */
  name: string;
  light: string;
  dark: string;
  /** The text on it, when theme.css sets `--ib-color-on-<name>`. */
  on?: SchemeColors;
  /** Where theme.css declares it, 1-based. */
  line: number;
  /** What pages write: `Accent.Promo`, `Color.Promo`, from the app's C#. */
  members: { write: string; path: string; line: number }[];
}

const NAME = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*';
const COLOR = '#[0-9a-fA-F]{3,8}|rgba?\\([^)]*\\)|hsla?\\([^)]*\\)|[a-z]+';

/** `light-dark(a, b)` or a single color, as light and dark. Undefined for anything else (another variable, say). */
export function schemeColors(value: string): SchemeColors | undefined {
  const v = value.trim();
  const pair = new RegExp(`^light-dark\\(\\s*(${COLOR})\\s*,\\s*(${COLOR})\\s*\\)$`).exec(v);
  if (pair) { return { light: pair[1], dark: pair[2] }; }
  return new RegExp(`^(?:${COLOR})$`).test(v) && !/^(?:inherit|initial|unset|revert|var)$/.test(v) ? { light: v, dark: v } : undefined;
}

/**
 * The app's colors in a stylesheet: each `--ib-color-<name>` that isn't one of the library's (`library`: `primary`,
 * `on-primary`, …), with its `on-` color beside it rather than as a color of its own.
 */
export function colorsInCss(css: string, library: Set<string>): Omit<AppColor, 'members'>[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const found = new Map<string, { value: SchemeColors; line: number }>();
  for (const m of text.matchAll(new RegExp(`--ib-color-(${NAME})\\s*:\\s*([^;}]+)`, 'g'))) {
    const value = schemeColors(m[2]);
    if (!value || found.has(m[1])) { continue; }
    found.set(m[1], { value, line: text.slice(0, m.index).split('\n').length });
  }
  const out: Omit<AppColor, 'members'>[] = [];
  for (const [name, { value, line }] of found) {
    if (library.has(name)) { continue; }
    if (name.startsWith('on-') && found.has(name.slice(3)) && !library.has(name.slice(3))) { continue; }
    const on = found.get(`on-${name}`)?.value;
    out.push({ name, ...value, ...(on ? { on } : {}), line });
  }
  return out;
}

/** The Accent and Color members a C# file declares for the app's colors: name → where, in the file's order. */
export function membersInCs(cs: string): { name: string; type: 'Accent' | 'Color'; member: string; line: number }[] {
  const out: { name: string; type: 'Accent' | 'Color'; member: string; line: number }[] = [];
  const re = new RegExp(`\\b(Accent|Color)\\s+(\\w+)\\s*=>\\s*(?:Accent|Color)\\s*\\.\\s*Token\\s*\\(\\s*"(${NAME})"\\s*\\)`, 'g');
  for (const m of cs.matchAll(re)) {
    out.push({ name: m[3], type: m[1] as 'Accent' | 'Color', member: m[2], line: cs.slice(0, m.index).split('\n').length });
  }
  return out;
}

/** The Pascal-case member izzy makes for a name: `sale-green` → `SaleGreen`. */
export const memberName = (name: string) => name.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
