// Builds the Theme page's HTML with a stubbed vscode, serves it with the controls, and starts the relay.
const Module = require('module'); const o = Module._load; const path = require('path'); const fs = require('fs'); const http = require('http');
const ev = () => ({ dispose() {} });
const vs = { EventEmitter: class { constructor() { this.event = () => ev(); } fire() {} },
  Uri: { file: (p) => ({ fsPath: p, toString: () => 'file://' + p }), joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p) }), parse: (x) => x },
  ViewColumn: { Active: -1, Beside: -2 }, window: { createStatusBarItem: () => ({ show() {}, hide() {} }), onDidChangeActiveTextEditor: ev },
  workspace: { onDidChangeTextDocument: ev, asRelativePath: () => 'Components/App.razor', getConfiguration: () => ({ get: (k, d) => d }) },
  commands: {}, env: {}, StatusBarAlignment: { Left: 1 }, ThemeIcon: class {} };
Module._load = function (r, ...a) { if (r === 'vscode') return vs; if (r.endsWith('/icons')) return { tabIcon: () => undefined }; return o.call(this, r, ...a); };
const out = '/home/claude/izzy-vscode/out';
const { initElements } = require(out + '/elements.js'); initElements({ fsPath: '/home/claude/izzy-vscode' });
const { ThemeEditor, liveTheme } = require(out + '/theme.js');
const { startRelay } = require(out + '/framing.js');
const { findThemeTag } = require(out + '/themeTag.js');
const ed = new ThemeEditor({ globalState: { get: (k, d) => d, update() {} } }, { log: { info() {} } }, { onDidChange: ev, state: { plan: 'free' } }, {}, { onDidChangeState: ev, onDidReload: ev });
ed.uri = { fsPath: '/x/App.razor' };
const webview = { cspSource: 'http://localhost:5098', asWebviewUri: (u) => 'http://localhost:5098/vendor/' + path.basename(u.fsPath) };
let html = ed.html(webview).replace(/<meta http-equiv[^>]*>/, '').replace('acquireVsCodeApi()', '({ postMessage(m) { (window.__sent = window.__sent || []).push(m); } })')
  .replace('<style', '<style>:root{--vscode-font-family:-apple-system,"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-editor-font-family:Menlo,monospace;--vscode-editor-font-size:12px;--vscode-foreground:#ccc;--vscode-descriptionForeground:#9d9d9d;--vscode-button-background:#0078d4;--vscode-button-foreground:#fff;--vscode-textLink-foreground:#4daafc;--vscode-textBlockQuote-background:#222a33;--vscode-widget-border:#444;--vscode-focusBorder:#0078d4;--vscode-input-background:#313131;--vscode-input-foreground:#ccc;--vscode-input-border:#3c3c3c;--vscode-dropdown-background:#313131;--vscode-dropdown-border:#3c3c3c;--vscode-list-hoverBackground:#2a2d2e}body{background:#1f1f1f}</style><style');
const controls = (attrsText) => {
  const app = `<head>\n  <IzzyTheme ${attrsText} />\n</head>`;
  const tag = findThemeTag(app); const values = {}; for (const a of tag.attrs) values[a.name] = a.value;
  return { type: 'controls', html: ed.controlsHtml(tag, values, true), live: liveTheme(values, ed.schemas), fonts: ed.fontLists(), links: ed.fontLinks(values), values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.replace(/^.*\./, '')])), file: 'Components/App.razor' };
};
(async () => {
  const relay = await startRelay('http://127.0.0.1:5097');
  fs.writeFileSync('/tmp/themetest/state.json', JSON.stringify({ src: relay.url + '/', a: controls('Brand="#f5b700" Radius="ThemeRadius.Full" BodyFont="Georgia, serif"'), c: controls(`Brand="teal" BodyFont="Inter, ui-sans-serif, system-ui, sans-serif" HeadingFont="Merriweather, serif" MonoFont="Consolas, 'Courier New', monospace" HeadingWeight="semibold"`), b: controls('Brand="teal" Gray="stone" Radius="ThemeRadius.Full" BodyFont="Georgia, serif"') }));
  http.createServer((q, r) => {
    if (q.url.startsWith('/vendor/')) { const f = path.join('/home/claude/izzy-vscode/media/vendor', path.basename(q.url.split('?')[0])); r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf' }); r.end(fs.readFileSync(f)); return; }
    r.writeHead(200, { 'content-type': 'text/html' }); r.end(html);
  }).listen(5098, () => console.log('page up', relay.url));
})();
