// The Policies page outside VS Code, for a look in a browser: node harness/policies.js <repo> <auth.json> <app folder> [port].
// <auth.json> is `izzy auth --json` for the app; the pages behind each policy are read from <app folder> as the
// extension does (policyUses). Run npm run compile first. Codicons don't show; the rest does. Add ?new to start on New Policy.
const Module = require('module');
const path = require('path');
const fs = require('fs');
const http = require('http');
const [repo, stateFile, app] = process.argv.slice(2);
const port = Number(process.argv[5] || 5125);
const uri = (p) => ({ fsPath: p, toString: () => '/vendor/' + path.basename(p) });
const stub = new Proxy({}, { get: (t, k) => {
  if (k === 'Uri') return { joinPath: (base, ...a) => uri(path.join(base.fsPath || '', ...a)), file: (p) => uri(p) };
  return new Proxy(function () {}, { get: () => () => ({ dispose() {} }) });
} });
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? stub : orig.call(this, req, ...rest); };
require(path.join(repo, 'out/elements.js')).initElements(uri(repo));
const { html: pageHtml } = require(path.join(repo, 'out/policiesPage.js'));
const { policyUses, policyRule, policyRoles } = require(path.join(repo, 'out/configure.js'));
const { pageTitle } = require(path.join(repo, 'out/pages.js'));

const t = fs.readFileSync(stateFile, 'utf8');
const a = JSON.parse(t.slice(t.indexOf('{')));
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['bin', 'obj', 'node_modules', '.git'].includes(e.name)) continue;
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f); else if (/\.(razor|cs)$/.test(e.name)) files.push({ path: path.relative(app, f).split(path.sep).join('/'), text: fs.readFileSync(f, 'utf8') });
  }
})(app);
const own = a.policiesFile && a.policiesFile.path;
const uses = policyUses(files.filter((f) => f.path !== own), (a.policies || []).map((p) => p.name), pageTitle);
const view = { app: 'SuperCRM', file: own, signIn: a.providers.length > 0, roles: policyRoles(a), policies: (a.policies || []).map((p) => ({
  name: p.name, summary: p.summary, rule: policyRule(p), roles: p.roles, claims: p.claims, authenticated: p.authenticated, path: p.path, line: p.line,
  pages: uses.get(p.name).pages.map((u) => ({ title: u.page.title, address: u.page.address, path: u.path, line: u.line })), parts: uses.get(p.name).parts })) };

let html = pageHtml({ asWebviewUri: (u) => u, cspSource: '' });
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '').replace(/ nonce="[^"]*"/g, '');
const vars = `--vscode-foreground:#cccccc;--vscode-descriptionForeground:#9d9d9d;--vscode-editor-background:#1f1f1f;--vscode-widget-border:#313131;--vscode-panel-border:#2b2b2b;
  --vscode-button-background:#0078d4;--vscode-button-foreground:#ffffff;--vscode-button-secondaryBackground:#313131;--vscode-button-secondaryForeground:#cccccc;
  --vscode-input-background:#313131;--vscode-input-foreground:#cccccc;--vscode-input-border:#3c3c3c;--vscode-settings-textInputBorder:#3c3c3c;--vscode-focusBorder:#0078d4;
  --vscode-list-hoverBackground:#2a2d2e;--vscode-list-activeSelectionBackground:#04395e;--vscode-list-activeSelectionForeground:#ffffff;--vscode-textLink-foreground:#4daafc;--vscode-errorForeground:#f85149;
  --vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-font-weight:normal;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:13px;`;
const boot = `<style>html{${vars}} body{background:var(--vscode-editor-background);}</style>
<script>window.acquireVsCodeApi=()=>({postMessage:(m)=>{console.log('post',JSON.stringify(m)); if(m.type==='ready') setTimeout(()=>window.postMessage({type:'state',view:${JSON.stringify(view)},create:location.search.includes('new')},'*'));},getState:()=>undefined,setState:()=>{}});</script>`;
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
