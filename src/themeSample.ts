// The Theme page's sample: izzy's own (`izzy theme sample`), a small project tracker drawn with the library's
// components, in sections (shell, type, color, actions, forms, data, navigation, feedback). Served at 127.0.0.1
// with the library's stylesheets and fonts under /assets/ and the page script, which applies theme changes (the
// <head> that `izzy theme vars` gives) and measures contrast.
import { promises as fs } from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { PAGE_SCRIPT, PAGE_SCRIPT_PATH } from './framing';

export interface SampleServer {
  /** The page's address, ending in /. Its stylesheets are under `${url}assets/`. */
  url: string;
  /** The page to serve, and the folder its stylesheets and fonts come from (izzy's `assets`). */
  setPage(html: string, assets: string): void;
  /**
   * The theme's <head> (`izzy theme vars`), served in place of the page's own: with `?scheme=light|dark` on the
   * address too, the page's first paint is already the theme the frame shows, with no flash of another.
   */
  setHead(head: string | undefined): void;
  close(): void;
}

const TYPES: Record<string, string> = { '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.js': 'text/javascript' };

/**
 * The page with the page script added at the end of its <head>: after the meta tags and style IzzyTheme writes,
 * so a theme kept through a reload replaces them rather than being added before them.
 */
export function withPageScript(html: string): string {
  const tag = `<script src="${PAGE_SCRIPT_PATH}"></script>`;
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${tag}</head>`) : tag + html;
}

/** The page with IzzyTheme's meta tags and style replaced by `head`, and the scheme on <html> (it beats the theme's). */
export function themedPage(html: string, head: string | undefined, scheme: string | undefined): string {
  let out = html;
  if (head !== undefined) {
    out = out.replace(/<meta name="ib-[^"]*"[^>]*>\s*/gi, '').replace(/<style data-ib-theme-style[^>]*>[\s\S]*?<\/style>\s*/gi, '');
    out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${head}</head>`) : head + out;
  }
  if (scheme === 'light' || scheme === 'dark') { out = out.replace(/<html\b/i, `<html data-ib-color-scheme="${scheme}"`); }
  out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${INERT}</head>`) : INERT + out;
  return withPageScript(out);
}

/**
 * The sample is for looking at the theme: its links and forms lead nowhere, and following one left the frame blank.
 * They keep their hover and focus styles, but don't go anywhere. Only the sample: the app's preview keeps its links.
 */
export const INERT = `<script>(() => {
  const stop = (e) => { if (e.target.closest && e.target.closest('a[href], area[href]')) e.preventDefault(); };
  document.addEventListener('click', stop, true);
  document.addEventListener('auxclick', stop, true);
  document.addEventListener('submit', (e) => e.preventDefault(), true);
})();</script>`;

export function startSampleServer(): Promise<SampleServer> {
  let html = '<!DOCTYPE html><title>Theme sample</title>';
  let head: string | undefined;
  let assets: string | undefined;
  const server = http.createServer(async (req, res) => {
    const [url, query] = (req.url ?? '/').split('?');
    if (url === PAGE_SCRIPT_PATH) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE_SCRIPT); return; }
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(themedPage(html, head, new URLSearchParams(query ?? '').get('scheme') ?? undefined));
      return;
    }
    if (url.startsWith('/assets/') && assets) {
      const root = path.resolve(assets);
      // The font preload IzzyTheme writes names the app's path (_content/IzzyBlazor.Core/fonts/...): the same
      // files are in assets itself (hand-off item 29).
      const rel = decodeURIComponent(url.slice(8)).replace(/^_content\/[^/]+\//, '');
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
      try {
        const body = await fs.readFile(file);
        res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'max-age=3600' });
        res.end(body);
      } catch { res.writeHead(404); res.end(); }
      return;
    }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as import('node:net').AddressInfo).port;
      resolve({
        url: `http://127.0.0.1:${port}/`,
        setPage: (page, dir) => { html = page; assets = dir; head = undefined; },
        setHead: (h) => { head = h; },
        close: () => server.close(),
      });
    });
  });
}
