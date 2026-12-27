// Set Up IzzyBlazor in This App and Get Started outside VS Code, for a look in a browser:
//   node harness/setup.js <repo> <init.json, from `izzy init --help --json`> [port]
// http://127.0.0.1:5129/ the Set Up page (?kind=MVC|Blazor Web App, &nobootstrap, &login, &light,
// &state=review|applied|refused, &click=<selector> repeatable); /start the Get Started view
// (?folder=none|empty|app|apps, &cli=missing, &width=<px>).
const path = require('path');
const fs = require('fs');
const http = require('http');
const [repo, initFile] = process.argv.slice(2);
const port = Number(process.argv[4] || 5129);
const t = fs.readFileSync(initFile, 'utf8');
const settings = JSON.parse(t.slice(t.indexOf('{'))).parameters.properties;
const vars = (light) => fs.readFileSync(path.join(repo, 'harness', 'configure.js'), 'utf8').match(light ? /\? `([^`]+)`/ : /: `(--vscode-foreground:#CCCCCC[^`]+)`/)[1];
const head = (light) => `<style>html{${vars(light)}--vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:13px;}</style>`;
const clicks = (q) => q.getAll('click').map((s, i) => `setTimeout(()=>{const e=document.querySelector(${JSON.stringify(s)});if(e?.tagName==='VSCODE-CHECKBOX'){e.checked=!e.checked;e.dispatchEvent(new Event('change',{bubbles:true}));}else{e?.click();}},${700 + i * 300});`).join('');

function setup(q) {
  const light = q.has('light');
  const kind = q.get('kind') || 'Razor Pages';
  const bs = !q.has('nobootstrap');
  // izzy's `app` as appKind.ts words it: Keep Bootstrap applies only to a Blazor app's Components/App.razor.
  const file = kind === 'MVC' ? 'Views/Shared/_Layout.cshtml' : kind === 'Blazor Web App' ? 'Components/App.razor' : 'Pages/Shared/_Layout.cshtml';
  const facts = { kind, framework: 'net10.0', styles: bs ? `Bootstrap 5.3.3, linked in ${file}` : undefined, bootstrap: bs && file === 'Components/App.razor', login: q.has('login'),
    ...(q.has('refused') ? { reason: "OldCrm isn't an ASP.NET Core app (its project's SDK is Microsoft.NET.Sdk). IzzyBlazor goes in a Blazor Web App, or an MVC or Razor Pages app." } : {}) };
  const view = { name: 'OldCrm', facts, settings };
  const files = [{ path: 'Program.cs', kind: 'changed', added: 9, removed: 0 }, { path: 'OldCrm.csproj', kind: 'changed', added: 1, removed: 0 }, ...['Components/App.razor', 'Components/Layout/MainLayout.razor', 'Components/Layout/MainLayout.razor.css', 'Components/Routes.razor', 'Components/_Imports.razor', '.vscode/launch.json', '.vscode/tasks.json', '.config/dotnet-tools.json'].map((p, i) => ({ path: p, kind: 'new', added: 8 + i * 3, removed: 0 }))];
  const st = q.get('state') || '';
  const states = {
    review: `post({type:'review',files:${JSON.stringify(files)},packages:['IzzyBlazor'],warnings:[]});`,
    applied: `post({type:'applied',what:'IzzyBlazor setup',created:${JSON.stringify(files.filter((f) => f.kind === 'new').map((f) => f.path))},changed:['Program.cs','OldCrm.csproj']});`,
    refused: `post({type:'refused',message:'OldCrm has no Program.cs that izzy can read.'});`,
  };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${head(light)}
<script>const post=(m)=>window.postMessage(m,'*');window.acquireVsCodeApi=()=>({postMessage:(m)=>{console.log('to host',JSON.stringify(m));
 if(m.type==='ready')setTimeout(()=>{post({type:'state',view:${JSON.stringify(view)}});${st ? `setTimeout(()=>{${states[st]}},500);` : ''}${clicks(q)}});
 if(m.type==='values'){const key=JSON.stringify(m.values);post({type:'command',key,text:'izzy init'+Object.entries(m.values).map(([k,v])=>' --'+k.replace(/([a-z])([A-Z])/g,'$1-$2').toLowerCase()+' '+v).join('')+' --no-build'});
  if(m.preview)setTimeout(()=>post({type:'summary',key,created:${JSON.stringify(files.filter((f) => f.kind === 'new').map((f) => f.path))},changed:['Program.cs'],packages:['IzzyBlazor'],warnings:[],conflicts:[]}),300);}
 },getState:()=>({}),setState:()=>{}});</script>
<link rel="stylesheet" href="/vendor/codicon.css" id="vscode-codicon-stylesheet"><script type="module" src="/vendor/elements.js"></script>
<link rel="stylesheet" href="/configure/configure.css"><link rel="stylesheet" href="/add/add.css"><link rel="stylesheet" href="/fields/fields.css"><link rel="stylesheet" href="/apps/apps.css"><link rel="stylesheet" href="/setup/setup.css"></head><body class="${light ? 'vscode-light' : 'vscode-dark'}"><div id="app"></div><script src="/fields/fields.js"></script><script src="/setup/setup.js"></script></body></html>`;
}

function start(q) {
  const light = q.has('light');
  const folder = q.get('folder') || 'app';
  const cli = q.get('cli') || 'ok';
  const s2 = {
    none: { line: 'No folder is open. Start a new app from a starter or an app kit.', buttons: [{ label: 'New App…', command: 'izzy.newApp', primary: true }], foot: { before: 'Or ', link: { label: 'open a folder', command: 'x' }, after: ' that has an app.' } },
    empty: { line: 'This folder has no .NET app. Start a new app from a starter or an app kit.', buttons: [{ label: 'New App…', command: 'izzy.newApp', primary: true }], foot: { before: 'Or ', link: { label: 'open a folder', command: 'x' }, after: ' that has an app.' } },
    app: { line: 'OldCrm is a Razor Pages app without IzzyBlazor.', buttons: [{ label: 'Set Up IzzyBlazor in This App…', command: 'izzy.init', primary: true }], note: 'izzy adds IzzyBlazor beside your pages. You review every change first.', foot: { before: 'Or ', link: { label: 'start a new app', command: 'izzy.newApp' }, after: ' in another folder.' } },
    apps: { line: 'This folder has 3 .NET apps without IzzyBlazor.', buttons: [{ label: 'Set Up IzzyBlazor in an App…', command: 'izzy.init', primary: true }], note: 'izzy adds IzzyBlazor beside your pages. You review every change first.', foot: { before: 'Or ', link: { label: 'start a new app', command: 'izzy.newApp' }, after: ' in another folder.' } },
  }[folder];
  const steps = [
    { id: 'cli', label: 'Install izzy', done: cli === 'ok', line: 'izzy is the command-line tool this extension runs.', buttons: [{ label: 'Install izzy', command: 'izzy.installCli', primary: true }] },
    { id: 'app', label: 'Create an app or set one up', done: false, ...s2 },
    { id: 'signin', label: 'Sign in (free)', done: true, line: '', buttons: [] },
    { id: 'added', label: 'Add a block or component', done: false, line: 'Pick one from the Catalog, or right-click in a .razor page.', buttons: [{ label: 'Search Catalog…', command: 'izzy.search', primary: true }] },
    { id: 'agent', label: 'Let your coding agent use izzy', done: false, line: 'Write the IzzyBlazor skill and MCP settings for your coding agent.', buttons: [{ label: 'Write Agent Files', command: 'izzy.agent', primary: true }] },
  ];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${head(light)}
<style>body{width:${Number(q.get('width') || 300)}px;background:var(--vscode-sideBar-background);min-height:100vh;border-right:1px solid #333}</style>
<script>window.acquireVsCodeApi=()=>({postMessage:(m)=>{console.log('to host',JSON.stringify(m));if(m.type==='ready')setTimeout(()=>window.postMessage({type:'state',steps:${JSON.stringify(steps)}},'*'));},getState:()=>({}),setState:()=>{}});</script>
<link rel="stylesheet" href="/vendor/codicon.css" id="vscode-codicon-stylesheet"><script type="module" src="/vendor/elements.js"></script>
<link rel="stylesheet" href="/start/start.css"></head><body class="${light ? 'vscode-light' : 'vscode-dark'}"><ol id="steps" class="steps"></ol><script src="/start/start.js"></script></body></html>`;
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = /^\/(vendor|configure|fields|add|apps|setup|start)\/(.+)$/.exec(u.pathname);
  if (m) {
    const f = path.join(repo, 'media', m[1], path.basename(m[2]));
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf';
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': type }); res.end(b); } });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(u.pathname === '/start' ? start(u.searchParams) : setup(u.searchParams));
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
