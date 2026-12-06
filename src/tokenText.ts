// The library's CSS variables as text: finding `--ib-*` names in a file, the hover's words, close names for a typo.
// No vscode here, so it can be checked on its own. The list comes from `izzy describe tokens --json` (hand-off 10).

export interface Token {
  name: string;
  group: string | null;
  /** color, length, font, number, shadow, time, easing, other; null for an internal one. */
  type: string | null;
  public: boolean;
  description: string | null;
  /** As tokens.css writes it. */
  value: string | null;
  /** The value per scheme, with light-dark() and the variables it reads worked out. */
  light: string | null;
  dark: string | null;
  /** For a variable tokens.css doesn't declare: what it is when unset ("the primary color", "--ib-radius-control"). */
  default: string | null;
  components: string[] | null;
  /** Old names releases renamed to this one. */
  replaces: string[] | null;
}
export interface TokenRename { release: string; of: string; name: string; to?: string | null; note?: string | null; }
export interface TokenList {
  version: string;
  source?: string;
  projectVersion?: string;
  groups: string[];
  tokens: Token[];
  renamed: TokenRename[];
}

export const TOKENS_DOCS = 'https://izzyblazor.com/docs/theming/tokens';

/** A `--ib-*` name in a file. `declared` when it's set there (`--ib-x: …`) rather than read (`var(--ib-x)`). */
export interface VariableUse { name: string; start: number; end: number; declared: boolean; }

/** The text with comments blanked to spaces, so offsets stay: CSS's, and in Razor `@* *@` and `<!-- -->` too. */
export function blankComments(text: string, razor: boolean): string {
  const re = razor ? /\/\*[\s\S]*?(?:\*\/|$)|@\*[\s\S]*?(?:\*@|$)|<!--[\s\S]*?(?:-->|$)/g : /\/\*[\s\S]*?(?:\*\/|$)/g;
  return text.replace(re, (m) => m.replace(/[^\r\n]/g, ' '));
}

/**
 * Every `--ib-*` name outside comments. A name built in code (`--ib-chart-@i`) or still being typed (`--ib-color-`)
 * isn't one.
 */
export function variableUses(text: string, razor: boolean): VariableUse[] {
  const plain = blankComments(text, razor);
  const out: VariableUse[] = [];
  for (const m of plain.matchAll(/(?<![\w-])--ib-[\w-]*\w/g)) {
    const start = m.index!;
    const end = start + m[0].length;
    const next = plain[end] ?? '';
    if (next === '-' || next === '@') { continue; }
    out.push({ name: m[0], start, end, declared: /^\s*:/.test(plain.slice(end, end + 40)) });
  }
  return out;
}

/** The part of a line before the cursor that completion replaces: `--`, `--ib`, `--ib-col`. Undefined otherwise. */
export function typedPrefix(before: string): string | undefined {
  const m = before.match(/(?<![\w-])--[\w-]*$/);
  if (!m) { return undefined; }
  const t = m[0];
  return '--ib-'.startsWith(t) || t.startsWith('--ib-') ? t : undefined;
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** Library names close to a mistyped one, closest first (at most `max`). */
export function nearest(name: string, names: string[], max = 3): string[] {
  const limit = Math.max(2, Math.floor((name.length - 5) / 4));
  return names
    .map((n) => ({ n, d: distance(name, n) }))
    .filter((x) => x.d <= limit)
    .sort((a, b) => a.d - b.d || a.n.localeCompare(b.n))
    .slice(0, max)
    .map((x) => x.n);
}

/** A small square of a color, as a Markdown image. */
export function swatch(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14"><rect x="0.5" y="0.5" width="13" height="13" rx="2" fill="${color.replace(/"/g, '')}" stroke="#80808080"/></svg>`;
  return `![](data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')})`;
}

const code = (s: string) => '`' + s.replace(/`/g, '\'') + '`';
/** A value as written: variable names and CSS in code, plain words ("the primary color") as they are. */
const valueText = (s: string) => (/^[a-z ]+$/i.test(s) && s.includes(' ') ? s : code(s));
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Where the app sets a variable, for the hover: a Markdown link, or text. */
export interface SetIn { label: string; link?: string; }

/** The hover (and completion detail) for one of the library's variables, as Markdown. */
export function tokenMarkdown(t: Token, version: string, setIn: SetIn[] = []): string {
  const parts: string[] = [`**${t.name}**`];
  if (!t.public) {
    parts.push('This variable is internal to IzzyBlazor. Apps shouldn’t use it, since it can change or go away in any release.');
    if (t.value) { parts.push(`Value: ${code(t.value)}`); }
  } else {
    if (t.description) { parts.push(t.description); }
    const values: string[] = [];
    const color = t.type === 'color';
    const shown = (v: string) => (color ? `${swatch(v)} ${code(v)}` : code(v));
    if (t.light && t.dark && t.light !== t.dark) {
      values.push(`Light: ${shown(t.light)} · Dark: ${shown(t.dark)}`);
    } else if (t.light ?? t.dark) {
      const v = (t.light ?? t.dark)!;
      values.push(`Value: ${shown(v)}${t.value && t.value !== v && !t.value.startsWith('light-dark(') ? ` (${code(t.value)})` : ''}`);
    }
    if (!t.light && !t.dark && t.default) { values.push(`When not set: ${valueText(t.default)}`); }
    if (values.length) { parts.push(values.join('  \n')); }
    const about: string[] = [];
    if (t.components?.length) { about.push(`${list(t.components)} ${t.components.length === 1 ? 'uses' : 'use'} it.`); }
    if (t.replaces?.length) { about.push(`This variable replaces ${list(t.replaces.map(code))}.`); }
    if (about.length) { parts.push(about.join(' ')); }
  }
  if (setIn.length) { parts.push(setInText(setIn)); }
  parts.push(`${t.group ? `${t.group} · ` : ''}IzzyBlazor ${version} · [CSS variables](${TOKENS_DOCS})`);
  return parts.join('\n\n');
}

function setInText(setIn: SetIn[]): string {
  const at = setIn.slice(0, 3).map((s) => (s.link ? `[${s.label}](${s.link})` : s.label));
  return `Your app sets it in ${list(at)}${setIn.length > 3 ? ` and ${setIn.length - 3} more` : ''}.`;
}

/** The hover for a name that isn't one of the library's: renamed, the app's own, or unknown. */
export function otherMarkdown(name: string, version: string, opts: { renamed?: TokenRename; setIn?: SetIn[]; near?: string[] }): string {
  const parts: string[] = [`**${name}**`];
  if (opts.renamed) {
    parts.push(opts.renamed.to
      ? `IzzyBlazor ${opts.renamed.release} renamed it to ${code(opts.renamed.to)}.`
      : `IzzyBlazor ${opts.renamed.release} changed it${opts.renamed.note ? `: ${opts.renamed.note}` : '.'}`);
  } else if (opts.setIn?.length) {
    parts.push(`This is your app’s own variable. IzzyBlazor ${version} has none by this name.`, setInText(opts.setIn));
  } else {
    parts.push(`IzzyBlazor ${version} has no CSS variable by this name.${opts.near?.length ? ` Did you mean ${list(opts.near.map(code))}?` : ''}`);
  }
  parts.push(`[CSS variables](${TOKENS_DOCS})`);
  return parts.join('\n\n');
}

/** The Problems panel's sentence for a name the library doesn't have, or an internal one. */
export function unknownMessage(name: string, near: string[]): string {
  return `IzzyBlazor has no CSS variable ${name}.${near.length === 1 ? ` Did you mean ${near[0]}?` : ''}`;
}
export function internalMessage(name: string): string {
  return `${name} is internal to IzzyBlazor: it can change or go away in any release.`;
}
