// Catalog › Apps: a new app from one of izzy's starters or app kits (the Apps board, concept C). The list down the
// side, the item's picture and screens, izzy's settings in four numbered sections (Where it goes, How it works, Look,
// Details), the bar with what izzy will make, its command and Create App; then the steps and the ways to open the app,
// all in the page. Shared-ready: it knows izzy's settings and the messages in appsPage.ts, nothing about VS Code beyond
// acquireVsCodeApi, which the other IDEs' hosts provide.
(() => {
  const host = acquireVsCodeApi();
  const saved = host.getState() || {};
  let view = null;
  let item = saved.item || 'blazor';
  let listFilter = '';
  let listTag = saved.tag || '';
  /** izzy's description of each item: { detail } or { error } or { gated }. */
  const details = {};
  /** Per item, what was typed (Name, Location and izzy's settings by name). */
  const edits = {};
  const E = (id = item) => (edits[id] ??= {});
  /** The command and the folder's state for the values last sent, and izzy's preview of them. */
  let command = null;
  const summary = {};
  /** Details open. */
  let detailsOpen = !!saved.details;
  /** Making an app: { kind: 'creating' | 'created' | 'cancelled', id, name, target, steps, lines, … }; or 'stale' / 'refused' cards over the settings. */
  let making = null;
  let notice = null;
  let narrow = window.innerWidth <= 600;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = (name, cls = '', extra = '') => `<vscode-icon name="${name}" class="${cls}" ${extra}></vscode-icon>`;
  /** A codicon drawn by the font at once: Elements' icons draw a frame or two after the page is rebuilt, so the list's blinked on every pick. */
  const glyph = (name, cls = '') => `<span class="codicon codicon-${name} ${cls}" aria-hidden="true"></span>`;
  const cmdHtml = (text) => (!text ? '' : String(text).split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' '));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const btn = (id, label, secondary, extra = '') => `<vscode-button id="${id}" ${secondary ? 'secondary' : ''} ${extra}>${label}</vscode-button>`;
  const card = (html, acts = '', ic = 'info', kind = 'gate') => `<div class="card2 ${kind}">${icon(ic, 'ic')}<div class="msg"><div>${html}</div>${acts ? `<div class="buttons">${acts}</div>` : ''}</div></div>`;
  const keep = () => host.setState({ item, tag: listTag, details: detailsOpen });
  const signedIn = () => !view?.account || view.account.signedIn;
  const isPro = () => !!view?.account?.pro;
  const labelPro = () => view?.account?.label ?? !isPro();
  const pro = (t = 'Pro') => (t === 'Account' ? `<span class="pro acct" title="Needs a free IzzyBlazor account">Account</span>`
    : labelPro() ? `<span class="pro" title="${view?.account?.preview ? 'Free while Pro is in preview. Once Pro is on sale, this needs a Pro plan.' : 'Part of IzzyBlazor Pro'}">${esc(t)}</span>` : '');
  const tierChip = (t) => (t === 'pro' ? pro() : t === 'account' && !signedIn() ? pro('Account') : '');
  const md = (t) => esc(t).replace(/`([^`]+)`/g, '<span class="mono">$1</span>');

  const itemOf = (id = item) => view?.items?.find((x) => x.id === id);
  const detailOf = (id = item) => details[id]?.detail;
  const S = (id = item) => detailOf(id)?.settings || {};
  const kindWord = (it) => (it?.kind === 'kit' ? 'app kit' : 'starter');

  // ------------------------------------------------------------ izzy's settings, placed as the board has them

  /** The sections, by izzy's setting names; anything else izzy adds goes under Details. */
  const HOW = ['Interactivity', 'Auth', 'Registration', 'Passwords', 'ConfirmEmail', 'TwoFactor', 'Database', 'UseLocalDB', 'SampleRecords'];
  const LOOK = ['Preset', 'Brand', 'Nav', 'Shell', 'ContentWidth', 'LinkStyle', 'LinkPosition'];
  const ACCOUNT = ['Registration', 'Passwords', 'ConfirmEmail', 'TwoFactor'];
  /** Labels the board uses where izzy's differ ("Login" is Sign-in everywhere in the extension). */
  const LABELS = { Interactivity: 'Interactive mode', Auth: 'Sign-in', ConfirmEmail: 'Confirm email before sign-in', AllInteractive: 'Every page interactive', SampleRecords: 'Sample records', LinkStyle: 'Current page’s link', LinkPosition: 'Header links' };
  const CHOICE = {
    Interactivity: { None: 'Static only' },
    Auth: { Entra: 'Entra ID', Oidc: 'OpenID Connect' },
    LinkStyle: { Line: 'Underlined', Soft: 'Tinted' },
    LinkPosition: { Center: 'Centered', Start: 'At the start' },
    Database: { Sqlite: 'SQLite', SqlServer: 'SQL Server', Postgres: 'PostgreSQL' },
  };
  const HINTS = {
    Interactivity: {
      None: 'Every page stays static, and IzzyBlazor’s components are still interactive on them. Your own pages take input through links and form posts. You can add a mode later in Program.cs.',
      Server: 'Pages are static, and IzzyBlazor’s components are interactive on them. A page that needs more runs on the server over a live connection.',
      WebAssembly: 'Pages are static, and IzzyBlazor’s components are interactive on them. A page that needs more runs in the browser.',
      Auto: 'Pages are static, and IzzyBlazor’s components are interactive on them. A page that needs more runs on the server first, then in the browser once its code has downloaded.',
    },
    /** With Every page interactive on (Details): where every page runs. */
    Everywhere: {
      Server: 'Every page runs on the server over a live connection.',
      WebAssembly: 'Every page runs in the browser.',
      Auto: 'Every page runs on the server first, then in the browser once its code has downloaded.',
    },
    AllInteractive: {
      off: 'Pages are static, and each page that needs more asks for it.',
      on: 'Every page runs interactively, in the mode chosen above.',
    },
    Auth: {
      None: 'No sign-in. You can add it later in Settings › Sign-in.',
      Individual: 'People’s accounts are kept in the app’s database.',
      Entra: 'People sign in with your organization’s Microsoft Entra ID accounts. Set the app’s IDs in Settings › Sign-in afterward.',
      Oidc: 'People sign in through an OpenID Connect provider, such as Auth0, Okta or Keycloak. Set it up in Settings › Sign-in afterward.',
    },
    LinkStyle: { Line: 'The link to the page a visitor is on has a line under it.', Soft: 'The link to the page a visitor is on has a tinted background.' },
    LinkPosition: { Center: 'The links are in the middle of the header.', Start: 'The links come right after the app’s name.' },
    Nav: { Sidebar: 'Links run down the side and become a drawer on phones.', Top: 'Links run across the top bar and become a menu on phones.' },
  };
  const hidden = (n, s) => s['x-hidden'] || n === 'NoRestore' || s['x-option'] === 'name' || s['x-option'] === 'output';
  const labelOf = (n) => LABELS[n] || S()[n]?.title || n;
  const choiceTitle = (n, v) => CHOICE[n]?.[v] || v;
  const defOf = (n) => { const s = S()[n] || {}; return s.type === 'boolean' ? s.default === true || s.default === 'true' : s.default ?? ''; };
  const val = (n) => (n in E() ? E()[n] : defOf(n));
  const isKit = () => itemOf()?.kind === 'kit';
  /** "Standard (36px controls, Blue on Neutral)" in izzy's description: each choice's own words. */
  const parens = (n) => Object.fromEntries([...String(S()[n]?.description || '').matchAll(/(\w+) \(([^)]+)\)/g)].map((m) => [m[1], m[2]]));
  const sentence = (t) => (t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}.` : '');

  /** Shown only where it means something: the account options with Individual sign-in, LocalDB with SQL Server. */
  function shows(n) {
    const s = S();
    if (n === 'AllInteractive') { return val('Interactivity') !== 'None'; }
    if (ACCOUNT.includes(n)) { return !s.Auth || val('Auth') === 'Individual'; }
    if (n === 'UseLocalDB') { return val('Database') === 'SqlServer' || (val('Database') === 'None' && val('Auth') === 'Individual'); }
    return true;
  }
  const shownNames = () => Object.entries(S()).filter(([n, s]) => !hidden(n, s) && shows(n)).map(([n]) => n);

  /** What's sent: what differs from izzy's default, of the settings shown. */
  function settingsOut() {
    const out = {};
    for (const n of shownNames()) {
      if (!(n in E())) { continue; }
      const v = E()[n];
      if (v === defOf(n) || (n === 'Brand' && !String(v).trim())) { continue; }
      out[n] = n === 'Brand' ? String(v).trim().toLowerCase() : v;
    }
    return out;
  }
  const nameOf = () => String(E().Name ?? '').trim();
  const locationOf = () => String(E().Location ?? view?.location ?? '').trim();
  const targetOf = () => (nameOf() && locationOf() ? `${locationOf().replace(/[\\/]+$/, '')}${view?.sep || '\\'}${nameOf()}` : '');
  const keyOf = () => JSON.stringify([item, nameOf(), locationOf(), settingsOut()]);
  /** The last command was for this name and location: its count of the folder's files still holds while izzy is asked about other settings. */
  function sameFolder() {
    if (!command?.key) { return false; }
    try { const [, n, l] = JSON.parse(command.key); return n === nameOf() && l === locationOf(); } catch { return false; }
  }

  // ------------------------------------------------------------ checks before izzy runs, and the gates

  const CSHARP = /^[A-Za-z_][A-Za-z0-9_.]*$/;
  const NUM = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  /** A C# name from what was typed: "2nd CRM" → SecondCrm, "my app" → MyApp. */
  function suggest(v) {
    const words = String(v).replace(/^(\d)(st|nd|rd|th)\b/i, (_, d) => ({ 1: 'First', 2: 'Second', 3: 'Third' })[d] || `${NUM[d]}th`)
      .split(/[^A-Za-z0-9_]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + (w === w.toUpperCase() && w.length > 1 ? w.slice(1).toLowerCase() : w.slice(1)));
    let t = words.join('');
    if (/^\d/.test(t)) { t = NUM[t[0]] + t.slice(1); }
    return CSHARP.test(t) ? t : 'MyApp';
  }
  /** An example name for the app picked: a kit by what it is (AcmeHelpDesk); a starter's name says how it's laid out, so AcmeApp but for the two that say what it's for. */
  function exampleName() {
    const it = itemOf();
    return suggest(`Acme ${it?.kind === 'kit' ? it.name : { docs: 'Docs', site: 'Site' }[it?.id] || 'App'}`);
  }
  function problems() {
    const p = {};
    const n = nameOf();
    if (n && !CSHARP.test(n)) { p.Name = { text: `A C# name starts with a letter or underscore and uses only letters, digits, dots and underscores: try ${suggest(n)}.`, fix: suggest(n) }; }
    if (locationOf() && n && sameFolder() && command.files > 0) { p.Location = { text: `${command.target} already has ${plural(command.files, 'file', 'files')}. Choose another location or name.`, folder: command.target }; }
    const b = String(E().Brand ?? '').trim();
    const pat = S().Brand?.pattern;
    if (b && pat && !new RegExp(pat).test(b.toLowerCase())) { p.Brand = { text: 'Pick a color above, or type a hex color such as #0a7d5a.' }; }
    return p;
  }
  /** What an app can't be made without (the page's own fields, not izzy's settings). */
  const required = () => (making || !detailOf() || gate() === 'account' ? [] : [
    { name: 'Name', label: 'Name', empty: !nameOf(), say: 'Give the app a name.' },
    { name: 'Location', label: 'Location', empty: !locationOf(), say: 'Choose where the app goes.' }]);
  /** A Pro choice picked without Pro: [setting, value]. */
  const proPick = () => Object.entries(itemOf()?.proChoices || {}).find(([n, vs]) => shownNames().includes(n) && vs.includes(String(val(n))));
  function gate() {
    const it = itemOf();
    if (!it) { return ''; }
    if (it.tier === 'account' && !signedIn()) { return 'account'; }
    if (it.tier === 'pro' && !isPro()) { return 'pro'; }
    if (proPick() && !isPro()) { return 'value'; }
    return '';
  }
  const ready = () => !!detailOf() && !!nameOf() && !!locationOf() && !Object.keys(problems()).length && gate() !== 'account';
  const answered = () => { const s = summary[item]; return s && s.key === keyOf() && !s.error && !s.gated; };
  const canCreate = () => ready() && answered() && !gate() && !making;

  // ------------------------------------------------------------ fields

  const lab = (t, title = '') => `<div class="lab"><span class="ln" ${title ? `title="${esc(title)}"` : ''}>${esc(t)}</span></div>`;
  const under = (n, help = '') => {
    const bad = problems()[n] || IzzyFields.said(n);
    if (bad) { return `<p class="fl bad" id="under-${n}">${icon('error', 'ei')}<span>${esc(bad.text)}${bad.fix ? ` <button class="link" data-fix="${esc(n)}" data-to="${esc(bad.fix)}">Use ${esc(bad.fix)}</button>` : ''}${bad.folder ? ` <button class="link" data-reveal="${esc(bad.folder)}">Show the Folder</button>` : ''}</span></p>`; }
    return helpP(n, help);
  };
  /** A note whose words follow a choice: every wording in one place, only the current one seen, so the note keeps the height of its longest and nothing below it moves. */
  function helpInner(n, help) {
    const all = [...new Set([help, ...variantsOf(n)].filter(Boolean))];
    if (all.length < 2) { return md(help); }
    return all.map((t) => (t === help ? `<span class="on">${md(t)}</span>` : `<span aria-hidden="true">${md(t)}</span>`)).join('');
  }
  function helpP(n, help) {
    const inner = helpInner(n, help);
    return `<p class="fl help${inner.includes('<span aria-hidden') ? ' stack' : ''}" id="under-${n}" ${inner ? '' : 'hidden'}>${inner}</p>`;
  }
  /** Every note a field can show, whatever is picked. */
  function variantsOf(n) {
    const s = S();
    switch (n) {
      case 'Interactivity': return [...Object.values(HINTS.Interactivity), ...(shows('AllInteractive') ? Object.values(HINTS.Everywhere) : [])];
      case 'AllInteractive': return Object.values(HINTS.AllInteractive);
      case 'Auth': return Object.values(HINTS.Auth);
      case 'LinkStyle': case 'LinkPosition': return Object.values(HINTS[n]);
      case 'Nav': return Object.values(HINTS.Nav);
      case 'Database': return Object.values(DB_HINTS);
      case 'Preset': case 'Shell': return s[n] ? Object.values(parens(n)).map(sentence) : [];
      case 'Brand': return s.Brand ? [brandHelp(''), ...brandNames().map((x) => brandHelp(x))] : [];
      default: return [];
    }
  }
  function seg(n) {
    const s = S()[n], v = String(val(n)), pros = itemOf()?.proChoices?.[n] || [];
    return `<div class="seg" role="radiogroup" aria-label="${esc(labelOf(n))}">${s.enum.map((x) => `<button role="radio" data-seg="${esc(n)}" data-v="${esc(x)}" aria-pressed="${v === x}">${esc(choiceTitle(n, x))}${pros.includes(x) && labelPro() ? ` ${pro()}` : ''}</button>`).join('')}</div>`;
  }
  const checkNote = (n, note) => `<div class="cbn">${check(n)}<p class="note">${esc(note)}</p></div>`;
  const check = (n, label = labelOf(n)) => `<vscode-checkbox data-f="${esc(n)}" label="${esc(label)}" title="${esc(S()[n]?.description || '')}" ${val(n) === true ? 'checked' : ''}></vscode-checkbox>`;
  /** A setting as the board draws it: a switch for a few choices, a checkbox, a dropdown, a text field. */
  function field(n, help = '') {
    const s = S()[n];
    if (!s) { return ''; }
    let f;
    if (s.type === 'boolean') { return `<div class="f${mod(n) ? ' mod' : ''}" data-field="${esc(n)}">${check(n)}${under(n, help)}</div>`; }
    if (s.enum && s.enum.length > 1 && s.enum.length <= 5) { f = seg(n); }
    else if (s.enum) { f = `<vscode-single-select data-f="${esc(n)}" aria-label="${esc(labelOf(n))}">${s.enum.map((x) => `<vscode-option value="${esc(x)}" ${String(val(n)) === x ? 'selected' : ''}>${esc(choiceTitle(n, x))}</vscode-option>`).join('')}</vscode-single-select>`; }
    else { f = `<vscode-textfield data-f="${esc(n)}" value="${esc(val(n))}" aria-label="${esc(labelOf(n))}"></vscode-textfield>`; }
    return `<div class="f${mod(n) ? ' mod' : ''}" data-field="${esc(n)}">${lab(labelOf(n), s.description)}${f}${under(n, help)}${proNote(n)}</div>`;
  }
  /** Under a Pro choice picked without Pro: what it is, Get Pro… and the free one instead. */
  function proNote(n) {
    const p = proPick();
    if (!p || p[0] !== n || isPro()) { return ''; }
    const free = (S()[n].enum || []).find((x) => !(itemOf().proChoices[n] || []).includes(x)) || defOf(n);
    return `<div class="fl pronote">${icon('lock', 'dim')}<span>${esc(choiceTitle(n, p[1]))} is a Pro ${esc(labelOf(n).toLowerCase())}. Pick another, or get Pro to create the app with it. <button class="link" id="getPro">Get Pro…</button> <button class="link" data-seg="${esc(n)}" data-v="${esc(free)}">Use ${esc(choiceTitle(n, free))}</button></span></div>`;
  }

  // The notes under the choices that change with them.
  function dbHint() {
    const d = val('Database'), ind = val('Auth') === 'Individual';
    if (d === 'Sqlite') { return DB_HINTS.Sqlite; }
    if (d === 'SqlServer') { return val('UseLocalDB') ? DB_HINTS.LocalDB : DB_HINTS.SqlServer; }
    if (d === 'Postgres') { return DB_HINTS.Postgres; }
    return ind ? DB_HINTS.NoneIndividual : DB_HINTS.None;
  }
  const DB_HINTS = {
    Sqlite: 'The data goes in a file beside the app, Data/app.db. You don’t need a server.',
    LocalDB: 'The app uses SQL Server LocalDB on this computer (Windows only).',
    SqlServer: 'The app connects to SQL Server on this computer with your Windows sign-in. You can change the connection in Settings › Database.',
    Postgres: 'Set your server’s connection in Settings › Database afterward.',
    NoneIndividual: 'With Individual sign-in, accounts still go in an SQLite file, Data/app.db.',
    None: 'No database. You can add one later in Settings › Database.',
  };
  const brandNames = () => /\^\(([a-z|]+)\)\$/.exec(S().Brand?.pattern || '')?.[1]?.split('|') || [];
  /** The preset's own brand, which an empty Brand keeps (the Theme tab's PRESET_COLORS; a kit has no Preset: Standard's). */
  const PRESET_BRAND = { Standard: 'blue', Compact: 'indigo', Soft: 'teal', Editorial: 'ink' };
  const presetBrand = () => PRESET_BRAND[S().Preset ? val('Preset') : 'Standard'] || 'blue';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const BRAND_HEX = { blue: '#2563eb', ink: '#18181b', indigo: '#4f46e5', violet: '#7c3aed', teal: '#0d9488', green: '#16a34a', rose: '#e11d48' };
  function brandHelp(as) {
    const v = as === undefined ? String(val('Brand') || '').trim().toLowerCase() : as;
    if (!v) { return `${cap(presetBrand())}, the ${S().Preset ? `${val('Preset')} preset’s` : 'default'} color. Buttons, links and selection use it.`; }
    return `${brandNames().includes(v) ? v.charAt(0).toUpperCase() + v.slice(1) : v}. Buttons, links and selection use it.`;
  }
  const whereHelp = () => (!nameOf() || !locationOf() ? '' : `izzy creates ${targetOf()}.${locationOf() === view.location ? ' This is the last location you used.' : ''}`);
  /** A custom color shown on the custom dot (and in the hex box, from the picker) without drawing the page again. */
  function showCustom(v, fromPicker) {
    const ok = /^#[0-9a-f]{6}$/i.test(v);
    for (const d of document.querySelectorAll('[data-brand]')) { d.setAttribute('aria-pressed', 'false'); }
    const lab = document.querySelector('.bcustom'), dot = document.querySelector('.bcdot');
    lab?.classList.add('picked');
    if (dot) { if (ok) { dot.style.background = v; } else { dot.removeAttribute('style'); } }
    if (fromPicker) { const tf = document.querySelector('vscode-textfield[data-f="Brand"]'); if (tf) { tf.value = v; } }
  }
  function brandField() {
    if (!S().Brand) { return ''; }
    const v = String(val('Brand') || '').trim().toLowerCase();
    const names = brandNames();
    const custom = v && !names.includes(v);
    const shown = v || presetBrand();
    const dots = names.map((x) => `<button class="bdot" data-brand="${esc(x)}" aria-pressed="${!custom && shown === x}" title="${esc(x.charAt(0).toUpperCase() + x.slice(1))}" aria-label="${esc(x)}" style="background:${BRAND_HEX[x] || 'var(--vscode-foreground)'}"></button>`).join('');
    const help = brandHelp();
    // As on the Appearance page: the named colors, then a dot holding the system's color picker, then the hex.
    const hex = custom && /^#[0-9a-f]{6}$/i.test(v) ? v : '';
    const pick = `<label class="bdot bcustom${custom ? ' picked' : ''}" title="Pick a custom brand color"><input type="color" id="brandPick" value="${esc(hex || BRAND_HEX[shown] || '#2563eb')}" aria-label="Pick a custom brand color"><span class="bcdot"${hex ? ` style="background:${esc(hex)}"` : ''}></span></label>`;
    return `<div class="f" data-field="Brand">${lab('Brand color', S().Brand.description)}<div class="brandrow"><div class="bdots" role="group" aria-label="Brand color">${dots}${pick}</div>
      <vscode-textfield data-f="Brand" class="hexin mono" value="${esc(custom ? String(E().Brand ?? '') : BRAND_HEX[shown] || '')}" aria-label="A hex color"></vscode-textfield></div>${under('Brand', help)}</div>`;
  }

  function whereHtml() {
    const help = whereHelp();
    return `${sec(1, 'Where it goes', 'Checked here, before izzy runs.')}
      <div class="f${mod('Name') ? ' mod' : ''}" data-field="Name">${lab('Name', 'The project and its namespace take this name.')}<vscode-textfield data-f="Name" value="${esc(E().Name ?? '')}" placeholder="e.g. ${esc(exampleName())}" aria-label="Name"></vscode-textfield>${under('Name', 'The project and its namespace take this name.')}</div>
      <div class="f" data-field="Location">${lab('Location')}<div class="withbtn"><vscode-textfield data-f="Location" class="mono" value="${esc(locationOf())}" aria-label="Location"></vscode-textfield><vscode-button secondary id="browse">Browse…</vscode-button></div>${under('Location', help)}</div>`;
  }
  function howHtml() {
    const s = S();
    const any = HOW.some((n) => s[n]);
    if (!any) { return ''; }
    const kitFixed = !s.Auth && ACCOUNT.some((n) => s[n]);
    let h = sec(2, 'How it works', kitFixed ? 'Sign-in is fixed: Individual accounts, in an SQLite database.' : s.Auth || s.Database ? 'Sign-in and the database are hard to change later, so choose them now.' : 'You can change these later.');
    if (s.Interactivity) {
      const mode = val('Interactivity');
      h += field('Interactivity', (shows('AllInteractive') && val('AllInteractive') === true && HINTS.Everywhere[mode]) || HINTS.Interactivity[mode] || '');
    }
    const acct = ACCOUNT.filter((n) => s[n] && shows(n));
    if (s.Auth) {
      h += `<div class="f${mod('Auth') ? ' mod' : ''}" data-field="Auth">${lab('Sign-in', s.Auth.description)}${seg('Auth')}${under('Auth', HINTS.Auth[val('Auth')] || '')}</div>`;
      if (acct.length) { h += `<div class="aopt agrid">${acct.map((n) => check(n)).join('')}</div>`; }
    } else if (acct.length) {
      h += `<div class="f" data-field="Auth">${lab('Sign-in')}</div><div class="aopt agrid">${acct.map((n) => check(n)).join('')}</div>`;
    }
    if (s.Database) { h += field('Database', dbHint()); }
    if (s.UseLocalDB && shows('UseLocalDB')) { h += field('UseLocalDB'); }
    if (s.SampleRecords) { h += `<div class="f" data-field="SampleRecords">${lab('Sample data')}</div><div class="aopt">${checkNote('SampleRecords', s.SampleRecords.description || '')}</div>`; }
    return section('How it works', h);
  }
  function lookHtml() {
    const s = S();
    if (!LOOK.some((n) => s[n])) { return ''; }
    let h = sec(3, 'Look', isKit() ? 'The same controls as Appearance.' : s.LinkStyle ? 'You can change the preset and the brand color later in Appearance.' : 'The same controls as Appearance, where you can change all of them later.');
    if (s.Preset) { h += field('Preset', sentence(parens('Preset')[val('Preset')])); }
    h += brandField();
    if (s.Nav) { h += field('Nav', HINTS.Nav[val('Nav')] || ''); }
    if (s.Shell) { h += field('Shell', sentence(parens('Shell')[val('Shell')])); }
    if (s.ContentWidth) { h += field('ContentWidth', 'The width is in rem. Auto is the full width beside a sidebar and 72 rem under a top bar.'); }
    for (const n of ['LinkPosition', 'LinkStyle']) { if (s[n]) { h += field(n, HINTS[n][val(n)] || ''); } }
    return section('Look', h);
  }
  const rest = () => shownNames().filter((n) => !HOW.includes(n) && !LOOK.includes(n));
  /** Details' line: what each is set to, in a few words. */
  function detailsSum() {
    const on = (n) => val(n) === true;
    const s = S();
    const parts = [];
    if (s.Mcp) { parts.push(`coding agents ${on('Mcp') ? 'on' : 'off'}`); }
    if (s.NoEditorFiles) { parts.push(`editor files ${on('NoEditorFiles') ? 'left out' : 'kept'}`); }
    if (s.Empty) { parts.push(`sample pages ${on('Empty') ? 'left out' : 'kept'}`); }
    const tech = [s.Framework ? String(val('Framework')) : '', s.NoHttps ? (on('NoHttps') ? 'no HTTPS' : 'HTTPS') : '', s.ExcludeLaunchSettings ? (on('ExcludeLaunchSettings') ? 'no launch settings' : 'launch settings') : '',
      s.UseProgramMain && on('UseProgramMain') ? 'a Program class' : '', s.LocalhostTld && on('LocalhostTld') ? 'a .dev.localhost address' : ''].filter(Boolean);
    if (tech.length) { parts.push(tech.join(', ')); }
    for (const n of rest()) { if (!['Mcp', 'NoEditorFiles', 'Empty', 'Framework', 'NoHttps', 'ExcludeLaunchSettings', 'UseProgramMain', 'LocalhostTld'].includes(n) && n in E() && E()[n] !== defOf(n)) { parts.push(labelOf(n).toLowerCase()); } }
    const t = parts.join(' · ');
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function detailsHtml() {
    const ns = rest();
    if (!ns.length) { return ''; }
    const n = LOOK.some((x) => S()[x]) ? 4 : 3;
    return section('Details', `${sec(n, 'Details', 'Each has a good default.')}<details class="more amore" id="more" ${detailsOpen ? 'open' : ''}><summary><span class="mt">More settings</span><span class="dim" id="moreSum">${esc(detailsSum())}</span></summary>
      <div class="dbody">${ns.map((x) => field(x, x === 'AllInteractive' ? HINTS.AllInteractive[val(x) ? 'on' : 'off'] : '')).join('')}</div></details>`);
  }
  /** A numbered section's heading, as the board draws it: the number in a ring, the title and a line under it. */
  const sec = (n, title, sub) => `<div class="ahead"><span class="anum">${n}</span><div><h3 class="at">${esc(title)}</h3><p class="note">${esc(sub)}</p></div></div>`;
  const section = (label, inner) => (inner ? `<section class="asec" aria-label="${esc(label)}">${inner}</section>` : '');
  /** Changed from izzy's default: the field gets the modified bar. */
  const mod = (n) => (n === 'Name' ? !!nameOf() : n in settingsOut());

  // ------------------------------------------------------------ the item's page

  const srcAttrs = (p, file, file2x) => `src="${esc(file)}"${file2x ? ` srcset="${esc(file)} 1x, ${esc(file2x)} 2x"` : ''}${p.width && p.height ? ` width="${p.width}" height="${p.height}"` : ''}`;
  const picPair = (p, alt = '') => `<img class="light" decoding="sync" ${srcAttrs(p, p.light, p.light2x)} alt="${esc(alt)}"><img class="dark" decoding="sync" ${srcAttrs(p, p.dark || p.light, p.dark2x || p.light2x)} alt="${esc(alt)}">`;
  const shot = {};
  /** A thumbnail swaps the picture in place: drawing the page again reloaded every image and the page flashed (Israel).
   *  The frame keeps its size, so nothing else moves. */
  function showShot(k) {
    const sc = (details[item]?.detail?.screens || [])[k];
    if (!sc) { return; }
    shot[item] = k;
    const [light, dark] = document.querySelectorAll('.tshot img');
    const set = (img, isDark) => {
      if (!img) { return; }
      const [file, file2x] = isDark ? [sc.dark || sc.light, sc.dark2x || sc.light2x] : [sc.light, sc.light2x];
      if (file2x) { img.srcset = `${file} 1x, ${file2x} 2x`; } else { img.removeAttribute('srcset'); }
      img.src = file;
      if (sc.width && sc.height) { img.width = sc.width; img.height = sc.height; }
      img.alt = sc.caption || '';
    };
    set(light, false); set(dark, true);
    for (const x of document.querySelectorAll('[data-shot]')) { x.setAttribute('aria-current', String(Number(x.dataset.shot) === k)); }
  }
  function shotHtml(it, d) {
    const screens = d.screens || [];
    const k = Math.min(shot[it.id] || 0, Math.max(0, screens.length - 1));
    const pic = screens[k] || d.picture;
    if (!pic) { return ''; }
    const thumbs = (sc) => `<img class="light" decoding="sync" src="${esc(sc.thumb)}" alt=""><img class="dark" decoding="sync" src="${esc(sc.thumbDark)}" alt="">`;
    const big = [d.picture, ...screens].filter((p) => p?.width && p?.height).sort((a, b) => b.width - a.width)[0];
    const frame = big ? ` style="width: ${big.width}px; aspect-ratio: ${big.width} / ${big.height}"` : '';
    return `<figure class="tshot ashot"${frame}>${picPair(pic, screens[k]?.caption || `${it.name}, as izzy makes it`)}</figure>
      ${screens.length > 1 ? `<div class="tthumbs" role="list" aria-label="Screens">${screens.map((sc, i) => `<button class="tthumb" role="listitem" data-shot="${i}" aria-current="${i === k}" title="${esc(sc.caption)}" aria-label="${esc(sc.caption || `Screen ${i + 1}`)}">${thumbs(sc)}</button>`).join('')}</div>` : ''}`;
  }

  function gateCard() {
    const it = itemOf(), g = gate();
    if (g === 'account') { return card(`<b>${esc(it.name)} needs a free IzzyBlazor account.</b> Sign in once, in the browser. Nothing is created until you sign in.`, btn('signIn', 'Sign In…') + btn('signUp', 'Create a Free Account…', true), 'lock'); }
    if (g === 'pro') { return card(`<b>${esc(it.name)} is a Pro ${kindWord(it)}.</b> You can look through it and fill it in; Create App waits for Pro.`, btn('getPro', 'Get Pro…') + (signedIn() ? '' : btn('signIn', 'Sign In…', true)), 'lock'); }
    return '';
  }

  function itemPage() {
    const it = itemOf();
    if (!it) { return view?.error ? card(`<b>izzy couldn’t list its starters and app kits.</b> ${esc(view.error)}`, btn('output', 'Show Log', true), 'error', 'err') : ''; }
    const d = details[item];
    let h = notice?.id === item ? noticeHtml() : '';
    h += gateCard();
    h += `<div class="thd"><h2 class="title">${esc(it.name)}</h2><span class="note">${it.kind === 'kit' ? 'App kit' : 'Starter'}</span>${tierChip(it.tier)}${d?.detail?.docs ? `<button class="link" data-docs="${esc(d.detail.docs)}">Docs ↗</button>` : ''}</div>
      <p class="sub dim">${esc(it.summary)}</p>`;
    if (!d) { return h + `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy about ${esc(it.name)}…</span></div>`; }
    if (d.error) { return h + card(`<b>izzy couldn’t describe ${esc(it.name)}.</b> ${esc(d.error)}`, btn('output', 'Show Log', true), 'error', 'err'); }
    if (d.detail) { h += shotHtml(it, d.detail); }
    const notes = [...(d.detail?.requires || []).map((t) => ['Needs', t]), ...(d.detail?.considerations || []).map((t) => ['Good to know', t])];
    if (notes.length) { h += `<div class="anotes">${notes.map(([k, t]) => `<p class="help"><b>${esc(k)}:</b> ${md(t)}</p>`).join('')}</div>`; }
    // Signed out on an account item: Where it goes only (P2); the rest fills in after signing in.
    if (gate() === 'account' || d.gated) { return h + `<div class="form aform" data-form>${section('Where it goes', whereHtml())}<p class="note after">The settings fill in after you sign in.</p></div>`; }
    return h + `<div class="form aform" data-form>${section('Where it goes', whereHtml())}${howHtml()}${lookHtml()}${detailsHtml()}</div>`;
  }

  // ------------------------------------------------------------ creating, and the result

  const STEP_TITLES = { write: 'Write the files', restore: 'Restore packages', build: 'Build', database: 'Make the database' };
  /** The steps this app has: the database step only for an app with one (izzy's preview has migrations). */
  const stepKeys = () => ['write', 'restore', 'build', ...(making?.database ? ['database'] : [])];
  const clock = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const secs = (ms) => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : clock(ms));
  function stepDetail(k, st) {
    if (st.state === 'done' && k === 'database') {
      const db = st.db || {}, n = (db.applied || []).length;
      return db.created || n ? `${db.database || 'Made'}, ${plural(n, 'migration', 'migrations')}, ${secs(st.ms)}` : `${db.database || 'The database'} was already there, ${secs(st.ms)}`;
    }
    if (st.state === 'done') { return k === 'write' ? `${plural(making.files || 0, 'file', 'files')}, ${secs(st.ms)}` : k === 'restore' ? `Restored, ${secs(st.ms)}` : `Built, ${secs(st.ms)}`; }
    if (st.state === 'running') { const t = clock(Date.now() - st.at); return k === 'restore' ? `${t} so far. The first restore on a computer can take a minute or more.` : k === 'database' ? `izzy is making the database and its tables. ${t} so far.` : k === 'build' ? `${t} so far.` : 'izzy is writing them…'; }
    if (st.state === 'failed') { return st.error || 'This step failed. The output has the details.'; }
    if (st.state === 'skipped') { return 'Not run.'; }
    return k === 'restore' ? 'Gets the NuGet packages the app uses.' : k === 'build' ? 'Checks that it compiles.' : k === 'database' ? 'Makes the app’s database, with its tables.' : '';
  }
  function stepsHtml() {
    const ic = { done: ['pass', 'okc'], running: ['loading', 'dim', 'spin'], failed: ['error', 'errc'], skipped: ['circle-slash', 'dim'], waiting: ['circle-large-outline', 'dim'] };
    return `<ol class="msteps">${stepKeys().map((k) => {
      const st = making.steps[k] || { state: 'waiting' };
      const [name, cls, spin] = ic[st.state];
      return `<li class="mstep is-${st.state}">${icon(name, cls, spin || '')}<div><div class="stt">${STEP_TITLES[k]}</div><div class="dim" id="sd-${k}">${esc(stepDetail(k, st))}</div></div></li>`;
    }).join('')}</ol>`;
  }
  const outHtml = (open) => `<details class="izout" ${open ? 'open' : ''}><summary>Output</summary><pre id="outLines">${esc(making.lines.slice(-300).join('\n'))}</pre></details>`;
  function phrases(m) {
    const v = m.settings, s = m.schema || {};
    const auth = s.Auth ? (v.Auth ?? s.Auth.default) : ACCOUNT.some((n) => s[n]) ? 'Individual' : 'None';
    const db = s.Database ? (v.Database ?? s.Database.default) : auth === 'Individual' ? 'Sqlite' : 'None';
    const dbText = db === 'Sqlite' || (db === 'None' && auth === 'Individual') ? 'an SQLite database' : db === 'SqlServer' ? 'a SQL Server database' : db === 'Postgres' ? 'a PostgreSQL database' : '';
    const authText = auth === 'None' ? '' : `${{ Individual: 'Individual', Entra: 'Entra ID', Oidc: 'OpenID Connect' }[auth] || auth} sign-in`;
    return { dbText, authText };
  }
  function creatingHtml() {
    const it = itemOf(making.id);
    const others = making.blocked ? card(`${esc(making.name)} is still being created. Wait for it to finish, or cancel it, before choosing another app.`, '', 'info', 'plain') : '';
    return `${others}<h2 class="title">Creating ${esc(making.name)}</h2><p class="sub dim">From ${esc(it?.name || '')}, in <span class="mono">${esc(making.target)}</span></p>
      ${stepsHtml()}${outHtml(true)}
      <div class="buttons cancelrow">${making.cancelling ? `<span class="dim">Stopping after this step…</span>` : btn('cancel', 'Cancel', true)}<span class="dim">${making.steps.database?.state === 'running' ? 'Stops making the database. The app is ready either way.' : 'Stops after the current step. The files already written stay; you can delete the folder.'}</span></div>`;
  }
  /** The ways to open it, the default first: a new window while a folder is open here (Open Here would close it). */
  function openHtml() {
    const o = view?.open;
    const ways = o ? [['window', 'Open in New Window', `This window keeps ${o} and this page.`], ['here', 'Open Here', `The app replaces ${o} in this window, and this page closes.`], ['workspace', 'Add to Workspace', `${o} and ${making.name} open side by side in this window.`]]
      : [['here', 'Open Here', 'Nothing is open in this window, so nothing closes.'], ['window', 'Open in New Window', 'This window stays empty.']];
    return `<h3 class="next">Open it</h3><div class="ways">${ways.map(([how, t, d], i) => `<div class="way"><vscode-button ${i ? 'secondary' : ''} data-open="${how}">${t}</vscode-button><span class="dim">${esc(d)}</span></div>`).join('')}</div>
      <p class="help">When it opens, Get Started shows the first steps: Preview with Hot Reload, then Settings and Appearance.</p>`;
  }
  function createdHtml() {
    const { dbText, authText } = phrases(making);
    const failed = making.failed, cancelled = making.kind === 'cancelled' && making.skipped !== 'database';
    const has = [authText, dbText ? `${dbText}${/SQLite/.test(dbText) ? ' at Data/app.db' : ''}` : ''].filter(Boolean);
    let h = `<h2 class="title">${esc(making.name)} ${failed || cancelled ? 'was created' : 'is ready'}</h2><p class="sub mono">${esc(making.target)}</p>`;
    if (failed || cancelled) {
      h += stepsHtml();
      const why = cancelled ? `You stopped before ${making.skipped === 'build' ? 'the build' : 'restoring packages'}. The folder is usable: restore and build it here or after opening it.`
        : failed === 'restore' ? 'The folder is usable, but packages didn’t restore. This is usually the network or a NuGet source. Fix it, then restore again here or after opening the app.'
          : 'The folder is usable, but the app didn’t build. The output has the errors; open the app to fix them.';
      h += card(esc(why), btn('restoreAgain', failed === 'build' ? 'Build Again' : cancelled ? 'Restore and Build' : 'Restore Again', true) + btn('output', 'Show Log', true), 'warning', 'warn');
      h += outHtml(false);
    } else {
      const db = making.steps.database?.state === 'done' ? making.steps.database.db : null;
      if (making.database) { h += stepsHtml(); }
      // A database that failed to make has its own card, which says the app is ready.
      if (making.dbFailed === undefined || making.dbSkipped) {
        h += card(`izzy wrote ${plural(making.files || 0, 'file', 'files')}, the packages restored, and the app builds.${has.length ? ` The app has ${esc(andList(has))}.` : ''}`
          + (db ? ` izzy made the database${db.database && !has.some((x) => x.includes(db.database)) ? ` at ${esc(db.database)}` : ''}, with its tables.` : ''), '', 'pass', 'ok');
      }
      h += dbHtml();
    }
    h += openHtml();
    h += `<p class="another"><button class="link" id="another">Create Another App</button> <span class="dim">· No Undo here: delete the folder to remove it.</span></p>`;
    return h;
  }
  /** The database step didn't finish: the app is ready, only its database isn't made (failed, cancelled or skipped). */
  function dbHtml() {
    if (making.dbFailed !== undefined && !making.dbSkipped) {
      return card(`<b>The app is ready, but izzy couldn’t make its database.</b> ${making.dbFailed ? `izzy said: “${esc(making.dbFailed)}”` : 'The log has the details.'} Fix the problem and choose Try Again, or choose Skip and make it later from Settings › Database once the app is open.`,
        btn('dbAgain', 'Try Again', true) + btn('output', 'Show Log', true) + btn('dbSkip', 'Skip', true), 'warning', 'warn');
    }
    if (making.dbFailed !== undefined || making.skipped === 'database') {
      return `<p class="help dbline">You ${making.skipped === 'database' ? 'cancelled' : 'skipped'} making the database. Once the app is open, Settings › Database has Make It Now.</p>`;
    }
    return '';
  }

  function noticeHtml() {
    if (notice.kind === 'stale') { return card(`<b>${esc(notice.target)} changed after izzy checked it.</b> ${notice.files ? `${plural(notice.files, 'file', 'files')} appeared in it, so izzy wrote nothing.` : 'izzy wrote nothing.'} Your settings are kept: create the app somewhere else, or empty the folder and try again.`, `<vscode-button secondary data-reveal="${esc(notice.target)}">Show the Folder</vscode-button>`, 'warning', 'warn'); }
    if (notice.kind === 'refused') {
      return card(`<b>izzy couldn’t create the app.</b> ${notice.message ? `“${esc(notice.message)}”` : ''} ${notice.written ? `Some files were written to ${esc(notice.target)}; you can delete the folder.` : 'Nothing was written.'} Your settings are kept.`,
        btn('output', 'Show Log', true) + btn('tryAgain', 'Try Again', true), 'error', 'err');
    }
    return '';
  }

  // ------------------------------------------------------------ the page

  function listHtml() {
    const f = listFilter.trim().toLowerCase();
    const items = (view?.items || []).filter((x) => x.id === item || ((!listTag || x.tags.includes(listTag)) && (!f || x.name.toLowerCase().includes(f))));
    const group = (kind, title) => { const xs = items.filter((x) => x.kind === kind); return xs.length ? `<div class="grp">${title}</div>${xs.map((x) => `<button class="item" role="option" data-item="${esc(x.id)}" aria-selected="${x.id === item}" title="${esc(x.summary)}">${glyph(kind === 'kit' ? 'package' : 'window', 'ic')}<span class="name">${esc(x.name)}</span>${tierChip(x.tier)}</button>`).join('')}` : ''; };
    const hiddenN = (view?.items?.length || 0) - items.length;
    const setup = view?.setup ? `<p class="lfoot dim">${esc(view.setup)} is open here. <button class="link" id="setupHere">Set Up IzzyBlazor in This App…</button></p>` : '';
    return group('starter', 'Starters') + group('kit', 'App kits') + (hiddenN ? `<p class="lnone dim">${plural(hiddenN, 'app', 'apps')} hidden by the filter. <button class="link" id="clearFilter">Show All</button></p>` : '') + setup;
  }
  const allTags = () => [...new Set((view?.items || []).flatMap((x) => x.tags))].sort((a, b) => a.localeCompare(b));
  const tagSelect = (id) => (allTags().length ? `<vscode-single-select id="${id}" class="tagsel" aria-label="Filter by tag"><vscode-option value="" ${listTag ? '' : 'selected'}>All tags</vscode-option>${allTags().map((t) => `<vscode-option value="${esc(t)}" ${t === listTag ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>` : '');
  const picker = () => `<div class="picker"><vscode-single-select id="pick" aria-label="App">${(view?.items || []).map((x) => `<vscode-option value="${esc(x.id)}" ${x.id === item ? 'selected' : ''}>${esc(x.name)}</vscode-option>`).join('')}</vscode-single-select>${tagSelect('pickTag')}</div>`;

  function body() {
    if (making && making.id === item) { return `<div class="tpl">${making.kind === 'creating' ? creatingHtml() : createdHtml()}</div>`; }
    return `<div class="tpl">${itemPage()}</div>`;
  }
  const showBar = () => !(making && making.id === item) && !!detailOf();

  let drawnAt = '', opened = false;
  function render() {
    const app = $('app');
    app.removeAttribute('aria-busy');
    const where = `${item}:${making?.id === item ? making.kind : ''}`;
    const top = where === drawnAt ? document.querySelector('.pscroll')?.scrollTop ?? 0 : 0, listTop = document.querySelector('.list')?.scrollTop ?? 0;
    const keepH = top ? document.querySelector('.pscroll')?.scrollHeight ?? 0 : 0;
    opened = where !== drawnAt;
    app.innerHTML = `<div class="addcols appscols ${narrow ? 'narrow' : ''}">${narrow ? '' : `<nav class="list" aria-label="Apps"><div class="lhead">Apps${view?.items?.length ? ` <span class="dim">${view.items.length}</span>` : ''}</div><div class="lfilters"><vscode-textfield id="listFilter" placeholder="Filter by name" aria-label="Filter by name" value="${esc(listFilter)}"></vscode-textfield>${tagSelect('listTag')}</div><div id="items" role="listbox" aria-label="Apps">${listHtml()}</div></nav>`}
      <div class="pane"><div class="pscroll"><main id="main" class="apps">${narrow && view?.items?.length ? picker() : ''}${body()}</main></div>${showBar() ? barHtml() : ''}</div></div>`;
    drawnAt = where;
    const pane = document.querySelector('.pscroll'), side = document.querySelector('.list');
    barLine(); // the bar's sentence first: drawn empty, the bar is a line shorter and the scroll below would be set against the wrong height
    const main = $('main');
    if (keepH && main) { main.style.minHeight = `${keepH}px`; setTimeout(() => { if (main.isConnected) { main.style.minHeight = ''; } }, 500); }
    if (pane) {
      pane.scrollTop = top;
      // Clamped while Elements draws its controls: put it back once they have, unless the person has scrolled since.
      if (top && pane.scrollTop !== top) { const was = pane.scrollTop; for (const ms of [0, 50, 150]) { setTimeout(() => { if (pane.isConnected && pane.scrollTop === was) { pane.scrollTop = top; } }, ms); } }
    }
    if (side) { side.scrollTop = listTop; setTimeout(() => { if (side.isConnected) { side.scrollTop = listTop; } }); }
    const out = $('outLines');
    if (out) { out.scrollTop = out.scrollHeight; }
    after();
  }

  function barHtml() {
    return `<div class="bar" id="bar"><div class="line"><vscode-icon id="whatIc" name="info" class="dim"></vscode-icon><span class="what" id="what" role="status"></span></div>
      <div class="row">${btn('create', 'Create App')}<span class="cmd" id="cmd">${cmdHtml(command?.text || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy the izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }
  const BAR_KINDS = { info: ['info', 'dim'], error: ['error', 'errc'], warn: ['warning', 'warnc'], busy: ['loading', 'dim'], gate: ['lock', 'dim'] };
  /** The last sentence izzy answered for, kept while it works out a changed setting so the bar doesn't change height. */
  let lastLine = null;
  /** The bar names fields to fill in or fix, so pressing Create App goes to the first. */
  let askable = false;
  function barLine() {
    const el = $('what');
    if (!el) { return; }
    const s = summary[item], g = gate(), fields = making ? null : IzzyFields.bar();
    let t, html, kind = 'info';
    if (g === 'account') { t = 'Sign in to create the app.'; kind = 'gate'; }
    else if (fields) { html = fields.html; kind = fields.error ? 'error' : 'info'; }
    else if (g === 'value') { const p = proPick(); t = `${choiceTitle(p[0], p[1])} needs Pro. Pick another ${labelOf(p[0]).toLowerCase()} or get Pro.`; kind = 'gate'; }
    else if (!s || s === 'asking' || s.key !== keyOf()) { t = lastLine?.item === item ? lastLine.t : 'izzy is working it out…'; kind = 'busy'; }
    else if (s.error) { t = s.error; kind = 'error'; }
    else {
      const { dbText, authText } = phrases({ settings: settingsOut(), schema: S() });
      const has = [plural(s.files, 'file', 'files'), dbText, authText].filter(Boolean);
      t = `izzy creates ${nameOf()} in ${targetOf()}: ${andList(has)}. Then the packages restore and the app builds.`;
      if (g === 'pro') { t = `Get Pro to create ${nameOf()}. izzy would create ${andList(has)}.`; kind = 'gate'; }
      if (s.warnings?.length) { t += ` ${s.warnings.join(' ')}`; kind = 'warn'; }
    }
    if (!html && (kind === 'info' || kind === 'warn')) { lastLine = { item, t }; }
    // Only when it changed: a link in it keeps the focus, and it isn't read out again.
    html ??= esc(t);
    if (el.dataset.was !== html) { el.innerHTML = html; el.dataset.was = html; }
    askable = !!fields && html === fields.html;
    const ic = $('whatIc');
    const [n, cls] = BAR_KINDS[kind];
    if (ic) { if (ic.getAttribute('name') !== n) { ic.setAttribute('name', n); } ic.setAttribute('class', cls); if (kind === 'busy') { ic.setAttribute('spin', ''); } else { ic.removeAttribute('spin'); } }
    IzzyFields.button($('create'), canCreate());
    IzzyFields.update();
  }

  let sendTimer;
  function send() {
    if (!detailOf()) { barLine(); return; }
    clearTimeout(sendTimer);
    const id = item;
    sendTimer = setTimeout(() => {
      const ok = ready();
      if (ok) { summary[id] = 'asking'; }
      host.postMessage({ type: 'values', id, name: nameOf(), location: locationOf(), settings: settingsOut(), preview: ok });
      barLine();
    }, 120);
    barLine();
  }

  /** After typing: the lines under the fields and the bar; the fields stay as they are; then izzy is asked. */
  function refresh() { lines(); send(); }
  function lines() {
    const p = problems();
    for (const n of ['Name', 'Location', 'Brand']) {
      const u = $('under-' + n);
      if (!u) { continue; }
      const help = n === 'Name' ? 'The project and its namespace take this name.' : n === 'Location' ? whereHelp() : brandHelp();
      const bad = p[n] || IzzyFields.said(n);
      const inner = bad ? '' : helpInner(n, help);
      u.className = `fl ${bad ? 'bad' : `help${inner.includes('<span aria-hidden') ? ' stack' : ''}`}`;
      u.hidden = !bad && !help;
      u.innerHTML = bad ? `${icon('error', 'ei')}<span>${esc(bad.text)}${bad.fix ? ` <button class="link" data-fix="${esc(n)}" data-to="${esc(bad.fix)}">Use ${esc(bad.fix)}</button>` : ''}${bad.folder ? ` <button class="link" data-reveal="${esc(bad.folder)}">Show the Folder</button>` : ''}</span>` : inner;
      const tf = document.querySelector(`vscode-textfield[data-f="${n}"]`);
      if (tf) { if (bad) { tf.setAttribute('invalid', ''); } else { tf.removeAttribute('invalid'); } }
    }
    const ms = $('moreSum'); if (ms) { ms.textContent = detailsSum(); }
    barLine();
  }
  /** Drawn again (a choice that shows or hides others), the focus kept on the control. */
  function again(sel) { render(); send(); document.querySelector(sel)?.focus({ preventScroll: true }); }

  // A pick from the list waits for its picture (at most PIC_WAIT): a 2560-wide picture is decoded off the main thread, and
  // drawn into a new page at once its frame stayed empty for a moment, so the page flashed (Israel). The host sends every
  // item's details in the background; each one's picture is fetched and decoded as it comes.
  const PIC_WAIT = 400;
  const warmed = new Map();
  const lightTheme = () => document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light');
  function picOf(id) {
    const d = details[id]?.detail;
    if (!d) { return undefined; }
    const screens = d.screens || [];
    return screens[Math.min(shot[id] || 0, Math.max(0, screens.length - 1))] || d.picture || undefined;
  }
  function warmPic(p) {
    if (!p) { return Promise.resolve(); }
    const [file, file2x] = lightTheme() ? [p.light, p.light2x] : [p.dark || p.light, p.dark2x || p.light2x];
    const key = `${file}|${file2x || ''}`;
    if (!warmed.has(key)) {
      const img = new Image();
      if (file2x) { img.srcset = `${file} 1x, ${file2x} 2x`; }
      img.src = file;
      warmed.set(key, { img, ready: img.decode().catch(() => {}) });
    }
    return warmed.get(key).ready;
  }
  let choosing = 0;
  function chooseFromList(id, row) {
    const p = picOf(id);
    const mine = ++choosing;
    const show = () => {
      if (mine !== choosing) { return; }
      const focused = document.activeElement?.closest?.('[data-item]');
      choose(id);
      if (focused || row) { document.querySelector(`[data-item="${CSS.escape(item)}"]`)?.focus({ preventScroll: true }); }
    };
    if (!p || id === item) { show(); return; }
    for (const b of document.querySelectorAll('[data-item]')) { b.setAttribute('aria-selected', String(b.dataset.item === id)); }
    row?.focus({ preventScroll: true });
    Promise.race([warmPic(p), new Promise((r) => setTimeout(r, PIC_WAIT))]).then(show);
  }

  function choose(id) {
    if (making?.kind === 'creating' && id !== making.id) { making.blocked = true; item = making.id; render(); return; }
    item = id; keep();
    if (making && making.kind !== 'creating' && making.id !== id) { /* the result stays with its own item */ }
    host.postMessage({ type: 'item', id });
    render(); send();
  }
  function create() {
    if (!canCreate()) { if (askable && !making) { IzzyFields.press(); } return; }
    const m = { type: 'create', id: item, name: nameOf(), location: locationOf(), settings: settingsOut() };
    notice = null;
    making = { kind: 'creating', id: item, name: m.name, target: targetOf(), steps: {}, lines: [], settings: m.settings, schema: S(), files: summary[item]?.files || 0 };
    render();
    host.postMessage(m);
  }

  function wireItems() {
    for (const b of document.querySelectorAll('[data-item]')) {
      b.addEventListener('click', () => chooseFromList(b.dataset.item, b));
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') { return; }
        e.preventDefault();
        const all = [...document.querySelectorAll('[data-item]')];
        all[(all.indexOf(b) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].click();
      });
    }
    $('clearFilter')?.addEventListener('click', () => { listFilter = ''; listTag = ''; keep(); render(); });
    $('setupHere')?.addEventListener('click', () => host.postMessage({ type: 'setup' }));
  }

  /** The Brand box left empty holds the preset's own color again. */
  function brandLeft(e) {
    const el = e.target.closest?.('vscode-textfield[data-f="Brand"]');
    if (!el || String(el.value ?? '').trim()) { return; }
    el.value = BRAND_HEX[presetBrand()] || '';
    for (const d of document.querySelectorAll('[data-brand]')) { d.setAttribute('aria-pressed', String(d.dataset.brand === presetBrand())); }
  }
  function after() {
    $('main')?.addEventListener('focusout', brandLeft);
    wireItems();
    $('listFilter')?.addEventListener('input', (e) => { listFilter = String(e.composedPath()[0].value ?? ''); const el = $('items'); if (el) { el.innerHTML = listHtml(); wireItems(); } });
    for (const id of ['listTag', 'pickTag']) { $(id)?.addEventListener('change', () => { listTag = $(id).value; keep(); render(); }); }
    $('pick')?.addEventListener('change', () => chooseFromList($('pick').value));
    const main = $('main');
    main?.addEventListener('input', (e) => {
      if (e.target.id === 'brandPick') { showCustom(e.target.value, true); return; }
      const el = e.target.closest?.('vscode-textfield[data-f]');
      if (!el) { return; }
      E()[el.dataset.f] = String(e.composedPath()[0].value ?? el.value ?? '');
      if (el.dataset.f === 'Brand') { showCustom(String(E().Brand).trim(), false); }
      refresh();
    });
    main?.addEventListener('change', (e) => {
      if (e.target.id === 'brandPick') { E().Brand = e.target.value.toLowerCase(); again('#brandPick'); return; }
      const el = e.target.closest?.('[data-f]');
      if (!el || el.tagName === 'VSCODE-TEXTFIELD') { return; }
      E()[el.dataset.f] = el.tagName === 'VSCODE-CHECKBOX' ? el.checked : String(el.value);
      again(`[data-f="${el.dataset.f}"]`);
    });
    main?.addEventListener('click', (e) => {
      const sg = e.target.closest?.('[data-seg]');
      if (sg) { E()[sg.dataset.seg] = sg.dataset.v; again(`[data-seg="${sg.dataset.seg}"][data-v="${sg.dataset.v}"]`); return; }
      const bd = e.target.closest?.('[data-brand]');
      if (bd) { E().Brand = bd.dataset.brand === presetBrand() ? '' : bd.dataset.brand; again(`[data-brand="${bd.dataset.brand}"]`); return; }
      const fx = e.target.closest?.('[data-fix]');
      if (fx) { E()[fx.dataset.fix] = fx.dataset.to; render(); send(); document.querySelector(`[data-f="${fx.dataset.fix}"]`)?.focus(); return; }
      const rv = e.target.closest?.('[data-reveal]');
      if (rv) { host.postMessage({ type: 'reveal', path: rv.dataset.reveal }); return; }
      const th = e.target.closest?.('[data-shot]');
      if (th) { showShot(Number(th.dataset.shot)); return; }
      const op = e.target.closest?.('[data-open]');
      if (op) { host.postMessage({ type: 'open', how: op.dataset.open }); return; }
      const dc = e.target.closest?.('[data-docs]');
      if (dc) { host.postMessage({ type: 'docs', url: dc.dataset.docs }); }
    });
    main?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); create(); } }, true);
    $('more')?.addEventListener('toggle', () => { const was = detailsOpen; detailsOpen = $('more').open; keep(); if (detailsOpen && !was) { render(); document.querySelector('#more > summary')?.focus(); } });
    $('browse')?.addEventListener('click', () => host.postMessage({ type: 'browse', value: locationOf() }));
    $('create')?.addEventListener('click', create);
    $('copy')?.addEventListener('click', () => host.postMessage({ type: 'copy', id: item, name: nameOf(), location: locationOf(), settings: settingsOut() }));
    $('cancel')?.addEventListener('click', () => { making.cancelling = true; render(); host.postMessage({ type: 'cancel' }); });
    $('restoreAgain')?.addEventListener('click', () => { making = { ...making, kind: 'creating', failed: undefined, steps: { write: making.steps.write || { state: 'done', ms: 0 } }, cancelling: false }; render(); host.postMessage({ type: 'restoreAgain' }); });
    $('dbAgain')?.addEventListener('click', () => { making = { ...making, kind: 'creating', dbFailed: undefined, skipped: undefined, steps: { ...making.steps, database: undefined }, cancelling: false }; render(); host.postMessage({ type: 'databaseAgain' }); });
    $('dbSkip')?.addEventListener('click', () => { making.dbSkipped = true; render(); });
    $('another')?.addEventListener('click', () => { edits[making.id] = { Location: locationOf() }; IzzyFields.forget(making.id); making = null; render(); send(); document.querySelector('[data-f="Name"]')?.focus(); });
    $('tryAgain')?.addEventListener('click', () => { notice = null; render(); send(); });
    $('output')?.addEventListener('click', () => host.postMessage({ type: 'output' }));
    $('signIn')?.addEventListener('click', () => host.postMessage({ type: 'signIn' }));
    $('signUp')?.addEventListener('click', () => host.postMessage({ type: 'signUp' }));
    for (const b of document.querySelectorAll('#getPro')) { b.addEventListener('click', () => host.postMessage({ type: 'getPro', id: item })); }
    barLine();
    if (opened && !making && detailOf() && !nameOf()) { const nf = document.querySelector('[data-f="Name"]'); if (nf && document.activeElement === document.body) { setTimeout(() => nf.focus(), 0); } }
  }

  // The running step's clock.
  setInterval(() => {
    if (making?.kind !== 'creating' || making.id !== item) { return; }
    for (const k of stepKeys()) { const st = making.steps[k]; const el = $(`sd-${k}`); if (st?.state === 'running' && el) { el.textContent = stepDetail(k, st); } }
  }, 1000);

  window.addEventListener('message', (e) => {
    const m = e.data;
    switch (m.type) {
      case 'state': {
        view = m.view;
        if (!view.items.some((x) => x.id === item) && view.items.length) { item = view.items[0].id; keep(); host.postMessage({ type: 'item', id: item }); }
        render(); send(); break;
      }
      case 'account': if (view) { view.account = m.account; render(); send(); } break;
      case 'item': if (!(making?.kind === 'creating')) { item = m.id; keep(); render(); send(); } break;
      case 'detail': details[m.id] = m.detail ? { detail: m.detail } : m.gated ? { gated: true } : { error: m.error }; if (m.id === item) { render(); send(); } else { setTimeout(() => { warmPic(picOf(m.id)); for (const sc of m.detail?.screens || []) { const t = new Image(); t.src = lightTheme() ? sc.thumb : sc.thumbDark || sc.thumb; warmed.set(t.src, { img: t, ready: t.decode().catch(() => {}) }); } }, 300); } break;
      case 'command': if (m.id === item) { command = m; if ($('cmd')) { $('cmd').innerHTML = cmdHtml(m.text); } refresh0(); } break;
      case 'summary': if (m.key === keyOf()) { summary[m.id] = m; barLine(); } break;
      case 'browsed': E().Location = m.value; render(); send(); break;
      case 'creating': break;
      case 'steps': if (making) { making.database = !!m.database; if (making.id === item) { render(); } } break;
      case 'step': {
        if (!making) { break; }
        making.steps[m.step] = { ...m, at: Date.now() };
        if (m.files) { making.files = m.files; }
        if (making.id === item) { render(); }
        break;
      }
      case 'line': {
        if (!making) { break; }
        making.lines.push(m.text);
        const out = $('outLines');
        if (out && making.id === item) { const atEnd = out.scrollTop + out.clientHeight >= out.scrollHeight - 4; out.textContent = making.lines.slice(-300).join('\n'); if (atEnd) { out.scrollTop = out.scrollHeight; } }
        break;
      }
      case 'cancelling': break;
      case 'created': if (making) { Object.assign(making, { kind: 'created', failed: m.failed, error: m.error, files: m.files, dbFailed: m.dbFailed, dbSkipped: false, skipped: undefined }); if (m.failed) { const st = making.steps; for (const k of stepKeys().slice(1)) { if (!st[k] || st[k].state === 'waiting') { st[k] = { state: 'skipped' }; } } } item = making.id; render(); } break;
      case 'cancelled': if (making) { Object.assign(making, { kind: 'cancelled', skipped: m.skipped, files: m.files }); const st = making.steps; for (const k of stepKeys().slice(1)) { if (!st[k] || st[k].state === 'running') { st[k] = { state: 'skipped' }; } } item = making.id; render(); } break;
      case 'stale': notice = { kind: 'stale', id: making?.id || item, target: m.target, files: m.files }; making = null; delete summary[item]; render(); send(); break;
      case 'refused': notice = { kind: 'refused', id: making?.id || item, message: m.message, written: m.written, target: m.target }; making = null; render(); send(); break;
    }
  });
  /** The folder's state came back: the Location line and the bar follow it (izzy isn't asked again). */
  function refresh0() { lines(); }

  new ResizeObserver(() => { const n = window.innerWidth <= 600; if (n !== narrow) { narrow = n; if (view) { render(); } } }).observe(document.body);

  IzzyFields.start({
    key: () => item, required,
    wrong: () => (making || !detailOf() || gate() === 'account' ? [] : Object.keys(problems()).map((n) => ({ name: n, label: n === 'Brand' ? 'Brand color' : n }))),
    changed: () => lines(),
  });
  host.postMessage({ type: 'ready' });
})();
