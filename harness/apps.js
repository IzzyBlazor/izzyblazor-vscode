// Catalog › Apps outside VS Code, for a look in a browser:
//   node harness/apps.js <repo> <folder with list.json and show-<id>.json> [port]
// list.json is `izzy list --json`; show-<id>.json `izzy show starter|kit <id> --json` for each starter and kit.
// http://127.0.0.1:5128/?item=blazor; &name=<Name> types a name, &light the light theme, &signedout, &pro, &preview,
// &open=<folder> a folder open in this window, &files=<n> the target already has n files,
// &state=creating|created|failed|cancelled|dbmaking|dbmade|dbfailed|dbcancelled|stale|refused shows that state, &click=<selector> clicks once drawn (repeatable).
const path = require('path');
const fs = require('fs');
const http = require('http');
const [repo, dataDir] = process.argv.slice(2);
const port = Number(process.argv[4] || 5128);
const json = (f) => { const t = fs.readFileSync(path.join(dataDir, f), 'utf8'); const i = Math.min(...['[', '{'].map((c) => t.indexOf(c)).filter((x) => x >= 0)); return JSON.parse(t.slice(i)); };
const listed = json('list.json');
const all = (Array.isArray(listed) ? listed : listed.items).filter((x) => x.kind === 'starter' || x.kind === 'kit');
const items = all.map((i) => ({ id: i.id, kind: i.kind, name: i.name, summary: i.summary, tier: i.tier, tags: i.tags || [], proChoices: i.proChoices || {} }));
const details = Object.fromEntries(all.filter((i) => fs.existsSync(path.join(dataDir, `show-${i.id}.json`))).map((i) => {
  const d = json(`show-${i.id}.json`);
  return [i.id, { docs: d.docs, picture: d.picture, screens: (d.screens || []).map((s) => ({ ...s, thumb: s.thumbnail, thumbDark: s.thumbnailDark })), settings: d.parameters.properties, requires: d.requires || [], considerations: d.considerations || [] }];
}));
const vars = (light) => fs.readFileSync(path.join(repo, 'harness', 'configure.js'), 'utf8').match(light ? /\? `([^`]+)`/ : /: `(--vscode-foreground:#CCCCCC[^`]+)`/)[1];

function page(q) {
  const light = q.has('light');
  const item = q.get('item') || 'blazor';
  const name = q.get('name');
  const files = Number(q.get('files') || 0);
  const view = { items, account: { signedIn: !q.has('signedout'), pro: q.has('pro') || q.has('preview'), label: !q.has('pro'), preview: q.has('preview') }, location: 'D:\\Apps', open: q.get('open') || null, sep: '\\' };
  const st = q.get('state') || '';
  const line = (s, t) => `post({type:'line',step:'${s}',text:${JSON.stringify(t)}});`;
  const states = {
    creating: `post({type:'step',step:'write',state:'running'});${line('write', 'Creating ' + (name || 'SuperCrm') + ' from ' + item + ' (alpha.35)…')}setTimeout(()=>{post({type:'step',step:'write',state:'done',ms:2100,files:85});${line('write', 'Wrote 85 files.')}post({type:'step',step:'restore',state:'running'});${line('restore', 'Determining projects to restore...')}},300);`,
    created: `post({type:'step',step:'write',state:'done',ms:2100,files:85});post({type:'step',step:'restore',state:'done',ms:24000});post({type:'step',step:'build',state:'done',ms:9000});post({type:'created',target:'D:\\\\Apps\\\\${name || 'SuperCrm'}',name:'${name || 'SuperCrm'}',files:85,open:${JSON.stringify(view.open)}});`,
    failed: `post({type:'step',step:'write',state:'done',ms:2100,files:85});post({type:'step',step:'restore',state:'failed',ms:24000,error:'NU1301: Unable to load the service index for source https://api.nuget.org/v3/index.json.'});post({type:'created',target:'D:\\\\Apps\\\\${name || 'SuperCrm'}',name:'${name || 'SuperCrm'}',files:85,failed:'restore',open:${JSON.stringify(view.open)}});`,
    dbmaking: `post({type:'steps',database:true});post({type:'step',step:'write',state:'done',ms:2100,files:146});post({type:'step',step:'restore',state:'done',ms:18000});post({type:'step',step:'build',state:'done',ms:6400});post({type:'step',step:'database',state:'running'});${line('database', 'izzy database update')}${line('database', "Applying migration '00000000000000_InitialSchema'.")}`,
    dbmade: `post({type:'steps',database:true});post({type:'step',step:'write',state:'done',ms:2100,files:146});post({type:'step',step:'restore',state:'done',ms:18000});post({type:'step',step:'build',state:'done',ms:6400});post({type:'step',step:'database',state:'done',ms:4200,db:{ok:true,database:'Data/app.db',applied:['00000000000000_InitialSchema'],created:true,notes:[]}});post({type:'created',target:'D:\\Apps\\${name || 'SuperCrm'}',name:'${name || 'SuperCrm'}',files:146,db:{ok:true,database:'Data/app.db',applied:['00000000000000_InitialSchema'],created:true},open:${JSON.stringify(view.open)}});`,
    dbfailed: `post({type:'steps',database:true});post({type:'step',step:'write',state:'done',ms:2100,files:146});post({type:'step',step:'restore',state:'done',ms:18000});post({type:'step',step:'build',state:'done',ms:6400});post({type:'step',step:'database',state:'failed',ms:15200,error:"SQL Server at localhost didn't answer (error 26)."});post({type:'created',target:'D:\\Apps\\${name || 'SuperCrm'}',name:'${name || 'SuperCrm'}',files:146,dbFailed:"SQL Server at localhost didn't answer (error 26).",open:${JSON.stringify(view.open)}});`,
    dbcancelled: `post({type:'steps',database:true});post({type:'step',step:'write',state:'done',ms:2100,files:146});post({type:'step',step:'restore',state:'done',ms:18000});post({type:'step',step:'build',state:'done',ms:6400});post({type:'step',step:'database',state:'running'});post({type:'cancelled',target:'D:\\Apps\\${name || 'SuperCrm'}',name:'${name || 'SuperCrm'}',files:146,skipped:'database'});`,
    cancelled: `post({type:'step',step:'write',state:'done',ms:2100,files:85});post({type:'step',step:'restore',state:'done',ms:24000});post({type:'cancelled',target:'D:\\\\Apps\\\\${name || 'SuperCrm'}',name:'${name || 'SuperCrm'}',files:85,skipped:'build'});`,
    stale: `post({type:'stale',target:'D:\\\\Apps\\\\${name || 'SuperCrm'}',files:3});`,
    refused: `post({type:'refused',message:'The .NET 10 SDK isn’t installed (found 9.0.304).',written:false,target:'D:\\\\Apps\\\\${name || 'SuperCrm'}'});`,
  };
  const typing = name ? `setTimeout(()=>{const f=document.querySelector('[data-f=Name]');if(f){f.value=${JSON.stringify(name)};f.dispatchEvent(new Event('input',{bubbles:true,composed:true}));}},250);` : '';
  // A state after creating: the page's own Create App first, so it has `making`.
  const after = st ? `setTimeout(()=>{${['creating', 'created', 'failed', 'cancelled', 'dbmaking', 'dbmade', 'dbfailed', 'dbcancelled'].includes(st) ? `document.getElementById('create')?.click();` : ''}setTimeout(()=>{${states[st] || ''}},150);},900);` : '';
  const clicks = q.getAll('click').map((s, i) => `setTimeout(()=>{const e=document.querySelector(${JSON.stringify(s)});if(e?.tagName==='VSCODE-CHECKBOX'){e.checked=!e.checked;e.dispatchEvent(new Event('change',{bubbles:true}));}else{e?.click();}},${700 + i * 300});`).join('');
  const boot = `<style>html{${vars(light)}--vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:13px;}</style>
<script>const post=(m)=>window.postMessage(m,'*');const D=${JSON.stringify(details)};window.acquireVsCodeApi=()=>({postMessage:(m)=>{console.log('to host',JSON.stringify(m));
 if(m.type==='ready')setTimeout(()=>{post({type:'state',view:${JSON.stringify(view)}});post({type:'item',id:'${item}'});setTimeout(()=>{post({type:'detail',id:'${item}',detail:D['${item}']});Object.keys(D).filter(k=>k!=='${item}').forEach((k,i)=>setTimeout(()=>post({type:'detail',id:k,detail:D[k]}),200+i*100));},60);${typing}${after}${clicks}});
 if(m.type==='item')setTimeout(()=>post({type:'detail',id:m.id,detail:D[m.id]}),60);
 if(m.type==='values'){const key=JSON.stringify([m.id,m.name,m.location,m.settings]);const target=m.name&&m.location?m.location+'\\\\'+m.name:'';
  post({type:'command',id:m.id,key,text:'izzy new '+(D[m.id]&&D[m.id].settings.Auth?'starter':'kit')+' '+m.id+' -n '+(m.name||'<Name>')+' -o '+(target||'<Location>')+Object.entries(m.settings).map(([k,v])=>' --'+k.replace(/([a-z])([A-Z])/g,'$1-$2').toLowerCase()+(v===true?'':' '+v)).join(''),target,files:${files}});
  if(m.preview)setTimeout(()=>post({type:'summary',id:m.id,key,files:85,warnings:[],conflicts:0}),300);}
 },getState:()=>({}),setState:()=>{}});</script>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${boot}
<link rel="stylesheet" href="/vendor/codicon.css" id="vscode-codicon-stylesheet"><script type="module" src="/vendor/elements.js"></script>
<link rel="stylesheet" href="/configure/configure.css"><link rel="stylesheet" href="/add/add.css"><link rel="stylesheet" href="/fields/fields.css"><link rel="stylesheet" href="/apps/apps.css"></head><body class="${light ? 'vscode-light' : 'vscode-dark'}"><div id="app"></div><script src="/fields/fields.js"></script><script src="/apps/apps.js"></script></body></html>`;
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = /^\/(vendor|configure|fields|add|apps)\/(.+)$/.exec(u.pathname);
  if (m) {
    const f = path.join(repo, 'media', m[1], path.basename(m[2]));
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf';
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': type }); res.end(b); } });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page(u.searchParams));
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
