// The Add page outside VS Code, for a look in a browser:
//   node harness/add.js <repo> <folder with page.json and razor.json> [port]
// page.json and razor.json are `izzy add page --help --json` and `izzy add razor --help --json`; crud.json is
// `izzy add crud --help --json` (the models) and crud-model.json `izzy add crud <Model> --help --json`, answered for any model. Open
// templates.json is the page templates as addPage.ts's PageTemplate[], each an item `tpl:<id>` (item=tpl:legal; &crm the
// CRM kit, &noaccounts no individual accounts, &email email set up, &tag=<tag> the list's tag filter).
// layouts.json is izzy's page layouts the same way, each an item `lay:<id>` (item=lay:record-tabs).
// blocks.json is izzy's blocks the same way (each `izzy show block <id> --json` as a PageTemplate), each an item `blk:<id>`
// (item=blk:hero; the preview says Hero's level-1 heading warning, as izzy does on SuperCRM's Home.razor).
// http://127.0.0.1:5127/?item=page (or razor); &state=review, &state=applied, &state=refused or &state=undone show
// those states (item=crudGrid or crudPages for CRUD; &pro, &preview (Pro open, labels kept), &signedout for the account), &light the light theme, &name=<Name> types a name, &click=<selector> clicks once drawn (repeatable), &scroll=<px> scrolls the page first.
// components.json is `izzy show component --all --json` and list.json `izzy list --json` (its order): item=cmp:<id>
// (Catalog › Components); &target=<file>:<line> the editor's cursor, &recent=<id>,<id> the ones last inserted. A line past
// 30 reads as inside @code, and Insert answers as VS Code would.
// &hasfooter: the layout has a footer, which izzy won't replace unasked (item=blk:footer).
// &set=<field>:<value> picks a value in a dropdown (item=tpl:reports&set=Model:Deal).
// Codicons show; VS Code Elements load from media/vendor.
const path = require('path');
const fs = require('fs');
const http = require('http');
const [repo, dataDir] = process.argv.slice(2);
const port = Number(process.argv[4] || 5127);
const read = (f) => { const t = fs.readFileSync(path.join(dataDir, f), 'utf8'); return JSON.parse(t.slice(t.indexOf('{'))); };
// Each required setting marked, as markRequired does in the extension.
const marked = (d) => { for (const n of d.parameters.required || []) { d.parameters.properties[n]['x-required'] = true; } return d.parameters.properties; };
const settings = { page: marked(read('page.json')), razor: marked(read('razor.json')) };
const crudAll = fs.existsSync(path.join(dataDir, 'crud.json')) ? read('crud.json') : null;
const crudModel = fs.existsSync(path.join(dataDir, 'crud-model.json')) ? read('crud-model.json').parameters.properties : null;
const templates = fs.existsSync(path.join(dataDir, 'templates.json')) ? JSON.parse(fs.readFileSync(path.join(dataDir, 'templates.json'), 'utf8')) : null;
for (const t of templates || []) { settings[`tpl:${t.id}`] = t.settings; t.screens ||= []; }
const layouts = fs.existsSync(path.join(dataDir, 'layouts.json')) ? JSON.parse(fs.readFileSync(path.join(dataDir, 'layouts.json'), 'utf8')) : null;
for (const t of layouts || []) { settings[`lay:${t.id}`] = marked({ parameters: { properties: t.settings, required: ['Name'] } }); t.screens ||= []; }
const blocks = fs.existsSync(path.join(dataDir, 'blocks.json')) ? JSON.parse(fs.readFileSync(path.join(dataDir, 'blocks.json'), 'utf8')) : null;
for (const b of blocks || []) { settings[`blk:${b.id}`] = b.settings; b.screens ||= []; }
// As addPage.ts's host: izzy list's order, parts' summaries from their own entries.
const library = (() => {
  if (!fs.existsSync(path.join(dataDir, 'components.json'))) { return null; }
  const all = read('components.json').components;
  const lt = fs.existsSync(path.join(dataDir, 'list.json')) ? fs.readFileSync(path.join(dataDir, 'list.json'), 'utf8') : '[]';
  const order = new Map(JSON.parse(lt.slice(lt.indexOf('['))).filter((x) => x.kind === 'component').map((x, k) => [x.id, k]));
  const byName = new Map(all.map((x) => [x.name, x]));
  const entry = (x) => (typeof x === 'string' ? { name: x, summary: byName.get(x)?.summary } : x);
  return all.filter((x) => !x.partOf).sort((a, b) => (order.get(a.id) ?? 1e6) - (order.get(b.id) ?? 1e6)).map((d) => ({
    id: d.id, name: d.name, tag: d.tag || d.name, category: d.category, summary: d.summary, tier: d.tier, docs: d.docs, picture: d.picture, modes: d.modes,
    typeParameters: d.typeParameters || [], parameters: d.parameters, bindable: d.bindable || [], slots: (d.slots || []).map(entry), events: (d.events || []).map(entry), parts: (d.parts || []).map(entry) }));
})();
if (crudAll) { settings.crudGrid = settings.crudPages = crudAll.parameters.properties; }
settings.razor.Parameters.items['x-app-types'] = ['Contact', 'Company', 'Deal', 'Activity', 'Note', 'UserRow'];
const app = {
  routes: [{ address: '/', file: 'Components/Pages/Home.razor' }, { address: '/deals', file: 'Components/Pages/Deals/Index.razor' }, { address: '/Account/AccessDenied', file: 'Components/Account/Pages/AccessDenied.razor' }],
  layouts: ['EmptyLayout', 'MainLayout'], layoutFiles: ['Components/Layout/EmptyLayout.razor', 'Components/Layout/MainLayout.razor'], defaultLayout: 'MainLayout', nav: true, db: { provider: 'SQLite', context: 'ApplicationDbContext', connection: 'DefaultConnection' }, signIn: true, policies: ['ViewRecords', 'EditRecords', 'ManageUsers', 'ViewAudit'],
};
// As addPage.ts's addItems.
const TPL_ICONS = { users: 'organization', roles: 'shield', 'access-denied': 'lock', 'audit-log': 'history', maintenance: 'tools', legal: 'law', notifications: 'bell', notes: 'note', 'contact-form': 'mail', reports: 'graph', 'help-center': 'question' };
const items = [
  { id: 'page', title: 'New Blank Page', summary: 'A .razor page with an address.', group: 'Pages', icon: 'new-file' },
  ...(templates || []).map((t) => ({ id: `tpl:${t.id}`, title: t.name, summary: t.summary, group: 'Page templates', icon: TPL_ICONS[t.id] || 'file', tier: t.tier === 'pro' ? 'pro' : 'account', tags: t.tags })),
  ...(layouts || []).map((t) => ({ id: `lay:${t.id}`, title: t.name, summary: t.summary, group: 'Page layouts', icon: 'layout', tier: t.tier === 'free' ? undefined : t.tier, tags: t.tags })),
  { id: 'razor', title: 'New Component', summary: 'A .razor component used by tag.', group: 'Components', icon: 'extensions' },
  { id: 'crudGrid', title: 'CRUD Data Grid', summary: 'Pages that list, add, edit and delete a model’s records.', group: 'CRUD', icon: 'table', tier: 'account' },
  { id: 'crudPages', title: 'CRUD Pages', summary: 'Pages that list, add, edit and delete a model’s records.', group: 'CRUD', icon: 'table', tier: 'pro' },
  ...(blocks || []).map((b) => ({ id: `blk:${b.id}`, title: b.name, summary: b.summary, group: 'Blocks', icon: 'symbol-misc', tier: 'account', tags: b.tags })),
];
const vars = (light) => fs.readFileSync(path.join(repo, 'harness', 'configure.js'), 'utf8').match(light ? /\? `([^`]+)`/ : /: `(--vscode-foreground:#CCCCCC[^`]+)`/)[1];

function page(q) {
  const light = q.has('light');
  const st = q.get('state') || '';
  const item = q.get('item') || 'page';
  // What izzy says in an app (hand-off 52, 53), unless templates.json has it: the CRM kit refuses the admin pages, an
  // app with no accounts misses them.
  const ADMIN = { users: 'ManageUsers', roles: 'ManageUsers', 'audit-log': 'ViewAudit' };
  const tpls = (templates || []).map((t) => ({
    fits: !(q.has('crm') && ADMIN[t.id]),
    reason: q.has('crm') && ADMIN[t.id] ? 'Security/Policies.cs keeps the app’s roles and who has them (the CRM kit’s), and the app has its own screen for them.' : null,
    missing: q.has('noaccounts') && ['users', 'roles', 'access-denied'].includes(t.id) ? ['individual-accounts'] : [],
    has: t.id === 'access-denied' ? [{ starter: true, files: ['Components/Account/Pages/AccessDenied.razor'], route: '/Account/AccessDenied' }] : null,
    access: ADMIN[t.id] ? { policy: ADMIN[t.id], roles: ['Admin'] } : null,
    ...t,
  }));
  const view = { name: 'SuperCRM', items, settings, errors: {}, templates: tpls, layouts, blocks, app: { ...app, individual: !q.has('noaccounts'), email: q.has('email') }, account: { signedIn: !q.has('signedout'), pro: q.has('pro') || q.has('preview'), label: !q.has('pro'), preview: q.has('preview') }, components: library?.map(({ id, name, tag, category, summary, tier }) => ({ id, name, tag, category, summary, tier })), recent: (q.get('recent') || '').split(',').filter(Boolean),
    target: q.get('target') ? { file: q.get('target').split(':')[0], line: Number(q.get('target').split(':')[1]) } : undefined, crud: crudAll ? { models: q.has('nomodels') ? [] : crudAll.models, settings: crudAll.parameters.properties, considerations: [] } : undefined, tables: { provider: 'SQLite', count: 4, noModel: ['Invoices', 'Tags'] } };
  const files = item.startsWith('blk:')
    ? [{ path: 'Components/Pages/Home.razor', kind: 'changed', added: 24, removed: 0 }, ...(item === 'blk:hero' ? [{ path: 'wwwroot/images/hero-screenshot.svg', kind: 'new', added: 40 }] : [])]
    : item === 'page'
    ? [{ path: 'Components/Pages/Invoices.razor', kind: 'new', added: 10, removed: 0 }, { path: 'Components/Layout/NavMenu.razor', kind: 'changed', added: 6, removed: 0 }]
    : [{ path: 'Components/Shared/ContactCard.razor', kind: 'new', added: 15 }, { path: 'Components/Shared/ContactCard.razor.css', kind: 'new', added: 4 }];
  const after = st === 'review' ? `post({type:'review',item:'${item}',files:${JSON.stringify(files)},packages:[],warnings:[]});`
    : st === 'applied' ? `post({type:'applied',item:'${item}',what:'Created ${files[0].path.split('/').pop()} and changed ${files.length - 1}',created:${JSON.stringify(files.filter((f) => f.kind === 'new').map((f) => f.path))},changed:${JSON.stringify(files.filter((f) => f.kind !== 'new').map((f) => f.path))}});`
    : st === 'refused' ? `post({type:'refused',item:'${item}',message:'${files[0].path} already exists.'});`
    : st === 'undone' ? `post({type:'applied',item:'${item}',what:'Created 1 file',created:${JSON.stringify([files[0].path])}});setTimeout(()=>post({type:'undone',done:true}),50);` : '';
  const name = q.get('name');
  const typing = name ? `setTimeout(()=>{const f=document.querySelector('[data-f=Name]');f.value=${JSON.stringify(name)};f.dispatchEvent(new Event('input',{bubbles:true,composed:true}));},150);` : '';
  // &scroll=<px>: the page scrolled there before the clicks, to see that a click keeps its place.
  const scroll = q.get('scroll') ? `setTimeout(()=>{const p=document.querySelector('.pane');if(p)p.scrollTop=${Number(q.get('scroll'))};},300);` : '';
  const sets = q.getAll('set').map((s) => s.split(':')).map(([f, v]) => `setTimeout(()=>{const e=document.querySelector('vscode-single-select[data-f="${f}"]');if(e){e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}));}},600);`).join('');
  const clicks = sets + scroll + q.getAll('click').map((s, i) => `setTimeout(()=>{const e=document.querySelector(${JSON.stringify(s)});if(e?.tagName==='VSCODE-CHECKBOX'){e.checked=!e.checked;e.dispatchEvent(new Event('change',{bubbles:true}));}else{e?.click();}},${400 + i * 300});`).join('');
  const boot = `<style>html{${vars(light)}--vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:13px;}code{color:var(--vscode-textPreformat-foreground,#d7ba7d);background-color:var(--vscode-textPreformat-background,#ffffff1a);padding:1px 3px;border-radius:4px;}</style>
<script>let post=(m)=>window.postMessage(m,'*');window.acquireVsCodeApi=()=>({postMessage:(m)=>{console.log('to host',JSON.stringify(m));
 if(m.type==='ready')setTimeout(()=>{post({type:'item',item:'${item}'${q.get('route')?`,initial:{Route:${JSON.stringify(q.get('route'))}}`:''}});post({type:'state',view:${JSON.stringify(view)}});${typing}setTimeout(()=>{${after}},${name ? 600 : 50});${clicks}});
 if(m.type==='icons'){fetch('/icons.json').then(r=>r.json()).then(l=>post({type:'icons',sets:l.sets,icons:l.icons,used:{'Lucide.Pencil':3,'Lucide.House':1}})).catch(()=>post({type:'icons',icons:[],error:'izzy couldn’t list the icons. The IzzyBlazor log has the details.'}));return;}
 if(m.type==='component'){const all=${JSON.stringify(library || [])};setTimeout(()=>post({type:'component',component:all.find(x=>x.id===m.id)}),80);return;}
 if(m.type==='cmpPreview'){const all=${JSON.stringify((library || []).map((x) => [x.id, x.tag]))};const tag=(all.find(x=>x[0]===m.id)||[])[1];const key=m.id+'|'+m.file+'|'+m.line;const cmd='izzy add component '+m.id+(m.file&&m.line?' --at '+m.file+':'+m.line:'');setTimeout(()=>post({type:'cmpPreview',preview:!m.file||!m.line?{key,line:m.line,command:cmd}:m.line>30?{key,line:m.line,inCode:true,command:cmd}:{key,line:m.line,text:'<'+tag+'></'+tag+'>',command:cmd}}),250);return;}
 if(m.type==='cmpInsert'){setTimeout(()=>post({type:'cmpInserted',id:m.id,file:m.file,line:m.line,done:true,recent:[m.id]}),200);return;}
 if(m.type==='crudModel'){const s=${JSON.stringify(crudModel)};setTimeout(()=>post({type:'crudModel',model:m.model,settings:s}),200);return;}
 if(m.type==='values'&&${q.has('older')}){const was=post;post=(x)=>was(x.type==='summary'?{...x,details:[{id:'package-older',message:"contact: it's made for IzzyBlazor 0.1.0-alpha.50 or newer, and the app has 0.1.0-alpha.46. In an older version the content isn't held to its width or spaced. Update IzzyBlazor first: izzy upgrade --apply.",fix:{args:['upgrade','--apply','--to','0.1.0-alpha.50','--no-build']}}]}:x);}
 if(m.type==='values'){const v=m.values;post({type:'command',item:m.item,text:'izzy add '+m.item.replace('lay:','layout ')+Object.entries(v).map(([k,x])=>Array.isArray(x)?x.map(y=>' --'+k.toLowerCase().replace(/s$/,'')+' '+y).join(''):' --'+k.toLowerCase()+(x===true?'':' '+x)).join('')});
  if(m.preview&&m.item.startsWith('blk:')){const into=v.Into||'Components/Pages/Home.razor';if(m.item==='blk:footer'&&${q.has('hasfooter')}&&!v.Overwrite){setTimeout(()=>post({type:'summary',item:m.item,key:JSON.stringify(v),error:'warning: footer: '+into+' already has an AppFooter, so nothing was added.',details:[{id:'footer-exists',path:into}]}),200);return;}setTimeout(()=>post({type:'summary',item:m.item,key:JSON.stringify(v),created:m.item==='blk:hero'?['wwwroot/images/hero-screenshot.svg']:m.item==='blk:cookies'?['Components/Blocks/CookieNotice.razor','Components/Pages/Cookies.razor','Consent.cs']:[],changed:[into].concat(m.item==='blk:cookies'?['Program.cs','Components/_Imports.razor']:[]),packages:[],conflicts:[],warnings:m.item==='blk:hero'&&v.HeadingLevel!=='2'?["hero: "+into+" already has a level-1 heading, and the hero's headline is one too. Remove one, or set HeadingLevel to 2."]:[]}),300);return;}
  if(m.preview)setTimeout(()=>post({type:'summary',item:m.item,key:JSON.stringify(v),created:m.item.startsWith('tpl:')?['Components/Pages/'+({legal:'Privacy',maintenance:'Maintenance'}[m.item.slice(4)]||'Admin/'+m.item.slice(4))+'.razor']:m.item.startsWith('crud')?['Components/Pages/'+v.Model+'s/'+v.Model+'sGrid.razor','Components/Pages/'+v.Model+'s/'+v.Model+'Dialog.razor']:m.item==='page'?['Components/Pages/'+v.Name+'.razor']:['Components/'+v.Name+'.razor'].concat(v.Css?['Components/'+v.Name+'.razor.css']:[]),changed:m.item.startsWith('crud')?['Program.cs','Components/Layout/NavMenu.razor']:m.item==='page'&&v.Nav?['Components/Layout/NavMenu.razor']:[],packages:[],conflicts:[],warnings:m.item.startsWith('crud')&&v.Import&&String(v.Import)!=='new'?['The import finds deals by '+v.Import+', and nothing seen in the app keeps two from having the same. To have the database refuse one: [Index(nameof(Name), IsUnique = true)] on Deal, and a migration.']:[],settings:m.item==='tpl:reports'?{Route:v.Route||'reports/'+(v.Model||'order').toLowerCase()+'s',Date:v.Date||'ExpectedClose',Amount:v.Amount||'none',By:v.By||'Stage'}:{Title:v.Title||String(v.Name||'').replace(/([a-z])([A-Z])/g,(_,a,b)=>a+' '+b.toLowerCase())}}),300);}
 },getState:()=>(${JSON.stringify({ tag: q.get('tag') || '', cat: q.get('cat') || '' })}),setState:()=>{}});</script>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${boot}
<link rel="stylesheet" href="/vendor/codicon.css" id="vscode-codicon-stylesheet"><script type="module" src="/vendor/elements.js"></script>
<link rel="stylesheet" href="/configure/configure.css"><link rel="stylesheet" href="/icons/icons.css"><link rel="stylesheet" href="/add/add.css"><link rel="stylesheet" href="/fields/fields.css"></head><body class="${light ? 'vscode-light' : 'vscode-dark'}"><div id="app"></div><script src="/icons/icons.js"></script><script src="/fields/fields.js"></script><script src="/add/add.js"></script></body></html>`;
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = /^\/(vendor|configure|add|icons|fields)\/(.+)$/.exec(u.pathname);
  if (m) {
    const f = path.join(repo, 'media', m[1], path.basename(m[2]));
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf';
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': type }); res.end(b); } });
    return;
  }
  // icons.json (izzy list icons --json) fills the icon picker.
  if (u.pathname === '/icons.json') { fs.readFile(path.join(process.argv[3], 'icons.json'), (e, b) => { res.writeHead(e ? 404 : 200, { 'content-type': 'application/json' }); res.end(b); }); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page(u.searchParams));
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
