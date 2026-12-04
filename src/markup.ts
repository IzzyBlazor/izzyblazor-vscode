// Reading Razor markup just enough to know whether a position is inside a tag's attributes, where inserting
// another tag would break the page (Home.razor(10,10): error RZ1035: Missing close angle for tag helper).
// No VS Code types here, so it can be tested on its own.

export interface OpenTag {
  /** The tag's name, such as CardBody. */
  name: string;
  /** Offset of its `<`. */
  start: number;
  /** Offset just after its closing `>` (the text's length if it never closes). */
  end: number;
}

/**
 * The tag whose attributes `offset` falls inside, if any: after `<Name` and before the `>` that ends it.
 * Quotes, @(...) and lambdas (f => f.Date) inside attribute values don't end the tag. Razor and HTML
 * comments are skipped. A position on the `<` itself is outside the tag (inserting there puts the new tag
 * before it).
 */
export function tagAt(text: string, offset: number): OpenTag | undefined {
  let i = 0;
  while (i < text.length && i < offset) {
    // Comments: @* ... *@ and <!-- ... -->.
    if (text.startsWith('@*', i)) { const e = text.indexOf('*@', i + 2); i = e < 0 ? text.length : e + 2; continue; }
    if (text.startsWith('<!--', i)) { const e = text.indexOf('-->', i + 4); i = e < 0 ? text.length : e + 3; continue; }
    // A tag starts with < and a letter (or / for a closing tag). "a < b" in an @if isn't one.
    if (text[i] === '<' && /[A-Za-z/]/.test(text[i + 1] ?? '')) {
      const start = i;
      const name = /^<\/?([A-Za-z_][\w.:-]*)/.exec(text.slice(i, i + 200))?.[1] ?? '';
      const end = tagEnd(text, i + 1);
      if (offset > start && offset < end) { return { name, start, end }; }
      i = end;
      continue;
    }
    i++;
  }
  return undefined;
}

/** The offset just after the `>` that closes a tag whose `<` is at from - 1. */
function tagEnd(text: string, from: number): number {
  let quote: string | null = null;
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) { quote = null; } continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(' || c === '{' || c === '[') { depth++; continue; }
    if ((c === ')' || c === '}' || c === ']') && depth > 0) { depth--; continue; }
    if (c === '>' && depth === 0 && text[i - 1] !== '=') { return i + 1; }
    if (c === '<' && depth === 0 && /[A-Za-z/]/.test(text[i + 1] ?? '')) { return i; } // never closed: stop at the next tag
  }
  return text.length;
}

export interface Ancestor { name: string; start: number }

/**
 * The component tags that enclose `offset`, outermost first: for a DataGrid inside a Column inside a
 * Container, [Container, Column]. Only PascalCase tags count (components and their named child content,
 * such as <Columns>); HTML elements and self-closing tags are skipped. Mismatched closing tags are tolerated.
 */
export function ancestors(text: string, offset: number): Ancestor[] {
  const stack: Ancestor[] = [];
  let i = 0;
  while (i < text.length && i < offset) {
    if (text.startsWith('@*', i)) { const e = text.indexOf('*@', i + 2); i = e < 0 ? text.length : e + 2; continue; }
    if (text.startsWith('<!--', i)) { const e = text.indexOf('-->', i + 4); i = e < 0 ? text.length : e + 3; continue; }
    // A tag starts with < and a letter (or / for a closing tag). An opening one right after a name is a type
    // argument, not a parent: `@inject ILogger<Login> Logger`, `List<Contact>` in code. A closing tag can follow
    // text (`Log in</PageTitle>`).
    if (text[i] === '<' && /[A-Za-z/]/.test(text[i + 1] ?? '') && (text[i + 1] === '/' || !/\w/.test(text[i - 1] ?? ''))) {
      const start = i;
      const closing = text[i + 1] === '/';
      const name = /^<\/?([A-Za-z_][\w.:-]*)/.exec(text.slice(i, i + 200))?.[1] ?? '';
      const end = tagEnd(text, i + 1);
      if (end > offset && !closing) { break; } // the tag offset sits in (or starts) isn't its own ancestor
      const selfClosing = /\/\s*>$/.test(text.slice(Math.max(start, end - 3), end));
      if (/^[A-Z]/.test(name)) {
        if (closing) {
          const at = stack.map((a) => a.name).lastIndexOf(name);
          if (at >= 0) { stack.length = at; }
        } else if (!selfClosing) {
          stack.push({ name, start });
        }
      }
      i = end;
      continue;
    }
    i++;
  }
  return stack;
}

/**
 * Where the tag `<name` is: at `near` if it starts there, else the start of `<name` nearest to it (an edit moved
 * it), skipping comments. Undefined when the page has no such tag any more.
 */
export function findTag(text: string, name: string, near: number): number | undefined {
  const at = (i: number) => text.startsWith('<' + name, i) && !/[\w.:-]/.test(text[i + name.length + 1] ?? '');
  if (at(near)) { return near; }
  let best: number | undefined;
  const re = new RegExp('<' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w.:-])', 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (inComment(text, m.index)) { continue; }
    if (best === undefined || Math.abs(m.index - near) < Math.abs(best - near)) { best = m.index; }
  }
  return best;
}

function inComment(text: string, offset: number): boolean {
  const r = text.lastIndexOf('@*', offset), re = r < 0 ? -1 : text.indexOf('*@', r + 2);
  if (r >= 0 && (re < 0 || re > offset)) { return true; }
  const h = text.lastIndexOf('<!--', offset), he = h < 0 ? -1 : text.indexOf('-->', h + 4);
  return h >= 0 && (he < 0 || he > offset);
}
