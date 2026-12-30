// The Add page: every way of adding something, down the side, and the picked item's settings from izzy, drawn as the
// Add design canvas has them (NewPage, NewComponent and Crud boards). The bar's Add Page… (Add Component…, …) turns it into the review; after
// Apply it says what changed with Undo and the next steps. Shared-ready: it knows izzy's settings and the messages it
// sends the IDE (see addPage.ts), nothing about VS Code beyond acquireVsCodeApi, which the other IDEs' hosts provide.
(() => {
  const host = acquireVsCodeApi();
  const saved = host.getState() || {};
  let view = null;
  let item = saved.item && saved.item !== 'templates' ? saved.item : 'page';
  /** The list's filters: a name typed, and one of izzy's tags (items with no tags always show). */
  let listFilter = '';
  let listTag = saved.tag || '';
  /** Per item: what the person typed, kept until applied or discarded (Parameters: a list of { name, type }). */
  const edits = {};
  /** CRUD Data Grid and CRUD Pages are one form: what's typed, its review and its result are kept once for both. */
  const isCrud = (i) => i === 'crudGrid' || i === 'crudPages';
  const K = (i) => (isCrud(i) ? 'crud' : i);
  const E = (i) => (edits[K(i)] ??= {});
  /** Per item, where it is: undefined (the settings), 'preparing', a review, applied, refused, or undone. */
  const phase = {};
  const commands = {};
  /** Per item: what izzy would make for the values last sent (`key`), or 'asking'. */
  const summary = {};
  /** More settings open, per item. */
  const moreOpen = new Set(saved.more || []);
  /** At 600 or less the list is a picker and some settings fold into More settings (the canvases' 600 frames). */
  let narrow = window.innerWidth <= 600;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = (name, cls = '') => `<vscode-icon name="${name}" class="${cls}"></vscode-icon>`;
  /** A codicon drawn by the font at once: Elements' icons draw a frame or two after the page is rebuilt, so the list's blinked on every pick. */
  const glyph = (name, cls = '') => `<span class="codicon codicon-${name} ${cls}" aria-hidden="true"></span>`;
  // A word stays whole on one line, but a list of views breaks after its commas.
  const cmdHtml = (text) => (!text ? '' : String(text).split(' ').map((w) => (w.length > 40 ? esc(w).replace(/,/g, ',<wbr>') : `<span class="w">${esc(w)}</span>`)).join(' '));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const base = (p) => String(p).split('/').pop();
  const dir = (p) => String(p).split('/').slice(0, -1).join('/');
  const btn = (id, label, secondary, extra = '') => `<vscode-button id="${id}" ${secondary ? 'secondary' : ''} ${extra}>${label}</vscode-button>`;
  const pro = (t = 'Pro') => (t === 'Account' ? `<span class="pro acct" title="Needs a free IzzyBlazor account">Account</span>`
    : labelPro() ? `<span class="pro" title="${view?.account?.preview ? 'Free while Pro is in preview. Once Pro is on sale, this needs a Pro plan.' : 'Part of IzzyBlazor Pro'}">${esc(t)}</span>` : '');
  const keep = () => host.setState({ item, more: [...moreOpen], tag: listTag, cat: cmpCat });
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  /** izzy's sentences mark code with backticks: shown in the editor's font. */
  const md = (t) => esc(t).replace(/`([^`]+)`/g, '<span class="mono">$1</span>');

  // ------------------------------------------------------------ names and addresses, as izzy makes them

  const PASCAL = /^[A-Z][A-Za-z0-9_]*$/;
  /** "test page" → TestPage, "order-list" → OrderList: the C# name words were meant as. */
  const pascal = (v) => String(v).split(/[^A-Za-z0-9_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  /** The address izzy gives a page's name: TestPage → test-page, HTMLEditor → htmleditor (checked against izzy alpha.33). */
  const kebabRoute = (name) => String(name).trim().replace(/[\s-]+([A-Za-z0-9])/g, (_, c) => c.toUpperCase())
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  /** An address as the Site Map compares them: a leading /, no constraints, lower case. */
  const plainAddress = (a) => ('/' + String(a).trim().replace(/^\/+/, '')).replace(/:[^}]+}/g, '}').replace(/\/+$/, '').toLowerCase() || '/';
  /** izzy's folder when none is given, from its description ("Components/Pages by default"). */
  const usualFolder = (s) => /:\s*(\S+) by default/.exec(s?.description || '')?.[1]?.replace(/\.$/, '') || '';
  const takenBy = (address) => view?.app?.routes?.find((r) => plainAddress(r.address) === plainAddress(address));

  // ------------------------------------------------------------ New Blank Page and New Component

  const izzyOf = (i) => view?.settings?.[i] || {};
  /** izzy's page layouts (`add layout <id>`), each an item of its own: a template's page with New Blank Page's form. */
  const isLay = (i) => String(i).startsWith('lay:');
  const layOf = (i) => (isLay(i) ? (view?.layouts || []).find((t) => t.id === String(i).slice(4)) : undefined);
  /** An item with New Blank Page's settings, and the one whose settings are shown. */
  const isPage = (i) => i === 'page' || isLay(i);
  const pg = () => (isLay(item) ? item : 'page');
  const name = () => (isCrud(item) ? sample() ? 'Customer' : String(C().Model ?? '') : isTpl(item) || isBlk(item) ? item : String(E(item).Name ?? '').trim());
  const typeParams = () => (E('razor').TypeParam ? ['TItem'] : []);
  /** The page's address as izzy will make it: the one typed, else from the name. */
  const routeOf = () => {
    const typed = String(E(pg()).Route ?? '').trim();
    const n = String(E(pg()).Name ?? '').trim();
    if (under1()) { return n ? '/' + typed.replace(/^\/+/, '') + kebabRoute(n) : ''; }
    return typed ? '/' + typed.replace(/^\/+/, '') : n ? '/' + kebabRoute(n) : '';
  };
  /** The address typed ends with / ("deals/", as the Site Map's New Page Under This One… starts it): the name finishes it. */
  const under1 = () => /[^/\s]\/+$/.test(String(E(pg()).Route ?? '').trim());
  /** izzy's address for the name, when none is typed. */
  const autoRoute = () => { const n = String(E(pg()).Name ?? '').trim(); return n ? '/' + kebabRoute(n) : ''; };
  /** izzy's title for each name, from its preview (its own words: "Order history 2 FA"), so its rule isn't copied here. */
  const titles = {};
  const autoTitle = () => titles[String(E(pg()).Name ?? '').trim()] || '';
  const PAGE_NOTES = { Title: 'The heading, the browser tab and the navigation link all show the title.', Description: 'The page shows the description under its title.' };
  const routeNote = () => (!under1() ? (String(E(pg()).Route ?? '').trim() ? 'You typed this address. Empty the field to use izzy’s.' : autoRoute() ? 'This address comes from the name. Type to replace it.' : 'The address will come from the name.') : routeOf() ? `The page will be at ${routeOf()}.` : 'The page’s name finishes the address.');
  const defaultLayout = () => view?.app?.defaultLayout || '';
  const showLayout = () => (view?.app?.layouts?.length || 0) > 1;
  const showAccess = () => !!view?.app?.signIn;

  /** A field's value as shown: typed, else the item's default, else izzy's. */
  function valueOf(i, n) {
    const s = izzyOf(i)[n] || {};
    if (n in E(i)) { return E(i)[n]; }
    if (isPage(i) && n === 'Nav') { return !!view?.app?.nav; }
    if (isPage(i) && n === 'Layout') { return defaultLayout(); }
    return s.type === 'array' ? [] : s.default ?? '';
  }

  /** The values izzy gets: what's set, by izzy's names; a parameter as Name:type (a name alone is a string). */
  function izzyValues(i) {
    if (isCrud(i)) { return crudValues(); }
    if (isTpl(i)) { return tplValues(i); }
    if (isBlk(i)) { return blkValues(i); }
    const out = {};
    for (const [n, s] of Object.entries(izzyOf(i))) {
      if ((n === 'Layout' && !showLayout()) || (n === 'Access' && !showAccess())) { continue; }
      const v = valueOf(i, n);
      if (n === 'Parameters' && Array.isArray(v)) {
        const list = v.filter((p) => p.name.trim()).map((p) => (p.type.trim() && p.type.trim() !== 'string' ? `${p.name.trim()}:${p.type.trim()}` : p.name.trim()));
        if (list.length) { out[n] = list; }
        continue;
      }
      if (n === 'TypeParam') { if (v) { out[n] = 'TItem'; } continue; }
      if (n === 'Layout') { if (v && v !== defaultLayout()) { out[n] = v; } continue; }
      if (s.type === 'boolean') { if (v === true || v === 'true') { out[n] = true; } continue; }
      const t = String(v ?? '').trim();
      if (n === 'Route' && isPage(i) && under1()) { if (routeOf()) { out[n] = routeOf().slice(1); } continue; }
      if (t && t !== String(s.default ?? '')) { out[n] = n === 'Route' ? t.replace(/^\/+/, '') : t; }
    }
    return out;
  }

  /** What's wrong, by field, said under it as typed; Name's fix is the name the words were meant as. */
  function problems() {
    if (isCrud(item)) { return crudProblems(); }
    if (isTpl(item)) { return tplProblems(); }
    if (isBlk(item)) { return blkProblems(); }
    const p = {};
    const n = String(E(item).Name ?? '').trim();
    if (n && !PASCAL.test(n)) {
      const fix = pascal(n);
      p.Name = /^[0-9]/.test(n) ? { text: 'A C# name starts with a letter.' }
        : /\s/.test(n) ? { text: 'A C# name has no spaces.', fix: PASCAL.test(fix) ? fix : '' }
        : /[^A-Za-z0-9_]/.test(n) ? { text: 'A C# name has no punctuation.', fix: PASCAL.test(fix) ? fix : '' }
        : { text: 'A C# name starts with a capital letter.', fix: PASCAL.test(fix) ? fix : '' };
    }
    const folder = String(E(item).Folder ?? '').trim();
    if (folder && (/^([A-Za-z]:|[\\/])/.test(folder) || /(^|[\\/])\.\.([\\/]|$)/.test(folder))) { p.Folder = { text: 'Choose a folder inside the app.' }; }
    if (isPage(item)) {
      const typed = String(E(pg()).Route ?? '').trim();
      if (/\s/.test(typed)) { p.Route = { text: 'An address has no spaces.' }; }
      const at = routeOf();
      const taken = at && takenBy(at);
      if (taken && !p.Route) { p.Route = { text: `${plainAddress(at)} is already the address of ${taken.file}.` }; }
    }
    if (item === 'razor') {
      const list = (E('razor').Parameters || []).filter((x) => x.name.trim());
      const bad = list.find((x) => !PASCAL.test(x.name.trim()));
      const seen = new Set();
      const twice = list.find((x) => { const k = x.name.trim(); if (seen.has(k)) { return true; } seen.add(k); return false; });
      if (bad) { p.Parameters = { text: `${bad.name.trim()} isn’t a C# name: letters and digits, starting with a capital letter.` }; }
      else if (twice) { p.Parameters = { text: `Two parameters are called ${twice.name.trim()}.` }; }
      else if (n && list.some((x) => x.name.trim() === n)) { p.Parameters = { text: `A parameter can’t have the component’s name, ${n}.` }; }
    }
    return p;
  }
  const LABELS = { __line: 'Line' };
  /** What each item can't go on without (the FormFields board): marked Required while empty, named in the bar. izzy marks a
   * page's and a component's; CRUD's and Reports' model (or sample data) and a block's place are choices of the page's own. */
  function required() {
    if (isCrud(item)) {
      return !models().length || sample() ? [] : [{ name: 'Model', label: 'Model', empty: !picked().length, say: several() ? 'Tick at least one model.' : 'Pick a model, or start with sample data.' }];
    }
    if (isTpl(item)) {
      return openTpl()?.id === 'reports' && !repSample() && repModels().length ? [{ name: 'Model', label: 'Model', empty: !TV('reports').Model, say: 'Pick a model, or start with sample data.' }] : [];
    }
    if (isBlk(item)) {
      const b = openBlk();
      if (!b) { return []; }
      const names = shownSettings(b).filter(([n, s]) => /Name$/.test(n) && s.type === 'string' && !s.enum).map(([n, s]) => ({ name: n, label: s.title || n, empty: !String(blkVal(b, n) ?? '').trim(), say: 'Give the component a name.' }));
      const what = forLayout(b) ? 'layout' : 'page';
      return [...names, ...(intoKey(b) ? [{ name: 'Into', label: cap(what), empty: !intoOf(b), say: `Pick the ${what} the block goes in.` }] : []),
        ...(intoKey(b) && placeMode(b) === 'line' ? [{ name: LINE, label: 'Line', empty: !String(BV(b)[LINE] ?? '').trim(), say: 'Enter the line the block goes above.' }] : [])];
    }
    return Object.entries(izzyOf(item)).filter(([, s]) => s['x-required']).map(([n, s]) => ({ name: n, label: s.title || n, empty: !String(valueOf(item, n) ?? '').trim(),
      say: n === 'Name' ? `Give the ${isPage(item) ? 'page' : 'component'} a name.` : `Enter a value for ${s.title || n}.` }));
  }
  /** A field's label as the page shows it. */
  const labelOf = (n) => document.querySelector(`[data-field="${CSS.escape(n)}"] .lab .ln`)?.textContent || LIST_NAMES[n] || LABELS[n] || n;
  const ready = () => !required().some((x) => x.empty) && !Object.keys(problems()).length && !view?.errors?.[item] && !!view?.settings?.[item] && (!isCrud(item) || crudReady()) && (!isTpl(item) || tplReady()) && (!isBlk(item) || blkReady()) && !layGate(layOf(item));

  /** The Add button waits for izzy's preview of the values shown (Israel, Dec 6: it turned on, then izzy refused the address
   * and it turned off again). ready() is the page's own checks, enough to ask izzy. */
  const answered = () => { const s = summary[K(item)]; return !!s && typeof s === 'object' && !s.error && s.key === JSON.stringify(izzyValues(item)); };
  const canAdd = () => ready() && answered();

  /** One line under a field: what's wrong (with its fix), else its note. */
  const under = (n, note) => {
    const bad = problems()[n] || IzzyFields.said(n);
    return `<p class="fl ${bad ? 'bad' : 'help'}" id="under-${esc(n)}" data-note="${esc(note || '')}" ${bad || note ? '' : 'hidden'}>${bad ? badHtml(n, bad) : esc(note || '')}</p>`;
  };
  const badHtml = (n, bad) => `${icon('error', 'ei')}<span>${esc(bad.text)}${bad.fix ? ` <button class="link" data-fix="${esc(n)}" data-to="${esc(bad.fix)}">Use ${esc(bad.fix)}</button>` : ''}</span>`;
  /** The lines under the fields and the fields' edges, after typing or once a field was left empty; `notes` are the ones that changed. */
  function lines(notes = {}) {
    const p = problems();
    for (const u of document.querySelectorAll('[id^="under-"]')) {
      const n = u.id.slice(6), bad = p[n] || IzzyFields.said(n);
      if (n in notes) { u.dataset.note = notes[n]; }
      const note = u.dataset.note || '';
      u.className = `fl ${bad ? 'bad' : 'help'}`;
      u.hidden = !bad && !note;
      u.innerHTML = bad ? badHtml(n, bad) : esc(note);
      for (const tf of u.closest('[data-field]')?.querySelectorAll('vscode-textfield[data-f], vscode-textfield[data-tset], vscode-single-select[data-f]') || []) {
        if ((tf.dataset.f || tf.dataset.tset) === n) { tf.toggleAttribute('invalid', !!bad); }
      }
    }
  }
  const lab = (t, extra = '') => `<div class="lab"><span class="ln">${esc(t)}</span>${extra}</div>`;
  const select = (n, label, opts, v, extra = '') => `<vscode-single-select data-f="${esc(n)}" aria-label="${esc(label)}" ${extra}>${opts.map(([val, t]) => `<vscode-option value="${esc(val)}" ${String(v) === val ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>`;
  /** `auto` is the value izzy uses when nothing is typed: shown as the value, tagged Auto. */
  const textField = (n, v, label, placeholder = '', extra = '', auto) => `<vscode-textfield data-f="${esc(n)}" ${auto === undefined ? `value="${esc(v)}"` : IzzyFields.attrs(v, auto)} placeholder="${esc(placeholder)}" aria-label="${esc(label)}" ${problems()[n] ? 'invalid' : ''} ${extra}></vscode-textfield>`;
  const check = (n, label, on, extra = '') => `<vscode-checkbox data-f="${esc(n)}" label="${esc(label)}" ${on ? 'checked' : ''} ${extra}></vscode-checkbox>`;
  const folderField = (n, v, auto) => `<div class="withbtn">${textField(n, v, 'Folder', '', '', auto)}<vscode-button secondary data-browse="${esc(n)}">Browse…</vscode-button></div>`;
  const isOn = (v) => v === true || v === 'true';

  /** The navigation file izzy's preview changes for the link, once it has said. */
  const navFile = () => { const s = summary[pg()]; return s && typeof s === 'object' && !s.error ? (s.changed || [])[0] : ''; };

  function pageForm() {
    const i = pg(), s = izzyOf(i);
    const mode = valueOf(i, 'Mode');
    const modeHtml = s.Mode ? `<div class="f" data-field="Mode">${lab('Render mode')}${select('Mode', 'Render mode', (s.Mode.enum || []).map((x, k) => [x, (s.Mode['x-enum-titles'] || [])[k] || x]), mode)}${under('Mode', mode === s.Mode.default ? 'This is the app’s default.' : '')}</div>` : '';
    const layouts = view.app?.layouts || [];
    const layoutHtml = showLayout() ? `<div class="f" data-field="Layout">${lab('Layout')}${select('Layout', 'Layout', layouts.map((l) => [l, l]), valueOf(i, 'Layout') || layouts[0])}</div>` : '';
    const nav = isOn(valueOf(i, 'Nav'));
    const navNote = !view.app?.nav ? 'This app has no navigation menu to add a link to.' : navFile() ? `The link goes in ${base(navFile())}.` : 'The link goes in the app’s navigation.';
    const access = String(valueOf(i, 'Access') || '');
    const policies = view.app?.policies || [];
    const accessHtml = showAccess() ? `<div class="f" data-field="Access">${lab('Who may open it')}${select('Access', 'Who may open it', [['', 'The app’s default'], ['Everyone', 'Everyone'], ['Authenticated', 'Anyone signed in'], ...policies.map((p) => [p, p])], access)}
      ${under('Access', policies.length && !policies.includes(access) ? `You can also pick one of the app’s policies: ${policies.join(', ')}.` : '')}</div>` : '';
    const folder = `<div class="f" data-field="Folder">${lab('Folder')}${folderField('Folder', E(i).Folder ?? '', usualFolder(s.Folder))}${under('Folder')}</div>`;
    let h = `<div class="f" data-field="Name">${lab('Name')}${textField('Name', E(i).Name ?? '', 'Name', 'e.g. InvoiceList')}${under('Name', 'The page’s file and class get this name.')}</div>
      <div class="f" data-field="Route">${lab('Route')}${textField('Route', E(i).Route ?? '', 'Route', '', 'class="mono"', autoRoute())}${under('Route', routeNote())}</div>`;
    if (s.Title) { h += `<div class="f" data-field="Title">${lab('Title')}${textField('Title', E(i).Title ?? '', 'Title', '', '', autoTitle())}${under('Title', PAGE_NOTES.Title)}</div>`; }
    if (s.Description) { h += `<div class="f" data-field="Description">${lab('Description')}${textField('Description', E(i).Description ?? '', 'Description', 'e.g. Every invoice, newest first')}${under('Description', PAGE_NOTES.Description)}</div>`; }
    h += narrow ? modeHtml : `<div class="grid2">${modeHtml}${layoutHtml}</div>`;
    h += `<div class="f" data-field="Nav">${lab('Navigation')}<div class="cbn">${check('Nav', 'Add it to the navigation', nav, view.app?.nav ? '' : 'disabled')}<p class="help" id="navNote">${esc(navNote)}</p></div></div>`;
    if (!narrow) { h += accessHtml; }
    const more = narrow ? [folder, layoutHtml, accessHtml].join('') : folder;
    const sum = narrow ? andList(['Folder', showLayout() ? 'layout' : '', showAccess() ? 'who may open it' : ''].filter(Boolean)).replace(' and ', ', ') : `Folder: ${E(i).Folder || usualFolder(s.Folder)}`;
    return h + moreHtml(i, sum, more);
  }

  function razorForm() {
    const i = 'razor', s = izzyOf(i);
    const n = name();
    const tag = n && !problems().Name ? n : 'ContactCard';
    const folder = `<div class="f" data-field="Folder">${lab('Folder')}${folderField('Folder', E(i).Folder ?? '', usualFolder(s.Folder))}${under('Folder')}</div>`;
    const takes = `<div class="f grp" data-field="Takes">${lab('What it takes')}
      ${boolRow('ChildContent', 'Content between its tags', `The component gets a ChildContent parameter: <${tag}>…</${tag}>`)}
      ${boolRow('TypeParam', 'A type parameter', 'A type parameter, such as TItem, lets the component work with any type.')}
      ${boolRow('ItemTemplate', 'An item template', typeParams().length ? `The page passes in a template that shows each item in an Items list.` : 'This needs a type parameter.', !typeParams().length)}</div>`;
    const files = `<div class="f grp" data-field="Files">${lab('The component’s files')}
      ${boolRow('CodeBehind', 'C# in a code-behind file', `${tag}.razor.cs`)}
      ${boolRow('Css', 'A CSS file of its own', `${tag}.razor.css, scoped to this component`)}</div>`;
    let h = `<div class="f" data-field="Name">${lab('Name')}${textField('Name', E(i).Name ?? '', 'Name', 'e.g. ContactCard')}${under('Name', `Pages use the component by its name, like <${tag} />.`)}</div>`;
    if (!narrow) { h += folder; }
    h += paramsHtml() + takes;
    if (!narrow) { return h + files; }
    const sum = [`Folder: ${E(i).Folder || usualFolder(s.Folder)}`, isOn(valueOf(i, 'CodeBehind')) ? 'code-behind' : '', isOn(valueOf(i, 'Css')) ? 'CSS file' : ''].filter(Boolean).join(' · ');
    return h + moreHtml(i, sum, folder + files);
  }
  const boolRow = (n, label, note, disabled) => `<div class="cbn ${disabled ? 'off' : ''}" data-field="${n}">${check(n, label, isOn(valueOf('razor', n)), disabled ? 'disabled' : '')}<p class="help" id="note-${n}">${esc(note)}</p></div>`;

  const moreHtml = (i, sum, inner) => `<details class="more" id="more" ${moreOpen.has(K(i)) ? 'open' : ''}><summary><span class="mt">More settings</span><span class="dim" id="moreSum">${esc(sum)}</span></summary>${inner}</details>`;

  /** Parameters: a name and a type each; the type a combobox of the app's models, the usual types and TItem, or anything typed. */
  function paramsHtml() {
    const list = E('razor').Parameters || [];
    const rows = list.map((p, i) => `<div class="prow">
      <vscode-textfield data-pname="${i}" value="${esc(p.name)}" placeholder="e.g. Title" aria-label="Parameter ${i + 1} name"></vscode-textfield>
      <vscode-single-select combobox creatable filter="contains" data-ptype="${i}" aria-label="Parameter ${i + 1} type">${typeOptions(p.type)}</vscode-single-select>
      <vscode-icon name="close" action-icon data-pdel="${i}" label="Remove ${esc(p.name || 'parameter')}" title="Remove"></vscode-icon></div>`).join('');
    const head = list.length ? `<div class="prow phead dim"><span>Name</span><span>Type</span><span></span></div>` : '';
    return `<div class="f" data-field="Parameters">${lab('Parameters')}${head}${rows}
      <div>${btn('addParam', 'Add a Parameter', true)}</div>${under('Parameters', list.length ? '' : 'Parameters are values a page passes in, like Title or Count.')}</div>`;
  }

  /** The type list in groups: the app's models, then the usual types, then TItem's, or anything typed. */
  function typeOptions(cur) {
    const items = izzyOf('razor').Parameters?.items || {};
    const groups = [
      { heading: 'Models in the app', types: items['x-app-types'] || [] },
      { heading: 'Common', types: items['x-suggestions'] || [] },
      { heading: 'Type parameter', types: typeParams().flatMap((t) => [t, `List<${t}>`, `IEnumerable<${t}>`, `EventCallback<${t}>`]) },
    ].filter((g) => g.types.length);
    const all = new Set(groups.flatMap((g) => g.types));
    const c = cur || 'string';
    return groups.map((g) => `<vscode-option disabled value="" data-heading="1">${esc(g.heading)}</vscode-option>${g.types.map((t) => `<vscode-option value="${esc(t)}" ${t === c ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}`).join('')
      + (all.has(c) ? '' : `<vscode-option value="${esc(c)}" selected>${esc(c)}</vscode-option>`);
  }

  // ------------------------------------------------------------ CRUD: one form for Data Grid and Pages, in three sections

  /** Each model's own settings from izzy (its plural, address, store), once asked for; 'asking' meanwhile. */
  const crudModels = {};
  const C = () => E('crud');
  const modeOf = () => (item === 'crudPages' ? 'Pages' : 'Grid');
  const models = () => view?.crud?.models || [];
  const modelBy = (n) => models().find((m) => m.name === n);
  const modelOf = () => (C().Sample && !C().Several ? undefined : modelBy(C().Model));
  const isPro = () => !!view?.account?.pro;
  /** "Pro" is shown unless the plan is Pro: the preview opens Pro features but keeps their labels. */
  const labelPro = () => view?.account?.label ?? !view?.account?.pro;
  const signedIn = () => !view?.account || view.account.signedIn;
  const several = () => !!C().Several;
  /** The models the run is for: the ticked ones with Several at once, else the one picked. */
  /** Start with sample data: izzy writes a Customer class and 25 customers in memory, so there's no model to pick. */
  const sample = () => !!C().Sample && !several();
  const SAMPLE = { Name: 'Customers', Singular: 'Customer', Plural: 'Customers', Route: 'customers', Store: 'Memory' };
  const picked = () => (sample() ? [] : several() ? (C().Models || []).filter((n) => modelBy(n)?.modes.length) : C().Model ? [C().Model] : []);
  /** The model section 1's fields, address and words are for: the tab's with Several at once. */
  const tabModel = () => (sample() ? '' : several() ? (picked().includes(C().Tab) ? C().Tab : picked()[0]) : C().Model);
  const msetOf = (n) => crudModels[n]?.settings || null;
  const mset = () => msetOf(C().Model);
  /** A model's default for a setting, else izzy's for no model. */
  const MADE = { Name: 'name', Singular: 'singular', Plural: 'plural', Route: 'route', Store: 'store', Render: 'render', FilterStyle: 'filterStyle', Actions: 'actions', Context: 'context', Access: 'access' };
  const cdefOf = (m, n) => {
    if (sample() && SAMPLE[n]) { return SAMPLE[n]; }
    // Pages izzy made before: their own settings, which a later run keeps (hand-off 70's `made`).
    const was = MADE[n] && madeOf(m)?.[MADE[n]];
    if (was) { return Array.isArray(was) ? was.join(',') : was; }
    const d = (msetOf(m)?.[n] ?? izzyOf('crudGrid')[n])?.default;
    return d === undefined || d === null ? '' : d;
  };
  const cdef = (n) => cdefOf(sample() ? '' : C().Model, n);
  /** A setting as shown: typed, else the default. */
  const cval = (n) => (n in C() ? C()[n] : cdef(n));
  const ACTIONS = ['View', 'Add', 'Edit', 'Delete'];
  const actions = () => String(cval('Actions') || '').split(',').map((x) => x.trim()).filter(Boolean);
  const STORES = { Ef: 'Entity Framework', Memory: 'In memory', Dapper: 'Dapper', Http: 'Through an API' };
  const proTier = (n, v) => (izzyOf('crudGrid')[n]?.['x-tiers'] || {})[v] === 'pro';
  const tierChip = (t) => (t === 'pro' ? pro() : t === 'account' && !signedIn() ? pro('Account') : '');
  /** What changes with the model: cleared when another is picked. */
  const PER_MODEL = ['Route', 'Plural', 'Singular', 'Name', 'Context', 'Connection', 'Store', 'FolderPath'];
  let filterText = '';
  let showAllFields = false;
  let addingTo = '';

  /** izzy's model list is in: the model a .cs file named, else the one picked, else the first that can have pages. */
  function crudLoaded() {
    const c = C();
    if (!view?.crud) { return; }
    if (c.ModelPath) {
      const m = models().find((x) => x.path.toLowerCase() === String(c.ModelPath).toLowerCase());
      delete c.ModelPath;
      if (m?.modes.length) { pickModel(m.name); }
    }
    if (!C().Sample && !modelOf()?.modes.length) { const first = models().find((x) => x.modes.length); if (first) { c.Model = first.name; } else { delete c.Model; } }
    modelPicked();
  }
  function pickModel(n) {
    if (several()) {
      const list = C().Models ||= [];
      if (list.includes(n)) { C().Models = list.filter((x) => x !== n); } else { list.push(n); C().Tab = n; }
      for (const x of C().Models) { ask(x); }
      return;
    }
    if (C().Model === n && !C().Sample) { return; }
    delete C().Sample;
    delete C().Switched;
    for (const k of PER_MODEL) { delete C()[k]; }
    C().Model = n;
    listOpen = ''; viewEdit = -1; addingTo = '';
    showAllFields = false;
    modelPicked();
  }
  const ask = (n) => { if (n && !crudModels[n]) { crudModels[n] = 'asking'; host.postMessage({ type: 'crudModel', model: n }); } };
  /** A model picked: its settings asked for once; a mode it can't use switches to one it can. */
  function modelPicked() {
    const m = modelOf();
    if (!m || sample()) { return; }
    ask(m.name);
    if (isCrud(item) && m.modes.length && !m.modes.includes(modeOf())) {
      const to = m.modes[0] === 'Pages' ? 'CRUD Pages' : 'CRUD Data Grid';
      C().Switched = `${m.name} can use ${m.modes[0] === 'Pages' ? 'Pages' : 'Data Grid'} only, so this is ${to} now.`;
      setMode(m.modes[0]);
    }
  }
  /** CRUD Data Grid or CRUD Pages picked in the side list: a model that can't use it gives way to the first that can. */
  function itemPicked() {
    const m = modelOf();
    if (m && m.modes.length && !m.modes.includes(modeOf())) {
      const other = models().find((x) => x.modes.includes(modeOf()));
      if (other) {
        C().Switched = `${m.name} can use ${m.modes[0] === 'Pages' ? 'Pages' : 'Data Grid'} only, so ${other.name} is picked.`;
        for (const k of PER_MODEL) { delete C()[k]; }
        C().Model = other.name;
      }
    }
    modelPicked();
  }
  function setMode(mode) {
    item = mode === 'Pages' ? 'crudPages' : 'crudGrid';
    if (mode !== 'Pages') { delete C().Part; }
    keep();
    host.postMessage({ type: 'item', item });
  }

  // A model's columns as izzy gives them, and the person's choices for each: their order, the ones left out, the
  // field a linked record is shown by, the search's and the filters' columns.
  const colsOf = (m) => (modelBy(m)?.columns || []).filter((c) => c.shown && c.name !== modelBy(m)?.key);
  const keyOf = (m) => { const mm = modelBy(m); return mm?.key ? (mm.columns || []).find((c) => c.name === mm.key) || { name: mm.key, type: '' } : null; };
  const refOf = (m, c) => (modelBy(m)?.references || []).find((r) => r.name === c.name || r.property === c.property);
  const choices = (m, n) => colsOf(m).filter((c) => (n === 'Search' ? c.searchable : !!c.filter)).map((c) => c.name);
  const usual = (m, n) => (madeOf(m)?.[n === 'Search' ? 'search' : 'filters'] ? madeList(m, n === 'Search' ? 'search' : 'filters') : izzyPicks(m, n));
  const izzyPicks = (m, n) => colsOf(m).filter((c) => (n === 'Search' ? c.searchDefault : c.filterDefault)).map((c) => c.name);
  const per = (k) => (C()[k] ||= {});
  /** The columns in the order shown: the person's, else the model's. */
  const orderOf = (m) => { const all = colsOf(m).map((c) => c.name); const o = per('order')[m] ?? madeColumns(m); return o ? [...o.filter((x) => all.includes(x)), ...all.filter((x) => !o.includes(x))] : all; };
  /** Columns the form has to fill while people add or edit: always in. */
  const needed = (m) => { const a = actions().map((x) => x.toLowerCase()); return colsOf(m).filter((c) => c.neededFor?.some((x) => a.includes(x))).map((c) => c.name); };
  /** The columns left out: the person's choice, else the ones izzy's pages left out. */
  const offOf = (m) => per('off')[m] ?? (madeColumns(m) ? colsOf(m).map((c) => c.name).filter((x) => !madeColumns(m).includes(x)) : []);
  const columnsOn = (m) => { const off = offOf(m); return orderOf(m).filter((x) => !off.includes(x) || needed(m).includes(x)); };
  const listOf = (m, n) => (per(n)[m] ?? usual(m, n));
  const displayOf = (m, c) => { const r = refOf(m, c); return r ? per('display')[r.target] ?? shownBy(m, r) : ''; };
  /** The field a link is shown by when the person hasn't picked one: the made pages' own, else izzy's. */
  const shownBy = (m, r) => madeList(m, 'display').map((x) => x.split('=')).find(([t]) => t === r.target)?.[1] ?? r.display ?? '';
  /** A model's own choices differ from izzy's: its tab says "changed". */
  const modelChanged = (m) => !!(per('order')[m] || (per('off')[m] || []).length || Object.keys(listChanges(m)).length || per('Search')[m] || per('Filters')[m] || iconOf(m) || WORDS.some((n) => wordChanged(m, n)));

  // With Several at once, each model's address and words are its own (izzy's --route Deal=… since alpha.34, hand-off 51).
  const WORDS = ['Route', 'Plural', 'Singular'];
  /** The icon picked for a model's link ('' is izzy's own): one per model with Several at once, as izzy's Activity=Users. */
  const iconOf = (m) => String((several() ? per('micons')[m] : C().Icon) ?? '');
  /** izzy's own icon for a link (Rows3), from the setting's default, else its description's "Lucide.Rows3 by default". */
  const defIcon = () => { const w = String(cdef('Icon') || /([\w.]+) by default/.exec(izzyOf('crudGrid').Icon?.description || '')?.[1] || ''); return w && !w.includes('.') ? `Lucide.${w}` : w; };
  /** The typed address or word for a model: Several at once keeps one per model, one model keeps them on C(). */
  const typedWord = (m, n) => (several() ? per('mwords')[m]?.[n] : C()[n]);
  /** izzy's own for a model. */
  const defWord = (m, n) => (n === 'Route' ? plainAddress(String(cdefOf(m, n) || '')) : String(cdefOf(m, n) || ''));
  /** As shown: typed, else izzy's default for that model. */
  const wordOf = (m, n) => { const t = typedWord(m, n); return String(String(t ?? '').trim() ? t : defWord(m, n)); };
  const bareRoute = (x) => String(x).trim().replace(/^\/+/, '');
  const wordChanged = (m, n) => { const t = String(typedWord(m, n) ?? '').trim(); return !!t && (n === 'Route' ? bareRoute(t) !== bareRoute(cdefOf(m, n)) : t !== String(cdefOf(m, n))); };
  /** A typed address or word, kept for the tab's model with Several at once; false when it isn't one of those. */
  function setWord(n, v) {
    if (!several() || !WORDS.includes(n) || !tabModel()) { return false; }
    (per('mwords')[tabModel()] ||= {})[n] = v;
    return true;
  }

  /** Several at once turned off: the tab's model is the one, with the address and words typed on its tab. */
  function oneModel() {
    if (!C().Tab) { return; }
    C().Model = C().Tab;
    if (per('micons')[C().Tab]) { C().Icon = per('micons')[C().Tab]; } else { delete C().Icon; }
    for (const n of WORDS) { const t = per('mwords')[C().Tab]?.[n]; if (t === undefined) { delete C()[n]; } else { C()[n] = t; } }
  }

  /** The address a model's pages start at: typed, else izzy's for the model. */
  const crudRouteOf = (m) => plainAddress(String(typedWord(m, 'Route') ?? '').trim() || String(cdefOf(m, 'Route') || ''));
  const crudRoute = () => crudRouteOf(tabModel());
  /** The folder the pages go in, with their own folder's name: Components/Pages/Deals. */
  const folderPath = () => (String(C().FolderPath ?? '').trim() ? C().FolderPath : autoFolder());
  const autoFolder = () => [usualFolder(izzyOf('crudGrid').Folder) || 'Components/Pages', several() ? '' : String(cdef('Name') || cdef('Plural') || C().Model || '')].filter(Boolean).join('/');

  /** The values izzy gets: the model and mode always, the rest only what differs from the model's defaults. */
  function crudValues() {
    const c = C(), v = {};
    const ms = picked();
    if (sample()) { v.Sample = true; } else if (!ms.length) { return v; } else if (several() && ms.length > 1) { v.Models = ms; } else { v.Model = ms[0]; }
    v.Mode = modeOf();
    if (v.Mode === 'Pages' && c.Part && !v.Models && !v.Sample) { v.Part = c.Part; }
    if ('Actions' in c) { const a = ACTIONS.filter((x) => actions().includes(x)).join(','); if (a !== String(cdef('Actions'))) { v.Actions = a; } }
    // The address and words: one value for one model, Model=value for each model that differs with several.
    for (const m of sample() ? [''] : ms) {
      for (const n of WORDS) {
        if (!wordChanged(m, n)) { continue; }
        const t = n === 'Route' ? bareRoute(typedWord(m, n)) : String(typedWord(m, n)).trim();
        if (v.Models) { (v[n] ||= []).push(`${m}=${t}`); } else { v[n] = t; }
      }
    }
    // The folder: its last part is the pages' own folder's name (izzy's Name), the rest where it goes (Folder).
    if (String(c.FolderPath ?? '').trim()) {
      const parts = String(c.FolderPath).trim().replace(/[\\/]+$/, '').split(/[\\/]+/).filter(Boolean);
      const own = several() ? '' : parts.pop() || '';
      const where = parts.join('/');
      if (where && where !== usualFolder(izzyOf('crudGrid').Folder)) { v.Folder = where; }
      if (own && own !== String(cdef('Name') || cdef('Plural') || '')) { v.Name = own; }
    }
    const t = String(c.Connection ?? '').trim();
    if (t) { v.Connection = t; }
    const icons = (sample() ? [''] : ms).filter(iconOf).map((m) => (v.Models ? `${m}=${IzzyIcons.bare(iconOf(m))}` : IzzyIcons.bare(iconOf(m))));
    if (icons.length) { v.Icon = icons.join(','); }
    if (c.Layout && c.Layout !== defaultLayout()) { v.Layout = c.Layout; }
    for (const n of ['Store', 'Render', 'FilterStyle', 'Context']) { if (n in c && c[n] !== '' && c[n] !== cdef(n)) { v[n] = c[n]; } }
    if (c.Nav === false) { v.Nav = false; }
    if (c.PerAction) { for (const n of ['ViewPolicy', 'EditPolicy', 'AddPolicy', 'DeletePolicy']) { if (c[n]) { v[n] = c[n]; } } } else if (c.Access && c.Access !== cdef('Access')) { v.Access = c.Access; }
    // Per model: the columns, the search's and the filters'; izzy takes each as one comma list (Model=… with several).
    const tagged = (m, list) => (v.Models ? `${m}=${list}` : list);
    for (const m of ms) {
      const on = columnsOn(m), all = madeColumns(m) ?? colsOf(m).map((x) => x.name);
      if (on.join() !== all.join()) { (v.Columns ||= []).push(tagged(m, on.join(','))); }
      for (const n of ['Search', 'Filters']) {
        const mine = per(n)[m];
        if (!mine) { continue; }
        const now = choices(m, n).filter((x) => mine.includes(x));
        const was = choices(m, n).filter((x) => usual(m, n).includes(x));
        if (now.join() === was.join()) { continue; }
        (v[n] ||= []).push(tagged(m, now.length ? now.join(',') : 'none'));
      }
      for (const [n, t] of Object.entries(listChanges(m))) { (v[n] ||= []).push(tagged(m, t)); }
    }
    // The list alone has no form, so izzy turns Add, Edit and Delete off unless they're named: bulk actions and import need them.
    if (v.Part === 'List' && (v.Bulk || v.Import) && !v.Actions) { v.Actions = ACTIONS.filter((x) => actions().includes(x)).join(','); }
    // Pages made before under another name than izzy's own: named, so this run changes them.
    const was = !v.Models && madeOf(ms[0])?.name;
    if (was && !v.Name && was !== String(msetOf(ms[0])?.Name?.default ?? was)) { v.Name = was; }
    const display = Object.entries(per('display')).filter(([t, col]) => ms.some((m) => (modelBy(m)?.references || []).some((r) => r.target === t && shownBy(m, r) !== col)));
    if (display.length) { v.Display = display.map(([t, col]) => `${t}=${col}`).join(','); }
    return v;
  }

  function crudProblems() {
    const p = {};
    const ms = crudModels[C().Model];
    if (ms?.error && !sample()) { p.Model = { text: ms.error }; }
    // An address has no spaces: the tab's under its Address, another ticked model's under the list, named.
    const spaced = picked().filter((m) => /\s/.test(String(typedWord(m, 'Route') ?? '').trim()));
    if (spaced.includes(tabModel())) { p.Route = { text: 'An address has no spaces.' }; } else if (spaced.length && !p.Model) { p.Model = { text: `${spaced[0]}’s address has a space. Open the ${spaced[0]} tab and remove the space.` }; }
    // izzy refuses an address another page has: on izzy's own address, its model list says so ahead (`routeTaken`, hand-off 58);
    // on a typed one, its preview of these very values does (40). With several, under the Address of the model whose address
    // it names, else under the list.
    const taken = !p.Route && !spaced.length && (listTaken() || routeTaken());
    if (taken) {
      const whose = several() ? picked().find((m) => taken.includes(crudRouteOf(m))) : tabModel();
      if (!several() || whose === tabModel()) { p.Route = { text: taken }; } else if (!p.Model) { p.Model = { text: whose ? `${whose}: ${taken} Open the ${whose} tab.` : taken }; }
    }
    if (!actions().length) { p.Actions = { text: 'Pick at least View.' }; }
    listProblems(p);
    return p;
  }
  const crudReady = () => (sample() || picked().length > 0) && picked().every((m) => msetOf(m)) && !gates().length;

  /** What stops Review Changes before izzy runs: no account, or a Pro choice without Pro. Each says why and the way on. */
  function gates() {
    if (!signedIn()) {
      return [{ html: '<b>CRUD needs a free IzzyBlazor account.</b> Sign in once, in the browser. Pages and more also need Pro.', acts: btn('signIn', 'Sign In…') + btn('signUp', 'Create a Free Account…', true), bar: 'Sign in to add CRUD pages.' }];
    }
    if (isPro()) { return []; }
    const g = [];
    const one = String(cdef('Singular') || C().Model || 'record');
    if (modeOf() === 'Pages') {
      g.push({ html: `<b>CRUD Pages is in IzzyBlazor Pro.</b> A list with filters, a page for each ${esc(one)} and a form page, for models with many fields. Your settings stay as they are; Data Grid makes one page from them now.`,
        acts: btn('getPro', 'Get Pro…') + btn('useGrid', 'Use Data Grid', true), bar: 'CRUD Pages needs Pro. CRUD Data Grid would make one page from these settings.' });
    }
    const extras = listPro().map((n) => (n === 'Import' ? 'import' : LIST_NAMES[n].toLowerCase()));
    if (extras.length) {
      const one1 = extras.length === 1 && extras[0] !== 'views' && extras[0] !== 'bulk actions';
      g.push({ html: `<b>${cap(andList(extras))} ${one1 ? 'is' : 'are'} in IzzyBlazor Pro.</b> You can try the settings here. To add the pages, get Pro or turn ${one1 ? 'it' : 'them'} off.`,
        acts: btn('getPro', 'Get Pro…') + btn('listOff', one1 ? 'Turn It Off' : 'Turn Them Off', true), bar: `${cap(andList(extras))} ${one1 ? 'needs' : 'need'} Pro.` });
    }
    if (several()) {
      g.push({ html: '<b>Several models at once is in IzzyBlazor Pro.</b> Your settings stay as they are; one model at a time is free.',
        acts: btn('getPro', 'Get Pro…') + btn('useOne', 'Use One Model', true), bar: 'Several models at once needs Pro.' });
    }
    const store = cval('Store');
    if (proTier('Store', store)) {
      g.push({ html: `<b>${esc(STORES[store] || store)} is in IzzyBlazor Pro.</b> Your settings stay as they are.`,
        acts: btn('getPro', 'Get Pro…') + btn('useEf', 'Use Entity Framework', true), bar: `${STORES[store] || store} needs Pro.` });
    }
    return g.slice(0, 1);
  }
  const gateHtml = () => gates().map((g) => card(g.html, g.acts)).join('');
  const card = (html, acts = '', ic = 'info', kind = 'gate') => `<div class="card2 ${kind}">${icon(ic, 'ic')}<div class="msg"><div>${html}</div>${acts ? `<div class="buttons">${acts}</div>` : ''}</div></div>`;

  /** izzy's note on a model, its options named as the page names them: "use --mode pages (Pro)" → "use Mode Pages (Pro)". */
  const noteText = (n) => String(n).replace(/--mode (\w+)/gi, (_, x) => `Mode ${cap(x.toLowerCase())}`)
    .replace(/is already the route of/g, 'is already the address of').replace(/: set Route to another address\.?/g, '. Change the Address to add its pages.');
  /** izzy's note splits in two: the model's own, and the address its pages would take that another page has (hand-off 40). */
  const ROUTE_NOTE = /[^.:]*is already the route of[^:]*:[^.]*\.?/;
  const modelNotes = (m) => { const n = String(m.note || ''), r = n.match(ROUTE_NOTE)?.[0] || ''; return [n.replace(r, '').trim(), r.trim()]; };
  /** The picked model's own note from izzy, under the list (the rows carry names only): "UserRow's key Id is typed by people…". */
  const pickedNote = () => { const m = !several() && modelOf(); const own = m && m.modes.length ? modelNotes(m)[0] : ''; return own ? noteText(own) : ''; };
  /** The addresses izzy's model list says the pages would take from another page (`routeTaken`), for the mode and page
   *  picked, while the model keeps izzy's address; "" when none. The list's own address counts in every mode. */
  function takenOf(m) {
    // An address typed, or the one izzy's own pages have already, is the preview's to refuse.
    if (String(typedWord(m, 'Route') ?? '').trim() || madeOf(m)?.route) { return []; }
    const part = several() ? '' : String(C().Part || '');
    const fits = (r) => (part === 'List' ? !r.includes('{') : part === 'Details' ? /\{[^}]+\}$/.test(r) : part === 'Form' ? /\/(new|edit)$/.test(r) : true);
    return (modelBy(m)?.routeTaken || []).filter((t) => (t.modes || []).includes(modeOf()) && fits(t.route));
  }
  function listTaken() {
    const ms = several() ? picked() : [tabModel()].filter(Boolean);
    for (const m of ms) {
      const t = takenOf(m);
      if (t.length) {
        const what = t.map((x) => `${x.route} is already the address of ${x.file}`);
        return `${what.join('. ')}. Pick another address.`;
      }
    }
    return '';
  }
  /** izzy's refusal of a taken address from its preview of the values shown now; "" once they change. */
  function routeTaken() {
    const s = summary[K(item)];
    if (!s || typeof s !== 'object' || !s.error || s.key !== JSON.stringify(izzyValues(item)) || !/is already the route of/.test(s.error)) { return ''; }
    return String(s.error).replace(/is already the route of/, 'is already the address of').replace(/\s*Choose another --route\.?\s*$/, ' Pick another address.');
  }
  const sec = (n, title, sub, extra = '') => `<div class="sec"><span class="num">${n}</span><div><h3 class="st">${esc(title)}${extra ? ` ${extra}` : ''}</h3><p class="dim">${esc(sub)}</p></div></div>`;

  function crudHtml() {
    if (!models().length && !sample()) { return noModelsHtml(); }
    if (!signedIn()) { return `<div class="dimmed">${modelsHtml()}</div>`; }
    const m = modelOf();
    let h = sec(1, 'Model', several() ? 'Tick the models; each one’s fields, address and words are set below the list.' : 'Pick the records the pages are for and the fields they show.') + modelsHtml();
    if (!m && !several() && !sample()) { return h; }
    h += several() ? tabsHtml() : '';
    const tm = tabModel();
    if (tm) { h += fieldsHtml(tm); }
    if (several() && tm) { h += modelWords(tm); }
    h += `<div class="divider"></div>` + sec(2, 'Pages', 'Choose what gets made and who may use it.') + pagesHtml();
    const list = listHtml3();
    if (list) { h += `<div class="divider"></div>${list}`; }
    h += `<div class="divider"></div>` + detailsHtml(list ? 4 : 3);
    return h;
  }

  function noModelsHtml() {
    const t = view.tables;
    const says = t && t.count ? `${esc(t.provider)} has ${plural(t.count, 'table', 'tables')}: for models of your own, make them from the tables or write a class.` : 'For models of your own, make them from the database’s tables or write a class.';
    return card(`<b>Your app has no model classes yet.</b> Start with sample data to see the pages now. ${says}`, `${btn('useSample', 'Start with Sample Data')}<vscode-button secondary id="toTables">Make Models from Tables…${pro() ? ` ${pro()}` : ''}</vscode-button>${btn('toDb', 'Open Settings › Database', true)}`)
      + `<div class="f" data-field="Model">${lab('Model')}<div class="mbox empty dim">The app has no model classes.</div></div>`;
  }

  function modelsHtml() {
    const all = models();
    const f = filterText.trim().toLowerCase();
    const shown = all.filter((m) => !f || m.name.toLowerCase().includes(f));
    const sev = several();
    const rows = shown.map((m) => {
      const usable = m.modes.length > 0;
      const on = sev ? (C().Models || []).includes(m.name) : !sample() && m.name === C().Model;
      const cs = (m.columns || []).filter((c) => c.shown);
      const links = (m.references || []).map((r) => r.target).filter((x, i, a) => a.indexOf(x) === i);
      const facts = `${plural(cs.length, 'field', 'fields')}${links.length ? ` · links ${links.slice(0, 3).join(', ')}${links.length > 3 ? '…' : ''}` : ''}`;
      const only = usable && m.modes.length === 1;
      // Names only (D1): a label just where a model differs, one mode only or why it can't be used; the rest in the tooltip.
      const chips = only ? `<span class="chip">${m.modes[0] === 'Pages' ? 'Pages only' : 'Grid only'}</span>${m.modes[0] === 'Pages' ? pro() : ''}` : '';
      const own = modelNotes(m)[0];
      const note = usable || !own ? '' : `<div class="mnote">${esc(noteText(own))} <button class="link" data-openmodel="${esc(m.path)}" data-line="${m.line}">Open ${esc(base(m.path))}</button></div>`;
      const tip = [facts, usable && own ? noteText(own) : ''].filter(Boolean).join('. ');
      const mark = !usable ? icon('circle-slash', 'mx') : `<span class="${sev ? 'mbx' : 'mrd'} ${on ? 'on' : ''}">${sev && on ? icon('check') : ''}</span>`;
      return `<div class="mrow ${on ? 'on' : ''} ${usable ? '' : 'off'}" role="${sev ? 'checkbox' : 'radio'}" aria-checked="${on}" aria-disabled="${!usable}" tabindex="${usable ? 0 : -1}" data-model="${esc(m.name)}" title="${esc(tip)}">
        ${mark}<div class="mtext"><div><b>${esc(m.name)}</b></div>${note}</div><div class="mchips">${chips}</div></div>`;
    }).join('');
    const smp = sev || f ? '' : `<div class="mrow ${sample() ? 'on' : ''}" id="sampleRow" role="radio" aria-checked="${sample()}" tabindex="0"><span class="mrd ${sample() ? 'on' : ''}"></span><div class="mtext"><div><b>Start with sample data</b></div><div class="mf">izzy makes a Customer class and 25 customers, kept in memory.</div></div></div>`;
    const t = view.tables;
    const foot = t && t.noModel.length ? `<div class="mfoot">${icon('database', 'dim')}<span>${plural(t.noModel.length, 'table has', 'tables have')} no model: ${esc(t.noModel.slice(0, 4).join(', '))}${t.noModel.length > 4 ? '…' : ''}.</span><vscode-button secondary id="toTables">Make Models from Tables…${pro() ? ` ${pro()}` : ''}</vscode-button></div>` : '';
    return `<div class="f mod" data-field="Model">${lab('Model')}
      <div class="mtop"><vscode-textfield id="mfilter" value="${esc(filterText)}" placeholder="Filter the ${all.length} models" aria-label="Filter the models"></vscode-textfield>
        <vscode-checkbox id="several" label="Several at once" ${sev ? 'checked' : ''}></vscode-checkbox>${pro()}</div>
      <div class="mbox" role="${sev ? 'group' : 'radiogroup'}" aria-label="Model">${smp}${rows || (!all.length ? '' : `<div class="mnone dim">No model is called “${esc(filterText)}”.</div>`)}${foot}</div>
      ${under('Model', modelHelp())}</div>`;
  }

  /** The line under the model list: the sample's, what izzy made before, izzy's note, or what the list is. */
  const modelHelp = () => {
    if (sample()) { return 'izzy writes Data/Customer.cs and Data/CustomerSamples.cs. Changes to the customers are lost when the app stops.'; }
    const m = tabModel(), was = m && madeOf(m);
    return [was ? `izzy made these pages for ${m} before, at ${plainAddress(was.route || cdefOf(m, 'Route'))}. The settings below start from them.` : '', pickedNote()].filter(Boolean).join(' ') || MODEL_HELP;
  };
  const MODEL_HELP = 'Every model class in the app. A label shows only where one is different: Pages only, or why it can’t be used.';

  /** The ticked models in the list's order, not the order they were ticked. */
  const tabOrder = () => { const ms = picked(); return models().map((m) => m.name).filter((n) => ms.includes(n)); };

  /** What a model's tab says about it: it has a board, or its settings differ from izzy's. */
  const tabMark = (m) => (modeOf() === 'Pages' && !ruledOut(m, 'Board') && lset(m, 'Board') ? ' <span class="dim">· board</span>' : modelChanged(m) ? ' <span class="dim">· changed</span>' : '');

  /** Which ticked model section 1 shows: tabs for up to four, else a dropdown with ‹ › (Israel, Dec 6: eleven tabs ran off the page). */
  function tabsHtml() {
    const ms = tabOrder();
    if (!ms.length) { return ''; }
    const tm = tabModel();
    const all = `sections 2 and 4 apply to all ${plural(ms.length, 'model', 'models')}.`;
    if (ms.length <= 4) {
      return `<div class="mtabs" role="tablist">${ms.map((m) => `<button role="tab" aria-selected="${m === tm}" data-tab="${esc(m)}">${esc(m)}${tabMark(m)}</button>`).join('')}</div>
      <p class="help tabnote">Settings in this section are for ${esc(tm)}; ${all}</p>`;
    }
    const i = Math.max(0, ms.indexOf(tm));
    return `<div class="mpick"><span class="lab">Settings for</span><vscode-single-select id="tabSel" aria-label="Settings for">${ms.map((m) => `<vscode-option value="${esc(m)}" ${m === tm ? 'selected' : ''}>${esc(m)}${modelChanged(m) ? ' · changed' : ''}</vscode-option>`).join('')}</vscode-single-select>
      <span class="dim">${i + 1} of ${ms.length}</span><vscode-icon name="chevron-left" action-icon id="tabPrev" label="Previous model" title="Previous model"></vscode-icon><vscode-icon name="chevron-right" action-icon id="tabNext" label="Next model" title="Next model"></vscode-icon></div>
      <p class="help tabnote">${cap(all)}</p>`;
  }

  /** A model's fields: the columns, ticked when the pages show them, in their order; Pro picks and orders them. */
  function fieldsHtml(m) {
    const can = isPro() && signedIn();
    const pages = modeOf() === 'Pages';
    const where = pages ? 'form' : 'dialog';
    const key = keyOf(m);
    const by = Object.fromEntries(colsOf(m).map((c) => [c.name, c]));
    const order = orderOf(m), on = columnsOn(m), need = needed(m);
    // A table as D1 draws it (Dec 6): grip, shown, Field, Type, Link shown by, In the dialog (the form for Pages).
    const td = (h, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${h}</td>`;
    const rows = order.map((n) => {
      const c = by[n], r = refOf(m, c), locked = need.includes(n);
      const type = r ? `→ ${r.target}` : c.type || c.kind;
      const choicesD = r?.displayChoices || [];
      const shownBy = !r ? '' : can && choicesD.length ? select('', `${c.name}: link shown by`, choicesD.map((x) => [x, x]), displayOf(m, c), `data-display="${esc(r.target)}"`) : esc(displayOf(m, c) || '');
      // Only what izzy's data says: set by the app (readOnly) isn't in the dialog; everything else is (long text too, in a bigger box).
      const inIt = c.readOnly ? `<span class="note">No · set by the app</span>` : icon('check', 'dim');
      const box = can ? `<vscode-checkbox data-col="${esc(n)}" aria-label="Show ${esc(n)}" ${on.includes(n) ? 'checked' : ''} ${locked ? `disabled title="The ${where} needs it while people add or edit."` : ''}></vscode-checkbox>`
        : `<span class="cbx on fixed" aria-hidden="true">${icon('check')}</span>`;
      return `<tr class="frow ${can ? 'drag' : ''}" data-row="${esc(n)}" ${can ? 'draggable="true"' : ''}>${td(can ? icon('gripper', 'grip') : '', 'g')}${td(box, 'b')}${td(esc(n))}${td(esc(type), 'mono dim')}${td(shownBy)}${td(inIt)}</tr>`;
    });
    // A long table shows its first fields, and every link whose shown-by field can be picked; Show All has the rest.
    const first = narrow ? 6 : 8;
    const cut = !showAllFields && rows.length > first + 2;
    const short = cut ? rows.filter((_, i) => i < first || (can && refOf(m, by[order[i]])?.displayChoices?.length > 1)) : rows;
    const keyRow = key ? `<tr>${td('', 'g')}${td(icon('key', 'dim'), 'b')}${td(esc(key.name))}${td(esc(key.type || ''), 'mono dim')}${td('')}${td('<span class="note">Key</span>')}</tr>` : '';
    const note = can ? `Ticked fields are the ${pages ? 'list’s' : 'grid’s'} columns, in this order: untick or drag to change.`
      : `The ${pages ? 'list' : 'grid'} shows ${plural(colsOf(m).length, 'column', 'columns')}: every field but the key. Picking, ordering and the field a link is shown by are Pro.`;
    return `<div class="f" data-field="Fields">${lab(`${m}’s fields`)}
      <div class="ftbox"><table class="ftbl"><thead><tr><th class="g"></th><th class="b"></th><th>Field</th><th>Type</th><th>Link shown by</th><th>In the ${where}</th></tr></thead>
      <tbody>${keyRow}${short.join('')}
      ${cut ? `<tr><td class="g"></td><td class="b"></td><td colspan="4"><button class="link" id="allFields">Show All ${rows.length} Fields</button></td></tr>` : ''}</tbody></table></div>
      <p class="help">${esc(note)}</p></div>`;
  }

  /** With Several at once: the tab's model's own address and words (sent as Model=value, hand-off 51). */
  function modelWords(m) {
    const r = crudRouteOf(m);
    const pl = wordOf(m, 'Plural') || m, one = wordOf(m, 'Singular') || m;
    return `<div class="f" data-field="Route">${lab('Address')}${textField('Route', typedWord(m, 'Route'), `${m}: address`, '', 'class="mono"', defWord(m, 'Route'))}${under('Route', `CRUD Pages also uses ${r}/{id} and ${r}/new.`)}</div>
      <div class="f" data-field="Words">${lab('Words')}<div class="grid2 tight"><label class="sublab">Singular${textField('Singular', typedWord(m, 'Singular'), `${m}: singular`, '', '', defWord(m, 'Singular'))}</label><label class="sublab">Plural${textField('Plural', typedWord(m, 'Plural'), `${m}: plural`, '', '', defWord(m, 'Plural'))}</label></div>
        <p class="help" id="wordsNote">${esc(wordsNote(one, pl))}</p></div>`;
  }

  // ------------------------------------------------------------ CRUD: 3 The list (crud-lists.md, concept A)
  // Search, filters, views, bulk actions, a board and import: a row each, one open at a time. All but the filters' place
  // are a model's own. What's picked is kept while something else rules it out (Edit turned off), and isn't sent then.

  /** The settings izzy made the model's pages with (hand-off 70's `made`), when this run would make the same set again. */
  function madeOf(m) {
    const x = modelBy(m)?.made;
    if (!x || String(x.mode) !== modeOf()) { return null; }
    return several() && x.name && x.name !== String(msetOf(m)?.Name?.default ?? x.name) ? null : x;
  }
  const madeList = (m, k) => { const x = madeOf(m)?.[k]; const l = Array.isArray(x) ? x.map(String) : x ? String(x).split(',') : []; return l.length === 1 && l[0] === 'none' ? [] : l; };
  /** The columns izzy's pages have now, in their order; null when izzy hasn't made them with a list of its own. */
  const madeColumns = (m) => { const l = madeList(m, 'columns'); return l.length ? l : null; };

  let listOpen = '';
  let viewEdit = -1;
  const can4 = (m, a) => actions().includes(a);
  const enumsOf = (m, k) => colsOf(m).filter((c) => c.kind === 'enum' && c[k] && (c.values || []).length);
  const colOf = (m, n) => colsOf(m).find((c) => c.name === n);
  const oneOf = (m) => wordOf(m, 'Singular') || m;

  // Views: { kind: 'by' | 'own', by, own: [{ name, conds: [{ f, v: [] }] }] }; a view with no conditions is All, izzy's name for every record.
  const ALL = () => ({ name: 'All', conds: [] });
  const isAll = (v) => !v.conds.length && v.name === 'All';
  const condFields = (m) => colsOf(m).filter((c) => (c.view && (c.view !== 'choice' || (c.values || []).length)) || c.canBeEmpty);
  /** What a condition's field can be asked for: izzy's words and the page's. */
  function condValues(c) {
    const none = c.canBeEmpty ? [['none', c.view === 'account' ? 'nobody' : 'empty']] : [];
    if (c.view === 'choice') { return [...(c.values || []).map((x) => [x.name, x.label || x.name]), ...none]; }
    if (c.view === 'yesNo') { return [['yes', 'yes'], ['no', 'no'], ...none]; }
    if (c.view === 'account') { return [['me', 'the signed-in person'], ...none]; }
    return none;
  }
  const byToOwn = (m, f) => [ALL(), ...(colOf(m, f)?.values || []).map((x) => ({ name: String(x.label || x.name).replace(/[,=]/g, ' ').replace(/\s+/g, ' ').trim(), conds: [{ f, v: [x.name] }] }))];
  function parseViews(m, list) {
    if (!list.length) { return null; }
    if (list.length === 1 && !list[0].includes('=') && list[0] !== 'All') { return { kind: 'by', by: list[0], own: null }; }
    const own = list.flatMap((t) => {
      if (t === 'All') { return [ALL()]; }
      const k = t.indexOf('=');
      if (k < 0) { return byToOwn(m, t); }
      return [{ name: t.slice(0, k), conds: t.slice(k + 1).trim().split(/\s+/).map((c) => { const [f, v = ''] = c.split(':'); return { f, v: v.split('+').filter(Boolean) }; }) }];
    });
    return { kind: 'own', by: enumsOf(m, 'view')[0]?.name || '', own };
  }
  const viewsText = (s) => (!s ? '' : s.kind === 'by' ? s.by : s.own.map((v) => (isAll(v) ? 'All' : `${v.name.trim()}=${v.conds.map((c) => `${c.f}:${c.v.join('+')}`).join(' ')}`)).join(','));

  // A board: { by, cols: [names shown, in order] (null: every value), ask: { column: field }, card: [] (izzy's first two columns) }.
  function parseBoard(m) {
    const t = madeList(m, 'board').join(',');
    if (!t) { return null; }
    const [by, vals] = t.split(':');
    return { by, cols: vals ? vals.split('+') : null, ask: Object.fromEntries(madeList(m, 'boardAsk').map((x) => x.split(':'))), card: madeList(m, 'boardCard') };
  }
  /** A board's columns: the field's values, after izzy's "Not set" when it can be empty. */
  const boardValues = (m, by) => { const c = colOf(m, by); return [...(c?.boardNone ? [['none', 'Not set']] : []), ...(c?.values || []).map((x) => [x.name, x.label || x.name])]; };
  const boardAll = (m, by) => boardValues(m, by).map(([x]) => x);
  const boardCols = (m, b) => b.cols || boardAll(m, b.by);
  const boardText = (m, b) => (!b ? '' : boardCols(m, b).join() === boardAll(m, b.by).join() ? b.by : `${b.by}:${boardCols(m, b).join('+')}`);
  const askText = (m, b) => (!b ? '' : boardCols(m, b).filter((x) => b.ask[x]).map((x) => `${x}:${b.ask[x]}`).join(','));

  // Import: { by: 'new' | 'one' | 'many', keys: [] }.
  const parseImport = (l) => { const t = l.join(','); return !t ? null : t === 'new' ? { by: 'new', keys: [] } : { by: t.includes('+') ? 'many' : 'one', keys: t.split('+') }; };
  const importText = (s) => (!s ? '' : s.by === 'new' || !s.keys.length ? 'new' : s.keys.join('+'));
  /** The fields that can find a record: izzy's, and the key when people type it. */
  const importKeys = (m) => [...(modelBy(m)?.keyImport ? [modelBy(m).key] : []), ...colsOf(m).filter((c) => c.importKey).map((c) => c.name)];
  const bestKey = (m) => { const cs = colsOf(m).filter((c) => c.importKey); return modelBy(m)?.keyImport ? modelBy(m).key : (cs.find((c) => c.unique) || cs.find((c) => c.searchDefault) || cs[0])?.name || ''; };

  /** What's picked for a model, else what its pages have now, else off (null). */
  const START = {
    Views: (m) => parseViews(m, madeList(m, 'views')),
    Bulk: (m) => { const l = madeList(m, 'bulk'); return l.length ? l : null; },
    Board: (m) => parseBoard(m),
    Import: (m) => parseImport(madeList(m, 'import')),
  };
  const lset = (m, n) => { const x = per(n)[m]; return x === undefined ? START[n](m) : x; };
  /** Changes a setting: from what's shown, copied, so what the pages have now stays to compare with. */
  function lchange(n, f) { const m = tabModel(); const s = JSON.parse(JSON.stringify(lset(m, n))); per(n)[m] = f(s) ?? s; }
  /** Turned on, a setting starts with a choice that works. */
  function sensible(m, n) {
    if (n === 'Bulk') { const f = colsOf(m).filter((c) => c.bulk), c = f.find((x) => x.kind === 'enum') || f[0]; return [...(c && can4(m, 'Edit') ? [c.name] : []), ...(can4(m, 'Delete') ? ['Delete'] : [])]; }
    if (n === 'Board') { return { by: enumsOf(m, 'board')[0].name, cols: null, ask: {}, card: [] }; }
    if (n === 'Import') { return { by: 'new', keys: [] }; }
    const by = enumsOf(m, 'view')[0]?.name || '';
    if (by) { return { kind: 'by', by, own: null }; }
    const who = colsOf(m).find((c) => c.view === 'account');
    return { kind: 'own', by: '', own: [...(who ? [{ name: 'Mine', conds: [{ f: who.name, v: ['me'] }] }] : []), ALL()] };
  }
  /** Why a setting can't be used as things are, in one line; '' when it can. */
  function ruledOut(m, n) {
    if (n === 'Views' && !condFields(m).length) { return `${m} has no field to make views from.`; }
    if (n === 'Board' && !enumsOf(m, 'board').length) { return `${m} has no choice field to make columns from.`; }
    if (n === 'Bulk' && !can4(m, 'Delete') && !(can4(m, 'Edit') && colsOf(m).some((c) => c.bulk))) { return 'Bulk actions need Edit or Delete under What people can do.'; }
    if (n === 'Import') { return cval('Store') === 'Http' ? 'Import doesn’t work with data through an API.' : !can4(m, 'Add') ? 'Import needs Add under What people can do.' : ''; }
    return '';
  }
  const bulkOn = (m) => (lset(m, 'Bulk') || []).filter((x) => (x === 'Delete' ? can4(m, 'Delete') : can4(m, 'Edit')));
  /** What izzy gets for each of a model's list settings; '' is off. */
  function listValues(m) {
    const on = (n) => (ruledOut(m, n) ? null : lset(m, n));
    const pages = modeOf() === 'Pages', b = pages ? on('Board') : null;
    return {
      ...(pages ? { Views: viewsText(on('Views')), Bulk: on('Bulk') ? bulkOn(m).join(',') : '', Board: boardText(m, b), BoardAsk: b && can4(m, 'Edit') ? askText(m, b) : '', BoardCard: b ? b.card.join(',') : '' } : {}),
      Import: importText(on('Import')),
    };
  }
  /** The same from the pages izzy made before, to send only what changed. */
  function listWas(m) {
    const b = START.Board(m);
    return { Views: viewsText(START.Views(m)), Bulk: (START.Bulk(m) || []).join(','), Board: boardText(m, b), BoardAsk: askText(m, b), BoardCard: b ? b.card.join(',') : '', Import: importText(START.Import(m)) };
  }
  /** One page alone has a list only when it's the list. */
  const hasList = () => several() || !C().Part || C().Part === 'List' || modeOf() === 'Grid';
  function listChanges(m) {
    if (!hasList()) { return {}; }
    const now = listValues(m), was = listWas(m), out = {};
    for (const [n, t] of Object.entries(now)) {
      if (t === was[n] || (!now.Board && (n === 'BoardAsk' || n === 'BoardCard'))) { continue; }
      out[n] = t || 'none';
    }
    return out;
  }
  const LIST_ROWS = () => (modeOf() === 'Pages' ? ['Search', 'Filters', 'Views', 'Bulk', 'Board', 'Import'] : ['Search', 'Filters', 'Import']);
  const LIST_NAMES = { Search: 'Search', Filters: 'Filters', Views: 'Views', Bulk: 'Bulk actions', Board: 'Board', Import: 'Import' };
  /** The Pro settings turned on, of every ticked model, by their names. */
  const listPro = () => (sample() || !hasList() ? [] : LIST_ROWS().slice(2).filter((n) => picked().some((m) => !ruledOut(m, n) && lset(m, n))));

  const NAMES_OK = /[,=]/;
  /** What's wrong with a model's views, before izzy is asked. */
  function viewsBad(m) {
    const s = lset(m, 'Views');
    if (!s || s.kind !== 'own' || modeOf() !== 'Pages') { return ''; }
    if (!s.own.length) { return 'Add a view, or turn views off.'; }
    const seen = new Set();
    for (const v of s.own) {
      const n = v.name.trim(), k = n.toLowerCase();
      if (!n) { return 'Give the view a name.'; }
      if (NAMES_OK.test(n)) { return `A view’s name can’t have a comma or an equals sign: ${n}.`; }
      if (k === 'all' && !isAll(v)) { return 'All is the view of every record. Give this one another name.'; }
      if (seen.has(k)) { return `Two views are called ${n}.`; }
      seen.add(k);
      if (!isAll(v) && !v.conds.length) { return `Add a condition to ${n}.`; }
      const empty = v.conds.find((c) => !c.v.length);
      if (empty) { return `Pick a value for ${empty.f} in ${n}.`; }
    }
    return '';
  }
  const FLAG_ROW = { '--search': 'Search', '--filters': 'Filters', '--views': 'Views', '--bulk': 'Bulk', '--board': 'Board', '--board-ask': 'Board', '--board-card': 'Board', '--import': 'Import' };
  /** izzy's refusal of one of these settings from its preview of the values shown now: { row, model, text }. */
  function listRefused() {
    const s = summary[K(item)];
    if (!s || typeof s !== 'object' || !s.error || s.key !== JSON.stringify(crudValues())) { return null; }
    const x = /^(--[a-z-]+)(?: (\w+):)?\s*([\s\S]+)$/.exec(String(s.error).trim());
    return x && FLAG_ROW[x[1]] ? { row: FLAG_ROW[x[1]], model: x[2] || '', text: cap(x[3].trim()) } : null;
  }
  /** Adds the list's problems: the tab's model's by their row, another ticked model's under the model list, named. */
  function listProblems(p) {
    if (sample() || !hasList()) { return; }
    const tm = tabModel();
    for (const m of picked()) {
      const t = viewsBad(m);
      if (t && m === tm) { p.Views = { text: t }; } else if (t && !p.Model) { p.Model = { text: `${m}: ${t} Open the ${m} tab.` }; }
    }
    const r = !Object.keys(p).length && listRefused();
    if (r && (!r.model || r.model === tm)) { p[r.row] = { text: r.text }; } else if (r && !p.Model) { p.Model = { text: `${r.model}: ${r.text} Open the ${r.model} tab.` }; }
  }

  /** izzy's warning that two records can have the import's key, for the tab's model. */
  function importWarning() {
    const s = summary[K(item)], tm = tabModel();
    if (!s || typeof s !== 'object' || s.error || s.key !== JSON.stringify(crudValues())) { return ''; }
    return (s.warnings || []).find((w) => /^The import finds /.test(w) && new RegExp(`\\bon ${tm}\\b`).test(w)) || '';
  }
  function importWarnHtml() {
    const w = importWarning(), code = /\[Index\([^\]]*\)\]/.exec(w)?.[0];
    return w ? card(md(code ? w.replace(code, `\`${code}\``) : w), code ? `<vscode-button secondary data-ls="copyIndex" data-v="${esc(code)}">Copy the Attribute</vscode-button>` : '', 'warning', 'warn') : '';
  }

  /** A closed row's sentence. */
  function listSays(m, n) {
    if (n === 'Search' || n === 'Filters') {
      const l = listOf(m, n), izzys = l.length && usual(m, n).join() === choices(m, n).filter((x) => l.includes(x)).join();
      const style = n === 'Filters' && l.length && filterStyle() !== (modeOf() === 'Pages' ? 'Bar' : 'Header') ? { Bar: ', in a bar', Header: ', in the column headers', Both: ', in a bar and the column headers' }[filterStyle()] : '';
      return !l.length ? (n === 'Search' ? 'No search' : 'No filters') : `${izzys ? `izzy’s ${l.length === 1 ? 'pick' : 'picks'}: ` : ''}${andList(l)}${style}`;
    }
    const s = lset(m, n), no = ruledOut(m, n);
    if (no) { return s ? `Left out. ${no}` : no; }
    if (!s) { return 'Off'; }
    if (n === 'Views') { return s.kind === 'by' ? `By ${s.by}: All and a tab for each value` : andList(s.own.map((v) => v.name.trim() || 'a view with no name')); }
    if (n === 'Bulk') { const b = bulkOn(m); return b.length ? cap(b.map((x) => (x === 'Delete' ? 'Delete' : `set ${x}`)).join(', ')) : 'Off'; }
    if (n === 'Board') {
      const cs = boardCols(m, s), names = Object.fromEntries(boardValues(m, s.by)), ask = cs.filter((x) => s.ask[x]).map((x) => names[x] || x);
      return `By ${s.by}, ${plural(cs.length, 'column', 'columns')}${!ask.length ? '' : can4(m, 'Edit') ? `, asks for a reason at ${andList(ask)}` : '. Asking for a reason needs Edit'}`;
    }
    return s.by === 'new' || !s.keys.length ? 'Every row is added as new' : `Finds ${/^[aeiou]/i.test(oneOf(m)) ? 'an' : 'a'} ${oneOf(m)} by ${andList(s.keys)}`;
  }

  const FILTER_KIND = { choice: 'pick values', record: 'find a record', dates: 'a range of dates', numbers: 'lowest to highest', yesNo: 'yes or no' };
  const filterStyle = () => (cval('FilterStyle') === 'Default' || !cval('FilterStyle') ? (modeOf() === 'Pages' ? 'Bar' : 'Header') : cval('FilterStyle'));
  const lsChip = (label, act, v, note = '') => `<span class="chip">${esc(label)}${note ? ` <span class="dim">${esc(note)}</span>` : ''}${act ? `<vscode-icon name="close" action-icon size="12" data-ls="${act}" data-v="${esc(v)}" label="Remove ${esc(label)}" title="Remove"></vscode-icon>` : ''}</span>`;
  /** + Field: a button that becomes the list of what's left. */
  const lsAdd = (key, act, left, label = 'Field', extra = '') => (!left.length ? '' : addingTo === key
    ? `<vscode-single-select class="addsel" data-lc="${act}" ${extra} aria-label="Add a ${label.toLowerCase()}"><vscode-option value="" selected>Choose a ${label.toLowerCase()}…</vscode-option>${left.map(([v, t]) => `<vscode-option value="${esc(v)}">${esc(t)}</vscode-option>`).join('')}</vscode-single-select>`
    : `<vscode-button secondary data-ls="adding" data-v="${esc(key)}">${icon('add')} ${label}</vscode-button>`);
  const lsSelect = (act, label, opts, v, extra = '') => `<vscode-single-select data-lc="${act}" ${extra} aria-label="${esc(label)}">${opts.map(([x, t]) => `<vscode-option value="${esc(x)}" ${x === v ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>`;
  const grip = (what, kind, i) => `<span class="grip" tabindex="0" role="button" data-grip="${kind}" data-i="${i}" aria-label="Move ${esc(what)} with the arrow keys" title="Drag, or press the arrow keys, to move it">${icon('gripper')}</span>`;
  const fieldBox = (label, inner, help = '') => `<div class="f">${lab(label)}${inner}${help ? `<p class="help">${esc(help)}</p>` : ''}</div>`;

  function pickedFieldsHtml(m, n) {
    const l = listOf(m, n), can = isPro(), search = n === 'Search';
    const left = choices(m, n).filter((x) => !l.includes(x)).map((x) => [x, search ? x : `${x} (${FILTER_KIND[colOf(m, x)?.filter] || 'filter'})`]);
    const chips = l.map((x) => { const kind = search ? '' : FILTER_KIND[colOf(m, x)?.filter] || ''; return lsChip(x, can ? 'unpick' : '', x, kind); }).join('');
    let h = fieldBox(search ? 'Search in' : 'Filter by', `<div class="chips">${chips || `<span class="dim">${search ? 'No search.' : 'No filters.'}</span>`}${can ? lsAdd(n, 'pickField', left) : ''}
      ${search && !can && l.length ? '<vscode-button secondary data-ls="noSearch">No Search</vscode-button>' : ''}${search && !can && !l.length && usual(m, n).length ? '<vscode-button secondary data-ls="izzys">Use izzy’s Search</vscode-button>' : ''}</div>`,
      can ? '' : search ? 'This is izzy’s pick for the model. Picking your own is Pro; turning search off is free.' : 'These are izzy’s picks for the model. Picking your own is Pro.');
    if (!search && l.length) {
      const st = filterStyle();
      h += `<div class="f" data-field="FilterStyle">${lab('Show filters in')}<div class="seg" role="radiogroup" aria-label="Show filters in">${[['Bar', 'A bar'], ['Header', 'Column headers'], ['Both', 'Both']].map(([x, t]) => `<button role="radio" data-fstyle="${x}" aria-pressed="${st === x}">${t}</button>`).join('')}</div>${several() ? '<p class="help">This applies to every ticked model.</p>' : ''}</div>`;
    }
    return h;
  }

  function condHtml(m, v, i, k) {
    const c = v.conds[k], col = colOf(m, c.f), vals = col ? condValues(col) : [], at = `data-i="${i}" data-k="${k}"`;
    const fields = lsSelect('condField', 'Field', condFields(m).map((x) => [x.name, x.name]), c.f, at);
    const multi = col?.view === 'choice', names = Object.fromEntries(vals);
    const what = multi ? `<div class="chips">${c.v.map((x) => `<span class="chip">${esc(names[x] || x)}<vscode-icon name="close" action-icon size="12" data-ls="condDrop" ${at} data-v="${esc(x)}" label="Remove ${esc(names[x] || x)}" title="Remove"></vscode-icon></span>`).join('')}${lsAdd(`cond${k}`, 'condAdd', vals.filter(([x]) => !c.v.includes(x)), 'Value', at)}</div>`
      : vals.length > 1 ? lsSelect('condSet', `${c.f} is`, vals, c.v[0] || '', at) : `<span>${esc(vals[0]?.[1] || '')}</span>`;
    return `<div class="cond">${fields}<span class="dim">${multi && c.v.length > 1 ? 'is any of' : 'is'}</span><div class="cval">${what}</div>${v.conds.length > 1 ? `<vscode-icon name="close" action-icon data-ls="condDel" ${at} label="Remove this condition" title="Remove this condition"></vscode-icon>` : '<span></span>'}</div>`;
  }
  function viewSays(m, v) {
    if (isAll(v)) { return 'Every record'; }
    return andList(v.conds.map((c) => { const col = colOf(m, c.f), names = Object.fromEntries(col ? condValues(col) : []); return `${c.f} is ${c.v.length ? c.v.map((x) => names[x] || x).join(' or ') : '…'}`; }));
  }
  function viewsHtml(m) {
    const s = lset(m, 'Views'), by = enumsOf(m, 'view');
    const seg = by.length ? fieldBox('Tabs', `<div class="seg" role="radiogroup" aria-label="Tabs">${[['by', 'By a field'], ['own', 'Your own']].map(([x, t]) => `<button role="radio" data-ls="viewKind" data-v="${x}" aria-pressed="${s.kind === x}">${t}</button>`).join('')}</div>`) : '';
    if (s.kind === 'by') {
      const vals = colOf(m, s.by)?.values || [];
      return seg + fieldBox('A tab for each value of', `${lsSelect('viewBy', 'A tab for each value of', by.map((c) => [c.name, `${c.name} (${plural(c.values.length, 'value', 'values')})`]), s.by)}
        <div class="chips tabsare">${['All', ...vals.map((x) => x.label || x.name)].map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>`, 'Switch to Your own to rename, reorder or change these tabs.');
    }
    const rows = s.own.map((v, i) => {
      const nm = v.name.trim() || 'the new view';
      if (i !== viewEdit || isAll(v)) {
        return `<div class="vrow" data-drow="view" data-i="${i}" draggable="true">${grip(nm, 'view', i)}<b>${esc(v.name)}</b><span class="dim vs">${esc(viewSays(m, v))}</span>${i ? '' : '<span class="dim">Opens first</span>'}
          ${isAll(v) ? `<vscode-icon name="trash" action-icon data-ls="viewDel" data-i="${i}" label="Remove the All view" title="Remove the All view"></vscode-icon>` : `<button class="link" data-ls="viewEdit" data-i="${i}" aria-label="Edit ${esc(nm)}">Edit</button>`}</div>`;
      }
      return `<div class="vrow edit" data-drow="view" data-i="${i}"><div class="vtop">${grip(nm, 'view', i)}<vscode-textfield data-ln="viewName" data-i="${i}" value="${esc(v.name)}" placeholder="e.g. Open" aria-label="View name"></vscode-textfield>${i ? '' : '<span class="dim">Opens first</span>'}<span class="grow"></span><vscode-icon name="trash" action-icon data-ls="viewDel" data-i="${i}" label="Remove this view" title="Remove this view"></vscode-icon></div>
        ${v.conds.map((_, k) => condHtml(m, v, i, k)).join('')}
        <div class="vadd"><vscode-button secondary data-ls="condNew" data-i="${i}">${icon('add')} Condition</vscode-button>${v.conds.length > 1 ? '<span class="dim">All conditions must match.</span>' : ''}</div></div>`;
    }).join('');
    return `${seg}<div class="f"><div class="vrows">${rows}</div><div class="vadd"><vscode-button secondary data-ls="viewNew">${icon('add')} View</vscode-button>${s.own.some(isAll) ? '' : '<vscode-button secondary data-ls="viewAll">Add the All View</vscode-button>'}</div>
      <p class="help">Drag to reorder. The list opens on the first view.</p></div>`;
  }

  function bulkHtml(m) {
    const now = lset(m, 'Bulk'), edit = can4(m, 'Edit'), del = can4(m, 'Delete');
    const fields = colsOf(m).filter((c) => c.bulk);
    const box = (n, label, ok) => `<vscode-checkbox data-lc="bulk" data-v="${esc(n)}" label="${esc(label)}" ${now.includes(n) && ok ? 'checked' : ''} ${ok ? '' : 'disabled'}></vscode-checkbox>`;
    return (fields.length ? fieldBox('Set on the selected rows', `<div class="cchips">${fields.map((c) => box(c.name, c.name, edit)).join('')}</div>`, edit ? 'Choices, yes/no fields and links can be set.' : 'Setting a field needs Edit under What people can do.') : '')
      + fieldBox('Delete', `<div class="cchips">${box('Delete', 'Delete the selected rows', del)}</div>`, del ? 'The app asks before it deletes.' : 'Deleting needs Delete under What people can do.');
  }

  function boardHtml(m) {
    const s = lset(m, 'Board'), edit = can4(m, 'Edit');
    const vals = boardValues(m, s.by), names = Object.fromEntries(vals), on = boardCols(m, s), order = [...on, ...vals.map(([x]) => x).filter((x) => !on.includes(x))];
    const reasons = colsOf(m).filter((c) => c.boardReason).map((c) => c.name);
    const rows = order.map((x, i) => { const is = on.includes(x); return `<tr class="${is ? 'drag' : ''}" ${is ? `draggable="true" data-drow="col" data-i="${i}"` : ''}><td class="g">${is ? grip(names[x], 'col', i) : ''}</td><td class="b"><vscode-checkbox data-lc="boardCol" data-v="${esc(x)}" aria-label="Show ${esc(names[x])}" ${is ? 'checked' : ''} ${is && on.length === 1 ? 'disabled title="A board needs a column."' : ''}></vscode-checkbox></td><td>${esc(names[x])}</td>
      ${reasons.length ? `<td>${is && edit ? lsSelect('boardAsk', `${names[x]}: ask for a reason, kept in`, [['', 'No reason'], ...reasons.map((r) => [r, r])], s.ask[x] || '', `data-v="${esc(x)}"`) : ''}</td>` : ''}</tr>`; }).join('');
    const cards = colsOf(m).filter((c) => c.boardCard && !s.card.includes(c.name)).map((c) => [c.name, c.name]);
    return fieldBox('Columns by', lsSelect('boardBy', 'Columns by', enumsOf(m, 'board').map((c) => [c.name, `${c.name} (${plural(c.values.length, 'value', 'values')})`]), s.by))
      + `<div class="f">${lab('Columns')}<div class="ftbox"><table class="ftbl btbl"><thead><tr><th class="g"></th><th class="b"></th><th>Column</th>${reasons.length ? '<th>Ask for a reason, kept in</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>
        <p class="help">${edit ? `Untick to leave a column out, or drag to reorder.${reasons.length ? ' The board asks for the reason before a card moves there.' : ''}` : 'People can’t move cards without Edit under What people can do, so the board doesn’t ask for reasons.'}</p></div>`
      + fieldBox('On a card', `<div class="chips">${s.card.length ? s.card.map((x) => lsChip(x, 'cardDrop', x)).join('') : '<span class="dim">The list’s first two columns.</span>'}${lsAdd('card', 'cardAdd', cards)}</div>`, 'These fields show under the name. Phones show the list instead of the board.');
  }

  function importHtml(m) {
    const s = lset(m, 'Import'), keys = importKeys(m), no = colsOf(m).filter((c) => !c.importKey && /^(integer|decimal|number|money)$/.test(c.kind)).map((c) => c.name)[0];
    const opt = (x, t) => `<div class="rrow" role="radio" tabindex="0" aria-checked="${s.by === x}" data-ls="importBy" data-v="${x}"><span class="mrd ${s.by === x ? 'on' : ''}"></span><div>${t}</div></div>`;
    return `<div class="f">${lab('How a row finds its record')}<div class="radios" role="radiogroup" aria-label="How a row finds its record">${opt('new', 'Every row is added as new')}
      ${keys.length ? opt('one', 'One field finds the record') : ''}${s.by === 'one' ? `<div class="under">${lsSelect('importKey', 'Field', keys.map((x) => [x, x]), s.keys[0])}</div>` : ''}
      ${keys.length > 1 ? opt('many', 'Several fields find it together') : ''}${s.by === 'many' ? `<div class="under chips">${s.keys.map((x) => lsChip(x, 'keyDrop', x)).join('')}${lsAdd('key', 'keyAdd', keys.filter((x) => !s.keys.includes(x)).map((x) => [x, x]))}</div>` : ''}</div>
      ${s.by === 'new' ? '' : `<p class="help">A row that finds its record updates it; the others are added.${no ? ` A number such as ${esc(no)} can’t find a record.` : ''}</p>`}</div><div id="impWarn">${importWarnHtml()}</div>`;
  }

  const LIST_BODY = { Search: (m) => pickedFieldsHtml(m, 'Search'), Filters: (m) => pickedFieldsHtml(m, 'Filters'), Views: viewsHtml, Bulk: bulkHtml, Board: boardHtml, Import: importHtml };
  const picksChanged = (m, n) => !!per(n)[m];

  function listHtml3() {
    const m = tabModel(), sub = `What people see and do ${modeOf() === 'Pages' ? 'on the list' : 'in the grid'}.`;
    if (sample()) { return sec(3, 'The list', 'The sample customers get izzy’s search and filters. Pick a model of your own to choose them.'); }
    if (!m) { return ''; }
    if (!hasList()) { return sec(3, 'The list', 'These settings are for the list page, which you aren’t adding.'); }
    const rows = LIST_ROWS().map((n) => {
      const pick = n === 'Search' || n === 'Filters', no = !pick && ruledOut(m, n), on = pick || !!lset(m, n);
      const open = listOpen === n && on && !no;
      const act = no ? '' : open ? (pick ? (picksChanged(m, n) && isPro() ? '<button class="link" data-ls="izzys">Use izzy’s Picks</button>' : '') : `<button class="link" data-ls="off" data-v="${n}" aria-label="Turn off ${LIST_NAMES[n]}">Turn Off</button>`)
        : `<button class="link" data-ls="${on ? 'open' : 'on'}" data-v="${n}" aria-label="${on ? 'Change' : 'Turn on'} ${LIST_NAMES[n]}">${on ? 'Change' : 'Turn On'}</button>`;
      return `<div class="lrow ${open ? 'open' : ''} ${no ? 'no' : ''}" data-lrow="${n}"><div class="lrhead"><b>${LIST_NAMES[n]}</b><span class="dim lsay" data-says="${n}">${esc(listSays(m, n))}</span>${act}</div>
        ${under(n, '')}${open ? `<div class="lbody">${LIST_BODY[n](m)}<div class="ldone"><vscode-button secondary data-ls="done" data-v="${n}">Done</vscode-button></div></div>` : ''}</div>`;
    }).join('');
    return `${sec(3, 'The list', several() ? `These settings are for ${m}. Pick another model’s tab above to set its own.` : sub, pro())}<div class="lrows" id="lrows">${rows}</div>`;
  }

  /** izzy answered, or something was typed: the rows' sentences and what's wrong, in place. */
  function listLines() {
    const m = tabModel(), p = problems();
    if (!m || !$('lrows')) { return; }
    for (const n of LIST_ROWS()) {
      const says = document.querySelector(`[data-says="${n}"]`), u = $(`under-${n}`), bad = p[n];
      if (says) { says.textContent = listSays(m, n); }
      if (u) { u.className = `fl ${bad ? 'bad' : 'help'}`; u.hidden = !bad; u.innerHTML = bad ? `${icon('error', 'ei')}<span>${esc(bad.text)}</span>` : ''; }
    }
    const w = $('impWarn');
    if (w) { const h = importWarnHtml(); if (w.dataset.was !== h) { w.innerHTML = h; w.dataset.was = h; } }
  }

  const moveTo = (l, from, to) => { const x = l.splice(from, 1)[0]; l.splice(to, 0, x); return l; };
  function moveRow(kind, from, to) {
    if (kind === 'view') {
      if (to < 0 || to >= lset(tabModel(), 'Views').own.length) { return false; }
      lchange('Views', (s) => { moveTo(s.own, from, to); });
      if (viewEdit === from) { viewEdit = to; } else if (viewEdit >= 0) { viewEdit = -1; }
      return true;
    }
    const m = tabModel(), n = boardCols(m, lset(m, 'Board')).length;
    if (to < 0 || to >= n) { return false; }
    lchange('Board', (s) => { s.cols = moveTo([...boardCols(m, s)], from, to); });
    return true;
  }
  function firstCond(m) { const f = condFields(m), c = f.find((x) => x.view) || f[0], v = condValues(c); return { f: c.name, v: c.view === 'choice' ? [] : [v[0][0]] }; }

  function wireList3() {
    const box = $('lrows'), m = tabModel();
    if (!box || !m) { return; }
    const focusRow = (n) => (listOpen === n ? `[data-lrow="${n}"] .lbody :is([aria-pressed="true"], vscode-single-select, vscode-checkbox:not([disabled]), .rrow[aria-checked="true"], vscode-button)` : `[data-lrow="${n}"] .lrhead .link`);
    const ACT = {
      open: (v) => { listOpen = v; viewEdit = -1; addingTo = ''; return focusRow(v); },
      on: (v) => { const last = C().lastList?.[`${m}|${v}`]; if (last) { per(v)[m] = last; } else if (START[v](m)) { delete per(v)[m]; } else { per(v)[m] = sensible(m, v); } listOpen = v; viewEdit = -1; addingTo = ''; return focusRow(v); },
      off: (v) => { (C().lastList ||= {})[`${m}|${v}`] = lset(m, v); per(v)[m] = null; listOpen = ''; return focusRow(v); },
      done: (v) => { listOpen = ''; viewEdit = -1; addingTo = ''; return focusRow(v); },
      izzys: () => { delete per(listOpen)[m]; },
      noSearch: () => { per('Search')[m] = []; },
      unpick: (v) => { per(listOpen)[m] = listOf(m, listOpen).filter((x) => x !== v); },
      adding: (v) => { addingTo = v; return '.addsel'; },
      viewKind: (v) => { lchange('Views', (s) => { s.kind = v; if (v === 'own' && !s.own) { s.own = byToOwn(m, s.by); } if (v === 'by') { s.by ||= enumsOf(m, 'view')[0].name; } }); viewEdit = -1; return `[data-ls="viewKind"][data-v="${v}"]`; },
      viewEdit: (_, i) => { viewEdit = i; addingTo = ''; return '[data-ln="viewName"]'; },
      viewDel: (_, i) => { lchange('Views', (s) => { s.own.splice(i, 1); }); viewEdit = -1; return '[data-ls="viewNew"]'; },
      viewNew: () => { lchange('Views', (s) => { s.own.push({ name: '', conds: [firstCond(m)] }); viewEdit = s.own.length - 1; }); addingTo = ''; return '[data-ln="viewName"]'; },
      viewAll: () => { lchange('Views', (s) => { s.own.push(ALL()); }); },
      condNew: (_, i) => { lchange('Views', (s) => { s.own[i].conds.push(firstCond(m)); }); addingTo = ''; },
      condDel: (_, i, k) => { lchange('Views', (s) => { s.own[i].conds.splice(k, 1); }); },
      condDrop: (v, i, k) => { lchange('Views', (s) => { s.own[i].conds[k].v = s.own[i].conds[k].v.filter((x) => x !== v); }); },
      cardDrop: (v) => { lchange('Board', (s) => { s.card = s.card.filter((x) => x !== v); }); },
      importBy: (v) => { lchange('Import', (s) => { s.by = v; if (v === 'one') { s.keys = [s.keys[0] || bestKey(m)]; } if (v === 'many' && s.keys.length < 2) { s.keys = [s.keys[0] || bestKey(m)]; addingTo = 'key'; } }); return `[data-ls="importBy"][data-v="${v}"]`; },
      keyDrop: (v) => { lchange('Import', (s) => { s.keys = s.keys.filter((x) => x !== v); if (!s.keys.length) { s.by = 'new'; } }); },
      copyIndex: (v) => { host.postMessage({ type: 'copyText', text: v }); return null; },
    };
    const run = (el) => { const sel = ACT[el.dataset.ls]?.(el.dataset.v, Number(el.dataset.i), Number(el.dataset.k)); if (sel !== null) { again(sel); } };
    box.addEventListener('click', (e) => { const el = e.target.closest('[data-ls]'); if (el) { run(el); } });
    box.addEventListener('keydown', (e) => {
      const r = e.target.closest?.('.rrow[data-ls]');
      if (r && (e.key === ' ' || e.key === 'Enter') && !e.ctrlKey) { e.preventDefault(); run(r); return; }
      const g = e.target.closest?.('[data-grip]'), d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (g && d) { e.preventDefault(); const i = Number(g.dataset.i); if (moveRow(g.dataset.grip, i, i + d)) { again(`[data-grip="${g.dataset.grip}"][data-i="${i + d}"]`); } }
    });
    const SET = {
      pickField: (v) => { if (v) { per(listOpen)[m] = [...listOf(m, listOpen), v]; } addingTo = ''; },
      viewBy: (v) => { lchange('Views', (s) => { s.by = v; s.own = null; }); return '[data-lc="viewBy"]'; },
      condField: (v, i, k) => { lchange('Views', (s) => { const c = colOf(m, v), x = condValues(c); s.own[i].conds[k] = { f: v, v: c.view === 'choice' ? [] : [x[0][0]] }; }); return `[data-lc="condField"][data-i="${i}"][data-k="${k}"]`; },
      condSet: (v, i, k) => { lchange('Views', (s) => { s.own[i].conds[k].v = [v]; }); return `[data-lc="condSet"][data-i="${i}"][data-k="${k}"]`; },
      condAdd: (v, i, k) => { if (v) { lchange('Views', (s) => { s.own[i].conds[k].v.push(v); }); } addingTo = ''; },
      bulk: (v, _i, _k, el) => { lchange('Bulk', (l) => { const has = new Set(l); if (el.checked) { has.add(v); } else { has.delete(v); } return [...colsOf(m).map((c) => c.name), 'Delete'].filter((x) => has.has(x)); }); return `[data-lc="bulk"][data-v="${CSS.escape(v)}"]`; },
      boardBy: (v) => { lchange('Board', (s) => { s.by = v; s.cols = null; s.ask = {}; }); return '[data-lc="boardBy"]'; },
      boardCol: (v, _i, _k, el) => { lchange('Board', (s) => { const on = boardCols(m, s).filter((x) => x !== v); if (el.checked) { const vals = boardValues(m, s.by).map(([x]) => x), at = on.findIndex((x) => vals.indexOf(x) > vals.indexOf(v)); on.splice(at < 0 ? on.length : at, 0, v); } s.cols = on; }); return `[data-lc="boardCol"][data-v="${CSS.escape(v)}"]`; },
      boardAsk: (r, _i, _k, el) => { const v = el.dataset.v; lchange('Board', (s) => { if (r) { s.ask[v] = r; } else { delete s.ask[v]; } }); return `[data-lc="boardAsk"][data-v="${CSS.escape(v)}"]`; },
      cardAdd: (v) => { if (v) { lchange('Board', (s) => { s.card = [...s.card.filter((x) => x !== 'none'), v]; }); } addingTo = ''; },
      importKey: (v) => { lchange('Import', (s) => { s.keys = [v]; }); return '[data-lc="importKey"]'; },
      keyAdd: (v) => { if (v) { lchange('Import', (s) => { s.keys.push(v); }); } addingTo = ''; },
    };
    // Elements' change doesn't always bubble: heard on the way down.
    box.addEventListener('change', (e) => {
      const el = e.target.closest?.('[data-lc]');
      if (!el) { return; }
      e.stopPropagation();
      const val = el.tagName === 'VSCODE-CHECKBOX' ? el.dataset.v : String(el.value);
      again(SET[el.dataset.lc](val, Number(el.dataset.i), Number(el.dataset.k), el));
    }, true);
    box.addEventListener('input', (e) => {
      const el = e.target.closest?.('[data-ln]');
      if (!el) { return; }
      const t = String(e.composedPath()[0].value ?? '');
      lchange('Views', (s) => { s.own[Number(el.dataset.i)].name = t; });
      refresh();
    });
    let from = null;
    for (const r of box.querySelectorAll('[data-drow]')) {
      r.addEventListener('dragstart', (e) => { from = r; e.dataTransfer.effectAllowed = 'move'; r.classList.add('dragging'); });
      r.addEventListener('dragend', () => { from = null; r.classList.remove('dragging'); });
      r.addEventListener('dragover', (e) => { if (from && from !== r && from.dataset.drow === r.dataset.drow) { e.preventDefault(); r.classList.add('over'); } });
      r.addEventListener('dragleave', () => r.classList.remove('over'));
      r.addEventListener('drop', (e) => { e.preventDefault(); if (from && moveRow(r.dataset.drow, Number(from.dataset.i), Number(r.dataset.i))) { again(); } });
    }
  }

  /** What the list has, for the review: "Views: Mine and All. Board: by Stage, 6 columns." */
  const listShows = (m) => LIST_ROWS().slice(2).filter((n) => !ruledOut(m, n) && lset(m, n)).map((n) => `${LIST_NAMES[n]}: ${listSays(m, n).replace(/^(By|Every|Finds)\b/, (x) => x.toLowerCase())}.`).join(' ');

  /** What the item makes, for the picked model: "One page: the grid lists Deals and adds, edits and deletes in a dialog." */
  function crudSummary() {
    const pl = String(several() ? 'records' : C().Plural || cdef('Plural') || tabModel() || 'records');
    const one = String(several() ? 'record' : C().Singular || cdef('Singular') || tabModel() || 'record');
    return modeOf() === 'Pages' ? `You get a list with filters, a page for each ${one} and a form page.` : `You get one page: the grid lists ${pl} and adds, edits and deletes in a dialog.`;
  }

  function pagesHtml() {
    const pages = modeOf() === 'Pages';
    const one = String(several() ? 'record' : C().Singular || cdef('Singular') || tabModel() || '');
    // The mode is the item picked in the side list (Israel, Dec 5: a Mode switch here repeated it).
    let h = '';
    if (pages && isPro() && !several() && !sample()) {
      const r = crudRoute();
      const PARTS = [['', 'All three pages', `${r}, ${r}/{id}, ${r}/new and ${r}/{id}/edit`], ['List', 'Only the list', r], ['Details', `Only a ${one}’s page`, `${r}/{id}`], ['Form', 'Only the form', `${r}/new and ${r}/{id}/edit`]];
      h += `<div class="f" data-field="Part">${lab('Make')}<div class="radios" role="radiogroup" aria-label="Make">${PARTS.map(([x, t, a]) => `<div class="rrow" role="radio" tabindex="0" aria-checked="${String(C().Part || '') === x}" data-part="${x}"><span class="mrd ${String(C().Part || '') === x ? 'on' : ''}"></span><div><div>${esc(t)}</div><div class="dim mono sm">${esc(a)}</div></div></div>`).join('')}</div>
        <p class="help">A page links to the others; one not made yet gets a TODO comment and can be added later from here.</p></div>`;
    }
    h += `<div class="f" data-field="Actions">${lab('What people can do')}<div class="cchips">${ACTIONS.map((a) => `<vscode-checkbox data-act="${a}" label="${a}" ${actions().includes(a) ? 'checked' : ''}></vscode-checkbox>`).join('')}</div>
      ${under('Actions', 'View alone makes a read-only list.')}</div>`;
    if (!several()) {
      const r = crudRoute();
      h += `<div class="f" data-field="Route">${lab('Address')}${textField('Route', C().Route, 'Address', '', 'class="mono"', plainAddress(String(cdef('Route') || '')))}${under('Route', `CRUD Pages also uses ${r}/{id} and ${r}/new.`)}</div>`;
    }
    if (view.app?.signIn) { h += accessHtml(); }
    return h;
  }

  const policyOpts = (none) => [['', none], ['Everyone', 'Everyone'], ['Authenticated', 'Anyone signed in'], ...(view.app?.policies || []).map((x) => [x, x])];

  function accessHtml() {
    const perA = !!C().PerAction;
    const seg = `<div class="seg" role="radiogroup" aria-label="Who may open them"><button role="radio" data-peraction="0" aria-pressed="${!perA}">One policy</button><button role="radio" data-peraction="1" aria-pressed="${perA}">One per action</button></div>`;
    if (!perA) { return `<div class="f" data-field="Access">${lab('Who may open them')}<div class="segsel">${seg}${select('Access', 'Who may open them', policyOpts('The app’s default'), cval('Access'))}</div></div>`; }
    const rows = [['View', 'ViewPolicy', 'The app’s default'], ['Add', 'AddPolicy', 'Same as Edit'], ['Edit', 'EditPolicy', 'Anyone who may open them'], ['Delete', 'DeletePolicy', 'Same as Edit']]
      .map(([t, n, none]) => `<div class="arow"><span>${t}</span>${select(n, `${t}: who may`, policyOpts(none), C()[n] ?? '')}</div>`).join('');
    return `<div class="f" data-field="Access">${lab('Who may open them')}${seg}<div class="arows">${rows}</div></div>`;
  }

  /** How the words read, with "a" or "an" as the singular needs: "Reads as “Add an Activity” and “3 Activities”." */
  const wordsNote = (one, pl) => `Reads as “Add ${/^[aeiou]/i.test(String(one).trim()) ? 'an' : 'a'} ${String(one).trim()}” and “3 ${String(pl).trim()}”.`;

  /** Details' line: only what differs from izzy's defaults (D4), read from what the page sends izzy. */
  function detailsSum() {
    const v = crudValues(), out = [];
    // With several, the words are each model's, in section 1.
    if (!v.Models && (v.Plural || v.Singular)) { out.push(`${C().Singular || cdef('Singular')} / ${C().Plural || cdef('Plural')}`); }
    if (v.Nav === false) { out.push('no link in the navigation'); } else if (v.Icon) { out.push(v.Models ? `${plural(v.Icon.split(',').length, 'icon', 'icons')} chosen` : `icon ${v.Icon}`); }
    if (v.Store) { out.push(STORES[v.Store] || v.Store); }
    if (v.Context) { out.push(v.Context); }
    if (v.Connection) { out.push(v.Connection); }
    if (v.Folder || v.Name) { out.push(folderPath()); }
    if (v.Layout) { out.push(v.Layout); }
    if (v.Render) { out.push(`render ${v.Render}`); }
    return out.filter(Boolean).join(' · ') || 'izzy’s defaults';
  }

  /** 4 Details (D4): the section is its own fold, its line what differs; inside, four groups in one column. */
  function detailsHtml(num) {
    const tm = tabModel();
    const mm = modelBy(C().Model);
    const store = cval('Store');
    const pl = String(C().Plural || cdef('Plural') || ''), one = String(C().Singular || cdef('Singular') || '');
    const stores = (izzyOf('crudGrid').Store?.enum || []).map((x) => [x, `${STORES[x] || x}${proTier('Store', x) && labelPro() ? ' (Pro)' : ''}`]);
    const ctx = (mm?.contexts || []);
    const db = view.app?.db || {};
    const ctxNow = String(cval('Context') || ctx[0] || db.context || '');
    const connNow = String(C().Connection || db.connection || '');
    const grp = (title, extra = '') => `<div class="dgrp">${esc(title)}${extra}</div>`;
    const layouts = view.app?.layouts || [];
    const conn = ['Dapper', 'Http'].includes(store);
    // Entity Framework: the context and the app's connection as one choice ("AppDbContext · DefaultConnection (SQLite)");
    // Dapper and an API: the connection's name. In memory needs neither.
    const pair = (x) => [x, connNow ? `${connNow}${db.provider ? ` (${db.provider})` : ''}` : ''].filter(Boolean).join(' · ');
    const connHtml = sample() ? '' : store === 'Ef' && (ctx.length || db.context) ? `<div class="f" data-field="Context">${lab('Context')}${select('Context', 'Context', (ctx.length ? ctx : [db.context]).map((x) => [x, pair(x)]), ctxNow)}</div>`
      : conn ? `<div class="f" data-field="Connection">${lab('Connection')}${textField('Connection', C().Connection ?? '', 'Connection', '', '', db.connection || 'DefaultConnection')}</div>` : '';
    const inner = [
      several() ? '' : grp('Words and navigation'),
      several() ? grp('Navigation') : `<div class="f" data-field="Words">${lab('Words')}<div class="grid2 tight"><label class="sublab">Singular${textField('Singular', C().Singular, 'Singular', '', '', String(cdef('Singular') || ''))}</label><label class="sublab">Plural${textField('Plural', C().Plural, 'Plural', '', '', String(cdef('Plural') || ''))}</label></div>
        <p class="help" id="wordsNote">${esc(wordsNote(one, pl))}</p></div>`,
      `<div class="f" data-field="Nav">${several() ? '' : lab('Navigation')}<div class="segrow">${check('Nav', 'A link in the navigation', cval('Nav') !== false && cval('Nav') !== 'false')}<span class="dim">Icon${several() && tm ? ` for ${esc(tm)}` : ''}</span>${tm || sample() ? IzzyIcons.field({ key: 'Icon', value: iconOf(tm), def: defIcon(), label: several() ? `Icon for ${tm}` : 'Icon' }) : ''}</div></div>`,
      sample() ? '' : grp('Data'),
      sample() ? '' : `<div class="f" data-field="Store">${lab('Where the data lives')}${select('Store', 'Where the data lives', stores, store)}${store === 'Memory' ? '<p class="help">The data is kept in memory and lost when the app stops.</p>' : ''}</div>`,
      connHtml,
      grp('Files'),
      `<div class="f" data-field="FolderPath">${lab('Folder')}${folderField('FolderPath', C().FolderPath ?? '', autoFolder())}</div>`,
      layouts.length > 1 ? `<div class="f" data-field="Layout">${lab('Layout')}${select('Layout', 'Layout', layouts.map((l) => [l, l]), C().Layout || defaultLayout() || layouts[0])}</div>` : '',
      `<div class="f" data-field="Render">${lab('Render mode')}${select('Render', 'Render mode', (izzyOf('crudGrid').Render?.enum || []).map((x) => [x, x]), cval('Render'))}</div>`,
    ].join('');
    return `<details class="dsec" id="more" ${moreOpen.has('crud') ? 'open' : ''}><summary><span class="num">${num}</span><span class="dhead"><span class="st">Details</span><span class="dim" id="moreSum">${esc(detailsSum())}</span></span></summary><div class="dbody">${inner}</div></details>`;
  }

  /** "One page at /deals where people who have ViewRecords list, add, edit and delete Deals." */
  function crudIntent() {
    const v = crudValues();
    if (v.Sample) { return `izzy makes a Customer class, 25 sample customers and ${v.Mode === 'Grid' ? 'a grid' : 'a list, a page per customer and a form'} at ${crudRoute()}.`; }
    if (v.Models) { return `This makes CRUD for ${andList(v.Models)}: ${v.Mode === 'Grid' ? 'a grid for each' : 'a list, a page per record and a form for each'}.`; }
    const m = modelOf();
    const pl = String(v.Plural || cdef('Plural') || m?.name || '');
    const one = String(v.Singular || cdef('Singular') || m?.name || '');
    const r = crudRoute();
    const verbs = ['list', ...actions().filter((a) => a !== 'View').map((a) => a.toLowerCase())];
    const who = v.Access === 'Everyone' ? 'anyone' : v.Access === 'Authenticated' ? 'people signed in' : v.Access ? `people who have ${v.Access}` : 'people';
    if (v.Mode === 'Grid') { return `One page at ${r} where ${who} ${andList(verbs)} ${pl}.`; }
    if (v.Part === 'List') { return `This makes the list of ${pl} at ${r}. A ${one}’s page and the form aren’t made: their links are TODO comments.`; }
    if (v.Part === 'Details') { return `This makes a page for each ${one}, at ${r}/{id}.`; }
    if (v.Part === 'Form') { return `This makes the form for a ${one}, at ${r}/new and ${r}/{id}/edit.`; }
    return `This makes a list of ${pl} at ${r}, a page for each ${one} and a form page, where ${who} ${andList(verbs)} them.`;
  }

  /** What the pages show, for the review: the columns, the search and the filters, as izzy will make them. */
  function crudShows() {
    const m = C().Model;
    if (!m || several() || sample()) { return ''; }
    const on = columnsOn(m), all = colsOf(m);
    const cols = on.length === all.length ? `the ${plural(all.length, 'field', 'fields')} but the key` : andList(on);
    const s = listOf(m, 'Search'), f = listOf(m, 'Filters');
    return `Columns: ${cols}. Search: ${s.length ? andList(s) : 'none'}. Filters: ${f.length ? andList(f) : 'none'}.${hasList() ? ` ${listShows(m)}` : ''}`.trim();
  }

  /** Draws the page again and puts the focus back where it was. */
  function again(sel) {
    render(); send();
    if (sel) { setTimeout(() => document.querySelector(sel)?.focus(), 0); }
  }

  let dragging = '';
  function wireCrud() {
    if (!isCrud(item)) { return; }
    for (const r of document.querySelectorAll('.mrow[data-model]')) {
      if (r.getAttribute('aria-disabled') === 'true') { continue; }
      const go = () => { pickModel(r.dataset.model); again(`.mrow[data-model="${CSS.escape(r.dataset.model)}"]`); };
      r.addEventListener('click', (e) => { if (!e.target.closest('[data-openmodel]')) { go(); } });
      r.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(); } });
    }
    $('mfilter')?.addEventListener('input', (e) => { filterText = String(e.composedPath()[0].value ?? ''); render(); const f = $('mfilter'); setTimeout(() => { f?.focus(); }, 0); });
    $('several')?.addEventListener('change', () => {
      C().Several = $('several').checked;
      delete C().Sample;
      if (C().Several && !(C().Models || []).length && C().Model) { C().Models = [C().Model]; C().Tab = C().Model; }
      if (C().Several && C().Model && C().Icon) { per('micons')[C().Model] = C().Icon; delete C().Icon; }
      // The address and words typed go with the model: one model's onto its tab, the tab's back onto one model.
      if (C().Several && C().Model) { for (const n of WORDS) { if (n in C()) { (per('mwords')[C().Model] ||= {})[n] = C()[n]; delete C()[n]; } } }
      if (!C().Several) { oneModel(); }
      for (const x of picked()) { ask(x); }
      again('#several');
    });
    for (const b of document.querySelectorAll('[data-tab]')) { b.addEventListener('click', () => { C().Tab = b.dataset.tab; again(`[data-tab="${CSS.escape(b.dataset.tab)}"]`); }); }
    $('tabSel')?.addEventListener('change', (e) => { C().Tab = e.target.value; again('#tabSel'); });
    const step = (d, id) => { const ms = tabOrder(), k = ms.indexOf(tabModel()); C().Tab = ms[(k + d + ms.length) % ms.length]; again(id); };
    $('tabPrev')?.addEventListener('click', () => step(-1, '#tabPrev'));
    $('tabNext')?.addEventListener('click', () => step(1, '#tabNext'));
    for (const b of document.querySelectorAll('[data-part]')) {
      const go = () => { C().Part = b.dataset.part; again(`[data-part="${b.dataset.part}"]`); };
      b.addEventListener('click', go);
      b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(); } });
    }
    for (const b of document.querySelectorAll('[data-peraction]')) { b.addEventListener('click', () => { C().PerAction = b.dataset.peraction === '1'; again(`[data-peraction="${b.dataset.peraction}"]`); }); }
    for (const b of document.querySelectorAll('[data-fstyle]')) { b.addEventListener('click', () => { C().FilterStyle = b.dataset.fstyle; again(`[data-fstyle="${b.dataset.fstyle}"]`); }); }
    for (const b of document.querySelectorAll('[data-act]')) {
      b.addEventListener('change', () => { C().Actions = ACTIONS.filter((a) => document.querySelector(`[data-act="${a}"]`)?.checked).join(','); again(`[data-act="${b.dataset.act}"]`); });
    }
    const tm = tabModel();
    for (const b of document.querySelectorAll('[data-col]')) {
      b.addEventListener('change', () => {
        const off = new Set(offOf(tm));
        if (b.checked) { off.delete(b.dataset.col); } else { off.add(b.dataset.col); }
        per('off')[tm] = [...off];
        again(`[data-col="${CSS.escape(b.dataset.col)}"]`);
      });
    }
    for (const s of document.querySelectorAll('[data-display]')) { s.addEventListener('change', () => { per('display')[s.dataset.display] = s.value; again(); }); }
    for (const r of document.querySelectorAll('.frow.drag')) {
      r.addEventListener('dragstart', (e) => { dragging = r.dataset.row; e.dataTransfer.effectAllowed = 'move'; r.classList.add('dragging'); });
      r.addEventListener('dragend', () => { dragging = ''; r.classList.remove('dragging'); });
      r.addEventListener('dragover', (e) => { if (dragging && dragging !== r.dataset.row) { e.preventDefault(); r.classList.add('over'); } });
      r.addEventListener('dragleave', () => r.classList.remove('over'));
      r.addEventListener('drop', (e) => {
        e.preventDefault();
        const o = orderOf(tm).filter((x) => x !== dragging);
        o.splice(o.indexOf(r.dataset.row), 0, dragging);
        per('order')[tm] = o;
        dragging = '';
        again();
      });
    }
    $('allFields')?.addEventListener('click', () => { showAllFields = true; again(); });
    for (const b of document.querySelectorAll('[data-openmodel]')) { b.addEventListener('click', () => host.postMessage({ type: 'openModel', path: b.dataset.openmodel, line: Number(b.dataset.line || 1) })); }
    for (const b of document.querySelectorAll('[data-nextpart]')) {
      b.addEventListener('click', () => { const p = phase.crud; edits.crud = { ...(p?.values || {}), Part: b.dataset.nextpart }; delete phase.crud; render(); send(); });
    }
    $('toTables')?.addEventListener('click', () => host.postMessage({ type: 'database', tables: true }));
    $('toDb')?.addEventListener('click', () => host.postMessage({ type: 'database' }));
    $('useGrid')?.addEventListener('click', () => { choose('crudGrid'); document.querySelector('[data-item="crudGrid"]')?.focus(); });
    $('useOne')?.addEventListener('click', () => { C().Several = false; oneModel(); again('#several'); });
    $('listOff')?.addEventListener('click', () => { for (const n of listPro()) { for (const m of picked()) { per(n)[m] = null; } } listOpen = ''; again(); });
    for (const id of ['useSample', 'sampleRow']) {
      const go = () => { C().Sample = true; delete C().Switched; for (const k of PER_MODEL) { delete C()[k]; } again('#sampleRow'); };
      $(id)?.addEventListener('click', go);
      if (id === 'sampleRow') { $(id)?.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(); } }); }
    }
    wireList3();
    $('useEf')?.addEventListener('click', () => { C().Store = 'Ef'; again(); });
  }


  // ------------------------------------------------------------ Page Templates: each an item of its own, under Pages

  const isTpl = (i) => String(i).startsWith('tpl:');
  const templates = () => view?.templates || [];
  const tplBy = (id) => templates().find((t) => t.id === id);
  const tplOf = (i) => (isTpl(i) ? tplBy(String(i).slice(4)) : undefined);
  const openTpl = () => tplOf(item);
  /** What's typed for a template. */
  const TV = (id) => E(`tpl:${id}`);
  const ADMIN = ['audit-log', 'users', 'roles'];
  const ADMIN_NOTE = 'This person gets the Admin role at sign-in, once their email is confirmed.';
  /** An example for a setting izzy gives no value. */
  const TPL_EXAMPLES = { StatusPage: 'e.g. https://status.example.com', Email: 'e.g. privacy@example.com', Name: 'e.g. Privacy', Title: 'e.g. Privacy policy' };
  const EMAIL_NOTE = 'The page shows this address for questions.';
  /** A template's address: typed, else izzy's (`route`; null for Notes, a section of other pages). Reports' follows its
   *  model; with sample data it's the one izzy's preview settled on, and '' until then. */
  const autoTplRoute = (t) => { const r0 = t.id === 'reports' ? (repSample() ? repSettled('Route') : repModel()?.route) : t.route; return r0 ? plainAddress(r0) : ''; };
  const tplRoute = (t) => {
    const typed = t.settings.Route ? String(TV(t.id).Route ?? '').trim() : '';
    if (typed) { return plainAddress(typed); }
    const r = t.id === 'reports' ? (repSample() ? repSettled('Route') : repModel()?.route) : t.route;
    return r ? (t.settings.Route ? plainAddress(r) : r) : '';
  };
  /** Reports' models as izzy gives them: each one's dates, amounts and breakdowns, with izzy's pick (hand-off 69). */
  const repModels = () => tplBy('reports')?.models || [];
  const repModel = () => repModels().find((m) => m.name === TV('reports').Model);
  /** What izzy settled on for one of Reports' settings, from its preview of the values shown. */
  const repSettled = (n) => { const s = summary['tpl:reports']; return s && typeof s === 'object' && !s.error && s.key === JSON.stringify(tplValues('tpl:reports')) ? String(s.settings?.[n] ?? '') : ''; };
  const repSample = () => isOn(TV('reports').Sample);
  /** Reports' own fields: the model, then what izzy reads from it, each starting on izzy's choice. */
  function repForm(t) {
    const v = TV(t.id), rm = repModel(), sample = repSample();
    const ms = repModels();
    const pick = (n, label, opts, note = '') => {
      const got = rm?.[n.toLowerCase()]?.default;
      const first = !got ? 'Let izzy choose' : `izzy’s choice: ${got === 'none' ? 'None' : got}`;
      return `<div class="f" data-field="${n}">${lab(label)}${select(n, label, [['', first], ...opts], v[n] ?? '', 'data-rep')}${under(n, note)}</div>`;
    };
    const names = (xs) => xs.map((c) => [c.name, c.label || c.name]);
    let h = `<div class="f" data-field="Sample">${check('Sample', 'Start with sample data', sample, 'data-rep')}<p class="help">izzy writes an Order class and two years of sample orders, kept in memory.</p></div>`;
    if (!sample) {
      h = `<div class="f" data-field="Model">${lab('Model')}${ms.length ? select('Model', 'Model', [...(v.Model ? [] : [['', 'Pick a model']]), ...ms.map((m) => [m.name, m.name])], v.Model ?? '', 'data-rep') : '<p class="help">Your app has no model classes yet. Start with sample data instead.</p>'}${under('Model')}</div>${h}`;
      if (rm && !rm.note) {
        h += pick('Date', 'Count by', names(rm.date.choices), 'This date decides which month, quarter or year a record counts in.');
        h += pick('Amount', 'Add up', [...names(rm.amount.choices), ['none', 'None: count the records']]);
        h += pick('By', 'Break down by', [...names(rm.by.choices), ['none', 'None']]);
      }
    }
    const typed = String(v.Route ?? '');
    h += `<div class="f" data-field="Route">${lab('Route')}<vscode-textfield data-tset="Route" ${IzzyFields.attrs(typed, autoTplRoute(t))} aria-label="Route" class="mono" ${problems().Route ? 'invalid' : ''}></vscode-textfield>${under('Route', tplRoute(t) ? `The page will be at ${tplRoute(t)}.` : sample ? '' : 'The address will come from the model.')}</div>`;
    if (view.app?.signIn) {
      h += `<div class="f" data-field="Access">${lab('Who may open it')}${select('Access', 'Who may open it', [...(sample ? [] : [['', 'Same as the model’s pages, or anyone signed in']]), ['Everyone', 'Everyone'], ['Authenticated', 'Anyone signed in'], ...(view.app.policies || []).map((p) => [p, p])], v.Access || (sample ? 'Authenticated' : ''), 'data-rep')}</div>`;
    }
    const ctxs = rm?.contexts || [];
    if (!sample && ctxs.length > 1) { h += pick('Context', 'Context', ctxs.map((c) => [c, c])); }
    if (view.app?.nav) { h += `<div class="f" data-field="Nav">${check('Nav', 'Add a link in the navigation', isOn(v.Nav ?? true), 'data-rep')}</div>`; }
    return h;
  }
  /** izzy's notes on an item, each group labeled for what it is. A note about a flag is for the command line, so it's
   *  left out whole; from what an item needs, only the sentence with the flag (noFlags). */
  const noFlags = (c) => String(c).split(/(?<=[.!?]) /).filter((x) => !/--\w/.test(x)).join(' ');
  const noteGroups = (groups) => { const g = groups.filter(([, xs]) => xs.length); return g.length ? `<dl class="bnotes">${g.map(([t, xs]) => `<dt>${esc(t)}</dt><dd>${xs.map((x) => `<p>${md(x)}</p>`).join('')}</dd>`).join('')}</dl>` : ''; };
  /** Users' mode as izzy's enum has it: what's picked, else the one the app has, else izzy's default. */
  const usersMode = (t) => String(TV(t.id).Mode ?? (hasTpl(t)?.mode ? cap(String(hasTpl(t).mode).toLowerCase()) : t.settings.Mode?.default ?? 'Grid'));

  /** What the app lacks for a template, by izzy's id in `missing`, with where to set it up. */
  const NEEDS = {
    'individual-accounts': (t, a) => ({ text: `${t.name} needs individual accounts. ${a.signIn ? 'This app signs in another way, so it has no accounts of its own.' : 'This app has no sign-in yet.'}`, short: 'This page needs individual accounts.', tab: 'auth', button: 'Set Up Sign-in…' }),
    'sign-in': (t) => ({ text: `${t.name} needs sign-in${t.id === 'audit-log' ? ', so each entry says who' : ''}.`, short: 'This page needs sign-in.', tab: 'auth', button: 'Set Up Sign-in…' }),
    'ef-database': (t) => ({ text: `${t.name} needs an Entity Framework database for its table.`, short: 'This page needs a database.', tab: 'database', button: 'Set Up a Database…' }),
    'email': (t) => ({ text: `${t.name} needs email, and your app isn’t set up to send it yet.`, short: 'This page needs email.', tab: 'email', button: 'Set Up Email…' }),
  };
  /** The templates this page has words of its own for; for any other, izzy's notes are listed (`noteGroups`). */
  const OWN_WORDS = ['users', 'roles', 'audit-log', 'access-denied', 'legal', 'maintenance'];
  /** What it needs that the app hasn't (izzy's `missing`), the first with its button. */
  function needs(t) {
    const all = (t.missing || []).map((x) => NEEDS[x]?.(t, view.app || {})).filter(Boolean);
    if (!all.length) { return null; }
    return { ...all[0], text: all.map((x) => x.text).join(' ') };
  }
  /** Whether this app can take it at all: izzy's `fits`, with its reason, when nothing the app could set up is missing. */
  const notFor = (t) => (t.fits === false && !needs(t) ? t.reason || `izzy can’t add ${t.name} to this app.` : '');
  /** Whether the app has it (izzy's `has`): { has, file, mode }, { starter, file } (the login starter's own page) or
   *  { count } (Legal, which can be added more than once). */
  function hasTpl(t) {
    const hs = Array.isArray(t.has) ? t.has : [];
    if (!hs.length) { return null; }
    const fileOf = (h) => (h.files || []).find((f) => /\.razor$/i.test(f)) || (h.files || [])[0];
    if (t.id === 'legal' || hs.length > 1) { return { count: hs.length }; }
    const h = hs[0];
    return h.starter ? { starter: true, file: fileOf(h) } : { has: true, mode: h.mode, file: fileOf(h) };
  }
  /** The line under the summary: what it needs and what's special about it. */
  function needLine(t) {
    const req = { users: 'This page needs individual accounts.', roles: 'This page needs individual accounts.', 'access-denied': 'This page needs individual accounts.', 'audit-log': 'This page needs sign-in and an Entity Framework database.' }[t.id] || '';
    const more = { 'access-denied': hasTpl(t)?.starter ? 'The page replaces the starter’s own Access denied page.' : '', legal: 'You can add more than one legal page, such as a privacy policy and terms of use.', maintenance: 'The page is added switched off, so your app runs as usual. During planned work, set Maintenance:Enabled to true in appsettings.json and every visitor sees this page.' }[t.id] || '';
    return [req, more].filter(Boolean).join(' ');
  }
  const tplPro = (t) => t.tier === 'pro';
  /** No account, or Pro without Pro: what stops it before izzy runs. */
  const tplGate = (t) => (!signedIn() ? 'account' : tplPro(t) && !isPro() ? 'pro' : '');
  /** A template the app has, for the list's check. */
  const tplIn = (i) => { const t = tplOf(i); const h = t && view.app ? hasTpl(t) : null; return !!(h?.has || h?.count); };

  const tplAt = (t) => (tplRoute(t) ? ` The page is at <span class="mono">${esc(tplRoute(t))}</span>.` : '');

  /** A template's page: the gate, the admin order, its name with Docs and whether the app has it, izzy's picture and
   *  screens, then its settings (the Page templates boards: the item gets the whole page). */
  function tplPage(t) {
    const gate = tplGate(t), need = signedIn() ? needs(t) : null, no = notFor(t), has = hasTpl(t);
    let h = '';
    if (gate === 'account') {
      h += card('<b>Page templates need a free IzzyBlazor account.</b> Sign in once, in the browser. Nothing is added before that.', btn('signIn', 'Sign In…') + btn('signUp', 'Create a Free Account…', true));
    } else if (gate === 'pro') {
      h += card(`<b>${esc(t.name)} is in IzzyBlazor Pro.</b> You can look at the picture, the screens and the docs here. Adding it needs Pro.`, btn('getPro', 'Get Pro…'));
    } else if (no) {
      h += card(`<b>Not for this app.</b> ${esc(no)}`, '', 'circle-slash', 'plain');
    } else if (need) {
      h += card(`<b>${esc(need.text)}</b>`, `<vscode-button secondary data-configure="${need.tab}">${esc(need.button)}</vscode-button>`, 'info', 'plain');
    }
    if (ADMIN.includes(t.id)) { h += orderHtml(t); }
    const status = has?.has ? `${icon('pass', 'okc')} In the app${has.mode ? ` · ${esc(cap(String(has.mode).toLowerCase()))}` : ''}` : has?.starter ? 'From the starter' : has?.count ? `${icon('pass', 'okc')} ${has.count} in the app` : '';
    const open = has?.file && (has.has || has.starter) ? `<vscode-button secondary data-open="${esc(has.file)}">Open</vscode-button>` : '';
    h += `<div class="thd"><h2 class="title">${esc(t.name)}</h2>${tierChip(t.tier)}${t.docs ? `<button class="link" data-docs="${esc(t.docs)}">Docs ↗</button>` : ''}<span class="sp"></span>${status ? `<span class="tst">${status}</span>` : ''}${open}</div>
      <p class="sub dim">${esc(t.summary)}<span id="tplAt">${tplAt(t)}</span></p>${needLine(t) ? `<p class="help">${esc(needLine(t))}</p>` : ''}`;
    if (!OWN_WORDS.includes(t.id)) { h += noteGroups([['Needs', (t.requires || []).map(noFlags).filter(Boolean)], ['Good to know', (t.considerations || []).filter((c) => !/--\w/.test(c))]]); }
    h += shotHtml(t);
    const off = !!(gate || no || need);
    h += `<div class="form ${off ? 'dimmed' : ''}" data-form>${off && !gate ? '' : tplForm(t)}</div>`;
    return h;
  }

  /** What stops a page layout before izzy runs, from izzy's own tier for it: free ones need nothing. */
  const layGate = (t) => (!t || t.tier === 'free' ? '' : !signedIn() ? 'account' : tplPro(t) && !isPro() ? 'pro' : '');
  /** A page layout's page: as a template's, with New Blank Page's form. */
  function layPage(t) {
    const gate = layGate(t);
    const top = gate === 'account' ? card('<b>Page layouts need a free IzzyBlazor account.</b> Sign in once, in the browser. Nothing is added before that.', btn('signIn', 'Sign In…') + btn('signUp', 'Create a Free Account…', true))
      : gate ? card(`<b>${esc(t.name)} is in IzzyBlazor Pro.</b> You can look at the picture and the docs here. Adding it needs Pro.`, btn('getPro', 'Get Pro…')) : '';
    return `${top}<div class="thd"><h2 class="title">${esc(t.name)}</h2>${tierChip(t.tier)}${t.docs ? `<button class="link" data-docs="${esc(t.docs)}">Docs ↗</button>` : ''}</div>
      <p class="sub dim">${esc(t.summary)}</p><p class="help">The gray blocks in the picture are where your content goes.</p>
      ${shotHtml(t)}<div class="form narrow ${gate ? 'dimmed' : ''}" data-form>${pageForm()}</div>`;
  }

  /** A picture as izzy gives it: its 1× and 2× files (the browser picks the one for the display, VS Code's zoom and
   *  Windows' scaling included) and the size to show it at, so it's sharp and the page keeps its place while it loads. */
  const srcAttrs = (p, file, file2x) => `src="${esc(file)}"${file2x ? ` srcset="${esc(file)} 1x, ${esc(file2x)} 2x"` : ''}${p.width && p.height ? ` width="${p.width}" height="${p.height}"` : ''}`;
  const picPair = (p, alt = '') => `<img class="light" decoding="sync" ${srcAttrs(p, p.light, p.light2x)} alt="${esc(alt)}"><img class="dark" decoding="sync" ${srcAttrs(p, p.dark || p.light, p.dark2x || p.light2x)} alt="${esc(alt)}">`;
  /** Points an <img> at another picture in place (a thumbnail picked), without drawing the page again. */
  function setPic(img, p, dark, alt) {
    const [file, file2x] = dark ? [p.dark || p.light, p.dark2x || p.light2x] : [p.light, p.light2x];
    if (file2x) { img.srcset = `${file} 1x, ${file2x} 2x`; } else { img.removeAttribute('srcset'); }
    img.src = file;
    if (p.width && p.height) { img.width = p.width; img.height = p.height; }
    img.alt = alt;
  }
  /** A block's setting with a picture for each choice (its Layout): [name, pictures]; undefined for a block with one look. */
  const looksOf = (t) => { const x = Object.entries(t?.settings || {}).find(([, s]) => s['x-pictures']); return x && [x[0], x[1]['x-pictures']]; };
  /** The picture of the look picked. */
  const lookPic = (t) => { const x = looksOf(t); return x && x[1][blkVal(t, x[0])]; };
  /** izzy's picture in the IDE's theme, its screens under it; one that doesn't load leaves no gap. Drawn at the size
   *  izzy gives (1280 × 800 for a page or block), narrower when the page is. */
  function shotHtml(t) {
    const screens = t.screens || [];
    const k = Math.min(Number(TV(t.id).Shot || 0), Math.max(0, screens.length - 1));
    const pic = screens[k] || lookPic(t) || t.picture;
    if (!pic) { return ''; }
    const thumbs = (sc) => `<img class="light" decoding="sync" src="${esc(sc.thumb)}" alt=""><img class="dark" decoding="sync" src="${esc(sc.thumbDark)}" alt="">`;
    return `<figure class="tshot" title="Show at full size" tabindex="0" role="button" aria-label="Show the picture at full size">${picPair(pic, screens[k]?.caption || (lookPic(t) ? `${t.name}, the ${words(blkVal(t, looksOf(t)[0])).toLowerCase()} ${looksOf(t)[0].toLowerCase()}` : `${t.name}, as izzy makes it`))}</figure>
      ${screens.length > 1 ? `<div class="tthumbs" role="list" aria-label="Screens">${screens.map((sc, i) => `<button class="tthumb" role="listitem" data-shot="${i}" aria-current="${i === k}" title="${esc(sc.caption)}" aria-label="${esc(sc.caption || `Screen ${i + 1}`)}">${thumbs(sc)}</button>`).join('')}</div>` : ''}`;
  }

  /** The admin pages' order, each step's state, this page's step outlined: the audit log and email first, so Users logs and emails. */
  function orderHtml(cur) {
    const ts = ADMIN.map(tplBy).filter(Boolean);
    if (!ts.length || ts.every((t) => notFor(t))) { return ''; }
    const st = (id) => { const t = tplBy(id); const h = t && hasTpl(t); return h?.has ? [`In the app${h.mode ? ` · ${cap(String(h.mode).toLowerCase())}` : ''}`, true] : ['Not added', false]; };
    const rows = [
      ['audit-log', 'Audit log', ...st('audit-log')],
      ['email', 'Email', view.app?.email ? 'Set up' : 'Not set up', !!view.app?.email, '<button class="link" data-configure="email">Configure › Email</button>'],
      ['users', 'Users and roles', ...st('users')],
      ['roles', 'Roles and permissions', ...st('roles')],
    ];
    return `<section class="order" aria-label="Admin pages order"><div><b>Admin pages: add them in this order</b><div class="tnote">Users logs what admins do, and emails invites, only if the audit log and email are set up before it’s added.</div></div>
      <ol>${rows.map(([id, n, s, done, extra], k) => `<li class="${done ? 'ok' : ''} ${id === cur.id ? 'cur' : ''}" ${id === cur.id ? 'aria-current="step"' : ''}><span class="onum">${done ? icon('check') : k + 1}</span><span class="otext"><b>${esc(n)}</b><span class="tnote">${esc(s)}</span>${extra || ''}</span></li>`).join('')}</ol></section>`;
  }

  /** A template's settings: izzy's (not hidden), and the extension's for what izzy's list lacks. */
  function tplForm(t) {
    const v = TV(t.id);
    let h = '';
    const has = hasTpl(t);
    const bad = problems();
    if (t.id === 'users') {
      const a = tplBy('audit-log'), auditOk = !a || !!notFor(a) || !!hasTpl(a)?.has;
      if (!auditOk || !view.app?.email) {
        h += card(`<b>${auditOk ? 'Set up email first.' : `Add the audit log${view.app?.email ? '' : ' and set up email'} first.`}</b> The Users pages log what admins do and email invites only if the app has the audit log and email when they’re added. Setting those up later doesn’t change the pages.`,
          `${auditOk ? '' : '<vscode-button data-goitem="tpl:audit-log">Go to Audit Log</vscode-button>'}${view.app?.email ? '' : `<vscode-button ${auditOk ? '' : 'secondary'} data-configure="email">Set Up Email…</vscode-button>`}`, 'warning', 'warn');
      }
      const s = t.settings.Mode || {};
      const mode = usersMode(t);
      const fixed = !!has?.mode;
      h += `<div class="f" data-field="Mode">${lab('Mode')}<div class="seg" role="radiogroup" aria-label="Mode">${(s.enum || ['Grid', 'Pages']).map((x) => `<button role="radio" data-tmode="${esc(x)}" aria-pressed="${mode === x}">${esc(x)}</button>`).join('')}</div>
        ${fixed && String(has.mode).toLowerCase() !== mode.toLowerCase() ? card(`<b>Users is already added, as ${esc(cap(String(has.mode).toLowerCase()))}.</b> Adding them again keeps that mode. To use ${esc(mode)}, delete the Users pages first, then add them again.`, has.file ? `<vscode-button secondary data-open="${esc(has.file)}">Show the Users Pages</vscode-button>` : '', 'error', 'err')
          : `<p class="help">${mode === 'Pages' ? 'Pages makes a list, a page per person and an invite page.' : 'Grid makes one page, with dialogs to invite and edit.'} You choose this once: changing it later means deleting the Users pages first.</p>`}</div>`;
    }
    if (t.settings.Admins) {
      const admins = v.Admins?.length ? v.Admins : [''];
      h += `<div class="f" data-field="Admins">${lab('First Admin')}<div class="admins">${admins.map((x, k) => `<div class="arow2"><vscode-textfield data-tadmin="${k}" value="${esc(x)}" placeholder="e.g. name@example.com" aria-label="First Admin’s email" ${bad.Admins && k === bad.Admins.at ? 'invalid' : ''}></vscode-textfield>${k ? `<vscode-icon name="close" action-icon data-tadmindel="${k}" label="Remove" title="Remove"></vscode-icon>` : ''}</div>`).join('')}
</div>${under('Admins', ADMIN_NOTE)}<div class="another">${btn('tadminAdd', 'Add Another', true)}</div></div>`;
    }
    if (t.access?.policy) {
      const { policy, roles = [] } = t.access;
      const who = roles.length ? `The ${roles.map(esc).join(' and ')} role${roles.length > 1 ? 's have' : ' has'} ${esc(policy)}.` : `No role has ${esc(policy)} yet.`;
      h += `<div class="f">${lab('Who may open it')}<div><span class="mono">${esc(policy)}</span></div><p class="help">${who}</p></div>`;
    }
    if (t.id === 'audit-log') {
      const ctx = view.app?.db?.context;
      h += `<div class="f">${lab('What it logs')}<div>The log records every sign-in and every change to a model marked <span class="mono">[Audited]</span>: izzy marks the models CRUD pages were made for. Mark any other model to log it.</div></div>
        <div class="f">${lab('The audit log’s table')}<div>The table goes in ${ctx ? `<span class="mono">${esc(ctx)}</span>, the accounts’ context` : 'the accounts’ context'}. It needs a migration once the page is added; the command is shown then.</div></div>`;
    }
    if (t.id === 'roles' && t.considerations[0]) {
      h += card(`<b>Access works differently after this.</b> ${md(t.considerations[0])}`, '', 'warning', 'warn');
    }
    if (t.id === 'access-denied' && has?.starter) {
      h += card(`<b>This replaces the starter’s page.</b> Identity sends people without the role to <span class="mono">${esc(has.file)}</span>. izzy overwrites it; the review shows the old page and the new, and Undo puts it back.`, '', 'info', 'plain');
    }
    // izzy's own settings, as it lists them (Legal's title, address and email; Maintenance's address and status page).
    if (t.id === 'reports') { return h + repForm(t); }
    const own = Object.entries(t.settings).filter(([n, s]) => !s['x-hidden'] && n !== 'Admins' && !(t.id === 'users' && n === 'Mode'));
    for (const [n, s] of own) {
      const val = v[n] ?? '';
      // izzy's value when none is typed; with none, an example.
      const auto = n === 'Route' ? autoTplRoute(t) : String(s.default ?? '');
      const ph = auto ? '' : TPL_EXAMPLES[n] || '';
      const note = n === 'Route' ? `The page will be at ${tplRoute(t)}.` : n === 'Email' ? EMAIL_NOTE : n === 'StatusPage' ? 'The address is kept in appsettings.json, and the page links to it.' : '';
      h += `<div class="f" data-field="${esc(n)}">${lab(s.title || n)}${s.type === 'boolean' ? check('', s.title || n, isOn(v[n] ?? s.default), `data-tset="${esc(n)}"`)
        : `<vscode-textfield data-tset="${esc(n)}" ${IzzyFields.attrs(val, auto)} placeholder="${esc(ph)}" aria-label="${esc(s.title || n)}" ${n === 'Route' || n === 'Name' ? 'class="mono"' : ''} ${bad[n] ? 'invalid' : ''}></vscode-textfield>`}${under(n, note)}</div>`;
    }
    if (!h && !own.length) { h += '<p class="dim">This page has no settings to choose.</p>'; }
    if (t.id === 'legal' && t.considerations[0]) { h += card(md(t.considerations[0]), '', 'warning', 'warn'); }
    // How it's switched on is said once, under the summary: a box here read as something in the way (Israel).
    if (t.id === 'maintenance' && t.considerations[1]) { h += card(md(t.considerations[1]), '', 'info', 'plain'); }
    return h;
  }

  /** izzy's values for the template: its own settings that differ from izzy's default, and the extension's own. */
  function tplValues(i) {
    const t = tplOf(i);
    if (!t) { return {}; }
    const v = TV(t.id), out = {};
    for (const [n, s] of Object.entries(t.settings)) {
      if (s['x-hidden'] || n === 'Admins') { continue; }
      // Users' mode is chosen once, so it's always said.
      if (t.id === 'users' && n === 'Mode') { out.Mode = usersMode(t); continue; }
      const x = String(v[n] ?? '').trim();
      if (x && x !== String(s.default ?? '')) { out[n] = n === 'Route' ? x.replace(/^\/+/, '') : x; }
    }
    const admins = (v.Admins || []).map((x) => String(x).trim()).filter(Boolean);
    if (t.settings.Admins && admins.length) { out.Admins = admins; }
    // Reports: a model, or sample data, which leaves out what izzy reads from a model.
    if (t.id === 'reports') {
      if (repSample()) { for (const n of ['Date', 'Amount', 'By', 'Context']) { delete out[n]; } } else if (v.Model) { out.Model = v.Model; }
    }
    if (t.id === 'access-denied' && hasTpl(t)?.starter) { out.Overwrite = true; }
    return out;
  }

  function tplProblems() {
    const p = {}, t = openTpl();
    if (!t) { return p; }
    const v = TV(t.id);
    const nm = String(v.Name ?? '').trim();
    if (nm && !PASCAL.test(nm)) { p.Name = { text: 'A C# name has only letters and digits and starts with a capital letter.', fix: PASCAL.test(pascal(nm)) ? pascal(nm) : '' }; }
    if (t.settings.Route) {
      const typed = String(v.Route ?? '').trim();
      if (/\s/.test(typed)) { p.Route = { text: 'An address has no spaces.' }; }
      const at = tplRoute(t) && takenBy(tplRoute(t));
      if (!p.Route && at) { p.Route = { text: `${tplRoute(t)} is already the address of ${at.file}. Pick another.` }; }
    }
    const badAt = (v.Admins || []).findIndex((x) => String(x).trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(x).trim()));
    if (badAt >= 0) { p.Admins = { text: `${String(v.Admins[badAt]).trim()} isn’t an email address.`, at: badAt }; }
    return p;
  }

  /** What stops the template before izzy runs, beyond a gate: not for this app, a need, Users in the other mode. */
  function tplBlocked() {
    const t = openTpl();
    if (!t) { return ''; }
    if (notFor(t)) { return `${t.name} can’t be added to this app.`; }
    if (needs(t)) { return needs(t).short; }
    if (t.id === 'reports' && !repSample()) {
      if (!repModels().length) { return 'Start with sample data to see what will be created.'; }
      if (repModel()?.note) { return repModel().note; }
    }
    const has = hasTpl(t);
    if (t.id === 'users' && has?.mode && usersMode(t).toLowerCase() !== String(has.mode).toLowerCase()) { return `Users can’t be added as ${usersMode(t)} here.`; }
    return '';
  }
  /** Reports in an app with no models: sample data is the way on. */
  const repStart = () => openTpl()?.id === 'reports' && !repSample() && !repModels().length;
  const tplReady = () => !!openTpl() && !tplGate(openTpl()) && !tplBlocked();

  function wireTemplates() {
    if (!isTpl(item) && !isLay(item) && !isBlk(item) && !isCmp(item)) { return; }
    const t = openTpl() || openBlk() || { id: String(item).slice(4), screens: [] };
    for (const b of document.querySelectorAll('[data-tmode]')) { b.addEventListener('click', () => { TV('users').Mode = b.dataset.tmode; again(`[data-tmode="${b.dataset.tmode}"]`); }); }
    // A thumbnail swaps the picture in place: drawing the page again reloaded every image, and it flickered (Israel).
    for (const b of document.querySelectorAll('[data-shot]')) {
      b.addEventListener('click', () => {
        const k = Number(b.dataset.shot), sc = (t.screens || [])[k];
        if (!sc) { return; }
        TV(t.id).Shot = k;
        const [light, dark] = document.querySelectorAll('.tshot img');
        if (light) { setPic(light, sc, false, sc.caption || ''); }
        if (dark) { setPic(dark, sc, true, sc.caption || ''); }
        for (const x of document.querySelectorAll('[data-shot]')) { x.setAttribute('aria-current', String(x === b)); }
      });
    }
    for (const f of document.querySelectorAll('[data-tset]')) {
      const checkbox = f.tagName === 'VSCODE-CHECKBOX';
      f.addEventListener(checkbox ? 'change' : 'input', (e) => {
        if (!t) { return; }
        TV(t.id)[f.dataset.tset] = checkbox ? f.checked : String(e.composedPath()[0].value ?? f.value ?? '');
        tplRefresh();
      });
    }
    for (const f of document.querySelectorAll('[data-rep]')) {
      f.addEventListener('change', () => {
        const n = f.dataset.f, v = TV('reports');
        v[n] = f.tagName === 'VSCODE-CHECKBOX' ? f.checked : f.value;
        // Another model has other fields.
        if (n === 'Model') { for (const x of ['Date', 'Amount', 'By', 'Context']) { delete v[x]; } }
        if (n === 'Model' || n === 'Sample') { again(`[data-f="${n}"]`); } else { tplRefresh(); }
      });
    }
    for (const f of document.querySelectorAll('[data-tadmin]')) {
      f.addEventListener('input', (e) => { const list = TV('users').Admins ||= ['']; list[Number(f.dataset.tadmin)] = String(e.composedPath()[0].value ?? ''); tplRefresh(); });
    }
    $('tadminAdd')?.addEventListener('click', () => {
      (TV('users').Admins ||= ['']).push('');
      again();
      const all = document.querySelectorAll('[data-tadmin]');
      setTimeout(() => all[all.length - 1]?.focus(), 0);
    });
    for (const b of document.querySelectorAll('[data-tadmindel]')) { b.addEventListener('click', () => { TV('users').Admins.splice(Number(b.dataset.tadmindel), 1); again(); }); }
    const shot = document.querySelector('.tshot');
    shot?.addEventListener('click', () => zoomShot(shot));
    shot?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zoomShot(shot); } });
    // Offline, a picture that doesn't load leaves no gap.
    for (const img of document.querySelectorAll('.tshot img, .tthumb img')) { img.addEventListener('error', () => { (img.closest('.tthumbs') || img.closest('.tshot'))?.remove(); }); }
  }

  /** The picture at its full size over the page (izzy's width, the 2× file on a sharp display), scrolled to read;
   *  Escape or a click closes it. */
  function zoomShot(fig) {
    const img = [...fig.querySelectorAll('img')].find((x) => getComputedStyle(x).display !== 'none');
    if (!img?.naturalWidth) { return; }
    const back = fig;
    const z = document.createElement('div');
    z.className = 'zoom';
    z.setAttribute('role', 'dialog');
    z.setAttribute('aria-label', `${img.alt || 'The picture'}, at full size`);
    z.tabIndex = -1;
    z.innerHTML = `<div class="zbar"><span>${esc(img.alt || '')}</span><vscode-icon name="close" action-icon label="Close" title="Close (Escape)"></vscode-icon></div><div class="zimg"><img alt="${esc(img.alt || '')}"></div>`;
    const big = z.querySelector('.zimg img');
    if (img.srcset) { big.srcset = img.srcset; }
    big.src = img.getAttribute('src');
    const w = Number(img.getAttribute('width')) || img.naturalWidth / (window.devicePixelRatio || 1);
    big.style.width = `${w}px`;
    const close = () => { z.remove(); document.removeEventListener('keydown', onKey, true); back.focus(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    z.addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);
    document.body.append(z);
    z.focus();
  }

  /** After typing: the lines under its fields, the address in the summary and the bar; the fields stay as they are. */
  function tplRefresh(settled = false) {
    const p = problems(), t = openTpl();
    const notes = { Route: t && tplRoute(t) ? `The page will be at ${tplRoute(t)}.` : t?.id === 'reports' && !repSample() ? 'The address will come from the model.' : '', StatusPage: 'The address is kept in appsettings.json, and the page links to it.', Admins: ADMIN_NOTE, Email: EMAIL_NOTE };
    lines(notes);
    for (const f of document.querySelectorAll('vscode-textfield[data-tadmin]')) { if (p.Admins && Number(f.dataset.tadmin) === p.Admins.at) { f.setAttribute('invalid', ''); } else { f.removeAttribute('invalid'); } }
    const at = $('tplAt');
    if (at && t) { at.innerHTML = tplAt(t); }
    if (!settled) { send(); }
  }

  /** izzy's preview is back: Reports with sample data shows the address izzy settled on. */
  function repSettledIn() {
    const t = openTpl();
    if (t?.id !== 'reports') { return; }
    tplRefresh(true);
    const tf = document.querySelector('vscode-textfield[data-tset="Route"]');
    IzzyFields.follow(tf, autoTplRoute(t));
  }

  /** The result's next steps for a template. */
  function tplApplied(p) {
    const t = tplOf(p.item) || {};
    const route = p.route;
    let next = '', extra = '';
    const mig = isOn(p.izzy?.Sample) ? '' : p.migration;
    if (mig) {
      const cmd = `dotnet ef migrations add ${mig}`;
      extra = card(`<b>${t.id === 'audit-log' ? 'The audit log' : esc(t.name)} needs a migration.</b> ${t.id === 'audit-log' ? 'Its table isn’t in the database yet.' : 'The database isn’t ready for it yet.'} Run <span class="mono">${esc(cmd)}</span>, then <span class="mono">izzy database update</span>.`, `<vscode-button secondary data-copytext="${esc(cmd)}">Copy the Migration Command</vscode-button>`, 'database', 'warn');
    }
    if (t.id === 'legal') { extra = card('The sample text is a starting point, not legal advice. Replace it with your own.', '', 'warning', 'plain'); }
    if (t.id === 'maintenance') { extra = card('The page is switched off, so your app runs as usual. During planned work, set <span class="mono">Maintenance:Enabled</span> to true in appsettings.json and every visitor sees this page.', '', 'info', 'plain'); }
    if (route) { next = `${btn('previewIt', `${icon('preview')} Preview ${esc(route)}`)}${btn('siteMap', 'Show in Site Map', true)}`; }
    if (t.id === 'audit-log' && !view.app?.email && tplBy('users') && !notFor(tplBy('users'))) { next += `<vscode-button secondary data-configure="email">Next: Set Up Email…</vscode-button>`; }
    if (t.id === 'legal') { next += `<vscode-button secondary data-tagain="1">Add Another Legal Page…</vscode-button>`; }
    return { head: `Added ${esc(t.name || 'the page')}${route ? ` at ${esc(route)}` : ''}.`, next, extra };
  }

  // ------------------------------------------------------------ Blocks: each an item of its own, under Blocks

  const isBlk = (i) => String(i).startsWith('blk:');
  const blkOf = (i) => (isBlk(i) ? (view?.blocks || []).find((b) => `blk:${b.id}` === i) : undefined);
  const openBlk = () => blkOf(item);
  /** What's typed for a block; its place is `Into` and `__line` (the line, sent as `--at`), and `Place` (into or line). */
  const BV = (b) => E(`blk:${b.id}`);
  const LINE = '__line';
  /** izzy's text as it will write it: the app's name where it says {{ProjectName}}. */
  const named = (t) => String(t ?? '').replace(/\{\{ProjectName\}\}/g, view?.name || 'your app');
  /** izzy's enum values in words: MonthlyAndYearly → Monthly and yearly. */
  const words = (x) => { const t = String(x).replace(/([a-z])([A-Z])/g, '$1 $2'); return t.charAt(0) + t.slice(1).toLowerCase(); };
  const intoKey = (b) => Object.keys(b.settings).find((n) => b.settings[n]['x-option'] === 'into');
  /** izzy's Into starts "The layout…" for a block that goes in a layout (Footer, Cookie consent): it lists layouts only. */
  const forLayout = (b) => /^the layout/i.test(String(b.settings[intoKey(b)]?.description || ''));
  const layoutFiles = () => view?.app?.layoutFiles || [];
  const defaultLayoutFile = () => layoutFiles().find((f) => base(f) === `${defaultLayout()}.razor`) || layoutFiles().find((f) => base(f) === 'MainLayout.razor') || layoutFiles()[0] || '';
  /** Where it goes: what's picked, else izzy's default, else (a layout's block izzy places nowhere) the app's layout. */
  const intoOf = (b) => {
    const k = intoKey(b);
    if (!k) { return ''; }
    if (BV(b).Into !== undefined) { return String(BV(b).Into); }
    return String(b.settings[k].default || '') || (forLayout(b) ? defaultLayoutFile() : '');
  };
  /** Layouts izzy says have a footer already: it adds nothing there unless told to replace it (`--overwrite`). */
  const footerIn = new Set();
  const hasFooter = (s) => !!detailOf(s, 'footer-exists');
  const replacesFooter = (b) => placeMode(b) === 'into' && footerIn.has(intoOf(b)) && isOn(BV(b).Overwrite);
  const placeMode = (b) => BV(b).Place || (BV(b)[LINE] ? 'line' : 'into');
  /** The address to preview the block at: its page's, or / for a layout. */
  const blkRoute = (b) => { const f = intoOf(b), r = (view?.app?.routes || []).find((x) => x.file === f); return r ? plainAddress(r.address) : forLayout(b) || layoutFiles().includes(f) ? '/' : ''; };
  const blkDefault = (b, n) => { const s = b.settings[n] || {}; return s.type === 'boolean' ? isOn(s.default) : named(s.default ?? ''); };
  const blkVal = (b, n) => (n in BV(b) ? BV(b)[n] : blkDefault(b, n));
  /** A setting that means nothing with another's value: Hero's screenshot address and image when it shows neither. */
  function blkShows(b, n) {
    if (!b.settings.Media) { return true; }
    const media = String(blkVal(b, 'Media'));
    if (n === 'Address') { return media === 'Screenshot'; }
    if (n === 'ImageSrc' || n === 'ImageAlt') { return media !== 'None'; }
    return true;
  }
  /** izzy's settings as the page shows them: not hidden, not the place (drawn under Where it goes). A text's look
   *  (EyebrowVariant) comes after its link (EyebrowHref), so the text and its link stay side by side. */
  function shownSettings(b) {
    const list = Object.entries(b.settings).filter(([n, s]) => !s['x-hidden'] && n !== intoKey(b) && blkShows(b, n));
    for (let k = 0; k + 1 < list.length; k++) {
      const text = /^(.+)Variant$/.exec(list[k][0])?.[1];
      if (text && list[k + 1][0] === `${text}Href`) { [list[k], list[k + 1]] = [list[k + 1], list[k]]; k++; }
    }
    return list;
  }
  /** A choice that's Pro (FAQ's Split, Footer's Columns), picked without Pro. */
  const blkProPick = (b) => shownSettings(b).find(([n, s]) => (s['x-tiers'] || {})[String(blkVal(b, n))] === 'pro');
  const blkGate = (b) => (!signedIn() ? 'account' : b.tier === 'pro' && !isPro() ? 'pro' : blkProPick(b) && !isPro() ? 'value' : '');

  /** A link setting's address when the app has no page there: { at, legal } (Legal fills a privacy or terms page). */
  function missingLink(b, n) {
    if (!/Href$/.test(n)) { return null; }
    const v = String(blkVal(b, n) || '').trim();
    if (!v || /^([a-z]+:|#|\/\/)/i.test(v)) { return null; }
    const at = plainAddress(v.split(/[?#]/)[0]);
    if (takenBy(at)) { return null; }
    // Cookie consent makes its own settings page.
    if (b.settings.SettingsRoute && plainAddress(String(blkVal(b, 'SettingsRoute'))) === at) { return null; }
    const legal = /^\/(privacy|terms|legal)/.test(at) && (view?.templates || []).some((t) => t.id === 'legal');
    return { at, legal };
  }
  const missingLinks = (b) => shownSettings(b).map(([n]) => missingLink(b, n)).filter(Boolean).filter((l, k, all) => all.findIndex((x) => x.at === l.at) === k);
  const linkButton = (l, link = true) => (link ? `<button class="link" data-newpage="${esc(l.at)}" ${l.legal ? 'data-legal="1"' : ''}>${l.legal ? 'Add the Legal Page…' : `New Blank Page at ${esc(l.at)}…`}</button>`
    : `<vscode-button secondary data-newpage="${esc(l.at)}" ${l.legal ? 'data-legal="1"' : ''}>${l.legal ? `Add the Legal Page at ${esc(l.at)}…` : `New Blank Page at ${esc(l.at)}…`}</vscode-button>`);
  const linkHtml = (b, n) => { const l = missingLink(b, n); return l ? `There is no page at <span class="mono">${esc(l.at)}</span> yet. ${linkButton(l)}` : ''; };

  const blkReady = () => !!openBlk() && !blkGate(openBlk());

  function blkProblems() {
    const p = {}, b = openBlk();
    if (!b) { return p; }
    const line = String(BV(b)[LINE] ?? '').trim();
    if (intoKey(b) && placeMode(b) === 'line' && line && !/^[1-9][0-9]*$/.test(line)) { p[LINE] = { text: 'Use digits only for the line, like 12.' }; }
    for (const [n, s] of shownSettings(b)) {
      if (s.type !== 'string' || s.enum) { continue; }
      const v = String(blkVal(b, n) ?? '').trim();
      // A component's name (Cookie consent's notice and page).
      if (/Name$/.test(n) && v && !PASCAL.test(v)) { p[n] = { text: 'A C# name has only letters and digits and starts with a capital letter.', fix: PASCAL.test(pascal(v)) ? pascal(v) : '' }; }
      // A page the block makes (Cookie consent's settings page).
      if (/Route$/.test(n) && v) { const at = plainAddress(v), t = takenBy(at); if (t) { p[n] = { text: `${at} is already the address of ${t.file}. Pick another.` }; } }
    }
    return p;
  }

  /** izzy's values: what differs from its default (an emptied text too, which leaves that part out), and the place. */
  function blkValues(i) {
    const b = blkOf(i);
    if (!b) { return {}; }
    const out = {};
    for (const [n, s] of shownSettings(b)) {
      const v = blkVal(b, n);
      if (s.type === 'boolean') { if (isOn(v) !== isOn(s.default)) { out[n] = isOn(v); } continue; }
      const t = String(v ?? '').trim();
      if (t !== named(s.default ?? '').trim()) { out[n] = t; }
    }
    const k = intoKey(b);
    if (k) {
      const into = intoOf(b);
      if (placeMode(b) === 'line') { out[k] = into; out[LINE] = String(BV(b)[LINE] ?? '').trim(); }
      else if (into && into !== String(b.settings[k].default || '')) { out[k] = into; }
      if (replacesFooter(b)) { out.Overwrite = true; }
    }
    return out;
  }

  /** A block's page: the gate, its name with Docs, izzy's notes on what's the app's to finish, its picture, its
   *  settings, then where it goes (the Blocks board: the item gets the whole page). */
  function blkPage(b) {
    const gate = blkGate(b);
    let h = '';
    if (gate === 'account') {
      h += card('<b>Blocks need a free IzzyBlazor account.</b> Sign in once, in the browser. Nothing is added before that.', btn('signIn', 'Sign In…') + btn('signUp', 'Create a Free Account…', true));
    } else if (gate === 'pro') {
      h += card(`<b>${esc(b.name)} is in IzzyBlazor Pro.</b> You can look at the picture and the docs here. Adding it needs Pro.`, btn('getPro', 'Get Pro…'));
    } else if (gate === 'value') {
      const [n, s] = blkProPick(b);
      const free = (s.enum || []).find((x) => (s['x-tiers'] || {})[x] !== 'pro');
      h += card(`<b>The ${esc(words(blkVal(b, n)).toLowerCase())} ${esc(String(s.title || n).toLowerCase())} is in IzzyBlazor Pro.</b>${free ? ` The ${esc(words(free).toLowerCase())} ${esc(String(s.title || n).toLowerCase())} is free.` : ''}`,
        btn('getPro', 'Get Pro…') + (free ? `<vscode-button secondary data-bfree="${esc(n)}" data-v="${esc(free)}">Use ${esc(words(free))}</vscode-button>` : ''));
    }
    h += `<div class="thd"><h2 class="title">${esc(b.name)}</h2>${tierChip(b.tier)}${b.docs ? `<button class="link" data-docs="${esc(b.docs)}">Docs ↗</button>` : ''}</div>
      <p class="sub dim">${esc(b.summary)}</p>`;
    // izzy's notes before the settings: what it needs, and what's the app's to finish. One about a setting (Hero's
    // heading level) is said by that setting when izzy finds it applies; one about the place (Footer's `--at`) is the
    // place's own note.
    const named0 = shownSettings(b).map(([n]) => n);
    // Each labeled for what it is, so a requirement doesn't read like a to-do (Israel: one box of look-alike lines was hard to read).
    const kept = (b.considerations || []).filter((c) => !/--\w/.test(c) && !named0.some((n) => c.includes(`\`${n}\``)));
    const groups = [['Needs', b.requires || []], ['Yours to finish', kept.filter(isFinish)], ['Good to know', kept.filter((c) => !isFinish(c))]];
    h += noteGroups(groups);
    h += shotHtml(b);
    // The picture follows the layout; picking other choices doesn't change it, so say where to see them (Israel, Dec 6).
    const looks = Object.entries(b.settings || {}).some(([n, x]) => !x['x-pictures'] && !x['x-hidden'] && (Array.isArray(x.enum) || x.type === 'boolean'));
    if (b.docs && looks) { h += `<p class="help shotnote">${icon('info', 'dim')}<span>${looksOf(b) ? 'This picture changes with the layout, but not with your other choices.' : 'This picture shows the default choices and doesn’t change as you pick others.'} The docs have a live demo you can try. <button class="link" data-docs="${esc(b.docs)}">Try the Live Demo ↗</button></span></p>`; }
    const off = gate === 'account' || gate === 'pro';
    h += `<div class="form ${off ? 'dimmed' : ''}" data-form>${blkForm(b)}${placeHtml(b)}</div>`;
    return h;
  }

  /** izzy's settings: up to four choices as a switch, more as a dropdown, yes/no as a checkbox, text as typed
   *  (filled with izzy's default, the app's name in it, so emptying one leaves that part out). izzy's description is
   *  the label's tooltip; under a link, whether the app has the page. */
  function blkForm(b) {
    let h = '';
    const list = shownSettings(b);
    // A link beside the text it's for (Primary text | Primary link), as the board draws them.
    const plain = (s) => s && s.type === 'string' && !s.enum;
    const paired = (k) => /Href$/.test(list[k]?.[0] || '') && plain(list[k]?.[1]) && plain(list[k - 1]?.[1]) && list[k - 1][0].startsWith(list[k][0].slice(0, -4));
    for (const [k, [n, s]] of list.entries()) {
      if (paired(k + 1)) { h += '<div class="pair">'; }
      const v = blkVal(b, n), title = s.title || n, tiers = s['x-tiers'] || {};
      const label = (x, k) => `${esc((s['x-enum-titles'] || [])[k] || words(x))}${tiers[x] === 'pro' && labelPro() ? ` ${pro()}` : ''}`;
      let field;
      if (s.enum && s.enum.length <= 4) {
        field = `<div class="seg" role="radiogroup" aria-label="${esc(title)}">${s.enum.map((x, k) => `<button role="radio" data-bseg="${esc(n)}" data-v="${esc(x)}" aria-pressed="${String(v) === x}">${label(x, k)}</button>`).join('')}</div>`;
      } else if (s.enum) {
        field = `<vscode-single-select data-f="${esc(n)}" aria-label="${esc(title)}">${s.enum.map((x, k) => `<vscode-option value="${esc(x)}" ${String(v) === x ? 'selected' : ''}>${label(x, k)}</vscode-option>`).join('')}</vscode-single-select>`;
      } else if (s.type === 'boolean') {
        field = check(n, title, isOn(v));
      } else if (named(s.default).length > 60) {
        field = `<vscode-textarea data-f="${esc(n)}" value="${esc(v)}" rows="2" resize="vertical" aria-label="${esc(title)}"></vscode-textarea>`;
      } else {
        field = textField(n, v, title, '', /Href$|Route$|Name$|Src$|^Photo$/.test(n) ? 'class="mono"' : '');
      }
      const link = linkHtml(b, n);
      h += `<div class="f" data-field="${esc(n)}">${s.type === 'boolean' ? '' : `<div class="lab"><span class="ln" title="${esc(s.description || '')}">${esc(title)}</span></div>`}${field}
        ${under(n)}<p class="fl help" id="link-${esc(n)}" ${link ? '' : 'hidden'}>${link}</p><p class="fl warnl" data-bwarn="${esc(n)}" hidden></p></div>`;
      if (paired(k)) { h += '</div>'; }
    }
    return h;
  }

  /** Where it goes: into a page (or layout) where izzy puts it, or above a line of one (`--at <file>:<line>`). */
  function placeHtml(b) {
    if (!intoKey(b)) { return ''; }
    const mode = placeMode(b), lay = forLayout(b), cur = intoOf(b);
    const pages = lay ? [] : [...new Map((view?.app?.routes || []).filter((r) => /\.razor$/i.test(r.file)).map((r) => [r.file, r])).values()]
      .sort((x, y) => plainAddress(x.address).localeCompare(plainAddress(y.address)));
    const choices = [...pages.map((r) => [r.file, `${base(r.file)} · ${plainAddress(r.address)}`]), ...layoutFiles().map((f) => [f, `${base(f)} · layout`])];
    if (cur && !choices.some(([f]) => f === cur)) { choices.unshift([cur, `${base(cur)}${(view?.app?.routes || []).some((r) => r.file === cur) ? '' : ' · no address'}`]); }
    const what = lay ? 'Layout' : 'Page';
    const sel = `<vscode-single-select data-f="Into" aria-label="${what}" combobox>${cur ? '' : `<vscode-option value="" selected>Choose a ${what.toLowerCase()}</vscode-option>`}${choices.map(([f, t]) => `<vscode-option value="${esc(f)}" ${f === cur ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>`;
    const desc = String(b.settings[intoKey(b)].description || '');
    const note = lay ? /AppFooter/.test(desc) ? 'The block becomes the layout’s footer, so every page that uses the layout shows it.' : 'The block goes at the end of the layout, so every page that uses it shows the block.'
      : /after its/i.test(desc) ? 'The block goes after the page’s title.' : /at the end/i.test(desc) ? 'The block goes at the end of the page.' : '';
    const seg = `<div class="seg" role="radiogroup" aria-label="Where it goes"><button role="radio" data-bplace="into" aria-pressed="${mode === 'into'}">${lay ? 'In a layout' : 'In a page'}</button><button role="radio" data-bplace="line" aria-pressed="${mode === 'line'}">At a line</button></div>`;
    // Page and Line share a row, and Line keeps its room while it isn't shown: switching never moves the page.
    const line = `<div class="f" data-field="${LINE}">${lab('Line')}<vscode-textfield data-f="${LINE}" value="${esc(BV(b)[LINE] ?? '')}" placeholder="e.g. 12" aria-label="Line" class="num"></vscode-textfield>${under(LINE, 'The block goes above this line.')}</div>`;
    return `<section class="place ${mode === 'line' ? 'atline' : ''}" aria-label="Where it goes"><h3 class="st">Where it goes</h3>${seg}
      <div class="prow"><div class="f" data-field="Into">${lab(what)}${sel}${under('Into', note)}</div>${line}</div>
      <div class="cbn f" id="footThere" data-field="Overwrite" ${mode === 'into' && footerIn.has(cur) ? '' : 'hidden'}>${check('Overwrite', `Replace the footer in ${base(cur)}`, isOn(BV(b).Overwrite))}<p class="help">izzy replaces everything in the current footer. You can check the change in the review.</p></div></section>`;
  }

  /** izzy's warnings from its preview, under the setting they name (Hero's HeadingLevel) by its name or its flag, with
   *  its fix when it says one ("set HeadingLevel to 2", or since alpha.35 "add the hero with --heading-level 2"). */
  function blkWarnings() {
    const b = openBlk();
    if (!b) { return; }
    const s = summary[K(item)];
    if (hasFooter(s) && s.key === JSON.stringify(izzyValues(item))) { footerIn.add(intoOf(b)); }
    const there = $('footThere');
    if (there) { there.hidden = placeMode(b) !== 'into' || !footerIn.has(intoOf(b)); }
    const old = detailOf(s, 'package-older')?.message;
    const ws = s && typeof s === 'object' && !s.error ? (s.warnings || []).filter((w) => w !== old) : [];
    for (const el of document.querySelectorAll('[data-bwarn]')) {
      const n = el.dataset.bwarn;
      const flag = `--${b.settings[n]?.['x-option'] || n.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`;
      const w = ws.find((x) => x.includes(n) || x.includes(flag));
      el.hidden = !w;
      if (!w) { el.innerHTML = ''; continue; }
      const fix = (new RegExp(`set ${n} to (\\w+)`).exec(w) || new RegExp(`${flag} (\\w+)`).exec(w))?.[1];
      el.innerHTML = `${icon('warning', 'wi')}<span>${esc(w.replace(/^[\w-]+: /, ''))}${fix && String(blkVal(b, n)) !== fix ? ` <button class="link" data-bfree="${esc(n)}" data-v="${esc(fix)}">Use ${esc(words(fix))}</button>` : ''}</span>`;
      for (const x of el.querySelectorAll('[data-bfree]')) { x.addEventListener('click', () => { BV(b)[n] = x.dataset.v; again(`[data-bseg="${n}"][data-v="${x.dataset.v}"]`); }); }
    }
  }

  /** "Adds Hero to Home.razor and creates hero-screenshot.svg." */
  function blkMakes(s) {
    const b = openBlk(), into = intoOf(b), created = s.created || [], changed = s.changed || [];
    if (!created.length && !changed.length) { return 'izzy has nothing to change.'; }
    const line = placeMode(b) === 'line' ? String(BV(b)[LINE] ?? '').trim() : '';
    const others = changed.filter((f) => f !== into);
    const parts = [changed.includes(into) && replacesFooter(b) ? `replaces the footer in ${base(into)}` : changed.includes(into) ? `adds ${b.name} to ${base(into)}${line ? ` above line ${line}` : ''}` : '', created.length ? `creates ${filesText(created)}` : '', others.length ? `changes ${andList(others.map(base))}` : ''].filter(Boolean);
    return `izzy ${andList(parts)}.${forLayout(b) && changed.includes(into) ? ' Every page that uses the layout shows it.' : ''}`;
  }

  /** izzy's note on what the app adds itself: "add that where its `Send` method says", "… is yours to add". */
  const isFinish = (c) => /yours to add|add (that|both|it) where/i.test(c);

  /** What's left to the app and the pages its links need, said again in the review. */
  function blkNotes() {
    const b = openBlk();
    if (!b) { return []; }
    const finish = (b.considerations || []).filter(isFinish);
    return [...finish, ...missingLinks(b).map((l) => `There is no page at ${l.at} yet, so the block’s link to it goes nowhere.`)];
  }

  /** What else changed besides the page it went into: "Created hero-screenshot.svg." */
  function blkDid(p) {
    const others = p.changed.filter((f) => f !== p.file);
    const parts = [p.created.length ? `created ${filesText(p.created)}` : '', others.length ? `changed ${andList(others.map(base))}` : ''].filter(Boolean);
    return parts.length ? `izzy ${andList(parts)}.` : '';
  }

  /** The result's next steps: Preview, Open, the method the app finishes, and pages its links need. */
  function blkApplied(p) {
    const b = blkOf(p.item) || {};
    const head = p.izzy?.Overwrite ? `Replaced the footer in ${esc(base(p.file || ''))}.` : `Added ${esc(b.name || 'the block')} to ${esc(base(p.file || ''))}.`;
    const finish = (b.considerations || []).find((c) => /`(\w+)` method/.test(c));
    const method = finish && /`(\w+)` method/.exec(finish)[1];
    let next = p.route ? btn('previewIt', `${icon('preview')} Preview ${esc(p.route)}`) : '';
    if (p.file) { next += `<vscode-button secondary data-open="${esc(p.file)}">Open ${esc(base(p.file))}</vscode-button>`; }
    if (method) { next += `<vscode-button secondary data-openfind="${esc(method)}">Open ${esc(method)}</vscode-button>`; }
    next += (p.links || []).map((l) => linkButton(l, false)).join('');
    const extra = finish ? card(`<b>Yours to finish.</b> ${md(finish)}`, '', 'edit', 'plain') : '';
    return { head, next, extra };
  }

  function wireBlocks() {
    if (!isBlk(item)) { return; }
    const b = openBlk();
    if (!b) { return; }
    for (const x of document.querySelectorAll('[data-bseg]')) { x.addEventListener('click', () => { BV(b)[x.dataset.bseg] = x.dataset.v; again(`[data-bseg="${x.dataset.bseg}"][data-v="${x.dataset.v}"]`); }); }
    for (const x of document.querySelectorAll('[data-bplace]')) {
      x.addEventListener('click', () => {
        BV(b).Place = x.dataset.bplace;
        // At a line, the first time: the last .razor page's cursor, as Insert at Cursor did.
        const t = view?.target;
        if (x.dataset.bplace === 'line' && !String(BV(b)[LINE] ?? '').trim() && t && !forLayout(b)) { BV(b).Into = t.file; BV(b)[LINE] = String(t.line); }
        // Switched in place: drawing the page again, or scrolling to the field, moved it (Israel, Dec 26).
        const place = x.closest('.place'), into = place.querySelector('[data-f="Into"]'), line = place.querySelector(`[data-f="${LINE}"]`);
        const file = intoOf(b), atLine = x.dataset.bplace === 'line';
        if (file && ![...into.querySelectorAll('vscode-option')].some((o) => o.value === file)) { again(`[data-bplace="${x.dataset.bplace}"]`); return; }
        place.classList.toggle('atline', atLine);
        for (const o of place.querySelectorAll('[data-bplace]')) { o.setAttribute('aria-pressed', String(o === x)); }
        if (into.value !== file) { into.value = file; }
        line.value = String(BV(b)[LINE] ?? '');
        blkRefresh();
        if (atLine) { (line.shadowRoot?.querySelector('input') || line).focus({ preventScroll: true }); }
      });
    }
    for (const x of document.querySelectorAll('.gate [data-bfree], .card2 [data-bfree]')) { x.addEventListener('click', () => { BV(b)[x.dataset.bfree] = x.dataset.v; again(); }); }
    const ap = phase[K(item)];
    for (const x of document.querySelectorAll('[data-openfind]')) {
      x.addEventListener('click', () => host.postMessage({ type: 'openFind', find: x.dataset.openfind, paths: [...(ap?.created || []), ...(ap?.changed || [])].filter((f) => /\.razor$/i.test(f)) }));
    }
    blkWarnings();
  }

  /** After typing in a block's text: the lines under its fields (links, mistakes), then the bar. */
  function blkRefresh() {
    const b = openBlk();
    lines();
    for (const el of document.querySelectorAll('[data-field]')) {
      const n = el.dataset.field;
      const l = $('link-' + n);
      if (l && b) { const html = linkHtml(b, n); l.hidden = !html; l.innerHTML = html; wireLinks(l); }
    }
    send();
  }

  // ------------------------------------------------------------ Catalog › Components (the Components board)

  const isCmp = (i) => String(i).startsWith('cmp:');
  const comps = () => view?.components || [];
  const cmpBy = (id) => comps().find((x) => x.id === id);
  const openCmp = () => (isCmp(item) ? cmpBy(String(item).slice(4)) : undefined);
  /** izzy's description of each component, asked for as it's picked ('asking' until it comes). */
  const cmpInfo = {};
  /** The category menu: one category, or '' for all. */
  let cmpCat = saved.cat || '';
  /** Where it goes, for every component: filled from the last .razor page's cursor until the person changes it. */
  const place = { file: '', line: '', touched: false };
  /** What izzy would write there (`cmpPreview`), the one inserted last, and Insert running. */
  let cmpPrev = null;
  let cmpDone = null;
  let inserting = false;
  /** Per component: Show all options; the options' filter; the folds opened or closed by hand. */
  const allOpts = new Set();
  let optFilter = '';
  const folds = {};

  const categories = () => [...new Set(comps().map((x) => x.category))].sort((a, b) => a.localeCompare(b));
  const placeKey = () => `${String(item).slice(4)}|${place.file}|${Number(place.line) || 0}`;
  const askCmp = (id) => { if (id && !cmpInfo[id]) { cmpInfo[id] = 'asking'; host.postMessage({ type: 'component', id }); } };
  function followCursor() {
    if (place.touched) { return; }
    const t = view?.target;
    place.file = t?.file || '';
    place.line = t ? String(t.line) : '';
  }
  let cmpTimer;
  /** izzy's change for the place, a moment after it stops changing; the bar says "izzy is working it out…" until then. */
  function cmpSend() {
    const c = openCmp();
    if (!c) { return; }
    clearTimeout(cmpTimer);
    cmpTimer = setTimeout(() => host.postMessage({ type: 'cmpPreview', id: c.id, file: place.file, line: Number(place.line) || 0 }), 250);
    cmpBarLine();
  }

  // The list: Recent, then every component by name (a name you know is quicker to find than its category);
  // the category menu (by name too) narrows it to one; typing filters, with each match's category beside it.
  const byName = (xs) => [...xs].sort((a, b) => a.name.localeCompare(b.name));
  const catSelect = (id) => `<vscode-single-select id="${id}" class="tagsel" aria-label="Category"><vscode-option value="" ${cmpCat ? '' : 'selected'}>All categories</vscode-option>${categories().map((t) => `<vscode-option value="${esc(t)}" ${t === cmpCat ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>`;
  const cmpRow = (x, indent, cat) => `<button class="item cmpi ${indent ? 'in' : ''}" role="option" data-item="cmp:${esc(x.id)}" aria-selected="${`cmp:${x.id}` === item}" title="${esc(x.summary)}"><span class="name">${esc(x.name)}</span>${cat ? `<span class="dim cat">${esc(x.category)}</span>` : ''}${tierChip(x.tier)}</button>`;
  function cmpItemsHtml() {
    if (!view?.components) { return ''; }
    const f = listFilter.trim().toLowerCase();
    const xs = byName(comps().filter((x) => !cmpCat || x.category === cmpCat));
    if (f) {
      const hits = xs.filter((x) => x.name.toLowerCase().includes(f) || x.tag.toLowerCase().includes(f));
      return `<p class="lcount dim">${hits.length ? plural(hits.length, 'match', 'matches') : 'No component has that in its name.'}</p>${hits.map((x) => cmpRow(x, false, !cmpCat)).join('')}`;
    }
    const recent = cmpCat ? [] : (view.recent || []).map(cmpBy).filter(Boolean);
    return `${recent.length ? `<div class="grp">Recent</div>${recent.map((x) => cmpRow(x)).join('')}<div class="grp">All</div>` : ''}${xs.map((x) => cmpRow(x)).join('')}`;
  }
  /** At 600: the list as two menus, the component (Recent first, then all by name) and the category. */
  function cmpPicker() {
    const recent = (view.recent || []).map(cmpBy).filter(Boolean);
    const head = (t) => `<vscode-option disabled data-heading>${esc(t)}</vscode-option>`;
    const opt = (x) => `<vscode-option value="cmp:${esc(x.id)}" ${`cmp:${x.id}` === item ? 'selected' : ''}>${esc(x.name)}</vscode-option>`;
    const all = byName(comps().filter((x) => !cmpCat || x.category === cmpCat)).map(opt).join('');
    return `<div class="picker"><vscode-single-select id="pick" combobox aria-label="Component">${recent.length && !cmpCat ? head('Recent') + recent.map((x) => opt(x).replace(/ selected>/, '>')).join('') + head('All') : ''}${all}</vscode-single-select>${catSelect('pickCat')}</div>`;
  }

  // The page: name, tag, Docs, the picture at its own size, render modes with izzy's note, Where it goes, the API.
  const MODE_ICON = { full: ['pass', 'works'], partial: ['warning', 'works in part'], none: ['circle-slash', 'doesn’t work'] };
  function cmpPage() {
    if (view?.errors?.components) { return card(`<b>izzy couldn’t list the components.</b> ${esc(view.errors.components)}`, btn('output', 'Show izzy’s Output', true), 'error', 'err'); }
    if (!view?.components) { return `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Getting the components from izzy…</span></div>`; }
    const c = openCmp();
    if (!c) { return ''; }
    const d = cmpInfo[c.id];
    const info = d && d !== 'asking' ? d : null;
    const tp = info?.typeParameters || [];
    let h = `<div class="thd"><h2 class="title">${esc(c.name)}</h2><span class="mono dim">&lt;${esc(c.tag)}${tp.map((t) => ` ${esc(t)}="…"`).join('')}&gt;</span>${tierChip(c.tier)}${info?.docs ? `<button class="link" data-docs="${esc(info.docs)}">Docs ↗</button>` : ''}</div>
      <p class="sub dim">${esc(c.summary)}</p>`;
    if (!info) { return `${h}<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy about ${esc(c.name)}…</span></div>`; }
    // One frame for every component (the board): izzy's pictures are made for it, 640 × 320, shown at that size (the
    // whole-page ones, AppShell, AppSidebar and SiteNav, 1280 × 800), narrower when the page is.
    if (info.picture) {
      const alt = `${c.name}, as izzy draws it`, p = info.picture;
      const size = p.width && p.height ? ` style="width:${p.width}px;aspect-ratio:${p.width} / ${p.height}"` : '';
      h += `<figure class="cframe" role="img" aria-label="${esc(alt)}"${size}>${picPair(p)}</figure>`;
    }
    const modes = info.modes || {};
    const chip = (k, t) => { const [ic, how] = MODE_ICON[modes[k]] || MODE_ICON.full; return `<span class="mode ${modes[k] || 'full'}" title="${esc(`This component ${how} on ${t.toLowerCase()} pages.`)}">${icon(ic)}${t}</span>`; };
    h += `<div class="modes"><span class="lab">Render modes</span>${chip('static', 'Static')}${chip('interactive', 'Interactive')}</div>${modes.notes ? `<p class="help modenote">${md(modes.notes)}</p>` : ''}`;
    h += cmpPlaceHtml();
    if (tp.length) {
      h += `<div class="tparam"><div class="lab">Type parameter</div><p class="help">${tp.map((t) => `<span class="mono">${esc(t)}</span>`).join(', ')} ${tp.length > 1 ? 'are the types' : 'is the type'} of each item. Blazor works it out from the data you give ${esc(c.name)}. If it can’t, add <span class="mono">${esc(tp[0])}="Deal"</span> to the tag, with your own type in place of Deal.</p></div>`;
    }
    return `<div class="tpl cmp">${h}${apiHtml(info)}</div>`;
  }

  /** The pages a component can go in: the app's pages by address, its layouts, and the page the cursor is in. */
  function placeChoices() {
    const pages = [...new Map((view?.app?.routes || []).filter((r) => /\.razor$/i.test(r.file)).map((r) => [r.file, r])).values()]
      .sort((x, y) => plainAddress(x.address).localeCompare(plainAddress(y.address)));
    const out = [...pages.map((r) => [r.file, `${base(r.file)} · ${plainAddress(r.address)}`]), ...(view?.app?.layoutFiles || []).map((f) => [f, `${base(f)} · layout`])];
    for (const f of [view?.target?.file, place.file]) { if (f && !out.some(([x]) => x === f)) { out.unshift([f, base(f)]); } }
    return out;
  }
  /** The line under Where it goes: from the cursor, izzy's answer, or what's wrong with the place. */
  function placeNote() {
    const p = cmpPrev?.key === placeKey() ? cmpPrev : null;
    if (!place.file && !view?.target) { return ['help', 'No .razor file is open. Pick a page and a line, or put the cursor in a page to fill them in.']; }
    if (!place.file) { return ['help', 'Pick a page and a line.']; }
    if (!place.line) { return ['help', 'Pick a line. The component goes above it.']; }
    if (!/^\d+$/.test(String(place.line).trim()) || Number(place.line) < 1) { return ['bad', 'Use a line number, like 12.']; }
    if (p?.missing) { return ['bad', `${base(place.file)} isn’t in the app any more. Pick another page.`]; }
    if (p?.past) { return ['bad', `${base(place.file)} has ${plural(p.past, 'line', 'lines')}. Pick one of them.`]; }
    // izzy's refusal (a line in @code): its sentence says where markup can go.
    if (p?.error) { return ['bad', p.error]; }
    if (p?.movedOut) { return ['help', `Line ${place.line} is inside the <${p.movedOut}> tag, so the component goes below it, at line ${p.line}.`]; }
    const t = view?.target;
    if (!place.touched && t && t.file === place.file) { return ['help', `The page and line come from the cursor in ${base(place.file)}. You can change either.`]; }
    return ['help', 'The component goes above this line.'];
  }
  function cmpPlaceHtml() {
    const choices = placeChoices();
    const sel = `<vscode-single-select id="cmpFile" aria-label="Page" combobox>${place.file ? '' : '<vscode-option value="" selected>Pick a page</vscode-option>'}${choices.map(([f, t]) => `<vscode-option value="${esc(f)}" ${f === place.file ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>`;
    const [kind, text] = placeNote();
    return `<section class="place cplace" aria-label="Where it goes"><h3 class="st">Where it goes</h3>
      <div class="cpgrid">${sel}<vscode-textfield id="cmpLine" class="num mono" value="${esc(place.line)}" placeholder="e.g. 12" aria-label="Line" ${kind === 'bad' ? 'invalid' : ''}></vscode-textfield></div>
      <p class="fl ${kind}" id="cmpNote">${kind === 'bad' ? icon('error', 'ei') : ''}<span>${esc(text)}</span></p></section>`;
  }

  // The API, in folds: Options and Events open, Slots and Parts closed, each with its count; past 8 options, Show all,
  // and past 12 a filter of their own. At 600, 4 options and Events closed.
  const firstSentence = (t) => { const s = String(t || '').split(/(?<=\.)\s/)[0]; return s.length > 110 ? s.slice(0, 107).trimEnd() + '…' : s; };
  const nameOf = (x) => (typeof x === 'string' ? x : x?.name || '');
  /** A row of the API's tables as drawn: the name with its labels and its note under it, then the type, then the default. */
  const row = (n, labels, note, full, type, def) => `<tr><td class="oname"><code>${esc(n)}</code>${labels}${note ? `<div class="onote" title="${esc(full || '')}">${md(note)}</div>` : ''}</td><td class="otype">${type}</td>${def === undefined ? '' : `<td class="odef">${def}</td>`}</tr>`;
  const thead = (...hs) => `<thead><tr>${hs.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>`;
  function apiHtml(info) {
    const props = info.parameters?.properties || {}, req = info.parameters?.required || [];
    const bind = new Set((info.bindable || []).map(nameOf));
    const rank = ([n, s]) => (req.includes(n) ? 0 : s['x-priority'] === 'important' ? 1 : 2);
    const all = Object.entries(props).map((e, k) => [e, k]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([e]) => e);
    const f = optFilter.trim().toLowerCase();
    const shown = f ? all.filter(([n, s]) => n.toLowerCase().includes(f) || String(s.title || '').toLowerCase().includes(f) || String(s.description || '').toLowerCase().includes(f)) : all;
    const max = narrow ? 4 : 8;
    const open = allOpts.has(info.id) || !!f;
    const rows = (open ? shown : shown.slice(0, max)).map(([n, s]) => {
      const def = s.default !== undefined && s.default !== null ? String(s.default) : s['x-default'] && s['x-default'] !== 'computed' ? String(s['x-default']) : '';
      const type = s['x-type'] || s.type || '';
      const values = s.enum ? s.enum.map((v, k) => [String(v), String((s['x-enum-titles'] || [])[k] ?? v)]) : [];
      const isDef = (v) => def === v || def.endsWith(`.${v}`);
      const labels = `${req.includes(n) ? ' <span class="lbl req">required</span>' : ''}${bind.has(n) ? ` <span class="lbl" title="You can bind this option both ways with @bind-${esc(n)}.">bind</span>` : ''}`;
      const chips = values.length ? `<div class="ovals">${values.map(([v, t]) => `<code class="oval ${isDef(v) ? 'on' : ''}">${esc(t)}</code>`).join('')}</div>` : '';
      return row(n, labels, firstSentence(s.description), s.description, `<code>${esc(type)}</code>${chips}`, def ? `<code>${esc(def)}</code>` : '<span class="dim">—</span>');    }).join('');
    const more = !f && shown.length > max ? `<button class="link" id="allOpts">${open ? 'Show Fewer' : `Show All ${shown.length} Options`}</button>${!open ? `<span class="dim"> The first ${max} are the ones you set most.</span>` : ''}` : '';
    const filter = all.length > 12 ? `<vscode-textfield id="optFilter" placeholder="Filter options" aria-label="Filter options" value="${esc(optFilter)}"></vscode-textfield>` : '';
    const fold = (key, title, n, inner, dflt) => (n ? `<details class="fold" data-fold="${key}" ${folds[key] ?? dflt ? 'open' : ''}><summary>${title} <span class="dim">${n}</span></summary>${inner}</details>` : '');
    const table = (head, xs) => `<table class="otbl two">${thead(head, 'Type')}<tbody>${xs.map((x) => row(nameOf(x), '', x.summary || '', x.summary, x.type ? `<code>${esc(x.type)}</code>` : '<span class="dim">—</span>')).join('')}</tbody></table>`;
    const options = `${filter}<table class="otbl">${thead('Option', 'Type', 'Default')}<tbody>${rows || '<tr><td colspan="3" class="onote">No option has that in its name or description.</td></tr>'}</tbody></table>${more ? `<p class="omore">${more}</p>` : ''}`;
    return `<div class="api">${fold('options', 'Options', all.length, options, true)}${fold('events', 'Events', (info.events || []).length, table('Event', info.events || []), !narrow)}${fold('slots', 'Slots', (info.slots || []).length, table('Slot', info.slots || []), false)}${fold('parts', 'Parts', (info.parts || []).length, table('Part', info.parts || []), false)}</div>`;
  }

  // The bar: what goes where, Insert (no review: one tag, no files; Ctrl+Z in the editor undoes it), the command.
  function cmpBarHtml() {
    const done = cmpDone && cmpDone.id === openCmp()?.id;
    const buttons = done ? `${btn('cmpAgain', 'Insert Again')}${btn('cmpProps', 'Show in Properties', true)}` : btn('cmpInsert', 'Insert', false, cmpReady() ? '' : 'disabled');
    return `<div class="bar" id="bar"><div class="line"><vscode-icon id="whatIc" name="info" class="dim"></vscode-icon><span class="what" id="what" role="status"></span></div>
      <div class="row">${buttons}<span class="cmd" id="cmd">${cmdHtml(cmpPrev?.command || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy the izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }
  const cmpReady = () => { const p = cmpPrev; return !inserting && !!p && p.key === placeKey() && !!p.text && !p.error; };
  function cmpBarLine() {
    const el = $('what');
    if (!el) { return; }
    const c = openCmp(), p = cmpPrev?.key === placeKey() ? cmpPrev : null;
    let html, kind = 'info';
    if (cmpDone && cmpDone.id === c?.id) { html = `Inserted <span class="mono">&lt;${esc(c.tag)}&gt;</span> in ${esc(base(cmpDone.file))} at line ${cmpDone.line}. Ctrl+Z in the editor undoes it.`; kind = 'ok'; }
    else if (inserting) { html = 'Inserting…'; kind = 'busy'; }
    else if (!place.file || !place.line) { html = 'Pick where the component goes.'; }
    else if (placeNote()[0] === 'bad') { html = 'Fix where the component goes, then insert it.'; kind = 'error'; }
    else if (!p) { html = 'izzy is working out the change…'; kind = 'busy'; }
    else if (p.error) { html = esc(p.error); kind = 'error'; }
    else {
      const t = view?.target;
      html = `Insert puts <span class="mono">${esc(p.text)}</span> in ${esc(base(place.file))} at line ${p.line}${!place.touched && t?.file === place.file && String(t.line) === String(place.line) ? ', where the cursor is' : ''}.`;
    }
    el.innerHTML = html;
    barKind(kind);
    const b = $('cmpInsert');
    if (b) { if (cmpReady()) { b.removeAttribute('disabled'); } else { b.setAttribute('disabled', ''); } }
    const cmd = $('cmd');
    if (cmd && p) { cmd.innerHTML = cmdHtml(p.command); }
  }
  function cmpInsert() {
    const c = openCmp();
    if (!c || !cmpReady()) { return; }
    inserting = true;
    cmpBarLine();
    host.postMessage({ type: 'cmpInsert', id: c.id, file: place.file, line: Number(place.line) });
  }
  /** After a change to the place: the note and the bar, the fields left as they are (so typing keeps its focus). */
  function placeChanged() {
    cmpDone = null;
    drawPlace();
    cmpSend();
  }
  function drawPlace() {
    const [kind, text] = placeNote();
    const n = $('cmpNote');
    if (n) { n.className = `fl ${kind}`; n.innerHTML = `${kind === 'bad' ? icon('error', 'ei') : ''}<span>${esc(text)}</span>`; }
    const lf = $('cmpLine');
    if (lf) { if (kind === 'bad' && /line|@code/i.test(text)) { lf.setAttribute('invalid', ''); } else { lf.removeAttribute('invalid'); } }
    const bar = $('bar');
    if (bar && isCmp(item)) { bar.outerHTML = cmpBarHtml(); wireCmpBar(); }
  }
  function wireCmpBar() {
    $('cmpInsert')?.addEventListener('click', cmpInsert);
    $('cmpAgain')?.addEventListener('click', () => { cmpDone = null; cmpPrev = null; render(); cmpSend(); });
    $('cmpProps')?.addEventListener('click', () => host.postMessage({ type: 'properties' }));
    $('copy')?.addEventListener('click', () => { if (cmpPrev?.command) { host.postMessage({ type: 'copyText', text: cmpPrev.command }); } });
    cmpBarLine();
  }
  function wireComponents() {
    if (!isCmp(item)) { return; }
    for (const img of document.querySelectorAll('.cframe img')) { img.addEventListener('error', () => img.closest('.cframe')?.remove()); }
    for (const id of ['listCat', 'pickCat']) { $(id)?.addEventListener('change', () => { cmpCat = $(id).value; keep(); render(); $(id)?.focus(); }); }
    $('cmpFile')?.addEventListener('change', () => { place.file = $('cmpFile').value; place.touched = true; render(); cmpSend(); });
    $('cmpLine')?.addEventListener('input', (e) => { place.line = String(e.composedPath()[0].value ?? ''); place.touched = true; placeChanged(); });
    for (const d of document.querySelectorAll('details.fold')) { d.addEventListener('toggle', () => { folds[d.dataset.fold] = d.open; }); }
    $('allOpts')?.addEventListener('click', () => { const id = openCmp()?.id; if (allOpts.has(id)) { allOpts.delete(id); } else { allOpts.add(id); } render(); $('allOpts')?.focus(); });
    $('optFilter')?.addEventListener('input', (e) => {
      optFilter = String(e.composedPath()[0].value ?? '');
      const fold = document.querySelector('[data-fold="options"]');
      const info = cmpInfo[openCmp()?.id];
      if (fold && info && info !== 'asking') {
        const tmp = document.createElement('div');
        tmp.innerHTML = apiHtml(info);
        const fresh = tmp.querySelector('[data-fold="options"]');
        for (const el of [...fold.children]) { if (el.tagName !== 'SUMMARY' && el.id !== 'optFilter') { el.remove(); } }
        for (const el of [...fresh.children]) { if (el.tagName !== 'SUMMARY' && el.id !== 'optFilter') { fold.append(el); } }
        $('allOpts')?.addEventListener('click', () => { const id = openCmp()?.id; if (allOpts.has(id)) { allOpts.delete(id); } else { allOpts.add(id); } render(); });
      }
    });
    wireCmpBar();
  }

  /** "New Blank Page at /get-started…" and "Add the Legal Page…": that item, its address filled in. */
  function wireLinks(root = document) {
    for (const x of root.querySelectorAll('[data-newpage]')) {
      x.addEventListener('click', () => {
        const at = x.dataset.newpage.replace(/^\/+/, '');
        if (x.dataset.legal) {
          const legal = (view?.templates || []).find((t) => t.id === 'legal');
          // Legal's own address (privacy) needs nothing; another (terms) gets its name and title from the address.
          if (legal && at !== String(legal.settings.Route?.default ?? '')) { Object.assign(E('tpl:legal'), { Route: at, Name: pascal(at), Title: cap(at.replace(/-/g, ' ')) }); }
          choose('tpl:legal');
        } else {
          Object.assign(E('page'), { Name: pascal(at), Route: at });
          if (phase.page?.kind) { delete phase.page; }
          choose('page');
        }
      });
    }
  }

  // ------------------------------------------------------------ messages from the IDE

  window.addEventListener('message', (e) => {
    const m = e.data;
    switch (m.type) {
      case 'state': {
        view = m.view; crudLoaded();
        // Catalog › Pages the first time: the first page template, once izzy has listed them.
        // (The host resolves it too and says so; telling it again could land after a later pick.)
        if (item === 'tpl:' && view.templates?.length) { item = `tpl:${view.templates[0].id}`; keep(); }
        // Catalog › Components on a component izzy doesn't have (any more): its first.
        if (isCmp(item) && view.components?.length && !openCmp()) { item = `cmp:${view.components[0].id}`; keep(); host.postMessage({ type: 'item', item }); }
        followCursor();
        if (isCmp(item)) { askCmp(item.slice(4)); render(); cmpSend(); break; }
        render(); send(); break;
      }
      case 'component': cmpInfo[m.component.id] = m.component; if (openCmp()?.id === m.component.id) { render(); cmpSend(); } break;
      case 'cmpPreview': cmpPrev = m.preview; if (isCmp(item) && !cmpDone) { drawPlace(); } break;
      case 'cmpInserted': {
        inserting = false;
        if (m.done) { cmpDone = { id: m.id, file: m.file, line: m.line }; if (view) { view.recent = m.recent; } render(); } else { cmpPrev = { ...(cmpPrev || {}), error: m.error }; cmpBarLine(); }
        break;
      }
      case 'target': {
        if (view) { view.target = m.target; }
        if (!place.touched) { followCursor(); if (isCmp(item) && !cmpDone) { render(); cmpSend(); } }
        break;
      }
      case 'crudModel': crudModels[m.model] = m.error ? { error: m.error } : { settings: m.settings }; if (E('crud').Model === m.model) { modelPicked(); } if (isCrud(item)) { render(); send(); } break;
      case 'pickModel': E('crud').Model = m.model; modelPicked(); render(); send(); break;
      case 'updated': delete summary[K(item)]; send(); break;
      case 'app': if (view) { view.app = m.app; if (m.templates) { view.templates = m.templates; } if (m.crud) { view.crud = m.crud; } refresh(); } break;
      case 'item': {
        item = m.item; keep();
        if (isCmp(item)) { cmpDone = null; if (view) { askCmp(item.slice(4)); } render(); cmpSend(); break; }
        if (m.initial) { Object.assign(E(item), m.initial); crudLoaded(); }
        if (phase[K(item)] && phase[K(item)].kind !== 'review' && phase[K(item)] !== 'preparing') { delete phase[K(item)]; }
        render(); send(); break;
      }
      case 'command': commands[K(m.item)] = m.text; if (K(m.item) === K(item) && $('cmd')) { $('cmd').innerHTML = cmdHtml(m.text); } break;
      case 'summary': if (m.key === JSON.stringify(izzyValues(m.item))) { summary[K(m.item)] = m; if (K(m.item) === K(item)) { barLine(); blkWarnings(); repSettledIn(); if (isPage(item)) { titleFollows(); } if (isCrud(item)) { crudRouteLine(); listLines(); } const nn = $('navNote'); if (nn && isPage(item) && navFile() && view.app?.nav) { nn.textContent = `The link goes in ${base(navFile())}.`; } } } break;
      case 'preparing': phase[K(m.item)] = 'preparing'; render(); break;
      case 'review': phase[K(m.item)] = { kind: 'review', ...m }; render(); break;
      case 'reviewEnd': if (phase[K(m.item)] === 'discarded') { edits[K(m.item)] = {}; IzzyFields.forget(K(m.item)); } delete phase[K(m.item)]; render(); send(); break;
      case 'refused': phase[K(m.item)] = { kind: 'refused', message: m.message }; render(); break;
      case 'applied': {
        const v = izzyValues(m.item);
        phase[K(m.item)] = { kind: 'applied', what: m.what, created: m.created || [], changed: m.changed || [], values: { ...E(m.item) }, izzy: v, label: label(m.item),
          item: m.item, route: isPage(m.item) ? plainAddress(routeOf()) : isCrud(m.item) && !v.Models ? crudRoute() : tplOf(m.item) ? tplRoute(tplOf(m.item)) : blkOf(m.item) ? blkRoute(blkOf(m.item)) : '',
          migration: tplOf(m.item)?.migration || '',
          file: blkOf(m.item) ? intoOf(blkOf(m.item)) : undefined, links: blkOf(m.item) ? missingLinks(blkOf(m.item)) : [], one: String(v.Singular || cdef('Singular') || v.Model || ''), plural: String(v.Plural || cdef('Plural') || v.Model || '') };
        // Applied: the next one starts empty; Undo can bring these back.
        edits[K(m.item)] = {}; IzzyFields.forget(K(m.item));
        render(); break;
      }
      case 'undone': {
        const p = phase[K(item)];
        if (p?.kind === 'applied') { phase[K(item)] = m.done ? { kind: 'undone', label: p.label, created: p.created, before: p.values } : p; }
        render(); break;
      }
      case 'browsed': if (K(m.item) === K(item)) {
        // CRUD's folder keeps the pages' own folder's name at its end.
        E(item)[m.field] = m.field === 'FolderPath' ? `${m.value}/${base(folderPath())}` : m.value;
        render(); send();
      } break;
    }
  });

  /** "the page Invoices", "CRUD for Deal". */
  const label = (i) => (isCrud(i) ? `CRUD for ${sample() ? 'sample customers' : andList(picked()) || 'a model'}` : isTpl(i) ? (tplOf(i)?.name || 'a page template') : isBlk(i) ? (blkOf(i)?.name || 'a block') : `the ${isPage(i) ? 'page' : 'component'} ${String(E(i).Name ?? '').trim()}`);

  // ------------------------------------------------------------ the page

  /** The item and its phase last drawn: another one starts at the top of the page. */
  let drawnAt = '';
  function render() {
    const app = $('app');
    app.removeAttribute('aria-busy');
    const items = view?.items || [];
    const pick = `<div class="picker"><vscode-single-select id="pick" aria-label="${scopeOf(item) === 'blocks' ? 'Block' : 'Page'}">${(isBlk(item) ? byTitle(shownItems()) : shownItems()).map((x) => `<vscode-option value="${x.id}" ${x.id === item ? 'selected' : ''}>${esc(x.title)}</vscode-option>`).join('')}</vscode-single-select>${tagSelect('pickTag')}</div>`;
    const p = phase[K(item)];
    const settings = !p || p.kind === 'undone';
    // Drawn again on every change: the page and the list keep where they were scrolled to.
    const where = `${item}:${typeof p === 'object' ? p?.kind : p || ''}`;
    const top = where === drawnAt ? document.querySelector('.pane')?.scrollTop ?? 0 : 0, listTop = document.querySelector('.list')?.scrollTop ?? 0;
    // The new page is shorter until Elements has drawn its controls, which would clamp the scroll: it keeps the old height a moment.
    const keepH = top ? document.querySelector('.pane')?.scrollHeight ?? 0 : 0;
    const own = scopeOf(item) === 'own', lib = isCmp(item);
    // The four Catalog lists read the same: the title with its count, the filters, then the items.
    const n = lib ? view?.components && comps().length : (isBlk(item) ? view?.blocks : view?.templates) && listed().length;
    const lhead = `<div class="lhead">${lib ? 'Components' : isBlk(item) ? 'Blocks' : 'Pages'}${n ? ` <span class="dim">${n}</span>` : ''}</div>`;
    const info = lib && openCmp() ? cmpInfo[openCmp().id] : undefined;
    app.innerHTML = `<div class="addcols ${narrow ? 'narrow' : own ? 'solo' : ''}">${narrow || own ? '' : `<nav class="list" aria-label="${lib ? 'Components' : 'What to add'}">${lhead}<div class="lfilters"><vscode-textfield id="listFilter" placeholder="Filter by name" aria-label="Filter by name" value="${esc(listFilter)}"></vscode-textfield>${lib ? (view?.components ? catSelect('listCat') : '') : tagSelect('listTag')}</div><div id="items" role="listbox" aria-label="${lib ? 'Components' : 'What to add'}">${listHtml()}</div></nav>`}
      <div class="pane"><main id="main" class="${(isTpl(item) || isLay(item) || isBlk(item)) && settings ? 'wide' : lib ? 'lib' : ''}">${narrow && !own && settings ? (lib ? (view?.components ? cmpPicker() : '') : pick) : ''}${body()}</main>${lib ? (info && info !== 'asking' ? cmpBarHtml() : '') : settings && view?.settings?.[item] ? barHtml() : ''}</div></div>`;
    const pane = document.querySelector('.pane'), side = document.querySelector('.list');
    drawnAt = where;
    // The other layouts' pictures, so a pick shows at once.
    for (const p of Object.values(looksOf(openBlk())?.[1] || {})) { warmPic(p); }
    warmList();
    const main = $('main');
    if (keepH && main) {
      main.style.minHeight = `${keepH}px`;
      setTimeout(() => { if (main.isConnected) { main.style.minHeight = ''; } }, 500);
    }
    if (pane) { pane.scrollTop = top; }
    if (side) { side.scrollTop = listTop; setTimeout(() => { if (side.isConnected) { side.scrollTop = listTop; } }); }
    after();
  }

  /**
   * Which items are listed beside the one shown (Israel, Dec 5): your own (New Blank Page, New Component, CRUD) have
   * no list, since Project › Add's row is the list; Catalog › Pages lists the page templates, Catalog › Blocks the blocks.
   */
  const scopeOf = (i) => (isTpl(i) || isLay(i) ? 'pages' : isBlk(i) ? 'blocks' : isCmp(i) ? 'components' : 'own');
  const listed = () => (scopeOf(item) === 'own' ? [] : (view?.items || []).filter((x) => scopeOf(x.id) === scopeOf(item)));
  /** izzy's tags on the list's items, by name. */
  const allTags = () => [...new Set(listed().flatMap((x) => x.tags || []))].sort((a, b) => a.localeCompare(b));
  /** The items the filters leave, the one shown always among them. */
  function shownItems() {
    const f = listFilter.trim().toLowerCase();
    const tag = allTags().includes(listTag) ? listTag : '';
    return listed().filter((x) => x.id === item || ((!tag || !(x.tags || []).length || x.tags.includes(tag)) && (!f || x.title.toLowerCase().includes(f))));
  }
  /** The tag dropdown, with no label: its value says what it filters ("All tags", "Legal"). */
  const tagSelect = (id) => (allTags().length ? `<vscode-single-select id="${id}" class="tagsel" aria-label="Filter by tag"><vscode-option value="" ${listTag ? '' : 'selected'}>All tags</vscode-option>${allTags().map((t) => `<vscode-option value="${esc(t)}" ${t === listTag ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>` : '');
  /** Catalog › Blocks as Components: the blocks by name, names only, the tag menu narrowing them. */
  const byTitle = (xs) => [...xs].sort((a, b) => a.title.localeCompare(b.title));
  function blkItemsHtml() {
    const f = listFilter.trim().toLowerCase();
    const tag = allTags().includes(listTag) ? listTag : '';
    const items = byTitle(listed()).filter((x) => (!tag || (x.tags || []).includes(tag)) && (!f || x.title.toLowerCase().includes(f)));
    const row = (x) => `<button class="item cmpi" role="option" data-item="${x.id}" aria-selected="${x.id === item}" title="${esc(x.summary)}"><span class="name">${esc(x.title)}</span>${tierChip(x.tier)}</button>`;
    return `${f ? `<p class="lcount dim">${items.length ? plural(items.length, 'match', 'matches') : 'No block has that in its name.'}</p>` : ''}${items.map(row).join('')}`;
  }
  function listHtml() {
    if (isCmp(item)) { return cmpItemsHtml(); }
    if (isBlk(item)) { return blkItemsHtml(); }
    const items = shownItems();
    const groups = [...new Set(items.map((x) => x.group))];
    const html = groups.map((g) => `${groups.length > 1 ? `<div class="grp">${esc(g)}</div>` : ''}${items.filter((x) => x.group === g).map((x) => `<button class="item" role="option" data-item="${x.id}" aria-selected="${K(x.id) === K(item) ? x.id === item : false}" title="${esc(x.summary)}">${glyph(x.icon, 'ic')}<span class="name">${esc(x.title)}</span>${tierChip(x.tier)}${tplIn(x.id) ? glyph('check', 'inapp') : ''}</button>`).join('')}`).join('');
    const hidden = listed().length - items.length;
    return html + (hidden ? `<p class="lnone dim">${plural(hidden, 'item', 'items')} hidden by the filter. <button class="link" id="clearFilter">Show All</button></p>` : '');
  }

  function body() {
    if (isCmp(item)) { return cmpPage(); }
    const it = view?.items?.find((x) => x.id === item);
    if (!it) {
      if (isBlk(item) && view?.errors?.blocks) { return card(`<b>izzy couldn’t get the list of blocks.</b> ${esc(view.errors.blocks)}`, btn('output', 'Show izzy’s Output', true), 'error', 'err'); }
      return (isTpl(item) && !view?.templates && !view?.errors?.templates) || (isBlk(item) && !view?.blocks) ? `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>${isBlk(item) ? 'Getting the blocks from izzy…' : 'Asking izzy for its page templates…'}</span></div>` : '';
    }
    const p = phase[K(item)];
    if (p === 'preparing') { return `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>izzy is working out the changes…</span></div>`; }
    if (p?.kind === 'review') { return reviewHtml(p); }
    if (p?.kind === 'applied') { return appliedHtml(p); }
    if (p?.kind === 'refused') { return refusedHtml(p); }
    const head = `<h2 class="title">${esc(it.title)}</h2><p class="sub dim">${esc(isCrud(item) && view.settings?.[item] ? crudSummary() : it.summary)}</p>${isCrud(item) && C().Switched ? `<p class="help switched">${icon('info', 'dim')} ${esc(C().Switched)}</p>` : ''}`;
    const undone = p?.kind === 'undone' ? card(`“Add ${esc(p.label)}” was undone. ${p.created?.length ? `Undo removed ${esc(andList(p.created.map(base)))}.` : ''}`, btn('restore', 'Bring Back the Settings', true), 'discard', 'plain') : '';
    if (view.errors?.[item]) { return head + card(`<b>izzy couldn’t load the settings.</b> ${esc(view.errors[item])}`, btn('output', 'Show izzy’s Output', true), 'error', 'err'); }
    if (!view.settings?.[item]) { return head + `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy for the settings…</span></div>`; }
    if (isCrud(item)) { return `${models().length || sample() ? gateHtml() : ''}${head}${undone}<div class="form" data-form>${crudHtml()}</div>`; }
    if (isTpl(item)) { return `${undone}<div class="tpl">${tplPage(openTpl())}</div>`; }
    if (isLay(item)) { return `${undone}<div class="tpl">${layPage(layOf(item))}</div>`; }
    if (isBlk(item)) { return `${undone}<div class="tpl blk">${blkPage(openBlk())}</div>`; }
    return `${head}${undone}<div class="form" data-form>${item === 'page' ? pageForm() : razorForm()}</div>`;
  }

  // ------------------------------------------------------------ the bar: what izzy will make, Review Changes, the command

  /** One of izzy's warnings from its preview, by its id. */
  const detailOf = (s, id) => (s && typeof s === 'object' ? (s.details || []).find((d) => d.id === id) : undefined);
  /** izzy's `package-older` warning for each item: it's made for a newer IzzyBlazor than the app has. Kept while izzy
   *  works out the next preview, so the line doesn't come and go as you type. */
  const older = {};
  /** izzy's sentence for the page: without the item's id before it, and without the command the button runs. */
  const olderText = (d) => d.message.replace(/^[\w-]+: it's made/, `This ${isBlk(item) ? 'block' : 'page'} is made`).replace(/ Update IzzyBlazor first: .*$/, '');
  const olderTo = (d) => { const a = d.fix?.args || []; return a[a.indexOf('--to') + 1] || ''; };
  function olderLine() {
    const el = $('older'), s = summary[K(item)];
    if (!el) { return; }
    if (s && typeof s === 'object') { older[K(item)] = detailOf(s, 'package-older'); }
    const d = older[K(item)], html = d ? `${icon('warning', 'warnc')}<span class="what">${md(olderText(d))}</span>${olderTo(d) ? btn('updateLib', 'Update IzzyBlazor…', true) : ''}` : '';
    el.hidden = !d;
    if (el.dataset.was === html) { return; }
    el.innerHTML = html; el.dataset.was = html;
    $('updateLib')?.addEventListener('click', () => host.postMessage({ type: 'update', to: olderTo(d) }));
  }

  function barHtml() {
    return `<div class="bar" id="bar"><div class="line older" id="older" role="status" hidden></div><div class="line"><vscode-icon id="whatIc" name="info" class="dim"></vscode-icon><span class="what" id="what" role="status"></span></div>
      <div class="row">${btn('review', addButton())}<span class="cmd" id="cmd">${cmdHtml(commands[K(item)] || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy the izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }

  /** The bar's button names what's added; the "…" says the review comes before anything is written (Israel, Dec 5:
   *  "Review Changes" hid what you'd get). Configure keeps Review Changes: it changes settings, it doesn't add. */
  function addButton() {
    if (item === 'razor') { return 'Add Component…'; }
    if (isBlk(item)) { return 'Add Block…'; }
    if (item === 'crudGrid') { return 'Add the Data Grid…'; }
    if (item === 'crudPages') { return C().Part ? 'Add the Page…' : 'Add CRUD Pages…'; }
    return 'Add Page…';
  }

  /** The bar's sentence: what's missing, or what izzy will make. */
  /** The bar's icon says what kind of line it is (Israel, Dec 6): only the icon is colored, the words stay as they are. */
  const BAR_KINDS = { info: ['info', 'dim'], error: ['error', 'errc'], warn: ['warning', 'warnc'], busy: ['loading', 'dim'], gate: ['lock', 'dim'], blocked: ['circle-slash', 'dim'], ok: ['pass', 'okc'] };
  function barKind(kind) {
    const ic = $('whatIc');
    if (!ic) { return; }
    const [name, cls] = BAR_KINDS[kind] || BAR_KINDS.info;
    if (ic.getAttribute('name') !== name) { ic.setAttribute('name', name); }
    ic.setAttribute('class', cls);
    if (kind === 'busy') { ic.setAttribute('spin', ''); } else { ic.removeAttribute('spin'); }
  }

  /** The bar names fields to fill in or fix, so pressing the button goes to the first. */
  let askable = false;
  function barLine() {
    if (isCmp(item)) { cmpBarLine(); return; }
    const el = $('what');
    if (!el) { return; }
    olderLine();
    const s = summary[K(item)], fields = IzzyFields.bar();
    let html, kind = 'info';
    if (isCrud(item) && !models().length && !sample()) { html = 'Your app has no models to list yet. Start with sample data, or make a model.'; }
    else if (isCrud(item) && gates().length) { html = esc(gates()[0].bar); kind = 'gate'; }
    else if (isTpl(item) && tplGate(openTpl())) { html = tplGate(openTpl()) === 'pro' ? `${esc(openTpl().name)} needs Pro.` : 'Sign in to add this page.'; kind = 'gate'; }
    else if (layGate(layOf(item))) { html = layGate(layOf(item)) === 'pro' ? `${esc(layOf(item).name)} needs Pro.` : 'Sign in to add this page.'; kind = 'gate'; }
    else if (isTpl(item) && tplBlocked()) { html = esc(tplBlocked()); kind = repStart() ? 'info' : 'blocked'; }
    else if (isBlk(item) && blkGate(openBlk())) { const g = blkGate(openBlk()); html = g === 'account' ? 'Sign in to add this block.' : g === 'pro' ? `${esc(openBlk().name)} needs Pro.` : `Your ${esc(String(blkProPick(openBlk())[1].title || 'setting').toLowerCase())} choice needs Pro.`; kind = 'gate'; }
    else if (fields) { html = fields.html; kind = fields.error ? 'error' : 'info'; }
    else if (!s || s === 'asking' || s.key !== JSON.stringify(izzyValues(item))) { html = 'izzy is working it out…'; kind = 'busy'; }
    else if (isBlk(item) && hasFooter(s)) { html = `${esc(base(intoOf(openBlk())))} already has a footer. Tick Replace the footer, or pick another layout.`; kind = 'error'; }
    else if (s.error) { html = esc(s.error); kind = 'error'; }
    else { html = esc(makes(s)); kind = s.conflicts?.length ? 'warn' : 'info'; }
    // Only when it changed: a link in it keeps the focus, and it isn't read out again.
    if (el.dataset.was !== html) { el.innerHTML = html; el.dataset.was = html; }
    barKind(kind);
    askable = !!fields && html === fields.html;
    IzzyFields.button($('review'), canAdd());
    IzzyFields.update();
  }

  /** In one folder: "DealsGrid.razor and DealDialog.razor in Components/Pages/Deals"; else the paths. */
  function filesText(files, withDir = true) {
    if (!files.length) { return ''; }
    const d = dir(files[0]);
    if (files.length > 1 && files.every((f) => dir(f) === d)) { return `${andList(files.map(base))}${withDir && d ? ` in ${d}` : ''}`; }
    return andList(files.map((f, i) => (i && dir(f) === d ? base(f) : f)));
  }

  /** "izzy creates Components/Pages/Invoices.razor at /invoices and adds a link to NavMenu.razor." (no cap(): "izzy" stays lowercase) */
  function makes(s) {
    const overSays = (f) => (f.length ? ` Check the review for edits of your own in ${f.length === 1 ? 'that page' : 'those files'}: izzy writes over them.` : '');
    // CRUD run again: the pages that are there already are replaced, not made.
    const over = isCrud(item) ? s.conflicts || [] : [];
    const created = (s.created || []).filter((f) => !over.includes(f)), changed = s.changed || [];
    if (isBlk(item)) { return blkMakes(s); }
    if (!created.length && !changed.length && !over.length) { return 'izzy has nothing to change.'; }
    const v = izzyValues(item);
    const nav = isPage(item) ? !!v.Nav : isCrud(item) && v.Nav !== false;
    const navFiles = nav ? changed.filter((f) => /nav|layout/i.test(base(f))).slice(0, 1) : [];
    const others = changed.filter((f) => !navFiles.includes(f));
    if (isCrud(item) && v.Models) {
      const pages = created.filter((f) => /\.razor$/i.test(f)).length;
      return `${plural(v.Models.length, 'model', 'models')}: ${plural(pages, 'page', 'pages')}${navFiles.length ? ` and ${plural(v.Models.length, 'link', 'links')} in ${base(navFiles[0])}` : ''}, ${plural(created.length + changed.length + over.length, 'file', 'files')}.${overSays(over)}`;
    }
    let t = created.length ? `creates ${filesText(created)}` : '';
    const at = isPage(item) ? plainAddress(routeOf()) : isCrud(item) ? crudRoute() : openTpl() ? tplRoute(openTpl()) : '';
    if (at && created.length) { t += isCrud(item) && created.length > 1 ? `, at ${at},` : ` at ${at}`; }
    const tail = [over.length ? `replaces ${filesText(over)}` : '', navFiles.length ? `adds a link to ${base(navFiles[0])}` : '', others.length ? `changes ${andList(others.map(base))}` : '', s.packages?.length ? `adds ${andList(s.packages)}` : ''].filter(Boolean);
    if (tail.length) { t += `${t ? ' and ' : ''}${andList(tail)}`; }
    t = `izzy ${t}.`;
    if (isCrud(item) && v.Part) {
      const one = String(v.Singular || cdef('Singular') || v.Model);
      const missing = { List: [`A ${one}’s page`, 'the form'], Details: ['The list', 'the form'], Form: ['The list', `a ${one}’s page`] }[v.Part];
      t += ` ${missing[0]} and ${missing[1]} aren’t made: their links are TODO comments.`;
    }
    if (over.length) { return t + overSays(over); }
    if (s.conflicts?.length) { t += ` ${andList(s.conflicts.map(base))} already ${s.conflicts.length === 1 ? 'exists' : 'exist'}: the review asks before replacing ${s.conflicts.length === 1 ? 'it' : 'them'}.`; }
    return t;
  }

  /** What the review is of, in a sentence: "A page at /invoices that anyone signed in may open, with a link in the navigation." */
  function intent(i) {
    if (isCrud(i)) { return crudIntent(); }
    if (isTpl(i)) { const t = tplOf(i); return t ? `${t.name}${tplRoute(t) ? ` at ${tplRoute(t)}` : ''}. ${t.summary}` : ''; }
    if (isBlk(i)) { const b = blkOf(i); if (!b) { return ''; } const line = placeMode(b) === 'line' ? String(BV(b)[LINE] ?? '').trim() : ''; return `${b.name} ${line ? `above line ${line} of` : 'in'} ${base(intoOf(b))}. ${b.summary}`; }
    const v = izzyValues(i);
    if (isPage(i)) {
      const who = v.Access === 'Everyone' ? ' that everyone may open' : v.Access === 'Authenticated' ? ' that anyone signed in may open' : v.Access ? ` that people who have ${v.Access} may open` : '';
      const lay = layOf(i);
      return `A page at ${plainAddress(routeOf())}${lay ? `, made from ${lay.name}` : ''}${lay && who ? ',' : ''}${who}${v.Nav ? ', with a link in the navigation' : ''}.`;
    }
    const n = (v.Parameters || []).length;
    const parts = [n ? plural(n, 'parameter', 'parameters') : '', v.ChildContent ? 'content between its tags' : '', v.TypeParam ? 'a type parameter, TItem' : ''].filter(Boolean);
    const files = [v.CodeBehind ? 'a code-behind file' : '', v.Css ? 'its own CSS file' : ''].filter(Boolean);
    return `A component${parts.length ? ` with ${andList(parts)}` : ''}${files.length ? `${parts.length ? ',' : ''} and ${andList(files)}` : ''}.`;
  }

  // ------------------------------------------------------------ the review, the result

  function reviewHtml(r) {
    const n = r.files.length;
    const allNew = n && r.files.every((f) => f.kind === 'new');
    const pk = (r.packages || []).length;
    const count = `${allNew ? `${plural(n, 'new file', 'new files')}${pk ? '' : ', nothing else changes'}` : plural(n, 'file changes', 'files change')}${pk ? `, ${plural(pk, 'package is', 'packages are')} added` : ''}.`;
    const files = r.files.map((f) => `<li><button class="file" data-diff="${esc(f.path)}" title="${f.kind === 'new' ? 'Show the new file' : 'Show the change'} beside this page">
      ${icon(f.kind === 'new' ? 'new-file' : 'edit')}<span class="p">${esc(f.path)}</span><span class="chip">${f.kind === 'new' ? 'New' : 'Changed'}</span>
      <span class="plus">${f.added ? `+${f.added}` : ''}</span>${f.removed ? `<span class="minus">−${f.removed}</span>` : ''}</button></li>`).join('');
    const pkgs = (r.packages || []).map((p) => card(`This adds the ${esc(p)} package.`, '', 'package', 'plain')).join('');
    const notes = [...[isCrud(item) ? crudShows() : '', ...(isBlk(item) ? blkNotes() : [])].filter(Boolean).map((w) => ['info', w]), ...(r.warnings || []).map((w) => ['warning', w])];
    const notesHtml = notes.length ? `<div class="card2 plain notes">${notes.map(([ic, w]) => `<div class="nl">${icon(ic, 'ic')}<span>${md(w)}</span></div>`).join('')}</div>` : '';
    const stale = r.stale ? card('Nothing was written. A file changed after the review, so izzy looked again. These are the changes now.', '', 'refresh', 'warn') : '';
    return `<section class="review" aria-label="Review">${stale}<h2 class="title">Add ${esc(label(item))}: review the changes</h2>
      <p class="sub">${esc(intent(item))} ${n ? cap(count) : ''}</p>
      <ul class="files">${files}</ul>
      <p class="dim">Click a file to see it in the diff editor. Nothing is written until you apply.</p>
      ${pkgs}${notesHtml}
      <div class="buttons">${btn('apply', 'Apply')}${btn('back', 'Back to Settings', true)}${btn('discard', 'Discard', true)}</div>
      <details class="izcmd" open><summary>izzy command</summary><div class="cmdline"><span class="cmd">${cmdHtml(commands[K(item)] || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy the izzy command" title="Copy the izzy command"></vscode-icon></div></details></section>`;
  }

  /** "izzy created Components/Pages/Invoices.razor and added its link to NavMenu.razor." */
  function didText(p) {
    const navFiles = p.changed.filter((f) => /nav|layout/i.test(base(f)) && (p.izzy?.Nav === true || (isCrud(item) && p.izzy?.Nav !== false))).slice(0, 1);
    const others = p.changed.filter((f) => !navFiles.includes(f));
    const parts = [p.created.length ? `created ${filesText(p.created)}` : '', navFiles.length ? `added its link to ${base(navFiles[0])}` : '', others.length ? `changed ${andList(others.map(base))}` : ''].filter(Boolean);
    return parts.length ? `izzy ${andList(parts)}.` : `${p.what}.`;
  }

  function appliedHtml(p) {
    const main = p.created.find((f) => f.endsWith('.razor')) || p.created[0];
    const v = p.izzy || {};
    let head, next = '', extra = '';
    if (isTpl(item)) {
      ({ head, next, extra } = tplApplied(p));
    } else if (isBlk(item)) {
      ({ head, next, extra } = blkApplied(p));
    } else if (isPage(item)) {
      head = `Added ${esc(p.label)} at ${esc(p.route)}.`;
      const navFile = p.changed.find((f) => /nav|layout/i.test(base(f)));
      next = `${btn('previewIt', `${icon('preview')} Preview It`)}${isLay(item) ? `<vscode-button secondary data-open="${esc(main)}">Open ${esc(base(main))}</vscode-button>` : ''}${btn('siteMap', 'Show in Site Map', true)}${navFile && v.Nav ? `<vscode-button secondary data-open="${esc(navFile)}">Open ${esc(base(navFile))}</vscode-button>` : ''}`;
      if (isLay(item)) { extra = card('<b>Yours to finish.</b> Replace each <span class="mono">&lt;Skeleton&gt;</span> in the page with your content.', '', 'edit', 'plain'); }
    } else if (item === 'razor') {
      head = `Added ${esc(String(p.values.Name || '').trim())}.`;
    } else if (v.Models) {
      head = `Added CRUD for ${esc(andList(v.Models))}.`;
      next = btn('siteMap', 'Show in Site Map', true);
    } else if (v.Part) {
      const what = { List: `the ${p.plural} list at ${p.route}`, Details: `a ${p.one}’s page at ${p.route}/{id}`, Form: `the ${p.one} form at ${p.route}/new` }[v.Part];
      head = `Added ${esc(what)}.`;
      const names = { List: 'Add the List', Details: `Add a ${p.one}’s Page`, Form: 'Add the Form' };
      const rest = Object.keys(names).filter((x) => x !== v.Part);
      const missing = { List: `a ${p.one}’s page and to the form`, Details: 'the list and to the form', Form: `the list and to a ${p.one}’s page` }[v.Part];
      extra = card(`<b>Two pages aren’t made yet.</b> The ${v.Part === 'List' ? 'list' : v.Part === 'Details' ? 'page' : 'form'} links to ${esc(missing)}; each link is a TODO comment until that page exists. The buttons below set up the others, with every other setting kept.`);
      next = `${v.Part !== 'Form' ? btn('previewIt', `${icon('preview')} Preview ${esc(v.Part === 'List' ? p.route : `${p.route}/{id}`)}`) : ''}${rest.map((x) => `<vscode-button secondary data-nextpart="${x}">${esc(names[x])}</vscode-button>`).join('')}`;
    } else {
      head = `Added CRUD for ${esc(v.Model || '')} at ${esc(p.route)}.`;
      next = `${btn('previewIt', `${icon('preview')} Preview ${esc(p.route)}`)}${btn('siteMap', 'Show in Site Map', true)}`;
    }
    return `${card(`<b>${head}</b> ${esc(isBlk(item) ? blkDid(p) : didText(p))}`, btn('undo', `${icon('discard')} Undo`, true) + btn('build', 'Build the App', true), 'pass', 'ok')}${extra}
      ${next ? `<h3 class="next">Next</h3><div class="buttons">${next}</div>` : ''}
      <p><button class="link" id="another">Add Another…</button></p>`;
  }

  function refusedHtml(p) {
    return card(`<b>izzy didn’t add ${esc(label(item))}.</b> ${p.message ? `“${esc(p.message)}”` : 'izzy stopped before it finished. Nothing was written.'}`,
      btn('back', 'Back to Settings', false) + btn('output', 'Show izzy’s Output', true), 'error', 'err');
  }

  // ------------------------------------------------------------ typing, clicking

  let sendTimer;
  /** The values to the IDE: izzy's command back at once, what it would make once the name is right. */
  function send() {
    if (!view?.settings?.[item]) { return; }
    clearTimeout(sendTimer);
    const i = item;
    sendTimer = setTimeout(() => {
      const ok = ready();
      if (ok) { summary[K(i)] = 'asking'; }
      host.postMessage({ type: 'values', item: i, values: izzyValues(i), preview: ok });
      barLine();
    }, 120);
    barLine();
  }

  /** The Title field shows izzy's title for the name typed, once its preview has said it. */
  function titleFollows() {
    const s = summary[pg()], v = izzyValues(pg());
    if (s && typeof s === 'object' && !s.error && s.key === JSON.stringify(v) && v.Name && !v.Title) { titles[v.Name] = String(s.settings?.Title || ''); }
    IzzyFields.follow(document.querySelector('vscode-textfield[data-f="Title"]'), autoTitle());
  }

  /** CRUD's Address line, when izzy's preview comes back: its refusal of a taken address, else the usual note. */
  function crudRouteLine() {
    const r = crudRoute();
    // With several, another model's address problem is under the list.
    lines({ Route: `CRUD Pages also uses ${r}/{id} and ${r}/new.`, ...($('under-Model') ? { Model: modelHelp() } : {}) });
    barLine();
  }

  /** After typing: the lines under the fields, the placeholders that follow the name, the bar; the fields stay as they are. */
  function refresh() {
    if (!view?.settings?.[item] || phase[K(item)]?.kind && phase[K(item)].kind !== 'undone') { return; }
    if (isCrud(item)) {
      send(); crudRouteLine(); listLines();
      const ds = $('moreSum'); if (ds) { ds.textContent = detailsSum(); }
      const tm = tabModel();
      const tb = tm && several() && [...document.querySelectorAll('.mtabs [data-tab]')].find((b) => b.dataset.tab === tm);
      if (tb) { tb.innerHTML = `${esc(tm)}${tabMark(tm)}`; }
      const wn = $('wordsNote'); if (wn && tm) { wn.textContent = wordsNote(wordOf(tm, 'Singular'), wordOf(tm, 'Plural')); }
      return;
    }
    if (isBlk(item)) { blkRefresh(); return; }
    const p = problems();
    const notes = {
      page: { Name: 'The page’s file and class get this name.', Route: routeNote(), ...PAGE_NOTES },
      razor: { Name: `Pages use the component by its name, like <${name() && !p.Name ? name() : 'ContactCard'} />.`, Parameters: (E('razor').Parameters || []).length ? '' : 'Parameters are values a page passes in, like Title or Count.' },
    }[isPage(item) ? 'page' : item] || {};
    lines(notes);
    if (isPage(item)) { IzzyFields.follow(document.querySelector('vscode-textfield[data-f="Route"]'), autoRoute()); titleFollows(); }
    if (item === 'razor') {
      const tag = name() && !p.Name ? name() : 'ContactCard';
      const set = (id, t) => { const x = $(id); if (x) { x.textContent = t; } };
      set('note-ChildContent', `The component gets a ChildContent parameter: <${tag}>…</${tag}>`);
      set('note-CodeBehind', `${tag}.razor.cs`);
      set('note-Css', `${tag}.razor.css, scoped to this component`);
    }
    send();
  }

  // A type typed into a parameter's combobox is kept as it reads when nothing in its list is highlighted: on Enter
  // (which would otherwise empty it) and on leaving it (which would drop it). An entry it matches is picked instead.
  const typedType = (sel) => String(sel.shadowRoot?.querySelector('.combobox-input')?.value || '').trim();
  function keepTyped(sel, typed) {
    const match = [...sel.querySelectorAll('vscode-option:not([data-heading])')].find((o) => o.getAttribute('value').toLowerCase() === typed.toLowerCase());
    const value = match ? match.getAttribute('value') : typed;
    if (!match) { const o = document.createElement('vscode-option'); o.setAttribute('value', typed); o.textContent = typed; sel.append(o); }
    sel.open = false;
    setTimeout(() => { sel.value = value; setParam(Number(sel.dataset.ptype), 'type', value); }, 0);
  }
  function setParam(i, part, value) {
    const list = E('razor').Parameters || [];
    if (!list[i]) { return; }
    list[i][part] = value;
    refresh();
  }

  function review() {
    if (isCmp(item)) { cmpInsert(); return; }
    if (phase[K(item)] && phase[K(item)].kind !== 'undone') { return; }
    if (!canAdd()) { if (askable) { IzzyFields.press(); } return; }
    phase[K(item)] = 'preparing';
    render();
    host.postMessage({ type: 'review', item, values: izzyValues(item) });
  }

  // ------------------------------------------------------------ pictures ready before their page shows
  // A page or block's picture is 1280 x 800 (2560 wide at 2x), decoded off the main thread: drawn into a new page at once,
  // its frame stayed empty for 60 ms or more, even from the cache, and the page flashed (Israel). So a pick from the list
  // waits for its picture (at most PIC_WAIT), and the list's pictures are fetched and decoded in the background.
  const PIC_WAIT = 400;
  const warmed = new Map();
  const lightTheme = () => document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light');
  /** The picture an item opens on: the screen picked last, else the first, else izzy's picture. */
  function picOf(id) {
    const t = tplOf(id) || blkOf(id);
    if (!t) { return undefined; }
    const screens = t.screens || [];
    return screens[Math.min(Number(TV(t.id).Shot || 0), Math.max(0, screens.length - 1))] || (isBlk(id) && lookPic(t)) || t.picture || undefined;
  }
  /** Fetches and decodes a picture as the page will draw it (the IDE's theme, 1x or 2x); kept, so it stays decoded. */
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
  /** The listed items' pictures, one at a time, once the page is idle. */
  let warming = false;
  function warmList() {
    if (warming) { return; }
    const thumb = (sc) => ({ light: lightTheme() ? sc.thumb : sc.thumbDark || sc.thumb });
    const queue = listed().flatMap((x) => [picOf(x.id), ...((tplOf(x.id) || blkOf(x.id))?.screens || []).map(thumb)]).filter(Boolean);
    if (!queue.length) { return; }
    warming = true;
    const next = () => { const p = queue.shift(); if (!p) { warming = false; return; } warmPic(p).then(() => setTimeout(next, 50)); };
    setTimeout(next, 300);
  }
  let choosing = 0;
  /** A pick from the list: the row shows picked at once, the page once its picture is ready. */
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
    // Every page layout has the same settings: what's typed stays as another one is tried.
    if (isLay(id) && isLay(item) && id !== item && !phase[item] && !phase[id]) { edits[id] = { ...E(item) }; }
    item = id; keep();
    host.postMessage({ type: 'item', item });
    if (isCmp(item)) { cmpDone = null; optFilter = ''; askCmp(item.slice(4)); render(); cmpSend(); return; }
    if (phase[K(item)]?.kind === 'undone') { delete phase[K(item)]; }
    if (isCrud(item)) { delete C().Switched; itemPicked(); }
    render(); send();
  }

  /** The list's items and filters. Typing in the filter draws the items only, so the field keeps the focus. */
  function wireItems() {
    for (const b of document.querySelectorAll('[data-item]')) {
      b.addEventListener('click', () => chooseFromList(b.dataset.item, b));
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') { return; }
        e.preventDefault();
        const all = [...document.querySelectorAll('[data-item]')];
        const to = all[(all.indexOf(b) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length];
        to.click();
        to.scrollIntoView({ block: 'nearest' });
      });
    }
    $('clearFilter')?.addEventListener('click', () => { listFilter = ''; listTag = ''; keep(); render(); $('listFilter')?.focus(); });
  }
  function wireList() {
    wireItems();
    $('listFilter')?.addEventListener('input', (e) => { listFilter = String(e.composedPath()[0].value ?? ''); const el = $('items'); if (el) { el.innerHTML = listHtml(); wireItems(); } });
    for (const id of ['listTag', 'pickTag']) { $(id)?.addEventListener('change', () => { listTag = $(id).value; keep(); render(); $(id)?.focus(); }); }
  }

  function after() {
    $('pick')?.addEventListener('change', () => chooseFromList($('pick').value));
    const main = $('main');
    main?.addEventListener('input', (e) => {
      const path0 = e.composedPath()[0];
      const pn = e.target.closest?.('[data-pname]');
      if (pn) { setParam(Number(pn.dataset.pname), 'name', String(path0.value ?? pn.value ?? '')); return; }
      const el = e.target.closest?.('vscode-textfield[data-f], vscode-textarea[data-f]');
      if (!el) { return; }
      const typed = String(path0.value ?? el.value ?? '');
      if (!(isCrud(item) && setWord(el.dataset.f, typed))) { E(item)[el.dataset.f] = typed; }
      refresh();
    });
    main?.addEventListener('change', (e) => {
      const pt = e.target.closest?.('[data-ptype]');
      if (pt) { if (pt.value) { setParam(Number(pt.dataset.ptype), 'type', pt.value); } return; }
      const el = e.target.closest?.('[data-f]');
      if (!el || el.tagName === 'VSCODE-TEXTFIELD' || el.tagName === 'VSCODE-TEXTAREA' || !el.dataset.f) { return; }
      const n = el.dataset.f;
      E(item)[n] = el.tagName === 'VSCODE-CHECKBOX' ? el.checked : String(el.value);
      // Replacing a footer is said for one layout, not the next one picked.
      if (isBlk(item) && n === 'Into') { delete E(item).Overwrite; }
      // What depends on it shows or hides (the item template, the store's connection, the access note): drawn again, the focus kept.
      if (isCrud(item) || isBlk(item) || ['TypeParam', 'Access', 'Mode', 'CodeBehind', 'Css'].includes(n)) {
        if (n === 'TypeParam' && !el.checked) { E('razor').ItemTemplate = false; }
        again(`[data-f="${n}"]`); return;
      }
      refresh();
    });
    main?.addEventListener('keydown', (e) => {
      const sel = (e.key === 'Enter' || e.key === 'Tab') && e.target.closest?.('[data-ptype]');
      if (sel && !sel.shadowRoot?.querySelector('li.active')) {
        const typed = typedType(sel);
        if (typed && typed !== sel.value) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } keepTyped(sel, typed); return; }
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); review(); }
    }, true);
    main?.addEventListener('focusout', (e) => {
      const sel = e.target.closest?.('[data-ptype]');
      if (!sel || sel.contains(e.relatedTarget)) { return; }
      const typed = typedType(sel);
      if (typed && typed !== sel.value) { keepTyped(sel, typed); }
    });
    main?.addEventListener('click', (e) => {
      const fix = e.target.closest?.('[data-fix]');
      if (fix) { E(item)[fix.dataset.fix] = fix.dataset.to; render(); send(); document.querySelector(`[data-f="${fix.dataset.fix}"]`)?.focus(); return; }
      const del = e.target.closest?.('[data-pdel]');
      if (del) { E('razor').Parameters.splice(Number(del.dataset.pdel), 1); render(); send(); ($('addParam'))?.focus(); }
    });
    $('addParam')?.addEventListener('click', () => {
      (E('razor').Parameters ??= []).push({ name: '', type: 'string' });
      render(); send();
      const all = document.querySelectorAll('[data-pname]');
      setTimeout(() => all[all.length - 1]?.focus(), 0);
    });
    // Elements' dropdowns drawn in a closed More settings show no value when it opens: drawn again, open.
    $('more')?.addEventListener('toggle', () => {
      const was = moreOpen.has(K(item));
      if ($('more').open) { moreOpen.add(K(item)); } else { moreOpen.delete(K(item)); }
      keep();
      if ($('more').open && !was) { render(); document.querySelector('#more > summary')?.focus(); }
    });
    for (const b of document.querySelectorAll('[data-browse]')) {
      b.addEventListener('click', () => host.postMessage({ type: 'browse', item, field: b.dataset.browse, value: b.dataset.browse === 'FolderPath' ? dir(folderPath()) : String(valueOf(item, b.dataset.browse) || '') }));
    }
    $('review')?.addEventListener('click', review);
    if (!isCmp(item)) { $('copy')?.addEventListener('click', () => host.postMessage({ type: 'copy', item, values: izzyValues(item) })); }
    $('apply')?.addEventListener('click', () => host.postMessage({ type: 'decide', apply: true }));
    $('back')?.addEventListener('click', () => {
      if (phase[K(item)]?.kind === 'review') { host.postMessage({ type: 'decide', apply: false }); } else { delete phase[K(item)]; render(); send(); }
    });
    // Discard: the review goes and so does what was typed.
    $('discard')?.addEventListener('click', () => { phase[K(item)] = 'discarded'; host.postMessage({ type: 'decide', apply: false }); });
    $('undo')?.addEventListener('click', () => host.postMessage({ type: 'undo' }));
    $('build')?.addEventListener('click', () => host.postMessage({ type: 'build' }));
    $('output')?.addEventListener('click', () => host.postMessage({ type: 'output' }));
    $('restore')?.addEventListener('click', () => { const p = phase[K(item)]; edits[K(item)] = { ...(p.before || {}) }; delete phase[K(item)]; render(); send(); });
    $('another')?.addEventListener('click', () => { edits[K(item)] = {}; delete phase[K(item)]; render(); send(); document.querySelector('[data-f="Name"]')?.focus(); });
    const ap = phase[K(item)];
    const main0 = ap?.file || ap?.created?.find((f) => f.endsWith('.razor'));
    $('previewIt')?.addEventListener('click', () => host.postMessage({ type: 'preview', path: main0, address: ap.route }));
    $('siteMap')?.addEventListener('click', () => host.postMessage({ type: 'siteMap', path: main0 }));
    for (const b of document.querySelectorAll('[data-open]')) { b.addEventListener('click', () => host.postMessage({ type: 'openFile', path: b.dataset.open })); }
    for (const b of document.querySelectorAll('[data-diff]')) { b.addEventListener('click', () => host.postMessage({ type: 'openDiff', path: b.dataset.diff })); }
    // The gates' buttons, on every item.
    $('signIn')?.addEventListener('click', () => host.postMessage({ type: 'signIn' }));
    $('signUp')?.addEventListener('click', () => host.postMessage({ type: 'signUp' }));
    $('getPro')?.addEventListener('click', () => host.postMessage({ type: 'getPro' }));
    wireCrud();
    wireTemplates();
    wireBlocks();
    wireComponents();
    wireLinks();
    for (const b of document.querySelectorAll('[data-copytext]')) { b.addEventListener('click', () => host.postMessage({ type: 'copyText', text: b.dataset.copytext })); }
    for (const b of document.querySelectorAll('[data-tagain]')) { b.addEventListener('click', () => { delete phase[K(item)]; render(); send(); }); }
    for (const b of document.querySelectorAll('[data-goitem]')) { b.addEventListener('click', () => choose(b.dataset.goitem)); }
    for (const b of document.querySelectorAll('[data-configure]')) { b.addEventListener('click', () => host.postMessage({ type: 'configure', tab: b.dataset.configure })); }
    for (const b of document.querySelectorAll('[data-docs]')) { b.addEventListener('click', () => host.postMessage({ type: 'docs', url: b.dataset.docs })); }
    wireList();
    IzzyIcons.refresh();
    barLine();
    // The name first, ready to type.
    // Not on a page layout: its picture comes first, and the field below it would scroll it away.
    if (!isLay(item) && (!phase[K(item)] || phase[K(item)].kind === 'undone')) { const nf = document.querySelector('[data-f="Name"]'); if (nf && !name()) { setTimeout(() => nf.focus(), 0); } }
  }

  // The 600 frames: the list becomes a picker and some settings fold into More settings.
  new ResizeObserver(() => { const n = window.innerWidth <= 600; if (n !== narrow) { narrow = n; if (view) { render(); } } }).observe(document.body);

  // CRUD's Icon (Details): the picker shows the pick in its field; only what's sent and the lines that say it change.
  IzzyIcons.start({
    ask: () => host.postMessage({ type: 'icons' }),
    pick: (n, v) => { if (several()) { per('micons')[tabModel()] = v; } else { C()[n] = v; } refresh(); },
  });
  IzzyFields.start({
    key: () => K(item),
    required: () => (!view?.settings?.[item] || (phase[K(item)] && phase[K(item)].kind !== 'undone') ? [] : required()),
    wrong: () => Object.keys(view?.settings?.[item] ? problems() : {}).map((n) => ({ name: n, label: labelOf(n) })),
    changed: () => { lines(); barLine(); },
    // More settings and Details draw again as they open.
    open: (d) => { if (d.id === 'more') { moreOpen.add(K(item)); keep(); render(); } else { d.open = true; } },
  });
  host.postMessage({ type: 'ready' });
})();
