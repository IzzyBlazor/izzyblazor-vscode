// Fonts on the Theme page: a font and a fallback style, written as a full CSS font list, with suggestions
// (the app's own fonts first), and a check that a web font is actually loaded by the app.
import * as vscode from 'vscode';

export type Fallback = 'sans' | 'serif' | 'mono';
export type FontField = 'BodyFont' | 'HeadingFont' | 'MonoFont';
export const FONT_FIELDS: FontField[] = ['BodyFont', 'HeadingFont', 'MonoFont'];

/** What follows the chosen font, per fallback style. */
export const TAILS: Record<Fallback, string[]> = {
  sans: ['ui-sans-serif', 'system-ui', 'sans-serif'],
  serif: ['ui-serif', 'Georgia', 'serif'],
  mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
};
const GENERIC: Record<string, Fallback> = { 'sans-serif': 'sans', serif: 'serif', monospace: 'mono' };

export interface FontSuggestion {
  /** The family as written in CSS. */
  family: string;
  /** Shown in the list, when not the family. */
  label?: string;
  fallback: Fallback;
  /** device: on every device; windows/mac: built into one; web: the app has to load it. */
  where: 'device' | 'windows' | 'mac' | 'web';
  /** For web fonts on Google Fonts: the css2 family parameter. */
  google?: string;
}

const TEXT: FontSuggestion[] = [
  { family: 'system-ui', label: 'System UI', fallback: 'sans', where: 'device' },
  { family: 'Inter', fallback: 'sans', where: 'web', google: 'Inter:wght@400..700' },
  { family: 'Roboto', fallback: 'sans', where: 'web', google: 'Roboto:wght@400;500;700' },
  { family: 'Open Sans', fallback: 'sans', where: 'web', google: 'Open+Sans:wght@400..700' },
  { family: 'Source Sans 3', fallback: 'sans', where: 'web', google: 'Source+Sans+3:wght@400..700' },
  { family: 'Lato', fallback: 'sans', where: 'web', google: 'Lato:wght@400;700' },
  { family: 'Segoe UI', fallback: 'sans', where: 'windows' },
  { family: 'Helvetica Neue', fallback: 'sans', where: 'mac' },
  { family: 'Georgia', fallback: 'serif', where: 'device' },
  { family: 'Charter', fallback: 'serif', where: 'mac' },
  { family: 'Merriweather', fallback: 'serif', where: 'web', google: 'Merriweather:wght@400;700' },
  { family: 'Lora', fallback: 'serif', where: 'web', google: 'Lora:wght@400..700' },
];
const HEADING_ONLY: FontSuggestion[] = [
  { family: 'Playfair Display', fallback: 'serif', where: 'web', google: 'Playfair+Display:wght@400..700' },
];
const MONO: FontSuggestion[] = [
  { family: 'ui-monospace', label: 'System mono', fallback: 'mono', where: 'device' },
  { family: 'JetBrains Mono', fallback: 'mono', where: 'web', google: 'JetBrains+Mono:wght@400..700' },
  { family: 'Fira Code', fallback: 'mono', where: 'web', google: 'Fira+Code:wght@400..700' },
  { family: 'Source Code Pro', fallback: 'mono', where: 'web', google: 'Source+Code+Pro:wght@400..700' },
  { family: 'IBM Plex Mono', fallback: 'mono', where: 'web', google: 'IBM+Plex+Mono:wght@400;700' },
  { family: 'Cascadia Code', fallback: 'mono', where: 'windows' },
  { family: 'Consolas', fallback: 'mono', where: 'windows' },
  { family: 'Menlo', fallback: 'mono', where: 'mac' },
];

export function suggestionsFor(field: FontField): FontSuggestion[] {
  return field === 'MonoFont' ? MONO : field === 'HeadingFont' ? [...TEXT, ...HEADING_ONLY] : TEXT;
}
export const ALL_SUGGESTIONS = [...TEXT, ...HEADING_ONLY, ...MONO];
export const defaultFallback = (field: FontField): Fallback => (field === 'MonoFont' ? 'mono' : 'sans');

/** "'Source Sans 3', ui-sans-serif" → ["Source Sans 3", "ui-sans-serif"]. */
export function splitStack(value: string): string[] {
  return value.split(',').map((s) => s.trim().replace(/^(['"])(.*)\1$/, '$2').trim()).filter(Boolean);
}

/** A font list as a font and a fallback style, or undefined when it's some other shape (edited as text). */
export function parseStack(value: string, field: FontField): { font: string; fallback: Fallback } | undefined {
  const items = splitStack(value);
  if (!items.length) { return { font: '', fallback: defaultFallback(field) }; }
  const [font, ...rest] = items;
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());
  for (const fb of Object.keys(TAILS) as Fallback[]) {
    const tail = TAILS[fb].filter((t) => t.toLowerCase() !== font.toLowerCase());
    if (same(rest, tail)) { return { font, fallback: fb }; }
  }
  if (rest.length === 1 && GENERIC[rest[0].toLowerCase()]) { return { font, fallback: GENERIC[rest[0].toLowerCase()] }; }
  if (!rest.length) {
    const known = ALL_SUGGESTIONS.find((s) => s.family.toLowerCase() === font.toLowerCase());
    return { font, fallback: GENERIC[font.toLowerCase()] ?? known?.fallback ?? defaultFallback(field) };
  }
  return undefined;
}

/** The webview's copy: a font and a fallback → the font list written to App.razor (single quotes: it sits in an attribute). */
export const FONT_JS = `
  const TAILS = ${JSON.stringify(TAILS)};
  const composeStack = (font, fb) => {
    font = String(font || '').trim().replace(/^(['"])(.*)\\1$/, '$2').trim();
    if (!font) return '';
    const q = /^[a-z-]+$/i.test(font) ? font : "'" + font.replace(/'/g, '') + "'";
    return [q, ...TAILS[fb].filter((t) => t.toLowerCase() !== font.toLowerCase())].join(', ');
  };
`;

/** A Google Fonts stylesheet for these css2 family parameters. */
export function googleHref(params: string[]): string | undefined {
  const uniq = [...new Set(params)];
  return uniq.length ? `https://fonts.googleapis.com/css2?${uniq.map((p) => `family=${p}`).join('&')}&display=swap` : undefined;
}

export interface AppFonts {
  /** Families the app loads: from Google Fonts links and @font-face rules. */
  families: string[];
  /** The Google Fonts stylesheets it links, for the sample to load too. */
  googleHrefs: string[];
}

/** The fonts the app loads, read from App.razor and its own stylesheets (not wwwroot/lib). */
export async function findAppFonts(appPage: vscode.Uri, root: vscode.Uri): Promise<AppFonts> {
  const families = new Set<string>();
  const hrefs = new Set<string>();
  const read = async (u: vscode.Uri) => { try { return new TextDecoder().decode(await vscode.workspace.fs.readFile(u)); } catch { return ''; } };
  const scan = (text: string) => {
    for (const m of text.matchAll(/https?:\/\/fonts\.googleapis\.com\/css2?\?[^"'()\s>]+/g)) {
      const url = m[0].replace(/&amp;/g, '&');
      hrefs.add(url);
      const q = url.slice(url.indexOf('?') + 1);
      for (const part of q.split('&')) {
        const [k, v] = part.split('=');
        if (k !== 'family' || !v) { continue; }
        // css2: family=Open+Sans:wght@400 (one per parameter); css v1: family=Open+Sans:400|Roboto
        for (const f of decodeURIComponent(v).split('|')) { families.add(f.split(':')[0].replace(/\+/g, ' ').trim()); }
      }
    }
    for (const m of text.matchAll(/@font-face\s*\{[^}]*?font-family\s*:\s*(['"]?)([^;'"}]+)\1/gi)) { families.add(m[2].trim()); }
  };
  scan(await read(appPage));
  const rel = new vscode.RelativePattern(root, '{wwwroot,Components,Pages,Shared}/**/*.css');
  const files = await vscode.workspace.findFiles(rel, '{**/wwwroot/lib/**,**/node_modules/**,**/bin/**,**/obj/**}', 60);
  for (const f of files) { scan(await read(f)); }
  return { families: [...families].filter(Boolean), googleHrefs: [...hrefs] };
}

/** Whether a font is safe to use without loading it: a generic family, a system font, or one the app loads. */
export function fontStatus(font: string, app: AppFonts): { ok: boolean; suggestion?: FontSuggestion } {
  const lower = font.toLowerCase();
  const suggestion = ALL_SUGGESTIONS.find((s) => s.family.toLowerCase() === lower);
  if (GENERIC[lower] || /^(ui-|system-ui|-apple-system|blinkmacsystemfont)/.test(lower)) { return { ok: true, suggestion }; }
  if (app.families.some((f) => f.toLowerCase() === lower)) { return { ok: true, suggestion }; }
  if (suggestion && suggestion.where !== 'web') { return { ok: true, suggestion }; }
  return { ok: false, suggestion };
}
