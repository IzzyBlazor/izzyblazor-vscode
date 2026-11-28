// The Theme page's sample: a page made to show a theme off, with no app running. Until izzy renders the
// real one (`izzy theme sample`), the extension serves its own, styled only with IzzyBlazor's public tokens
// (--ib-*) from the stylesheet in the app's restored package. Colors, fonts, radius and contrast are the
// library's own; the shapes of the components are close, not exact.
import { existsSync, promises as fs } from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { PAGE_SCRIPT, PAGE_SCRIPT_PATH } from './framing';
import { ProjectInfo } from './project';

/** IzzyBlazor's stylesheet in the NuGet cache for the app's version: the folder to serve and the file in it. */
export async function findLibraryCss(project: ProjectInfo): Promise<{ dir: string; file: string } | undefined> {
  const version = project.izzyVersion;
  if (!version || !/^\d/.test(version)) { return undefined; }
  const roots = [process.env.NUGET_PACKAGES, path.join(os.homedir(), '.nuget', 'packages')].filter((r): r is string => !!r);
  for (const root of roots) {
    for (const id of ['izzyblazor.core', 'izzyblazor']) {
      const pkg = path.join(root, id, version.toLowerCase());
      if (!existsSync(pkg)) { continue; }
      const found = await findCss(pkg, 4);
      if (found) { return found; }
    }
  }
  return undefined;
}

/** The first .css under `dir` that defines the theme tokens; izzyblazor.css first, the no-script copy last. */
async function findCss(dir: string, depth: number): Promise<{ dir: string; file: string } | undefined> {
  const candidates: string[] = [];
  const walk = async (d: string, n: number) => {
    let entries: import('node:fs').Dirent[];
    try { entries = await fs.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && n > 0 && !/^(lib|ref|build|buildTransitive|analyzers)$/i.test(e.name)) { await walk(p, n - 1); }
      else if (e.isFile() && /\.css$/i.test(e.name) && !/\.min\.css$/i.test(e.name)) { candidates.push(p); }
    }
  };
  await walk(dir, depth);
  const rank = (p: string) => (/izzyblazor\.css$/i.test(p) ? 0 : /noscript/i.test(p) ? 2 : 1);
  for (const p of candidates.sort((a, b) => rank(a) - rank(b))) {
    try {
      const text = await fs.readFile(p, 'utf8');
      if (text.includes('--ib-color-primary')) { return { dir: path.dirname(p), file: path.basename(p) }; }
    } catch { /* next */ }
  }
  return undefined;
}

export interface SampleServer { url: string; close(): void }

/** Serves the sample at http://127.0.0.1:<port>/, the library's folder at /lib/, and the page script. */
export function startSampleServer(css: { dir: string; file: string }): Promise<SampleServer> {
  const types: Record<string, string> = { '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const server = http.createServer(async (req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (url === PAGE_SCRIPT_PATH) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE_SCRIPT); return; }
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(sampleHtml(`/lib/${encodeURIComponent(css.file)}`));
      return;
    }
    if (url.startsWith('/lib/')) {
      const rel = decodeURIComponent(url.slice(5));
      const file = path.resolve(css.dir, rel);
      if (!file.startsWith(path.resolve(css.dir) + path.sep)) { res.writeHead(403); res.end(); return; }
      try {
        const body = await fs.readFile(file);
        res.writeHead(200, { 'content-type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'max-age=3600' });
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
      resolve({ url: `http://127.0.0.1:${port}/`, close: () => server.close() });
    });
  });
}

/** The sample: shell, type, color, actions, forms, data, navigation and feedback, each a labeled section. */
export function sampleHtml(cssHref: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Theme sample</title>
<script src="${PAGE_SCRIPT_PATH}"></script>
<link rel="stylesheet" href="${cssHref}">
<style>
  /* Only IzzyBlazor's public tokens, with plain fallbacks. */
  .s { --r: var(--ib-radius-control, 6px); --rs: var(--ib-radius-control-sm, 4px); --rl: var(--ib-radius-lg, 10px);
       --h: var(--ib-btn-height, 36px); --fh: var(--ib-field-height, 36px); --pad: var(--ib-card-padding, 20px);
       margin: 0; background: var(--ib-color-background); color: var(--ib-color-on-surface);
       font-family: var(--ib-font-body, system-ui, sans-serif); font-size: 15px; line-height: 1.5; }
  .s * { box-sizing: border-box; }
  .s h1, .s h2, .s h3, .s h4 { font-family: var(--ib-font-heading, inherit); font-weight: var(--ib-weight-heading, 600); margin: 0; line-height: 1.2; }
  .s code, .s kbd, .s .mono { font-family: var(--ib-font-mono, ui-monospace, monospace); font-size: .9em; }
  .bar { display: flex; align-items: center; gap: 20px; padding: 10px 24px; background: var(--ib-color-surface); border-bottom: 1px solid var(--ib-color-border); }
  .brand { font-weight: 700; display: flex; align-items: center; gap: 8px; }
  .logo { width: 22px; height: 22px; border-radius: var(--rs); background: var(--ib-color-primary); }
  .nav a { color: var(--ib-color-muted); text-decoration: none; margin-right: 16px; }
  .nav a.on { color: var(--ib-color-on-surface); font-weight: 600; }
  .grow { flex: 1; }
  .search { height: var(--fh); width: 200px; border: 1px solid var(--ib-color-outline, var(--ib-color-border)); border-radius: var(--r); background: var(--ib-color-surface); color: var(--ib-color-subtle); padding: 0 10px; display: flex; align-items: center; font-size: 13px; }
  .avatar { width: 30px; height: 30px; border-radius: 50%; background: var(--ib-color-primary-soft); color: var(--ib-color-primary-text); display: grid; place-items: center; font-size: 12px; font-weight: 700; }
  .wrap { display: grid; grid-template-columns: 180px minmax(0, 1fr); min-height: 100%; }
  .side { padding: 16px 10px; background: var(--ib-color-surface); border-right: 1px solid var(--ib-color-border); }
  .side div { padding: 6px 10px; border-radius: var(--r); color: var(--ib-color-muted); margin-bottom: 2px; }
  .side .on { background: var(--ib-color-fill); color: var(--ib-color-on-surface); font-weight: 600; }
  .s-main { padding: 24px; display: grid; gap: 20px; grid-template-columns: minmax(0, 1fr); align-content: start; }
  .card { background: var(--ib-color-surface); border: 1px solid var(--ib-color-border); border-radius: var(--rl); padding: var(--pad); }
  .label { font-size: 11px; font-weight: 600; color: var(--ib-color-subtle); margin-bottom: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
  .muted { color: var(--ib-color-muted); } .subtle { color: var(--ib-color-subtle); }
  a.link { color: var(--ib-color-primary-text); }
  .btn { height: var(--h); padding: 0 16px; border-radius: var(--ib-btn-radius, var(--r)); border: 1px solid transparent; font: inherit; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
  .solid { background: var(--ib-color-primary); color: var(--ib-color-on-primary); }
  .soft { background: var(--ib-color-primary-soft); color: var(--ib-color-primary-text); }
  .outline { background: transparent; border-color: var(--ib-color-outline, var(--ib-color-border)); color: var(--ib-color-on-surface); }
  .ghost { background: transparent; color: var(--ib-color-primary-text); }
  .neutral { background: var(--ib-color-neutral, var(--ib-color-fill-strong)); color: var(--ib-color-on-neutral, var(--ib-color-on-surface)); }
  .danger { background: var(--ib-color-danger); color: var(--ib-color-on-danger); }
  .btn[disabled] { background: var(--ib-color-fill); color: var(--ib-color-disabled); }
  .badge { font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: var(--ib-radius-control-sm, 999px); }
  .b-primary { background: var(--ib-color-primary-soft); color: var(--ib-color-primary-text); }
  .b-success { background: var(--ib-color-success-soft); color: var(--ib-color-success-text); }
  .b-warning { background: var(--ib-color-warning-soft); color: var(--ib-color-warning-text); }
  .b-danger { background: var(--ib-color-danger-soft); color: var(--ib-color-danger-text); }
  .field { display: grid; gap: 4px; } .field b { font-size: 13px; }
  .input { height: var(--fh); border: 1px solid var(--ib-color-outline, var(--ib-color-border)); border-radius: var(--ib-field-radius, var(--r)); background: var(--ib-color-surface); padding: 0 10px; display: flex; align-items: center; }
  .input.focus { border-color: var(--ib-color-primary); box-shadow: 0 0 0 3px var(--ib-color-focus, var(--ib-color-primary-soft)); }
  .input.err { border-color: var(--ib-color-danger); } .errtext { color: var(--ib-color-danger-text); font-size: 12px; }
  .input.off { background: var(--ib-color-fill-subtle, var(--ib-color-fill)); color: var(--ib-color-disabled); }
  .check { display: inline-flex; align-items: center; gap: 8px; }
  .box { width: 16px; height: 16px; border-radius: var(--rs); border: 1.5px solid var(--ib-color-outline, var(--ib-color-border)); }
  .box.on { background: var(--ib-color-primary); border-color: var(--ib-color-primary); }
  .switch { width: 32px; height: 18px; border-radius: 999px; background: var(--ib-color-fill-strong); position: relative; }
  .switch.on { background: var(--ib-color-primary); } .switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--ib-color-surface); }
  .switch.on::after { left: 16px; }
  .tbl { width: 100%; border-collapse: collapse; font-size: 14px; }
  .tbl th { text-align: left; font-size: 12px; color: var(--ib-color-muted); background: var(--ib-color-fill); padding: 8px 10px; }
  .tbl td { padding: 8px 10px; border-top: 1px solid var(--ib-color-border); }
  .tbl tr.sel td { background: var(--ib-color-selected, var(--ib-color-primary-soft)); }
  .tbl td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .stat b { font-size: 26px; display: block; font-family: var(--ib-font-heading, inherit); }
  .progress { height: 8px; border-radius: 999px; background: var(--ib-color-fill-strong); overflow: hidden; } .progress i { display: block; height: 100%; width: 62%; background: var(--ib-color-primary); }
  .tabs { display: flex; gap: 18px; border-bottom: 1px solid var(--ib-color-border); }
  .tabs span { padding: 6px 0; color: var(--ib-color-muted); } .tabs .on { color: var(--ib-color-on-surface); border-bottom: 2px solid var(--ib-color-primary); font-weight: 600; }
  .alert { border-radius: min(var(--r), var(--rl)); padding: 10px 12px; font-size: 14px; }
  .a-info { background: var(--ib-color-info-soft); color: var(--ib-color-info-text); }
  .a-success { background: var(--ib-color-success-soft); color: var(--ib-color-success-text); }
  .a-warning { background: var(--ib-color-warning-soft); color: var(--ib-color-warning-text); }
  .a-danger { background: var(--ib-color-danger-soft); color: var(--ib-color-danger-text); }
  .menu { background: var(--ib-color-surface-overlay, var(--ib-color-surface)); border: 1px solid var(--ib-color-overlay-border, var(--ib-color-border)); border-radius: min(var(--r), var(--rl)); box-shadow: 0 8px 24px #0002; padding: 4px; width: 180px; flex: none; }
  .menu div { padding: 6px 10px; border-radius: var(--rs); } .menu .on { background: var(--ib-color-fill); }
  .swatches { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; }
  .sw { border-radius: var(--rs); height: 44px; border: 1px solid var(--ib-color-border); display: flex; align-items: flex-end; padding: 4px 6px; font-size: 11px; }
</style></head><body class="s">
<div class="bar"><span class="brand"><span class="logo"></span>Northwind</span>
  <span class="nav"><a class="on" href="#">Dashboard</a><a href="#">Orders</a><a href="#">Customers</a><a href="#">Reports</a></span>
  <span class="grow"></span><span class="search">Search…</span><button class="btn solid">New order</button><span class="avatar">JD</span></div>
<div class="wrap"><div class="side"><div class="on">Dashboard</div><div>Orders</div><div>Customers</div><div>Products</div><div>Settings</div></div>
<div class="s-main">
  <div class="card" id="type"><div class="label">Type</div>
    <h1>Quarterly overview</h1><h2 style="margin-top:8px">Revenue is up 12%</h2><h3 style="margin-top:8px">Top customers</h3><h4 style="margin-top:8px">This week</h4>
    <p style="margin:10px 0 0">Orders shipped on time rose again this quarter. <a class="link" href="#">See the full report</a>.</p>
    <p class="muted" style="margin:4px 0 0">Muted text: updated 5 minutes ago.</p><p class="subtle" style="margin:4px 0 0">Subtle text: figures in USD.</p>
    <p style="margin:6px 0 0">Run <code>dotnet izzy add crud Order</code>, or press <kbd>Ctrl</kbd>+<kbd>K</kbd>.</p></div>
  <div class="card" id="actions"><div class="label">Actions</div>
    <div class="row"><button class="btn solid">Save</button><button class="btn soft">Soft</button><button class="btn outline">Outline</button><button class="btn ghost">Ghost</button><button class="btn neutral">Neutral</button><button class="btn danger">Delete</button><button class="btn solid" disabled>Disabled</button></div>
    <div class="row" style="margin-top:12px"><span class="badge b-primary">New</span><span class="badge b-success">Paid</span><span class="badge b-warning">Pending</span><span class="badge b-danger">Overdue</span></div></div>
  <div class="cols">
    <div class="card" id="forms"><div class="label">Forms</div>
      <div style="display:grid;gap:12px">
        <div class="field"><b>Customer</b><div class="input">Acme Corporation</div></div>
        <div class="field"><b>Email</b><div class="input focus">orders@acme.example</div></div>
        <div class="field"><b>Phone</b><div class="input err">555-01</div><span class="errtext">Enter a full phone number.</span></div>
        <div class="field"><b>Account ID</b><div class="input off">ACME-0042</div></div>
        <div class="row"><span class="check"><span class="box on"></span>Paid</span><span class="check"><span class="box"></span>Gift</span><span class="check"><span class="switch on"></span>Notify</span></div>
      </div></div>
    <div class="card" id="data"><div class="label">Data</div>
      <div class="row" style="gap:28px"><div class="stat"><span class="muted">Revenue</span><b>$48,200</b><span class="badge b-success">+12%</span></div><div class="stat"><span class="muted">Orders</span><b>1,284</b><span class="badge b-danger">−3%</span></div></div>
      <div class="progress" style="margin:14px 0"><i></i></div>
      <table class="tbl"><tr><th>Order</th><th>Customer</th><th style="text-align:right">Total</th></tr>
        <tr><td>#1042</td><td>Acme Co.</td><td class="num">$1,240</td></tr><tr class="sel"><td>#1043</td><td>Globex</td><td class="num">$860</td></tr><tr><td>#1044</td><td>Initech</td><td class="num">$2,115</td></tr></table></div>
  </div>
  <div class="card" id="nav"><div class="label">Navigation and overlays</div>
    <div class="tabs"><span class="on">Details</span><span>Orders</span><span>Activity</span></div>
    <div class="row" style="margin-top:14px;align-items:flex-start;gap:20px"><div class="menu"><div>Edit</div><div class="on">Duplicate</div><div>Archive</div></div>
      <div style="display:grid;gap:8px;flex:1"><div class="alert a-info">A new version is available.</div><div class="alert a-success">Order saved.</div><div class="alert a-warning">Payment is pending.</div><div class="alert a-danger">The card was declined.</div></div></div></div>
  <div class="card" id="color"><div class="label">Color</div><div class="swatches">
    <div class="sw" style="background:var(--ib-color-primary);color:var(--ib-color-on-primary)">primary</div>
    <div class="sw" style="background:var(--ib-color-primary-soft);color:var(--ib-color-primary-text)">soft</div>
    <div class="sw" style="background:var(--ib-color-background)">background</div>
    <div class="sw" style="background:var(--ib-color-surface)">surface</div>
    <div class="sw" style="background:var(--ib-color-fill)">fill</div>
    <div class="sw" style="background:var(--ib-color-fill-strong)">fill strong</div></div></div>
</div></div></body></html>`;
}
