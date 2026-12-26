// The Properties view outside VS Code: node harness/properties.js <repo> <folder with inspect.json, components.json and icons.json> [port].
// inspect.json: izzy inspect <file>:<line>:<col> --json; components.json: izzy show component --all --json; icons.json: izzy
// list icons --json. ?light for a light theme; what the page sends the extension is in the console. Run npm run compile first.
const Module = require('module');
const path = require('path');
const fs = require('fs');
const http = require('http');
const [repo, dir, port] = [process.argv[2], process.argv[3], Number(process.argv[4] || 5129)];
const uri = (p) => ({ fsPath: p, toString: () => (p.includes('icons.') ? '/icons/' : '/vendor/') + path.basename(p) });
const stub = new Proxy({}, { get: (t, k) => {
  if (k === 'version') return '1.110.0';
  if (k === 'EventEmitter') return class { constructor() { this.event = () => ({ dispose() {} }); } fire() {} };
  if (k === 'Uri') return { joinPath: (base, ...a) => uri(path.join(base.fsPath || '', ...a)), file: (p) => uri(p) };
  return new Proxy(function () {}, { get: () => () => ({ dispose() {} }) });
} });
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? stub : orig.call(this, req, ...rest); };
require(path.join(repo, 'out/elements.js')).initElements(uri(repo));
const { Inspector } = require(path.join(repo, 'out/inspector.js'));
const read = (f) => { const t = fs.readFileSync(path.join(dir, f), 'utf8'); return JSON.parse(t.slice(t.search(/[[{]/))); };
const inspection = read('inspect.json'), all = read('components.json');
const components = Array.isArray(all) ? all : all.components;

const view = new Inspector({ log: console }, { state: { plan: 'free' }, onDidChange: () => ({ dispose() {} }) }, {}, {});
const webview = { cspSource: "'self'", asWebviewUri: (u) => u, html: '', postMessage() {} };
view.view = { webview };
view.state = { kind: 'component', inspection, desc: components.find((c) => c.name === inspection.component), catalog: { components }, project: {}, doc: { isClosed: true }, version: 1 };
view.render();
const V = { dark: { foreground: '#ccc', descriptionForeground: '#9d9d9d', 'editor-background': '#1f1f1f', 'sideBar-background': '#181818', 'input-background': '#313131', 'input-foreground': '#ccc', 'input-border': '#3c3c3c', 'dropdown-background': '#313131', 'dropdown-foreground': '#ccc', 'dropdown-border': '#3c3c3c', 'editorWidget-background': '#202020', 'widget-border': '#313131', focusBorder: '#0078d4', 'list-hoverBackground': '#2a2d2e', 'textLink-foreground': '#4daafc' },
  light: { foreground: '#3b3b3b', descriptionForeground: '#6b6b6b', 'editor-background': '#fff', 'sideBar-background': '#f8f8f8', 'input-background': '#fff', 'input-foreground': '#3b3b3b', 'input-border': '#cecece', 'dropdown-background': '#fff', 'dropdown-foreground': '#3b3b3b', 'dropdown-border': '#cecece', 'editorWidget-background': '#f8f8f8', 'widget-border': '#e5e5e5', focusBorder: '#005fb8', 'list-hoverBackground': '#f2f2f2', 'textLink-foreground': '#005fb8' } };
const boot = `<script>const post=(m)=>window.postMessage(m,'*');window.acquireVsCodeApi=()=>({postMessage:(m)=>{console.log('to host',JSON.stringify(m));
 if(m.type==='icons')fetch('/icons.json').then(r=>r.json()).then(l=>post({type:'icons',sets:l.sets,icons:l.icons,used:{'Lucide.Pencil':3,'Lucide.House':1}}));},getState:()=>({}),setState:()=>{}});</script>`;
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), m = /^\/(vendor|icons)\/(.+)$/.exec(u.pathname);
  if (m || u.pathname === '/icons.json') {
    const f = m ? path.join(repo, 'media', m[1], path.basename(m[2])) : path.join(dir, 'icons.json');
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.json') ? 'application/json' : 'font/ttf';
    fs.readFile(f, (e, b) => { res.writeHead(e ? 404 : 200, { 'content-type': type }); res.end(e ? '' : b); });
    return;
  }
  const theme = u.searchParams.has('light') ? 'light' : 'dark';
  const vars = Object.entries(V[theme]).map(([k, v]) => `--vscode-${k}:${v};`).join('') + '--vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-editor-font-family:Consolas;--vscode-editor-font-size:13px;';
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(webview.html.replace(/<meta http-equiv[^>]*>/, `<style>html{${vars}background:var(--vscode-sideBar-background);color-scheme:${theme}}</style>${boot}`).replace('<body>', `<body class="vscode-${theme}">`));
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
