// The Preview's toolbar outside VS Code, for a look at Preview as: node harness/preview.js <repo> <preview.json> [port].
// <preview.json> is izzy preview --json for an app. Query: ?case=me|as|policy|refused|unknown|needs|nologin, &menu (the
// person menu open), &light, &narrow (a 560px window: set it in the browser). Run npm run compile first.
const Module = require('module');
const path = require('path');
const fs = require('fs');
const http = require('http');
const repo = process.argv[2], infoFile = process.argv[3], port = Number(process.argv[4] || 5131);
const uri = (p) => ({ fsPath: p, toString: () => '/vendor/' + path.basename(p) });
const stub = new Proxy({}, { get: (t, k) => {
  if (k === 'workspace') return { onDidChangeTextDocument: () => ({ dispose() {} }), getConfiguration: () => ({ get: () => undefined }), createFileSystemWatcher: () => ({ onDidCreate() {}, onDidDelete() {}, dispose() {} }) };
  if (k === 'EventEmitter') return class { constructor() { this.event = () => ({ dispose() {} }); } fire() {} };
  if (k === 'Uri') return { joinPath: (base, ...a) => uri(path.join(base.fsPath || '', ...a)), file: (p) => uri(p) };
  return new Proxy(function () {}, { get: () => () => ({ dispose() {} }) });
} });
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? stub : orig.call(this, req, ...rest); };
require(path.join(repo, 'out/elements.js')).initElements(uri(repo));
const { Preview, personaShort } = require(path.join(repo, 'out/preview.js'));
const t = fs.readFileSync(infoFile, 'utf8');
const info = JSON.parse(t.slice(t.indexOf('{')));

const p = Object.create(Preview.prototype);
let html = p.html.call(p, { asWebviewUri: (u) => u, cspSource: '' });
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
const dark = `--vscode-foreground:#cccccc;--vscode-descriptionForeground:#9d9d9d;--vscode-editor-background:#1f1f1f;--vscode-editorWidget-background:#202020;--vscode-widget-border:#313131;--vscode-panel-border:#2b2b2b;
  --vscode-button-background:#0078d4;--vscode-button-foreground:#ffffff;--vscode-button-secondaryBackground:#313131;--vscode-button-secondaryForeground:#cccccc;
  --vscode-input-background:#313131;--vscode-input-foreground:#cccccc;--vscode-input-border:#3c3c3c;--vscode-focusBorder:#0078d4;--vscode-icon-foreground:#cccccc;
  --vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-textLink-foreground:#4daafc;--vscode-toolbar-hoverBackground:#5a5d5e50;
  --vscode-menu-background:#1f1f1f;--vscode-menu-foreground:#cccccc;--vscode-menu-border:#454545;--vscode-menu-selectionBackground:#0078d4;--vscode-menu-selectionForeground:#ffffff;
  --vscode-statusBarItem-warningBackground:#7a6400;--vscode-statusBarItem-warningForeground:#ffffff;--vscode-editorWarning-foreground:#cca700;--vscode-testing-iconPassed:#73c991;`;
const light = `--vscode-foreground:#3b3b3b;--vscode-descriptionForeground:#717171;--vscode-editor-background:#ffffff;--vscode-editorWidget-background:#f8f8f8;--vscode-widget-border:#e5e5e5;--vscode-panel-border:#e5e5e5;
  --vscode-button-background:#005fb8;--vscode-button-foreground:#ffffff;--vscode-button-secondaryBackground:#e5e5e5;--vscode-button-secondaryForeground:#3b3b3b;
  --vscode-input-background:#ffffff;--vscode-input-foreground:#3b3b3b;--vscode-input-border:#cecece;--vscode-focusBorder:#005fb8;--vscode-icon-foreground:#3b3b3b;
  --vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-textLink-foreground:#005fb8;--vscode-toolbar-hoverBackground:#b8b8b850;
  --vscode-menu-background:#ffffff;--vscode-menu-foreground:#3b3b3b;--vscode-menu-border:#cecece;--vscode-menu-selectionBackground:#005fb8;--vscode-menu-selectionForeground:#ffffff;
  --vscode-statusBarItem-warningBackground:#725102;--vscode-statusBarItem-warningForeground:#ffffff;--vscode-editorWarning-foreground:#bf8803;--vscode-testing-iconPassed:#388a34;`;

const cases = (c) => {
  const viewer = info.personas.find((x) => x.as === 'role:Viewer'), policy = info.personas.find((x) => x.source === 'policy');
  const as = (x) => { const s = personaShort(x); return { kind: 'as', label: s, text: [`Previewing as ${x.source === 'policy' ? 'someone with ' : ''}`, s, `${x.user ? ` (acts as ${x.user})` : ' (a made-up person)'}. Your own account isn’t used.`] }; };
  if (c === 'as') return { who: as(viewer), current: viewer.as };
  if (c === 'policy') return { who: as(policy), current: policy.as };
  if (c === 'refused') return { who: { kind: 'refused', label: 'Me', text: ['Preview refused: the X-Izzy-Preview-Token header doesn\'t match this run\'s token (obj/izzy/preview-token). The page is shown as Me.'] }, current: 'me' };
  if (c === 'unknown') return { who: { kind: 'unknown', label: 'Unknown', text: ['The Preview can’t tell who this page is shown as. The app didn’t say. It may not be running in Development, or its IzzyBlazor is older than alpha.34.'] }, current: viewer.as };
  if (c === 'needs') return { who: { kind: 'me', label: 'Me' }, needs: 'Admin', current: 'me' };
  return { who: { kind: 'me', label: 'Me' }, current: 'me' };
};

const boot = `<style id="vars"></style><script>
  const q = new URLSearchParams(location.search);
  document.getElementById('vars').textContent = 'html{' + (q.has('light') ? ${JSON.stringify(light)} : ${JSON.stringify(dark)}) + '} body{background:var(--vscode-editor-background);color:var(--vscode-foreground)}';
  window.acquireVsCodeApi = () => ({ postMessage: (m) => console.log('post', JSON.stringify(m)), getState: () => ({}), setState: () => {} });
</script>`;
html = html.replace('<head>', '<head>' + boot);
const all = { me: cases('me'), as: cases('as'), policy: cases('policy'), refused: cases('refused'), unknown: cases('unknown'), needs: cases('needs'), nologin: cases('me') };
const personas = { type: 'personas', accounts: !!info.accounts, app: info.project.name, list: info.personas.map((x) => ({ as: x.as, short: personaShort(x), name: x.name, user: x.user, roles: x.roles, claims: x.claims, source: x.source })) };
personas.list.push({ as: 'persona:Support agent', short: 'Support agent', name: 'Support agent', user: null, roles: ['Viewer'], claims: { Region: 'EU' }, source: 'custom' });
const after = `<script>setTimeout(() => {
  const c = ${JSON.stringify(all)}[q.get('case') || 'me'];
  const nologin = q.get('case') === 'nologin';
  window.postMessage(Object.assign({ type: 'state', running: true, src: '/frame', path: '/deals', width: 'desktop', follow: true, size: null, liveTip: 'Live' }, c), '*');
  window.postMessage(Object.assign(${JSON.stringify(personas)}, { current: c.current }, nologin ? { noLogin: true, app: 'SuperSite' } : {}), '*');
  window.postMessage({ type: 'file', file: 'Deals/Index.razor', full: 'Components/Pages/Deals/Index.razor' }, '*');
  if (q.has('menu')) setTimeout(() => document.querySelector('.asbtn').click(), 100);
}, 400);</script>`;
html = html.replace('</body>', after + '</body>');
http.createServer((req, res) => {
  if (req.url.startsWith('/vendor/')) {
    const f = path.join(repo, 'media/vendor', path.basename(req.url));
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf';
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': type }); res.end(b); } });
    return;
  }
  if (req.url.startsWith('/frame')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<body style="margin:0;font:14px sans-serif;background:#0c0a09;color:#fafaf9;display:flex;height:100vh"><nav style="width:140px;padding:12px;border-right:1px solid #292524">SuperCRM<br><br>Contacts<br>Companies<br>Deals<br>Reports</nav><main style="padding:16px"><h2 style="margin:0">Deals</h2></main></body>'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html);
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
