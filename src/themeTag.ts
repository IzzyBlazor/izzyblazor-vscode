// The app's theme tag, `<IzzyTheme … />` in App.razor's <head>: finding it, reading its attributes, and the
// text edits that set or remove one. No VS Code types here, so it can be tested on its own.

export interface ThemeAttr {
  name: string;
  /** The value as written, without quotes; '' for a bare attribute. */
  value: string;
  /** Offsets of the whole attribute, from its name to the end of its value (closing quote included). */
  start: number;
  end: number;
  /** Offsets of the value inside its quotes (valueStart === valueEnd for a bare attribute). */
  valueStart: number;
  valueEnd: number;
  /** A C# expression (`@x`, `@(...)`): shown, not edited. */
  expression: boolean;
}

export interface ThemeTag {
  start: number;
  /** Offset just after the tag's closing `>`. */
  end: number;
  selfClosing: boolean;
  attrs: ThemeAttr[];
}

export interface TextEdit { start: number; end: number; text: string }

/** Comments become spaces, so offsets stay the same and a commented-out tag isn't found. */
function blankComments(text: string): string {
  return text.replace(/@\*[\s\S]*?\*@|<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** The <head> element's content range, or undefined when the page has none. */
export function headRange(text: string): { start: number; end: number } | undefined {
  const plain = blankComments(text);
  const open = /<head(\s[^>]*)?>/i.exec(plain);
  if (!open) { return undefined; }
  const start = open.index + open[0].length;
  const close = plain.indexOf('</head>', start);
  return { start, end: close < 0 ? plain.length : close };
}

/** The offset just after the `>` that closes a tag starting at `from` (quotes and @(...) don't end it). */
function tagEnd(text: string, from: number): number {
  let quote: string | null = null;
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) { quote = null; } continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(' || c === '{' || c === '[') { depth++; continue; }
    if ((c === ')' || c === '}' || c === ']') && depth > 0) { depth--; continue; }
    if (c === '>' && depth === 0) { return i + 1; }
  }
  return text.length;
}

/** The first `<IzzyTheme>` tag in the page's <head> (the app's theme), or undefined. */
export function findThemeTag(text: string): ThemeTag | undefined {
  const head = headRange(text);
  if (!head) { return undefined; }
  const plain = blankComments(text);
  const re = /<IzzyTheme(?=[\s/>])/g;
  re.lastIndex = head.start;
  const m = re.exec(plain);
  if (!m || m.index >= head.end) { return undefined; }
  const start = m.index;
  const end = tagEnd(text, start + '<IzzyTheme'.length);
  const inner = text.slice(start + '<IzzyTheme'.length, end - 1);
  const selfClosing = /\/\s*$/.test(inner);
  const attrs: ThemeAttr[] = [];
  const base = start + '<IzzyTheme'.length;
  const attrRe = /([@A-Za-z_][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(@\([^)]*\)|[^\s"'>/]+)))?/g;
  let a: RegExpExecArray | null;
  while ((a = attrRe.exec(inner))) {
    const name = a[1];
    const raw = a[2] ?? a[3] ?? a[4];
    const value = raw ?? '';
    const aStart = base + a.index;
    const aEnd = aStart + a[0].length;
    let valueStart = aEnd, valueEnd = aEnd;
    if (raw !== undefined) {
      const quoted = a[2] !== undefined || a[3] !== undefined;
      valueEnd = quoted ? aEnd - 1 : aEnd;
      valueStart = valueEnd - raw.length;
    }
    attrs.push({ name, value, start: aStart, end: aEnd, valueStart, valueEnd, expression: /^@/.test(value) || name.startsWith('@') });
  }
  return { start, end, selfClosing, attrs };
}

/** The edit that sets `name` to `written` on the tag: the value replaced, or the attribute added at the end. */
export function setAttrEdit(text: string, tag: ThemeTag, name: string, written: string): TextEdit {
  const quoted = written.replace(/"/g, '&quot;');
  const have = tag.attrs.find((a) => a.name === name);
  if (have) {
    if (have.valueStart === have.valueEnd && have.end === have.valueEnd && !text.slice(have.start, have.end).includes('=')) {
      return { start: have.start, end: have.end, text: `${name}="${quoted}"` };
    }
    return { start: have.valueStart, end: have.valueEnd, text: quoted };
  }
  // Before the closing `/>` or `>`, after the last attribute (keeping a multi-line tag's layout).
  const closeLen = tag.selfClosing ? 2 : 1;
  let at = tag.end - closeLen;
  while (at > tag.start && /\s/.test(text[at - 1])) { at--; }
  if (tag.selfClosing && text[at - 1] === '/') { at--; while (at > tag.start && /\s/.test(text[at - 1])) { at--; } }
  const last = tag.attrs.at(-1);
  // A multi-line tag: one attribute per line, lined up with the last one.
  if (last && text.slice(tag.start, last.start).includes('\n')) {
    const lineStart = text.lastIndexOf('\n', last.start) + 1;
    const indent = /^\s*/.exec(text.slice(lineStart, last.start))?.[0] ?? '';
    return { start: at, end: at, text: `\n${indent}${name}="${quoted}"` };
  }
  return { start: at, end: at, text: ` ${name}="${quoted}"` };
}

/** The edit that removes `name` from the tag (with the space before it), or undefined when it isn't set. */
export function unsetAttrEdit(text: string, tag: ThemeTag, name: string): TextEdit | undefined {
  const have = tag.attrs.find((a) => a.name === name);
  if (!have) { return undefined; }
  let start = have.start;
  while (start > tag.start && /[ \t]/.test(text[start - 1])) { start--; }
  // A whole line of its own: take the line break too.
  if (text[start - 1] === '\n') {
    let s = start - 1;
    if (text[s - 1] === '\r') { s--; }
    const rest = text.slice(have.end).match(/^[ \t]*/)?.[0] ?? '';
    const after = text[have.end + rest.length];
    if (after === '\n' || after === '\r' || after === '/' || after === '>') { return { start: s, end: have.end, text: '' }; }
  }
  return { start, end: have.end, text: '' };
}

/**
 * Every setting off the tag at once (Reset All), as one edit of the tag's text: what's left is `<IzzyTheme />`, or
 * the settings written as C# (`@x`), which are code and stay. `kept` names those. Undefined when there's nothing to take off.
 */
export function resetAllEdit(text: string, tag: ThemeTag): { edit: TextEdit; removed: string[]; kept: string[] } | undefined {
  const removed = tag.attrs.filter((a) => !a.expression).map((a) => a.name);
  if (!removed.length) { return undefined; }
  let tagText = text.slice(tag.start, tag.end);
  // From the last attribute back, so the earlier offsets still hold; each as Reset takes it off.
  for (const a of [...tag.attrs].filter((x) => !x.expression).sort((x, y) => y.start - x.start)) {
    const one = unsetAttrEdit(text, tag, a.name);
    if (!one) { continue; }
    tagText = tagText.slice(0, one.start - tag.start) + tagText.slice(one.end - tag.start);
  }
  return { edit: { start: tag.start, end: tag.end, text: tagText }, removed, kept: tag.attrs.filter((a) => a.expression).map((a) => a.name) };
}

/** Where a new `<IzzyTheme />` (or another head tag) goes: before <HeadOutlet>, else at the end of <head>, on its own line. */
export function addTagEdit(text: string, tag = '<IzzyTheme />'): TextEdit | undefined {
  const head = headRange(text);
  if (!head) { return undefined; }
  const plain = blankComments(text);
  const outlet = plain.slice(head.start, head.end).search(/<HeadOutlet[\s/>]/);
  const before = outlet >= 0 ? head.start + outlet : head.end;
  const lineStart = text.lastIndexOf('\n', before - 1) + 1;
  const onOwnLine = /^\s*$/.test(text.slice(lineStart, before));
  if (onOwnLine) {
    const indent = text.slice(lineStart, before);
    const nl = text.includes('\r\n') ? '\r\n' : '\n';
    // At </head>, line up with the line above (the head's last element).
    const prevStart = text.lastIndexOf('\n', lineStart - 2) + 1;
    const prev = /^[ \t]*/.exec(text.slice(prevStart, lineStart))?.[0] ?? '';
    const inner = outlet >= 0 ? indent : (prevStart >= head.start ? prev : indent + '    ');
    return { start: lineStart, end: lineStart, text: `${inner}${tag}${nl}` };
  }
  return { start: before, end: before, text: tag };
}
