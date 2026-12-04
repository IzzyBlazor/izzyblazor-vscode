// A settings form outside VS Code, for a look in a browser: node harness/form.js <repo> <state.json> [port].
// <state.json> is izzy's state with its settings, such as `izzy database --json` or `izzy email --json`; the form is
// Project › Configure's (formFor in configure.ts). Run npm run compile first. Codicons don't show; the rest does.
const Module = require('module');
const path = require('path');
const fs = require('fs');
const http = require('http');
const repo = process.argv[2], stateFile = process.argv[3], port = Number(process.argv[4] || 5124);
const id = /email/i.test(path.basename(stateFile)) ? 'email' : 'database';
const uri = (p) => ({ fsPath: p, toString: () => '/vendor/' + path.basename(p) });
const stub = new Proxy({}, { get: (t, k) => {
  if (k === 'workspace') return { onDidChangeTextDocument: () => ({ dispose() {} }), getConfiguration: () => ({ get: () => undefined }) };
  if (k === 'EventEmitter') return class { constructor() { this.event = () => ({ dispose() {} }); } fire() {} };
  if (k === 'Uri') return { joinPath: (base, ...a) => uri(path.join(base.fsPath || '', ...a)), file: (p) => uri(p) };
  return new Proxy(function () {}, { get: () => () => ({ dispose() {} }) });
} });
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? stub : orig.call(this, req, ...rest); };
require(path.join(repo, 'out/elements.js')).initElements(uri(repo));
const { html: formHtml } = require(path.join(repo, 'out/formPanel.js'));
const { formFor } = require(path.join(repo, 'out/configure.js'));

const t = fs.readFileSync(stateFile, 'utf8');
const state = JSON.parse(t.slice(t.indexOf('{')));
const form = formFor(id, state);
let html = formHtml({ asWebviewUri: (u) => u, cspSource: '' }, 'n', form.desc, { title: form.title, subtitle: form.subtitle, plan: 'pro', args: () => form.words, dryRun: async () => ({}) });
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '').replace(/ nonce="n"/g, '');
const vars = `--vscode-foreground:#cccccc;--vscode-descriptionForeground:#9d9d9d;--vscode-editor-background:#1f1f1f;--vscode-widget-border:#313131;
  --vscode-button-background:#0078d4;--vscode-button-foreground:#ffffff;--vscode-button-secondaryBackground:#313131;--vscode-button-secondaryForeground:#cccccc;
  --vscode-input-background:#313131;--vscode-input-foreground:#cccccc;--vscode-input-border:#3c3c3c;--vscode-settings-textInputBorder:#3c3c3c;--vscode-focusBorder:#0078d4;
  --vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-font-weight:normal;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:13px;`;
const boot = `<style>html{${vars}} body{background:var(--vscode-editor-background);}</style>
<script>window.acquireVsCodeApi=()=>({postMessage:(m)=>console.log('post',JSON.stringify(m)),getState:()=>undefined,setState:()=>{}});</script>`;
html = html.replace('<head>', '<head>' + boot).replace('<body>', '<body class="vscode-dark">');
http.createServer((req, res) => {
  if (req.url.startsWith('/vendor/')) {
    const f = path.join(repo, 'media/vendor', path.basename(req.url));
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf';
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': type }); res.end(b); } });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html);
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
