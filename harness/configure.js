// The Configure page outside VS Code, for a look in a browser:
//   node harness/configure.js <repo> <folder with email.json, database.json, auth.json> [port]
// The JSON files are `izzy email --json`, `izzy database --json` and `izzy auth --json` for an app, and app.json
// (`izzy app --json`) for the App tab, whose pictures are read from the folder it names, and tables.json
// (`izzy database tables --json`) for the Database tab's Tables, read as if just now (&pro for a Pro account). Open
// http://127.0.0.1:5126/?tab=email (or database, auth, policies, app); add &state=review, &state=applied, &state=checked,
// &state=failed, &state=pending (a migration not applied) or &state=setup (email set up) to see those states, &light for the light theme, &click=<selector> to click something once drawn (repeatable), &scroll=<px> to scroll the page after the clicks. On Sign-in, &click=[data-way=google] picks a way.
// Codicons show; VS Code Elements load from media/vendor. Run npm run compile first.
const path = require('path');
const fs = require('fs');
const http = require('http');
const [repo, dataDir] = process.argv.slice(2);
const port = Number(process.argv[4] || 5126);
const read = (f) => { const t = fs.readFileSync(path.join(dataDir, f), 'utf8'); return JSON.parse(t.slice(t.indexOf('{'))); };
const email = read('email.json'), database = read('database.json'), auth = read('auth.json');
const app = fs.existsSync(path.join(dataDir, 'app.json')) ? read('app.json') : null;
const tables = fs.existsSync(path.join(dataDir, 'tables.json')) ? read('tables.json') : null;
const TYPES = { '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const images = {};
for (const p of app ? [...app.icons.map((i) => i.path), app.settings.properties.SocialImage?.default].filter(Boolean) : []) {
  const f = path.join(app.project.folder, p);
  if (fs.existsSync(f)) { images[p] = `data:${TYPES[path.extname(f).toLowerCase()] || 'image/png'};base64,${fs.readFileSync(f).toString('base64')}`; }
}
// The Policies tab from izzy's own JSON (auth.json's policies with their uses), as the extension builds it; policy-add.json
// (`izzy policy add --help --json`) for the form's settings when it's there. &permission makes every policy a Roles page's.
const policyDesc = fs.existsSync(path.join(dataDir, 'policy-add.json')) ? read('policy-add.json')
  : { parameters: { properties: { Name: { type: 'string', 'x-positional': true, pattern: '^[A-Z][A-Za-z0-9_]*$' }, Role: { type: 'array', 'x-option': 'role', items: { type: 'string', 'x-suggestions': (auth.roles || []).map((r) => r.name) } }, Description: { type: 'string', 'x-option': 'description' } } } };
const policiesOf = (q) => {
  const a = q.has('permission') ? { ...auth, policies: (auth.policies || []).map((p) => ({ ...p, permission: true })) } : auth;
  return require(path.join(repo, 'out', 'policies.js')).policiesViewOf({ name: 'SuperCRM' }, a, policyDesc);
};
// Email set up, for &state=setup and the check states.
const setupEmail = JSON.parse(JSON.stringify(email));
setupEmail.provider = 'smtp';
Object.assign(setupEmail.settings.properties.Host, { default: 'smtp.resend.com' });
Object.assign(setupEmail.settings.properties.UserName, { default: 'resend' });
Object.assign(setupEmail.settings.properties.From, { default: 'noreply@northstar.example' });
Object.assign(setupEmail.settings.properties.FromName, { default: 'SuperCRM' });
setupEmail.password = { set: true, key: 'Email:Password' };
setupEmail.identity = { throughEmailSender: true };

// Email not set up, for &fresh.
const freshEmail = JSON.parse(JSON.stringify(email));
freshEmail.provider = null; freshEmail.password = { set: false };

const vars = (light) => light
  ? `--vscode-foreground:#3B3B3B;--vscode-descriptionForeground:#6E6E6E;--vscode-editor-background:#FFFFFF;--vscode-panel-border:#E5E5E5;--vscode-widget-border:#E5E5E5;--vscode-focusBorder:#005FB8;--vscode-button-background:#005FB8;--vscode-button-foreground:#fff;--vscode-button-secondaryBackground:#E5E5E5;--vscode-button-secondaryForeground:#3B3B3B;--vscode-input-background:#fff;--vscode-input-foreground:#3B3B3B;--vscode-input-border:#CECECE;--vscode-settings-textInputBorder:#CECECE;--vscode-list-hoverBackground:#F2F2F2;--vscode-list-activeSelectionBackground:#E8E8E8;--vscode-list-activeSelectionForeground:#000;--vscode-textLink-foreground:#005FB8;--vscode-errorForeground:#C72E0F;--vscode-editorWarning-foreground:#895503;--vscode-testing-iconPassed:#2E7D32;--vscode-badge-background:#CCCCCC;--vscode-badge-foreground:#3B3B3B;--vscode-settings-modifiedItemIndicator:#005FB8;--vscode-textBlockQuote-background:#F8F8F8;--vscode-gitDecoration-addedResourceForeground:#2E7D32;--vscode-gitDecoration-deletedResourceForeground:#C72E0F;--vscode-inputValidation-infoBackground:#E6F2FA;--vscode-inputValidation-infoBorder:#005FB8;--vscode-textCodeBlock-background:rgba(220,220,220,0.4);--vscode-editor-foreground:#3B3B3B;`
  : `--vscode-foreground:#CCCCCC;--vscode-descriptionForeground:#9D9D9D;--vscode-editor-background:#1F1F1F;--vscode-panel-border:#2B2B2B;--vscode-widget-border:#313131;--vscode-focusBorder:#0078D4;--vscode-button-background:#0078D4;--vscode-button-foreground:#fff;--vscode-button-secondaryBackground:#313131;--vscode-button-secondaryForeground:#CCCCCC;--vscode-input-background:#313131;--vscode-input-foreground:#CCCCCC;--vscode-input-border:#3C3C3C;--vscode-settings-textInputBorder:#3C3C3C;--vscode-list-hoverBackground:#2A2D2E;--vscode-list-activeSelectionBackground:#04395E;--vscode-list-activeSelectionForeground:#fff;--vscode-textLink-foreground:#4DAAFC;--vscode-errorForeground:#F85149;--vscode-editorWarning-foreground:#CCA700;--vscode-testing-iconPassed:#89D185;--vscode-badge-background:#616161;--vscode-badge-foreground:#F8F8F8;--vscode-settings-modifiedItemIndicator:#0078D4;--vscode-textBlockQuote-background:#2B2B2B;--vscode-gitDecoration-addedResourceForeground:#81B88B;--vscode-gitDecoration-deletedResourceForeground:#C74E39;--vscode-inputValidation-infoBackground:#063B49;--vscode-inputValidation-infoBorder:#007ACC;--vscode-textCodeBlock-background:rgba(10,10,10,0.4);--vscode-editor-foreground:#CCCCCC;`;

function page(q) {
  const light = q.has('light');
  const st = q.get('state') || '';
  const tab = q.get('tab') || 'database';
  // &fresh: email not set up yet.
  const mail = q.has('fresh') ? freshEmail : st && st !== 'review' ? setupEmail : email;
  const checks = st === 'checked' ? { email: { at: Date.now() - 60000, check: { ok: true } }, database: { at: Date.now() - 60000, check: { ok: true, migrations: { pending: [] } } } }
    : st === 'pending' ? { database: { at: Date.now() - 30000, check: { ok: true, database: 'supercrm', migrations: { applied: [], pending: ['00000000000000_InitialSchema'], notInApp: [] } } } }
    : st === 'failed' ? { email: { at: Date.now(), check: { ok: false, error: { kind: 'auth', message: '535 Authentication failed: the user name or password is wrong.' } } } } : {};
  const signIn = require(path.join(repo, 'out', 'configure.js')).signInView(auth);
  const areas = require(path.join(repo, 'out', 'configure.js')).settingsAreas({ email: mail, database, auth, app });
  const policies = policiesOf(q);
  const view = { name: 'SuperCRM', email: mail, database, auth, policies, signIn, app, images, areas, checks, errors: {}, pro: q.has('pro'), tables: tables ? { at: Date.now() - 20000, result: tables } : undefined };
  // &dbmissing: the database isn't made yet (=server: a server's; =plain: an app that doesn't make it on start); &dbchecked: after Check the Connection.
  if (q.has('dbmissing')) {
    const kind = q.get('dbmissing');
    view.dbMissing = kind === 'server' ? { host: 'localhost\SQLEXPRESS', name: 'SuperCRM', migratesOnStart: true } : { file: 'Data/app.db', migratesOnStart: kind !== 'plain' };
    view.tables = undefined;
    if (q.has('dbchecked')) { view.checks = { ...view.checks, database: { at: Date.now() - 3000, check: { ok: false, error: { kind: 'database-missing', field: 'File', message: "Data/app.db isn't there.", migratesOnStart: kind !== 'plain' } } } }; }
  }
  const after = st === 'review' ? `post({type:'review',tab:'${tab}',files:[{path:'appsettings.json',kind:'changed',added:9,removed:0},{path:'Program.cs',kind:'changed',added:6,removed:1},{path:'Email/EmailSender.cs',kind:'new',added:48,removed:0}],packages:[],secret:'Email:Password'});`
    : st === 'applied' ? `post({type:'applied',tab:'${tab}',what:'Changed 2 files and created 1'});` : '';
  // &click=<selector> (again for more): clicked in turn once the page is drawn, to show a state a click makes.
  const clicks = q.getAll('click').map((s, i) => `setTimeout(()=>{const e=document.querySelector(${JSON.stringify(s)});if(e?.tagName==='VSCODE-CHECKBOX'){e.checked=!e.checked;e.dispatchEvent(new Event('change'));}else{e?.click();}},${300 + i * 300});`).join('');
  // As VS Code does: its variables on <html>'s style attribute, its default styles in #_defaultStyles.
  const rootStyle = `${vars(light)}--vscode-font-family:"Segoe UI",sans-serif;--vscode-font-size:13px;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:13px;`.replace(/\s+/g, ' ').replace(/"/g, '&quot;');
  const boot = `<style id="_defaultStyles">body { background-color: transparent; color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); margin: 0; padding: 0; } html { background: var(--vscode-editor-background); }</style>
<script>const post=(m)=>window.postMessage(m,'*');window.acquireVsCodeApi=()=>({postMessage:(m)=>{console.log('to host',JSON.stringify(m));
 if(m.type==='ready')setTimeout(()=>{post({type:'state',view:${JSON.stringify(view)},tab:'${tab}'});${after}${clicks}${q.get('scroll') ? `setTimeout(()=>{window.scrollTo(0,${Number(q.get('scroll'))});setTimeout(()=>{document.body.dataset.scrolled=window.scrollY+':'+Math.round(document.getElementById('areas').getBoundingClientRect().top);},100);},${400 + q.getAll('click').length * 300});` : ''}});
 if(m.type==='icons'){fetch('/icons.json').then(r=>r.json()).then(l=>post({type:'icons',sets:l.sets,icons:l.icons,used:{'Lucide.Pencil':3,'Lucide.House':1}})).catch(()=>post({type:'icons',icons:[],error:'izzy couldn’t list the icons. The IzzyBlazor log has the details.'}));return;}
 // Accounts: &users=none (an empty database) or &users=error (izzy can't open it); else SuperCRM's three.
 if(m.type==='users')setTimeout(()=>post(${JSON.stringify(q.get('users') === 'error' || q.has('dbmissing') ? { type: 'users', error: "izzy couldn't open the accounts' database: Data/app.db isn't there. The app makes it the first time it runs (in Data/Setup.cs), or izzy database update makes it now, with its tables." } : { type: 'users', roles: [{ name: 'Admin' }, { name: 'Manager' }, { name: 'Viewer' }], users: q.get('users') === 'none' ? [] : [{ email: 'alex@northstar.example', confirmed: true, roles: ['Manager'] }, { email: 'jamie@northstar.example', confirmed: true, roles: ['Admin'] }, { email: 'taylor@northstar.example', confirmed: false, roles: ['Viewer'] }] })}),100);
 // People to preview as: SuperCRM's izzy people (&people=none: none of your own), the command from personaArgs.
 if(m.type==='personas')setTimeout(()=>post(${JSON.stringify({ type: 'personas', installed: !q.has('nopiece'), accounts: !q.has('noaccounts'), personas: [
   { name: 'Me', as: 'me', roles: [], claims: {}, user: null, source: 'builtin' }, { name: 'Signed out', as: 'signed-out', roles: [], claims: {}, user: null, source: 'builtin' },
   ...[['Admin', 'jamie'], ['Manager', 'alex'], ['Viewer', 'taylor']].map(([r, u]) => ({ name: r, as: 'role:' + r, roles: [r], claims: {}, user: u + '@northstar.example', source: 'derived' })),
   ...(auth.policies || []).map((p) => ({ name: p.description || p.name, as: 'policy:' + p.name, roles: p.roles || [], claims: {}, user: 'jamie@northstar.example', source: 'policy' })),
   ...(q.get('people') === 'none' ? [] : [{ name: 'Support agent', as: 'persona:Support agent', roles: ['Viewer'], claims: { Region: 'EU' }, user: null, source: 'custom' }, { name: 'West manager', as: 'persona:West manager', roles: ['Manager'], claims: {}, user: 'alex@northstar.example', source: 'custom' }]) ] })}),150);
 if(m.type==='persona'&&m.command){fetch('/personaargs',{method:'POST',body:JSON.stringify(m.values)}).then(r=>r.text()).then(t=>post({type:'personaCommand',text:t}));return;}
 if(m.type==='persona'&&m.op==='add'){post({type:'preparing',tab:'auth'});setTimeout(()=>post({type:'review',tab:'auth',files:[{path:'.izzy/preview.json',kind:'changed',added:8,removed:0}],packages:[]}),300);return;}
 if(m.type==='user')setTimeout(()=>post({type:'userDone',op:m.op,email:m.email,result:{user:{email:m.email},emailConfirmedBefore:m.op==='set'&&!m.confirmEmail,emailConfirmed:true,rolesGiven:m.roles,rolesHad:[],created:m.op==='add',passwordLink:m.op==='add'?'https://localhost:7028/Account/ResetPassword?userId=7be6da26&code=Q2ZESjhMQUhBT0JqR0VWQnZm':null}}),400);
 if(m.type==='pull'&&m.command){const pulled=${JSON.stringify((tables?.tables || []).filter((t) => t.pulled).map((t) => t.name))};post({type:'pullCommand',text:['izzy database pull',...m.pull.tables.filter(t=>!pulled.includes(t)).map(t=>'--table '+t),...m.pull.remove.map(t=>'--remove '+t),!pulled.length&&m.pull.store==='dapper'?'--store dapper':''].filter(Boolean).join(' ')});return;}
 if(m.type==='command'&&m.tab==='policies'){fetch('/policyargs',{method:'POST',body:JSON.stringify(m.values)}).then(r=>r.text()).then(t=>post({type:'command',tab:'policies',text:t}));return;}
 if(m.type==='removeWay'){post({type:'preparing',tab:'auth'});setTimeout(()=>{post({type:'reviewEnd',tab:'auth'});post({type:'wayRefused',way:m.way,message:'The CRM kit’s team, roles and invites (Security/Policies.cs) are written for Individual accounts, and izzy can’t take them out, so SuperCRM keeps its Individual accounts.'});},300);return;}
 if(m.type==='policy'&&m.op==='remove'){const p=${JSON.stringify((auth.policies || []).map((p) => ({ name: p.name, uses: p.uses || [] })))}.find(x=>x.name===m.values.Name);setTimeout(()=>{post({type:'reviewEnd',tab:'policies'});if(p&&p.uses.length)post({type:'policyRefused',op:'remove',name:p.name,message:'The app still uses '+p.name+'.',uses:p.uses});},300);post({type:'preparing',tab:'policies'});return;}
 if(m.type==='command')post({type:'command',tab:m.tab,text:'izzy '+m.tab+' '+(m.tab==='auth'?'add '+m.way:m.tab==='database'||m.tab==='app'?'set':${JSON.stringify(!!(st && st !== 'review'))}?'set':'add smtp')+Object.entries(m.values).map(([k,v])=>' --'+k.toLowerCase()+' '+v).join('')});},getState:()=>({}),setState:()=>{}});</script>`;
  return `<!DOCTYPE html><html lang="en" style="${rootStyle}"><head><meta charset="utf-8">${boot}
<link rel="stylesheet" href="/vendor/codicon.css" id="vscode-codicon-stylesheet"><script type="module" src="/vendor/elements.js"></script>
<link rel="stylesheet" href="/configure/configure.css"><link rel="stylesheet" href="/icons/icons.css"><link rel="stylesheet" href="/fields/fields.css"></head><body class="${light ? 'vscode-light' : 'vscode-dark'}"><div class="settings" id="settings"><div role="tablist" class="stabs" id="areas" aria-label="Settings"></div><div id="app" role="tabpanel"></div></div><script src="/icons/icons.js"></script><script src="/fields/fields.js"></script><script src="/configure/configure.js"></script></body></html>`;
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = /^\/(vendor|configure|icons|fields)\/(.+)$/.exec(u.pathname);
  if (m) {
    const f = path.join(repo, 'media', m[1], path.basename(m[2]));
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'font/ttf';
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': type }); res.end(b); } });
    return;
  }
  if (u.pathname === '/policyargs') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { const v = JSON.parse(body); res.end(v.Name ? 'izzy ' + require(path.join(repo, 'out', 'configure.js')).policyChangeArgs(policyDesc, v.op || 'add', v).map((x) => (/[\s"]/.test(x) || x === '' ? JSON.stringify(x) : x)).join(' ') : ''); });
    return;
  }
  if (u.pathname === '/personaargs') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { res.end('izzy ' + require(path.join(repo, 'out', 'configure.js')).personaArgs('add', JSON.parse(body)).map((x) => (/[\s"]/.test(x) || x === '' ? JSON.stringify(x) : x)).join(' ')); });
    return;
  }
  // icons.json (izzy list icons --json) fills the icon picker.
  if (u.pathname === '/icons.json') { fs.readFile(path.join(dataDir, 'icons.json'), (e, b) => { res.writeHead(e ? 404 : 200, { 'content-type': 'application/json' }); res.end(b); }); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page(u.searchParams));
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
