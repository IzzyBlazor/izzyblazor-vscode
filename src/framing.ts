// A local relay between the preview panel and the running app. ASP.NET Core adds X-Frame-Options: SAMEORIGIN
// to every response that issues an antiforgery token (any page with a Blazor form), and a CSP frame-ancestors
// rule can do the same; either keeps the page out of the preview's frame. The relay passes everything through
// unchanged except those headers, and keeps redirects pointing at itself. Only the preview uses it: the app
// and "Open in Browser" are untouched. No VS Code types, so it can be tested on its own.
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import * as tls from 'node:tls';

export interface Relay {
  url: string;
  close(): void;
  /** Preview as (izzy preview): the headers sent with every request to the app, the WebSocket's included; undefined sends none (Me). */
  setPersona(p: PersonaHeaders | undefined): void;
}

/** Who the app shows its pages as: izzy's header names (`izzy preview --json`), the persona's `as`, and the app's token. */
export interface PersonaHeaders { header: string; as: string; tokenHeader: string; token: string }

/**
 * What the app said about a page it answered: `as`, its X-Izzy-Preview (who it showed the page as; null when it
 * didn't say), or `refused`, the app's "Preview refused: …" sentence.
 */
export interface PageAnswer { as: string | null; refused?: string; asked: string | undefined }


/** Served by the relay itself (same origin as the page, so an app's own CSP still allows it) and added to each
 *  HTML page. It lets the preview reload the page in place when dotnet watch applies a change (keeping the
 *  scroll position), and tells the preview which page is showing as you click around. */
export const PAGE_SCRIPT_PATH = '/__izzy/preview.js';
export const PAGE_SCRIPT = `(() => {
  if (window.__izzyPreview || window.parent === window) return;
  window.__izzyPreview = true;
  const key = 'izzy-preview-scroll';
  const here = () => location.pathname + location.search;
  // WebAssembly components get their changes from dotnet watch's own socket; reloading would load the old code.
  const wasm = () => performance.getEntriesByType('resource').some((e) => /\\/_framework\\/dotnet(\\.[\\w-]+)?\\.js/.test(e.name));
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || e.data.izzy !== 'reload') return;
    window.parent.postMessage({ izzy: 'reloading', skipped: wasm() }, '*');
    if (wasm()) return;
    try { sessionStorage.setItem(key, JSON.stringify({ at: here(), y: scrollY })); } catch {}
    location.reload();
  });
  const restore = () => {
    try {
      const s = JSON.parse(sessionStorage.getItem(key) || 'null');
      sessionStorage.removeItem(key);
      if (s && s.at === here()) scrollTo(0, s.y);
    } catch {}
  };
  // Theme edits from the Theme page, shown before App.razor is saved: data-ib-* attributes and --ib-* variables
  // on <html> (an attribute beats the IzzyTheme tag). Whatever was there before is put back on the next change.
  const el = document.documentElement;
  let undo = [];
  const applyTheme = (t) => {
    for (const u of undo.reverse()) u();
    undo = [];
    if (!t) return;
    for (const [k, v] of Object.entries(t.attrs || {})) {
      const had = el.getAttribute(k);
      el.setAttribute(k, v);
      undo.push(() => had === null ? el.removeAttribute(k) : el.setAttribute(k, had));
    }
    for (const [k, v] of Object.entries(t.vars || {})) {
      const had = el.style.getPropertyValue(k);
      el.style.setProperty(k, v);
      undo.push(() => had ? el.style.setProperty(k, had) : el.style.removeProperty(k));
    }
    // What IzzyTheme writes into <head> (izzy theme vars: the ib-* meta tags and the theme's style block), in
    // place of the page's own. The stylesheet matches the meta tags, so this restyles the page without a reload.
    if (typeof t.head === 'string' && document.head) {
      const old = [...document.head.querySelectorAll('meta[name^="ib-"], style[data-ib-theme-style]')];
      const tpl = document.createElement('template');
      tpl.innerHTML = t.head;
      const added = [...tpl.content.children];
      for (const n of added) document.head.insertBefore(n, old[0] || null);
      for (const o of old) o.remove();
      undo.push(() => { for (const n of added) n.remove(); for (const o of old) document.head.appendChild(o); });
    }
    // Font stylesheets to show picked web fonts (the sample only). Kept once loaded, so fonts don't flicker.
    for (const href of t.links || []) {
      if ([...document.querySelectorAll('link[data-izzy-font]')].some((l) => l.getAttribute('href') === href)) continue;
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = href; l.setAttribute('data-izzy-font', '');
      (document.head || el).appendChild(l);
    }
  };
  // A view on the Theme page names its frame "izzy-theme:<json>" with the scheme and theme it shows. The name
  // survives reloads, so they're applied here, before the page draws (no flash of the app's own scheme), and
  // kept if the app's own script sets them back.
  let forced = null;
  try { if (window.name.startsWith('izzy-theme:')) forced = JSON.parse(window.name.slice(11)); } catch {}
  if (forced) applyTheme(forced);
  new MutationObserver(() => {
    for (const [k, v] of Object.entries((forced && forced.attrs) || {})) if (el.getAttribute(k) !== v) el.setAttribute(k, v);
  }).observe(el, { attributes: true });
  // The colors the page really uses, read back in sRGB: a canvas resolves light-dark(), oklch() and the rest.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  const rgb = (...layers) => {
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, 1, 1);
    for (const c of layers) { cx.fillStyle = '#fff'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); }
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  };
  // Every color in one pass: the probe elements are made first and added to the page once, then read. Reading
  // one at a time made the page restyle for each (about 750 ms on the theme sample, which held up its paint).
  // The fallback the page's stylesheets give a variable: what follows the comma in the first var(<name>, …).
  let sheetText = '';
  const fallbacks = {};
  const fallbackOf = (t) => {
    if (t in fallbacks) return fallbacks[t];
    if (!sheetText) {
      for (const s of Array.from(document.styleSheets)) { try { sheetText += Array.from(s.cssRules, (r) => r.cssText).join(''); } catch (_) { /* another origin */ } }
    }
    const key = 'var(' + t + ',', at = sheetText.indexOf(key);
    let f = null;
    if (at >= 0) {
      let depth = 1, i = at + key.length;
      for (; i < sheetText.length && depth; i++) { const ch = sheetText[i]; if (ch === '(') depth++; else if (ch === ')') depth--; }
      f = sheetText.slice(at + key.length, i - 1).trim() || null;
    }
    return (fallbacks[t] = f);
  };
  const measure = (pairs, probes, colors) => {
    const box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:absolute;left:-10000px;top:0;width:1px;height:1px;overflow:hidden';
    const NONE = 'rgb(1, 2, 3)';
    const make = (token, host) => {
      const d = document.createElement('div');
      d.style.color = 'var(' + token + ', ' + NONE + ')';
      (host || box).appendChild(d);
      return d;
    };
    const pairEls = (pairs || []).map((p) => ({ p, fg: make(p.fg), bg: make(p.bg) }));
    const colorEls = (colors || []).map((t) => ({ t, d: make(t) }));
    const probeEls = (probes || []).map((p) => {
      const host = document.createElement('div');
      host.setAttribute(p.attr, p.value);
      box.appendChild(host);
      return { p, d: make(p.token, host) };
    });
    (document.body || el).appendChild(box);
    const read = (d) => { const c = getComputedStyle(d).color; return c === NONE ? null : c; };
    const out = { pairs: [], probes: [], colors: {} };
    // Colors by name, as the page draws them (the Appearance page's Colors tab).
    // A color the library leaves unset (the halo, the selected row's fill…) is drawn from the fallback its
    // stylesheets give it, var(--ib-color-halo, color-mix(…)); a see-through one over the page's background.
    const page = getComputedStyle(document.body || el).backgroundColor;
    const unset = colorEls.filter(({ t, d }) => !read(d) && fallbackOf(t));
    for (const { t, d } of unset) d.style.color = fallbackOf(t);
    for (const { t, d } of colorEls) { const c = read(d); out.colors[t] = c ? rgb(page, c) : null; }
    for (const { p, fg, bg } of pairEls) {
      const f = read(fg), b = read(bg);
      if (!f || !b) continue;
      out.pairs.push({ id: p.id, fg: rgb(b, f), bg: rgb(b) });
    }
    for (const { p, d } of probeEls) { const c = read(d); out.probes.push({ attr: p.attr, value: p.value, color: c ? rgb(c) : null }); }
    box.remove();
    return out;
  };
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data) return;
    // The Appearance page's Jump to: one of the sample's sections to the top.
    if (e.data.izzy === 'scrollTo') {
      const s = document.querySelector('[data-izzy-section="' + CSS.escape(String(e.data.section)) + '"]');
      // Some room above its heading, so it doesn't sit against the frame's top.
      if (s) window.scrollTo({ top: Math.max(0, s.getBoundingClientRect().top + window.scrollY - 24), behavior: 'smooth' });
      return;
    }
    if (e.data.izzy === 'theme') {
      if (e.data.keep) {
        // A Theme page view: remember the theme in window.name, which outlives the reloads hot reload causes.
        forced = e.data.theme || { attrs: {}, vars: {} };
        try { window.name = 'izzy-theme:' + JSON.stringify(forced); } catch {}
      }
      applyTheme(e.data.theme);
      if (!e.data.measure) return;
      // After the page has painted the new theme (measuring brings the styles up to date, which would hold the
      // paint up). Not requestAnimationFrame: it doesn't run in a frame that's scrolled out of view.
      setTimeout(() => {
        try { window.parent.postMessage({ izzy: 'measured', scheme: e.data.scheme, ...measure(e.data.measure.pairs, e.data.measure.probes, e.data.measure.colors) }, '*'); }
        catch (err) { window.parent.postMessage({ izzy: 'measured', scheme: e.data.scheme, error: String(err) }, '*'); }
      }, 60);
    }
  });
  // A link that leaves the app opens in the browser: most sites refuse to load in a frame, which left it blank.
  // On window, after the page's own handlers, so a link the app handles itself stays the app's.
  const leave = (e) => {
    if (e.defaultPrevented || e.button > 1) return;
    const a = e.composedPath().find((n) => n.localName === 'a' && n.getAttribute('href'));
    if (!a) return;
    let to;
    try { to = new URL(a.getAttribute('href'), document.baseURI); } catch { return; }
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(to.protocol) || to.origin === location.origin) return;
    e.preventDefault();
    window.parent.postMessage({ izzy: 'external', url: to.href }, '*');
  };
  addEventListener('click', leave);
  addEventListener('auxclick', leave);
  let last = '';
  const report = () => { const at = here(); if (at !== last) { last = at; window.parent.postMessage({ izzy: 'location', path: at }, '*'); } };
  addEventListener('load', () => { restore(); report(); });
  // Blazor's enhanced navigation changes pages without a load event.
  setInterval(report, 500);
  report();
})();`;

export function startRelay(target: string, log: (line: string) => void = () => undefined, onPage: (a: PageAnswer) => void = () => undefined): Promise<Relay> {
  const to = new URL(target);
  let persona: PersonaHeaders | undefined;
  // A page, not a part of one: the frame's own load (or Blazor's enhanced navigation, a fetch for HTML).
  const isPage = (req: http.IncomingMessage) => {
    const dest = req.headers['sec-fetch-dest'];
    return dest === 'iframe' || dest === 'document' || (req.method === 'GET' && (!dest || dest === 'empty') && /text\/html/.test(String(req.headers.accept ?? '')));
  };
  const secure = to.protocol === 'https:';
  const port = Number(to.port) || (secure ? 443 : 80);
  let self = '';
  let told = false;

  const server = http.createServer((req, res) => {
    if (req.url === PAGE_SCRIPT_PATH) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      res.end(PAGE_SCRIPT);
      return;
    }
    const headers: http.OutgoingHttpHeaders = { ...req.headers, host: to.host };
    // Only the app's origin gets them: the relay talks to nothing else.
    if (persona) { headers[persona.header.toLowerCase()] = persona.as; headers[persona.tokenHeader.toLowerCase()] = persona.token; }
    const asked = persona?.as;
    // Uncompressed responses, so the page script can be added to HTML. Local traffic: no cost worth noting.
    delete headers['accept-encoding'];
    for (const h of ['origin', 'referer'] as const) {
      if (typeof headers[h] === 'string') { headers[h] = (headers[h] as string).replace(self, to.origin); }
    }
    const upstream = (secure ? https : http).request(
      { host: to.hostname, port, method: req.method, path: req.url, headers, rejectUnauthorized: false },
      (up) => {
        const out: http.OutgoingHttpHeaders = { ...up.headers };
        const status = up.statusCode ?? 502;
        // The app's refusal of the persona: one plain-text line, "Preview refused: …".
        if (asked && status === 400 && /^text\/plain/i.test(String(out['content-type'] ?? ''))) {
          const chunks: Buffer[] = [];
          up.on('data', (c: Buffer) => chunks.push(c));
          up.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            const line = /^\s*(Preview refused:.*)/.exec(text)?.[1];
            if (line) { onPage({ as: null, refused: line.trim(), asked }); }
            res.writeHead(status, up.statusMessage, out);
            res.end(text);
          });
          return;
        }
        if (isPage(req) && (status < 300 || status >= 400)) {
          const said = out['x-izzy-preview'];
          onPage({ as: typeof said === 'string' ? said : null, asked });
        }
        if (out['x-frame-options']) {
          delete out['x-frame-options'];
          if (!told) { told = true; log('Preview: removed X-Frame-Options (added by antiforgery) so pages show in the Preview.'); }
        }
        const csp = out['content-security-policy'];
        if (typeof csp === 'string' && /frame-ancestors/i.test(csp)) {
          out['content-security-policy'] = csp.split(';').filter((d) => !/^\s*frame-ancestors/i.test(d)).join(';');
        }
        if (typeof out.location === 'string') { out.location = out.location.replace(to.origin, self); }
        // The panel frames the app from another site, so the browser withholds SameSite=Strict and Lax cookies:
        // the antiforgery cookie on a form post, the sign-in cookie on every page. Make them framable cookies
        // (SameSite=None, Secure, and Partitioned so they stay apart from the person's own browsing).
        const cookies = out['set-cookie'];
        if (cookies) { out['set-cookie'] = (Array.isArray(cookies) ? cookies : [String(cookies)]).map(framableCookie); }
        // Pages (a GET, or a form post that answers with one) get the page script and the relay's address.
        const html = /^text\/html/i.test(String(out['content-type'] ?? '')) && !out['content-encoding'] && req.method !== 'HEAD';
        if (!html) {
          res.writeHead(up.statusCode ?? 502, up.statusMessage, out);
          up.pipe(res);
          return;
        }
        const chunks: Buffer[] = [];
        up.on('data', (c: Buffer) => chunks.push(c));
        up.on('end', () => {
          // A page rendered on the server builds whole addresses from the request's host, which is the app's own
          // (NavigationManager: SuperCRM's ?dialog= links). Following one would leave the relay, and with it the
          // sign-in and the frame-blocking headers taken off: the frame went blank. Point them at the relay.
          const body = addPageScript(Buffer.concat(chunks).toString('utf8').split(to.origin).join(self));
          delete out['content-length'];
          delete out['transfer-encoding'];
          out['content-length'] = String(Buffer.byteLength(body));
          res.writeHead(up.statusCode ?? 502, up.statusMessage, out);
          res.end(body);
        });
        up.on('error', () => res.destroy());
      },
    );
    upstream.on('error', (e) => {
      if (!res.headersSent) { res.writeHead(502, { 'content-type': 'text/plain' }); }
      res.end(`The Preview couldn't reach your app at ${to.origin}: ${e.message.replace(/\.$/, '')}. Check that the app is still running, then reload.`);
    });
    req.pipe(upstream);
  });

  // WebSockets (Blazor Server's circuit): pass the upgrade and both directions through as they are.
  server.on('upgrade', (req, socket, head) => {
    const up = secure
      ? tls.connect({ host: to.hostname, port, rejectUnauthorized: false, servername: to.hostname })
      : net.connect({ host: to.hostname, port });
    up.on('connect', () => undefined);
    const ready = secure ? 'secureConnect' : 'connect';
    up.once(ready, () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        let value = req.rawHeaders[i + 1];
        if (/^host$/i.test(name)) { value = to.host; }
        if (/^origin$/i.test(name)) { value = value.replace(self, to.origin); }
        lines.push(`${name}: ${value}`);
      }
      if (persona) { lines.push(`${persona.header}: ${persona.as}`, `${persona.tokenHeader}: ${persona.token}`); }
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head?.length) { up.write(head); }
      up.pipe(socket);
      socket.pipe(up);
    });
    const end = () => { socket.destroy(); up.destroy(); };
    up.on('error', end);
    socket.on('error', end);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const a = server.address() as net.AddressInfo;
      self = `http://127.0.0.1:${a.port}`;
      resolve({ url: self, close: () => server.close(), setPersona: (p) => { persona = p; } });
    });
  });
}

/** The page script goes first in <head>, or at the start when there's no head. */
export function addPageScript(html: string): string {
  const tag = `<script src="${PAGE_SCRIPT_PATH}"></script>`;
  if (html.includes(tag)) { return html; }
  const head = /<head(\s[^>]*)?>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length) : tag + html;
}

/** A Set-Cookie value that a framed page can send back: SameSite=None; Secure; Partitioned, and no Domain. */
export function framableCookie(cookie: string): string {
  const parts = cookie.split(';').map((p) => p.trim()).filter(Boolean);
  const [pair, ...attrs] = parts;
  const kept = attrs.filter((a) => !/^(samesite|secure|partitioned|domain)\b/i.test(a));
  return [pair, ...kept, 'SameSite=None', 'Secure', 'Partitioned'].join('; ');
}
