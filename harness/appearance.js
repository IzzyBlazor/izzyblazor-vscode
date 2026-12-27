// The Appearance page outside VS Code, for a look in a browser: node harness/appearance.js <repo> <tokens.json> [port] [empty].
// <tokens.json> is the output of izzy describe tokens --json for an app. Shows the Colors tab with two sample colors of
// the app's own (or none with "empty") and IzzyBlazor's colors from the list. Run npm run compile first.
const Module = require('module');
const path = require('path');
const fs = require('fs');
const http = require('http');
const repo = process.argv[2], tokensFile = process.argv[3], port = Number(process.argv[4] || 5123);
// Optional: IZZY_THEME_JSON=<izzy describe component IzzyTheme --json> fills the Theme tab's settings column.
const themeFile = process.env.IZZY_THEME_JSON;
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
const { ThemeEditor } = require(path.join(repo, 'out/theme.js'));
const { COLOR_GROUPS } = require(path.join(repo, 'out/colorsTab.js'));

const t = fs.readFileSync(tokensFile, 'utf8');
const list = JSON.parse(t.slice(t.indexOf('{')));
const groups = COLOR_GROUPS.map((name) => ({ name, colors: list.tokens.filter((x) => x.public && x.type === 'color' && x.group === name).map((x) => ({ name: x.name, description: x.description })) })).filter((g) => g.colors.length);
const library = list.tokens.filter((x) => x.name.startsWith('--ib-color-')).map((x) => x.name.slice(11));
const toRgb = (v) => { const m = /^#([0-9a-f]{6})$/i.exec(v || ''); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
const lib = { light: {}, dark: {} };
for (const g of groups) for (const c of g.colors) { const x = list.tokens.find((y) => y.name === c.name); lib.light[c.name] = toRgb(x.light); lib.dark[c.name] = toRgb(x.dark); }
const own = process.argv[5] === 'empty' ? [] : [
  { name: 'promo', darkFrom: 'given', light: '#c2410c', dark: '#fb923c', on: { light: '#ffffff', dark: '#1c0a00' }, line: 2, members: [{ write: 'Accent.Promo', path: 'Theme/AppTokens.cs', line: 9 }, { write: 'Color.Promo', path: 'Theme/AppTokens.cs', line: 17 }] },
  { name: 'sale-green', darkFrom: 'light', light: '#15803d', dark: '#4ade80', on: { light: '#ffffff', dark: '#052e16' }, line: 4, members: [{ write: 'Accent.SaleGreen', path: 'Theme/AppTokens.cs', line: 10 }] },
];

const ed = Object.create(ThemeEditor.prototype);
let html = ed.html.call(ed, { asWebviewUri: (u) => u, cspSource: '' });
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
const vars = `--vscode-foreground:#cccccc;--vscode-descriptionForeground:#9d9d9d;--vscode-editor-background:#1f1f1f;--vscode-widget-border:#313131;--vscode-panel-border:#2b2b2b;
  --vscode-button-background:#0078d4;--vscode-button-foreground:#ffffff;--vscode-button-hoverBackground:#026ec1;--vscode-button-secondaryBackground:#313131;--vscode-button-secondaryForeground:#cccccc;
  --vscode-input-background:#313131;--vscode-input-foreground:#cccccc;--vscode-input-border:#3c3c3c;--vscode-settings-textInputBorder:#3c3c3c;--vscode-focusBorder:#0078d4;
  --vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-font-weight:normal;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:13px;
  --vscode-textLink-foreground:#4daafc;--vscode-testing-iconPassed:#73c991;--vscode-testing-iconFailed:#f14c4c;--vscode-errorForeground:#f85149;--vscode-textCodeBlock-background:#2b2b2b;
  --vscode-panelTitle-activeForeground:#e7e7e7;--vscode-panelTitle-inactiveForeground:#9d9d9d;--vscode-panelTitle-activeBorder:#0078d4;--vscode-list-hoverBackground:#2a2d2e;`;
const boot = `<style>html{${vars}} body{background:var(--vscode-editor-background);}</style>
<script>window.acquireVsCodeApi=()=>({postMessage:(m)=>console.log('post',JSON.stringify(m)),getState:()=>({tab:Number(new URLSearchParams(location.search).get('tab')||0)}),setState:()=>{}});</script>`;
html = html.replace('<head>', '<head>' + boot).replace('<body>', '<body class="vscode-dark">');
const data = { type: 'colors', own, groups, library };
let controls = '';
if (themeFile) {
  const tt = fs.readFileSync(themeFile, 'utf8');
  const desc = JSON.parse(tt.slice(tt.indexOf('{')));
  const ed2 = Object.create(ThemeEditor.prototype);
  ed2.schemas = desc.parameters.properties; ed2.appFonts = { families: [], googleHrefs: [] };
  const values = { Brand: 'violet', Radius: 'ThemeRadius.Lg' };
  controls = JSON.stringify({ type: 'controls', html: ed2.controlsHtml({ attrs: [{ name: 'Brand', value: 'violet', expression: false }, { name: 'Radius', value: 'ThemeRadius.Lg', expression: false }] }, values, true, { name: 'Radius', text: 'Radius set to Lg.' }), values, file: 'Components/App.razor', canReset: true, live: { attrs: {}, vars: {} }, links: [], fonts: {}, swatches: {} });
}
// Contrast results as the frames would measure them (?fail: muted text falls short in dark).
const pairs = (dark, fail) => [
  { id: 'onPrimary', fg: [255, 255, 255], bg: dark ? [139, 92, 246] : [124, 58, 237] },
  { id: 'primaryText', fg: dark ? [196, 181, 253] : [109, 40, 217], bg: dark ? [24, 24, 27] : [255, 255, 255] },
  { id: 'primaryPage', fg: dark ? [196, 181, 253] : [109, 40, 217], bg: dark ? [11, 11, 13] : [250, 250, 250] },
  { id: 'body', fg: dark ? [244, 244, 245] : [24, 24, 27], bg: dark ? [24, 24, 27] : [255, 255, 255] },
  { id: 'muted', fg: dark ? (fail ? [100, 100, 104] : [161, 161, 170]) : [82, 82, 91], bg: dark ? [24, 24, 27] : [255, 255, 255] },
  { id: 'subtle', fg: dark ? [161, 161, 170] : [113, 113, 122], bg: dark ? [24, 24, 27] : [255, 255, 255] },
  { id: 'focus', fg: dark ? [96, 165, 250] : [37, 99, 235], bg: dark ? [11, 11, 13] : [250, 250, 250] },
];
const contrast = themeFile ? `if(location.search.includes('measured')){results={light:${JSON.stringify(pairs(false))},dark:${JSON.stringify(pairs(true, false))}};if(location.search.includes('fail'))results.dark=${JSON.stringify(pairs(true, true))};renderContrast();}` : '';
// Optional: IZZY_ICONS_JSON=<izzy list icons --json> fills the Icons tab (two icons marked as used, a cursor in Home.razor).
let icons = '';
if (process.env.IZZY_ICONS_JSON) {
  const it = fs.readFileSync(process.env.IZZY_ICONS_JSON, 'utf8'); const l = JSON.parse(it.slice(it.indexOf('{')));
  icons = `window.postMessage(${JSON.stringify({ type: 'icons', sets: l.sets, icons: l.icons, used: { 'Lucide.Pencil': 3, 'Lucide.House': 1 }, target: { file: 'Home.razor', line: 3 } })},'*');`;
}
const after = `<script>setTimeout(()=>{${controls ? 'window.postMessage(' + controls + ",'*');window.postMessage({type:'src',view:'sample',canSample:true,src:'/frame?page=1'},'*');" : ''}window.postMessage(${JSON.stringify(data)},'*');${icons}setTimeout(()=>{libColors=${JSON.stringify(lib)};renderLibrary();${contrast}},200);},500);</script>`;
html = html.replace('</body>', after + '</body>');
http.createServer((req, res) => {
  if (req.url.startsWith('/vendor/')) {
    const name = path.basename(req.url), f = path.join(repo, name.startsWith('icons.') ? 'media/icons' : 'media/vendor', name);
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf';
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': type }); res.end(b); } });
    return;
  }
  if (req.url.startsWith('/frame')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<body style="margin:0;font:16px sans-serif;background:repeating-linear-gradient(90deg,#eee 0 99px,#ccc 99px 100px)"><h1 style="margin:24px">Sample stand-in: a line every 100px</h1></body>'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html);
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
