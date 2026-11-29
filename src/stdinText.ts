// The editor's text as izzy's --stdin reads it. izzy 0.1.0-alpha.31 doesn't read standard input as UTF-8 (hand-off
// item 35): a "·" before a tag counts as two characters, so its offsets and columns land too far on. Until it does,
// each character outside ASCII goes in as "_", one for one, which keeps every offset and column the editor's. Text
// izzy copies back from the page (Wrap, Unwrap, Extract, inspect's values) gets its characters back from the page.
// No vscode here, so it can be checked on its own.

const P = '_';

/** Whether the text needs it: any character outside ASCII. */
export const needsAscii = (text: string) => /[^\x00-\x7f]/.test(text);

/** The text with each UTF-16 unit outside ASCII as "_", so offsets and columns stay the same. */
export const asAscii = (text: string) => text.replace(/[^\x00-\x7f]/g, P);

/**
 * A string izzy answered with, its "_"s put back where it copied them from the page: around each "_", the longest
 * stretch of the same line that the ASCII text has, then the page's characters where that stretch had stand-ins.
 */
export function restoreCopied(s: string, original: string, ascii: string): string {
  if (!s.includes(P)) { return s; }
  const out = s.split('');
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== P || out[i] !== P) { continue; }
    let a = i, b = i + 1;
    for (let grown = true; grown;) {
      grown = false;
      if (b < s.length && s[b] !== '\n' && ascii.includes(s.slice(a, b + 1))) { b++; grown = true; }
      if (a > 0 && s[a - 1] !== '\n' && ascii.includes(s.slice(a - 1, b))) { a--; grown = true; }
    }
    const piece = s.slice(a, b);
    // Too little of the page around it to tell a copy from izzy's own "_" (a name it made): leave it.
    if (b - a < s.length && piece.replace(/_/g, '').length < 3) { continue; }
    // The first place on the page where this "_" stood in for a character.
    for (let at = ascii.indexOf(piece); at >= 0; at = ascii.indexOf(piece, at + 1)) {
      if (original[at + i - a] === P) { continue; }
      for (let j = a; j < b; j++) { if (s[j] === P && original[at + j - a] !== P) { out[j] = original[at + j - a]; } }
      break;
    }
  }
  return out.join('');
}

/** Every string in izzy's answer, restored. */
export function restoreAll<T>(value: T, original: string, ascii: string): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') { return restoreCopied(v, original, ascii); }
    if (Array.isArray(v)) { return v.map(walk); }
    if (v && typeof v === 'object') { return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])); }
    return v;
  };
  return walk(value) as T;
}
