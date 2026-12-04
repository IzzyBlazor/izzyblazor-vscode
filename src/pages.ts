// The Project view's Pages group: the app's routed pages arranged by address, and which need sign-in.
// No VS Code types here (routes come from audit.ts's findRoutes), so it can be tested on its own.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** A route as findRoutes gives it: its template, its file and the line of its @page. */
export interface PageRoute { template: string; uri: { fsPath: string }; line: number }

export interface PageNode<R extends PageRoute = PageRoute> {
  /** The address up to here, as the first route under it spells it ("/Account/Manage"). */
  address: string;
  /** The pages at exactly this address (usually one; none for a folder like /Account). */
  routes: R[];
  children: PageNode<R>[];
  /** Pages at and under this address. */
  count: number;
}

/** A {parameter} segment sorts after plain ones: /companies/new before /companies/{id}. */
const order = (a: string, b: string) => {
  const pa = a.includes('{'), pb = b.includes('{');
  return pa !== pb ? (pa ? 1 : -1) : a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
};

/**
 * The routes as a tree of addresses: "/" first, then each first segment, pages under the page or folder their
 * address continues. An address with no page of its own and a single entry under it shows that entry in its place,
 * so /admin/settings isn't under an empty /admin. Segments match without regard to case, as routing does.
 */
export function pageTree<R extends PageRoute>(routes: R[]): PageNode<R>[] {
  type T = { address: string; routes: R[]; kids: Map<string, T> };
  const root: T = { address: '/', routes: [], kids: new Map() };
  for (const r of routes) {
    let t = root, at = '';
    for (const seg of r.template.split('/').filter(Boolean)) {
      at += `/${seg}`;
      const key = seg.toLowerCase();
      let n = t.kids.get(key);
      if (!n) { n = { address: at, routes: [], kids: new Map() }; t.kids.set(key, n); }
      t = n;
    }
    t.routes.push(r);
  }
  const build = (t: T): PageNode<R>[] => [...t.kids.values()]
    .sort((a, b) => order(a.address.slice(a.address.lastIndexOf('/') + 1), b.address.slice(b.address.lastIndexOf('/') + 1)))
    .flatMap((k) => {
      const children = build(k);
      if (!k.routes.length && children.length === 1) { return children; }
      return [{ address: k.address, routes: k.routes, children, count: k.routes.length + children.reduce((n, c) => n + c.count, 0) }];
    });
  const top = build(root);
  return root.routes.length ? [{ address: '/', routes: root.routes, children: [], count: root.routes.length }, ...top] : top;
}

/** The address as shown under its parent: "/{id}" under "/companies", the whole address at the top. */
export function shortAddress(address: string, parent?: string): string {
  if (!parent || parent === '/') { return address; }
  return address.toLowerCase().startsWith(parent.toLowerCase() + '/') ? address.slice(parent.length) : address;
}

/** An address as a row shows it: `{Id:int}` as `{Id}`, `{slug?}` and `{*rest}` kept as they are. */
export function plainAddress(address: string): string {
  return address.replace(/\{(\*{0,2}[A-Za-z_]\w*)(?::[^}?]*)?(\?)?\}/g, '{$1$2}');
}

/** "MyNewPage" as "My New Page", "LoginWith2fa" as "Login With 2fa". */
function words(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
}

/**
 * What a page is called: the text of its <PageTitle> or <AppTitle> when it's written out ("Deals", "Log in"),
 * else its file's name in words, or its folder's for an Index.razor ("My New Page", "Companies").
 */
export function pageTitle(file: string, text: string): string {
  const m = /<(PageTitle|AppTitle)\b[^>]*>([\s\S]*?)<\/\1>/.exec(text);
  const written = m?.[2].replace(/@\*[\s\S]*?\*@/g, '').trim();
  if (written && !written.includes('@') && !written.includes('<')) {
    const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
    return written.replace(/\s+/g, ' ').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+);/g, (e, n: string) =>
      n.startsWith('#') ? String.fromCharCode(Number(n.slice(1))) : entities[n] ?? e);
  }
  const base = path.basename(file, '.razor');
  return words(base === 'Index' ? path.basename(path.dirname(file)) : base);
}

/** A folder row's name: its address's last part ("/admin/settings" is Settings), first letter capitalized. */
export function folderTitle(address: string): string {
  const last = address.split('/').filter(Boolean).pop() ?? address;
  return words(last.charAt(0).toUpperCase() + last.slice(1)).replace(/-/g, ' ');
}

/** The page's file as the row describes it: its path in the app, without the usual Components/Pages folders. */
export function pageFile(file: string, appRoot: string): string {
  const rel = path.relative(appRoot, file).split(path.sep).join('/');
  return rel.replace(/^(Components\/)?Pages\//, '').replace(/^Components\//, '');
}

const AUTHORIZE = /@attribute\s*\[\s*(?:Microsoft\.AspNetCore\.Authorization\.)?Authorize\b/;
const ANONYMOUS = /@attribute\s*\[\s*(?:Microsoft\.AspNetCore\.Authorization\.)?AllowAnonymous\b/;

/**
 * Whether a page needs sign-in: [Authorize] on the page, or in an _Imports.razor in its folder or one above it
 * inside the app (as Identity's Account/Manage pages have), unless the page says [AllowAnonymous].
 * `read` is the file's text ('' when it can't be read); `imports` caches each folder's answer.
 */
export function needsSignIn(file: string, text: string, appRoot: string, imports = new Map<string, boolean>(), read = readOrEmpty): boolean {
  if (ANONYMOUS.test(text)) { return false; }
  if (AUTHORIZE.test(text)) { return true; }
  const root = path.resolve(appRoot);
  for (let dir = path.dirname(path.resolve(file)); dir.startsWith(root); dir = path.dirname(dir)) {
    let hit = imports.get(dir);
    if (hit === undefined) { hit = AUTHORIZE.test(read(path.join(dir, '_Imports.razor'))); imports.set(dir, hit); }
    if (hit) { return true; }
    if (dir === root || path.dirname(dir) === dir) { break; }
  }
  return false;
}

function readOrEmpty(file: string): string {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}
