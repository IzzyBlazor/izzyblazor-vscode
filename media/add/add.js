// The Add page: every way of adding something, down the side, and the picked item's settings from izzy. Review
// Changes turns it into the review; after Apply it says what changed with Undo and the next steps. Shared-ready: it
// knows izzy's settings and the messages it sends the IDE (see addPage.ts), nothing about VS Code beyond
// acquireVsCodeApi, which the other IDEs' hosts provide the same way.
(() => {
  const host = acquireVsCodeApi();
  const saved = host.getState() || {};
  let view = null;
  let item = saved.item || 'page';
  /** Per item: what the person typed, kept until applied or discarded (Parameters: a list of { name, type }). */
  const edits = {};
  const E = (i) => (edits[i] ??= {});
  /**
   * Per item, where it is: undefined (the settings), 'preparing' (izzy works out the changes), a review, applied,
   * refused, or undone. `before`: the settings as they were, for Back to the Settings after Undo.
   */
  const phase = {};
  const commands = {};
  /** Per item: what izzy would make for the values last sent (`key`), or 'asking'. */
  const summary = {};
  /** More settings open, per item. */
  const moreOpen = new Set(saved.more || []);
  const infoOpen = new Set();

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = (name, cls = '') => `<vscode-icon name="${name}" class="${cls}"></vscode-icon>`;
  const cmdHtml = (text) => (!text ? '' : String(text).split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' '));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const base = (p) => String(p).split('/').pop();
  const btn = (id, label, secondary, extra = '') => `<vscode-button id="${id}" ${secondary ? 'secondary' : ''} ${extra}>${label}</vscode-button>`;
  const keep = () => host.setState({ item, more: [...moreOpen] });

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

  // ------------------------------------------------------------ the items' settings: izzy's, shown the item's way

  const MODES = { Static: 'Static', Server: 'Interactive Server', WebAssembly: 'Interactive WebAssembly', Auto: 'Interactive Auto' };
  const ITEMS = {
    page: {
      what: 'page',
      top: ['Name', 'Route', 'Mode', 'Layout', 'Nav', 'Access'],
      more: ['Folder'],
      overlay: () => ({
        Name: { placeholder: 'InvoiceList' },
        Route: { label: 'Address', placeholder: routeOf() || 'Made from the name' },
        Mode: { label: 'Render mode', titles: izzyOf('page').Mode?.enum?.map((m) => MODES[m] || m), info: izzyOf('page').Mode?.description },
        Nav: { label: 'Add a link to the navigation', help: view?.app && !view.app.nav ? 'This app has no navigation menu for the link.' : '' },
        Access: { label: 'Who may open it' },
        Folder: { browse: true, placeholder: usualFolder(izzyOf('page').Folder) },
      }),
      // Layout and who may open it are choices only when the app has them.
      hidden: (n) => (n === 'Layout' && !(view?.app?.layouts?.length > 1)) || (n === 'Access' && !view?.app?.signIn),
      defaults: () => ({ Nav: !!view?.app?.nav }),
    },
    razor: {
      what: 'component',
      top: ['Name', 'Parameters'],
      groups: [{ title: 'What it takes', fields: ['ChildContent', 'TypeParam', 'ItemTemplate'] }, { title: 'Its files', fields: ['CodeBehind', 'Css'] }],
      more: ['Folder'],
      overlay: () => {
        const n = name() || 'ContactCard';
        return {
          Name: { placeholder: 'ContactCard', help: name() && !problems().Name ? `Used as its tag: <${name()} />` : '' },
          ChildContent: { label: 'Content between its tags', help: `A ChildContent parameter: <${n}>…</${n}>` },
          TypeParam: { label: 'A type parameter', placeholder: 'TItem', help: 'For a component that works with any type. Two with a comma.' },
          ItemTemplate: { label: 'An item template', help: typeParams().length ? `Shows each of an Items list with a template the page passes in.` : 'Needs a type parameter.', disabled: !typeParams().length },
          CodeBehind: { label: 'C# in a code-behind file', help: `${n}.razor.cs` },
          Css: { label: 'Its own CSS file', help: `${n}.razor.css, scoped to this component` },
          Folder: { browse: true, placeholder: usualFolder(izzyOf('razor').Folder) },
        };
      },
      hidden: () => false,
      defaults: () => ({}),
    },
  };
  const izzyOf = (i) => view?.settings?.[i] || {};
  const name = () => String(E(item).Name ?? '').trim();
  const typeParams = () => String(E('razor').TypeParam ?? '').split(',').map((t) => t.trim()).filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t));
  /** The page's address as izzy will make it: the one typed, else from the name. */
  const routeOf = () => {
    const typed = String(E('page').Route ?? '').trim();
    const n = String(E('page').Name ?? '').trim();
    return typed ? '/' + typed.replace(/^\/+/, '') : n ? '/' + kebabRoute(n) : '';
  };

  /** A field's value as shown: typed, else the item's default, else izzy's. */
  function valueOf(i, n) {
    const s = izzyOf(i)[n] || {};
    if (n in E(i)) { return E(i)[n]; }
    const d = ITEMS[i].defaults();
    if (n in d) { return d[n]; }
    return s.type === 'array' ? [] : s.default ?? '';
  }

  /** The values izzy gets: what's set, by izzy's names; a parameter as Name:type (a name alone is a string). */
  function izzyValues(i) {
    const out = {};
    for (const [n, s] of Object.entries(izzyOf(i))) {
      if (ITEMS[i].hidden(n)) { continue; }
      const v = valueOf(i, n);
      if (n === 'Parameters' && Array.isArray(v)) {
        const list = v.filter((p) => p.name.trim()).map((p) => (p.type.trim() && p.type.trim() !== 'string' ? `${p.name.trim()}:${p.type.trim()}` : p.name.trim()));
        if (list.length) { out[n] = list; }
        continue;
      }
      if (s.type === 'boolean') { if (v === true || v === 'true') { out[n] = true; } continue; }
      const t = String(v ?? '').trim();
      if (t && t !== String(s.default ?? '')) { out[n] = n === 'Route' ? t.replace(/^\/+/, '') : t; }
    }
    return out;
  }

  /** What's wrong, by field, said as typed; Name's fix is the name the words were meant as. */
  function problems() {
    const p = {};
    const n = String(E(item).Name ?? '').trim();
    if (n && !PASCAL.test(n)) {
      const fix = pascal(n);
      p.Name = /^[0-9]/.test(n) ? { text: 'A C# name starts with a letter.' }
        : /[^A-Za-z0-9_]/.test(n) ? { text: `A C# name has no spaces or punctuation.`, fix: PASCAL.test(fix) ? fix : '' }
        : { text: 'A C# name starts with a capital letter.', fix: PASCAL.test(fix) ? fix : '' };
    }
    const folder = String(E(item).Folder ?? '').trim();
    if (folder && (/^([A-Za-z]:|[\\/])/.test(folder) || /(^|[\\/])\.\.([\\/]|$)/.test(folder))) { p.Folder = { text: 'Choose a folder inside the app.' }; }
    if (item === 'page') {
      const typed = String(E('page').Route ?? '').trim();
      if (/\s/.test(typed)) { p.Route = { text: 'An address has no spaces.' }; }
      const at = routeOf();
      const taken = at && view?.app?.routes?.find((r) => plainAddress(r.address) === plainAddress(at));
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
      const tp = String(E('razor').TypeParam ?? '').trim();
      if (tp && !/^[A-Za-z_][A-Za-z0-9_]*(\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*$/.test(tp)) { p.TypeParam = { text: 'Like TItem, or TItem, TKey.' }; }
    }
    return p;
  }
  const ready = () => !!name() && !Object.keys(problems()).length && !view?.errors?.[item] && !!view?.settings?.[item];

  // ------------------------------------------------------------ messages from the IDE

  window.addEventListener('message', (e) => {
    const m = e.data;
    switch (m.type) {
      case 'state': view = m.view; render(); send(); break;
      case 'app': if (view) { view.app = m.app; refresh(); } break;
      case 'item': {
        item = m.item; keep();
        if (m.initial) { Object.assign(E(item), m.initial); }
        if (phase[item] && phase[item].kind !== 'review' && phase[item] !== 'preparing') { delete phase[item]; }
        render(); send(); break;
      }
      case 'command': commands[m.item] = m.text; if (m.item === item && $('cmd')) { $('cmd').innerHTML = cmdHtml(m.text); } break;
      case 'summary': if (m.key === JSON.stringify(izzyValues(m.item))) { summary[m.item] = m; if (m.item === item) { barLine(); } } break;
      case 'preparing': phase[m.item] = 'preparing'; render(); break;
      case 'review': phase[m.item] = { kind: 'review', ...m }; render(); break;
      case 'reviewEnd': if (phase[m.item] === 'discarded') { edits[m.item] = {}; } delete phase[m.item]; render(); send(); break;
      case 'refused': phase[m.item] = { kind: 'refused', message: m.message }; render(); break;
      case 'applied': {
        phase[m.item] = { kind: 'applied', what: m.what, created: m.created, values: { ...E(m.item) }, label: label(m.item), route: m.item === 'page' ? plainAddress(routeOf()) : '' };
        // Applied: the next one starts empty; Undo can bring these back.
        edits[m.item] = {};
        render(); break;
      }
      case 'undone': {
        const p = phase[item];
        if (p?.kind === 'applied') { phase[item] = m.done ? { kind: 'undone', label: p.label, created: p.created, before: p.values } : p; }
        render(); break;
      }
      case 'browsed': if (m.item === item) { E(item)[m.field] = m.value; render(); send(); } break;
    }
  });

  /** "the page Invoices". */
  const label = (i) => `the ${ITEMS[i].what} ${String(E(i).Name ?? '').trim()}`;

  // ------------------------------------------------------------ the page

  function render() {
    const app = $('app');
    app.removeAttribute('aria-busy');
    const items = view?.items || [];
    const groups = [...new Set(items.map((x) => x.group))];
    const list = groups.map((g) => `<div class="grp">${esc(g)}</div>${items.filter((x) => x.group === g).map((x) => `<button class="item" role="option" data-item="${x.id}" aria-selected="${x.id === item}">${icon(x.icon, 'ic')}<span><span class="name">${esc(x.title)}</span><span class="rule">${esc(x.summary)}</span></span></button>`).join('')}`).join('');
    const pick = `<vscode-single-select id="pick" aria-label="What to add">${items.map((x) => `<vscode-option value="${x.id}" ${x.id === item ? 'selected' : ''}>${esc(x.title)}</vscode-option>`).join('')}</vscode-single-select>`;
    app.innerHTML = `<header class="top"><h1>Add · ${esc(view?.name || '')}</h1></header>
      <div class="addcols"><nav class="list" role="listbox" aria-label="What to add">${list}</nav>
      <main id="main"><div class="picker">${pick}</div>${body()}</main></div>`;
    after();
  }

  function body() {
    const it = view?.items?.find((x) => x.id === item);
    if (!it) { return ''; }
    const p = phase[item];
    if (p === 'preparing') { return `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>izzy is working out the changes…</span></div>`; }
    if (p?.kind === 'review') { return reviewHtml(p); }
    if (p?.kind === 'applied') { return appliedHtml(p); }
    if (p?.kind === 'refused') { return refusedHtml(p); }
    const head = `<h2 class="title">${esc(it.title)}</h2><p class="sub dim">${esc(it.summary)}</p>`;
    const undone = p?.kind === 'undone' ? status('none', 'discard', `Undid “Add ${esc(p.label)}”. ${p.created?.length ? `Removed ${esc(andList(p.created.map(base)))}.` : ''}`,
      btn('restore', 'Back to the Settings, as They Were', true)) : '';
    if (view.errors?.[item]) { return head + status('err', 'error', `<b>izzy couldn’t give the settings.</b> ${esc(view.errors[item])}`, btn('output', 'Show izzy’s Output', true)); }
    if (!view.settings?.[item]) { return head + `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>Asking izzy for the settings…</span></div>`; }
    return `${head}${undone}<div class="form" data-form>${formHtml()}</div>${barHtml()}`;
  }

  function status(kind, ic, html, acts = '') {
    return `<div class="status ${kind}">${icon(ic, 'ic')}<div class="msg">${html}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
  }

  // ------------------------------------------------------------ the settings

  function formHtml() {
    const def = ITEMS[item];
    const props = izzyOf(item);
    const ov = def.overlay();
    const known = new Set([...def.top, ...(def.groups || []).flatMap((g) => g.fields), ...def.more]);
    // A setting izzy has that this page doesn't place yet goes under More settings, so nothing izzy offers is lost.
    const more = [...def.more, ...Object.keys(props).filter((n) => !known.has(n))].filter((n) => props[n] && !props[n]['x-hidden'] && !def.hidden(n));
    const top = def.top.filter((n) => props[n] && !def.hidden(n)).map((n) => field(n, props[n], ov[n])).join('');
    const groups = (def.groups || []).map((g) => {
      const fs = g.fields.filter((n) => props[n]);
      return fs.length ? `<fieldset class="grpf"><legend>${esc(g.title)}</legend>${fs.map((n) => field(n, props[n], ov[n])).join('')}</fieldset>` : '';
    }).join('');
    const shown = more.map((n) => {
      const v = valueOf(item, n), o = ov[n] || {};
      const lab = o.label || props[n].title || n;
      return props[n].type === 'boolean' ? (v === true || v === 'true' ? lab : '') : `${lab}: ${v || o.placeholder || 'izzy’s usual'}`;
    }).filter(Boolean);
    const open = moreOpen.has(item) || more.some((n) => problems()[n]);
    const moreHtml = more.length ? `<details class="more" id="more" ${open ? 'open' : ''}><summary><span class="mt">More settings</span><span class="dim" id="moreSum">${esc(shown.join(' · '))}</span></summary>
      ${more.map((n) => field(n, props[n], ov[n])).join('')}</details>` : '';
    return top + groups + moreHtml;
  }

  function field(n, s, o = {}) {
    const v = valueOf(item, n);
    const lab = o.label || s.title || n;
    const bad = problems()[n];
    let control;
    if (n === 'Parameters') { return paramsHtml(s, bad); }
    if (n === 'Layout') {
      control = select(n, lab, [['', 'The app’s default'], ...view.app.layouts.map((l) => [l, l])], v);
    } else if (n === 'Access') {
      control = select(n, lab, [['', 'The app’s default'], ['Everyone', 'Everyone'], ['Authenticated', 'Anyone signed in'], ...view.app.policies.map((p) => [p, `The ${p} policy`])], v);
    } else if (s.enum) {
      const titles = o.titles || s['x-enum-titles'] || [];
      control = select(n, lab, s.enum.map((x, i) => [x, titles[i] || x]), v);
    } else if (s.type === 'boolean') {
      control = `<vscode-checkbox data-f="${esc(n)}" label="${esc(lab)}" ${v === true || v === 'true' ? 'checked' : ''} ${o.disabled ? 'disabled' : ''}></vscode-checkbox>`;
    } else {
      control = `<vscode-textfield data-f="${esc(n)}" value="${esc(v)}" placeholder="${esc(o.placeholder || '')}" aria-label="${esc(lab)}" ${bad ? 'invalid' : ''}></vscode-textfield>`;
      if (o.browse) { control = `<div class="withbtn">${control}<vscode-button secondary data-browse="${esc(n)}">Browse…</vscode-button></div>`; }
    }
    const key = `${item}.${n}`, open = infoOpen.has(key);
    const tip = o.info ? `<vscode-icon name="info" action-icon data-info="${esc(key)}" title="${esc(o.info)}" label="About ${esc(lab)}" aria-expanded="${open}"></vscode-icon>` : '';
    const head = s.type === 'boolean' ? `<div class="lab">${control}${tip}</div>` : `<div class="lab"><vscode-label>${esc(lab)}</vscode-label>${tip}</div>${control}`;
    const info = o.info ? `<p class="help more" id="info-${esc(key)}" ${open ? '' : 'hidden'}>${esc(o.info)}</p>` : '';
    return `<div class="f ${s.type === 'boolean' ? 'bool' : ''} ${o.disabled ? 'off' : ''}" data-field="${esc(n)}">${head}
      <p class="help" id="help-${esc(n)}" ${o.help ? '' : 'hidden'}>${esc(o.help || '')}</p>${badHtml(n, bad)}${info}</div>`;
  }

  const select = (n, lab, opts, v) => `<vscode-single-select data-f="${esc(n)}" aria-label="${esc(lab)}">${opts.map(([val, t]) => `<vscode-option value="${esc(val)}" ${String(v) === val ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}</vscode-single-select>`;
  const badHtml = (n, bad) => `<p class="bad" id="bad-${esc(n)}" ${bad ? '' : 'hidden'}>${bad ? `${esc(bad.text)}${bad.fix ? ` <button class="link" data-fix="${esc(n)}" data-to="${esc(bad.fix)}">Use ${esc(bad.fix)}</button>` : ''}` : ''}</p>`;

  /** Parameters: a name and a type each; the type a combobox of the app's models, the usual types and the type parameters, or anything typed. */
  function paramsHtml(s, bad) {
    const list = E('razor').Parameters || [];
    const rows = list.map((p, i) => `<div class="prow">
      <vscode-textfield data-pname="${i}" value="${esc(p.name)}" placeholder="Name" aria-label="Parameter ${i + 1} name"></vscode-textfield>
      <vscode-single-select combobox creatable filter="contains" data-ptype="${i}" aria-label="Parameter ${i + 1} type">${typeOptions(p.type)}</vscode-single-select>
      <vscode-icon name="close" action-icon data-pdel="${i}" label="Remove ${esc(p.name || 'parameter')}" title="Remove"></vscode-icon></div>`).join('');
    const head = list.length ? `<div class="prow phead dim"><span>Name</span><span>Type</span><span></span></div>` : '';
    return `<div class="f" data-field="Parameters"><div class="lab"><vscode-label>${esc(s.title || 'Parameters')}</vscode-label></div>
      ${head}${rows}<div><button class="link addp" id="addParam">${icon('add')} Add a Parameter</button></div>
      <p class="help" ${list.length ? 'hidden' : ''}>Values a page passes in, like Title or Count.</p>${badHtml('Parameters', bad)}</div>`;
  }

  /** The type list in groups: the type parameters first, then the app's models, then the usual types. */
  function typeOptions(cur) {
    const items = izzyOf('razor').Parameters?.items || {};
    const groups = [
      { heading: 'Type parameters', types: typeParams().flatMap((t) => [t, `List<${t}>`, `IEnumerable<${t}>`, `EventCallback<${t}>`]) },
      { heading: 'Your app’s models', types: items['x-app-types'] || [] },
      { heading: 'Common types', types: items['x-suggestions'] || [] },
    ].filter((g) => g.types.length);
    const all = new Set(groups.flatMap((g) => g.types));
    const c = cur || 'string';
    return groups.map((g) => `<vscode-option disabled value="" data-heading="1">${esc(g.heading)}</vscode-option>${g.types.map((t) => `<vscode-option value="${esc(t)}" ${t === c ? 'selected' : ''}>${esc(t)}</vscode-option>`).join('')}`).join('')
      + (all.has(c) ? '' : `<vscode-option value="${esc(c)}" selected>${esc(c)}</vscode-option>`);
  }

  // ------------------------------------------------------------ the bar: what izzy will make, Review Changes, the command

  function barHtml() {
    return `<div class="bar" id="bar">
      <div class="line"><span class="what" id="what"></span>${btn('review', 'Review Changes', false, ready() ? '' : 'disabled')}</div>
      <div class="cmdline"><span class="cmd" id="cmd">${cmdHtml(commands[item] || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }

  /** The bar's sentence: what's missing, or what izzy will make. */
  function barLine() {
    const el = $('what');
    if (!el) { return; }
    const bad = Object.keys(problems()).length;
    const s = summary[item];
    let html;
    if (bad) { html = `<span class="dim">Fix the ${bad === 1 ? 'setting' : `${bad} settings`} marked to see what will be created.</span>`; }
    else if (!name()) { html = `<span class="dim">Give the ${ITEMS[item].what} a name to see what it will create.</span>`; }
    else if (!s || s === 'asking' || s.key !== JSON.stringify(izzyValues(item))) { html = `<span class="dim">izzy is working it out…</span>`; }
    else if (s.error) { html = `<span class="errt">${icon('error')} ${esc(s.error)}</span>`; }
    else { html = esc(makes(s)); }
    el.innerHTML = html;
    const r = $('review');
    if (r) { if (ready()) { r.removeAttribute('disabled'); } else { r.setAttribute('disabled', ''); } }
  }

  /** "Creates Components/Pages/Invoices.razor at /invoices and adds its link to NavMenu.razor." */
  function makes(s) {
    const created = s.created || [], changed = s.changed || [];
    if (!created.length && !changed.length) { return 'Nothing to change.'; }
    const dir = (p) => p.split('/').slice(0, -1).join('/');
    const names = created.map((p, i) => (i && dir(p) === dir(created[0]) ? base(p) : p));
    let t = created.length ? `Creates ${andList(names)}` : '';
    if (item === 'page' && created.length) { t += ` at ${plainAddress(routeOf())}`; }
    const nav = item === 'page' && izzyValues('page').Nav;
    if (changed.length) { t += `${t ? ' and ' : ''}${nav ? 'adds its link to' : 'changes'} ${andList(changed.map(base))}`; }
    if (s.packages?.length) { t += `, and adds ${andList(s.packages)}`; }
    t = t.charAt(0).toUpperCase() + t.slice(1) + '.';
    if (s.conflicts?.length) { t += ` ${andList(s.conflicts.map(base))} already ${s.conflicts.length === 1 ? 'exists' : 'exist'}: the review asks before replacing ${s.conflicts.length === 1 ? 'it' : 'them'}.`; }
    return t;
  }

  /** What the review is of, in a sentence: "A page at /invoices that anyone signed in may open, with a link in the navigation." */
  function intent(i) {
    const v = izzyValues(i);
    if (i === 'page') {
      const who = v.Access === 'Everyone' ? ' that everyone may open' : v.Access === 'Authenticated' ? ' that anyone signed in may open' : v.Access ? ` behind the ${v.Access} policy` : '';
      const mode = v.Mode ? `, ${MODES[v.Mode] || v.Mode}` : '';
      return `A page at ${plainAddress(routeOf())}${who}${mode}${v.Nav ? ', with a link in the navigation' : ''}.`;
    }
    const n = (v.Parameters || []).length;
    const parts = [n ? plural(n, 'parameter', 'parameters') : '', v.ChildContent ? 'content between its tags' : '', v.TypeParam ? `a type parameter, ${v.TypeParam}` : ''].filter(Boolean);
    const files = [v.CodeBehind ? 'a code-behind file' : '', v.Css ? 'its own CSS file' : ''].filter(Boolean);
    return `A component${parts.length ? ` with ${andList(parts)}` : ''}${files.length ? `${parts.length ? ',' : ''} and ${andList(files)}` : ''}.`;
  }

  // ------------------------------------------------------------ the review, the result

  function reviewHtml(r) {
    const n = r.files.length;
    const files = r.files.map((f) => `<li><button class="file" data-diff="${esc(f.path)}" title="${f.kind === 'new' ? 'Show the new file' : 'Show the change'} beside this page">
      ${icon(f.kind === 'new' ? 'new-file' : 'diff-modified')}<span class="p">${esc(f.path)}</span><span class="kind">${f.kind === 'new' ? 'New' : 'Changed'}</span>
      ${f.added ? `<span class="plus">+${f.added}</span>` : ''}${f.removed ? `<span class="minus">−${f.removed}</span>` : ''}</button></li>`).join('');
    const pkgs = (r.packages || []).map((p) => `<li class="pkg">${icon('package')}<span>${esc(p)} added to the project</span></li>`).join('');
    const warns = r.warnings?.length ? `<ul class="warnings">${r.warnings.map((w) => `<li>${icon('warning')}<span>${esc(w)}</span></li>`).join('')}</ul>` : '';
    const stale = r.stale ? status('warn', 'refresh', 'Nothing was written. A file changed after the review, so izzy looked again. These are the changes now.') : '';
    return `<section class="review" aria-label="Review">${stale}<h2 class="title">Add ${esc(label(item))}: review the changes</h2>
      <p class="sub">${esc(intent(item))} ${n ? `${plural(n, 'file changes', 'files change')}.` : ''}</p>
      ${warns}<ul class="files">${files}${pkgs}</ul>
      <p class="dim">Click a file to see it in the diff editor. Nothing is written until you apply.</p>
      <div class="buttons">${btn('apply', 'Apply')}${btn('back', 'Back to Settings', true)}${btn('discard', 'Discard', true)}</div>
      <div class="cmdline review-cmd"><span class="cmd">${cmdHtml(commands[item] || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></section>`;
  }

  function appliedHtml(p) {
    const at = p.route ? ` at ${p.route}` : '';
    const main = (p.created || []).find((f) => f.endsWith('.razor')) || (p.created || [])[0];
    const next = [
      main ? `<vscode-button secondary data-open="${esc(main)}">Open ${esc(base(main))}</vscode-button>` : '',
      item === 'page' && main ? `<vscode-button secondary id="previewIt">Preview It</vscode-button><vscode-button secondary id="siteMap">Show in Site Map</vscode-button>` : '',
    ].join('');
    return `${status('ok', 'pass', `<b>Added ${esc(p.label)}${esc(at)}.</b> ${esc(p.what)}.`, btn('undo', 'Undo', true) + btn('build', 'Build the App', true))}
      ${next ? `<h3 class="first">Next</h3><div class="buttons">${next}</div>` : ''}
      <p><button class="link" id="another">Add another ${esc(ITEMS[item].what)}…</button></p>`;
  }

  function refusedHtml(p) {
    return `${status('err', 'error', `<b>izzy didn’t add ${esc(label(item))}.</b> ${p.message ? `“${esc(p.message)}”` : 'It stopped before it finished. Nothing was written.'}`,
      btn('back', 'Back to Settings', false) + btn('output', 'Show izzy’s Output', true))}`;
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
      if (ok) { summary[i] = 'asking'; }
      host.postMessage({ type: 'values', item: i, values: izzyValues(i), preview: ok });
      barLine();
    }, 120);
    barLine();
  }

  /** After typing: notes under the fields, the placeholders that follow the name, the bar; the fields stay as they are. */
  function refresh() {
    if (!view?.settings?.[item] || phase[item]?.kind && phase[item].kind !== 'undone') { return; }
    const p = problems();
    const ov = ITEMS[item].overlay();
    for (const el of document.querySelectorAll('[data-field]')) {
      const n = el.dataset.field;
      const b = $('bad-' + n);
      if (b) {
        const bad = p[n];
        b.hidden = !bad;
        b.innerHTML = bad ? `${esc(bad.text)}${bad.fix ? ` <button class="link" data-fix="${esc(n)}" data-to="${esc(bad.fix)}">Use ${esc(bad.fix)}</button>` : ''}` : '';
      }
      const tf = el.querySelector(`vscode-textfield[data-f="${n}"]`);
      if (tf) { if (p[n]) { tf.setAttribute('invalid', ''); } else { tf.removeAttribute('invalid'); } if (ov[n]?.placeholder !== undefined) { tf.setAttribute('placeholder', ov[n].placeholder); } }
      const h = $('help-' + n);
      if (h && ov[n]) { h.textContent = ov[n].help || ''; h.hidden = !ov[n].help; }
      const cb = el.querySelector(`vscode-checkbox[data-f="${n}"]`);
      if (cb && ov[n]) { cb.disabled = !!ov[n].disabled; el.classList.toggle('off', !!ov[n].disabled); }
    }
    const sum = $('moreSum');
    if (sum) {
      const props = izzyOf(item);
      sum.textContent = [...document.querySelectorAll('#more [data-field]')].map((el) => {
        const n = el.dataset.field, o = ov[n] || {}, lab = o.label || props[n]?.title || n, v = valueOf(item, n);
        return props[n]?.type === 'boolean' ? (v === true || v === 'true' ? lab : '') : `${lab}: ${v || o.placeholder || 'izzy’s usual'}`;
      }).filter(Boolean).join(' · ');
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
  /** New type parameters (TItem) show up in every parameter's types. */
  function refillTypes() {
    for (const sel of document.querySelectorAll('[data-ptype]')) {
      const p = (E('razor').Parameters || [])[Number(sel.dataset.ptype)];
      if (p) { sel.innerHTML = typeOptions(p.type); setTimeout(() => { sel.value = p.type || 'string'; }, 0); }
    }
  }

  function review() {
    if (!ready() || (phase[item] && phase[item].kind !== 'undone')) { return; }
    phase[item] = 'preparing';
    render();
    host.postMessage({ type: 'review', item, values: izzyValues(item) });
  }

  function after() {
    for (const b of document.querySelectorAll('[data-item]')) {
      b.addEventListener('click', () => { item = b.dataset.item; keep(); host.postMessage({ type: 'item', item }); if (phase[item]?.kind === 'undone') { delete phase[item]; } render(); send(); document.querySelector(`[data-item="${item}"]`)?.focus(); });
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') { return; }
        e.preventDefault();
        const all = [...document.querySelectorAll('[data-item]')];
        all[(all.indexOf(b) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].click();
      });
    }
    $('pick')?.addEventListener('change', () => { item = $('pick').value; keep(); host.postMessage({ type: 'item', item }); render(); send(); });
    const main = $('main');
    main?.addEventListener('input', (e) => {
      const path0 = e.composedPath()[0];
      const pn = e.target.closest?.('[data-pname]');
      if (pn) { setParam(Number(pn.dataset.pname), 'name', String(path0.value ?? pn.value ?? '')); return; }
      const el = e.target.closest?.('vscode-textfield[data-f]');
      if (!el) { return; }
      E(item)[el.dataset.f] = String(path0.value ?? el.value ?? '');
      if (el.dataset.f === 'TypeParam') { refillTypes(); }
      refresh();
    });
    main?.addEventListener('change', (e) => {
      const pt = e.target.closest?.('[data-ptype]');
      if (pt) { if (pt.value) { setParam(Number(pt.dataset.ptype), 'type', pt.value); } return; }
      const el = e.target.closest?.('[data-f]');
      if (!el || el.tagName === 'VSCODE-TEXTFIELD') { return; }
      E(item)[el.dataset.f] = el.tagName === 'VSCODE-CHECKBOX' ? el.checked : String(el.value);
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
    $('more')?.addEventListener('toggle', () => { if ($('more').open) { moreOpen.add(item); } else { moreOpen.delete(item); } keep(); });
    for (const b of document.querySelectorAll('[data-browse]')) {
      b.addEventListener('click', () => host.postMessage({ type: 'browse', item, field: b.dataset.browse, value: String(valueOf(item, b.dataset.browse) || '') }));
    }
    for (const b of document.querySelectorAll('[data-info]')) {
      b.addEventListener('click', () => {
        const k = b.dataset.info, p = document.getElementById('info-' + k);
        if (infoOpen.has(k)) { infoOpen.delete(k); } else { infoOpen.add(k); }
        if (p) { p.hidden = !infoOpen.has(k); }
        b.setAttribute('aria-expanded', String(infoOpen.has(k)));
      });
    }
    $('review')?.addEventListener('click', review);
    $('copy')?.addEventListener('click', () => host.postMessage({ type: 'copy', item, values: izzyValues(item) }));
    $('apply')?.addEventListener('click', () => host.postMessage({ type: 'decide', apply: true }));
    $('back')?.addEventListener('click', () => {
      if (phase[item]?.kind === 'review') { host.postMessage({ type: 'decide', apply: false }); } else { delete phase[item]; render(); send(); }
    });
    // Discard: the review goes and so does what was typed.
    $('discard')?.addEventListener('click', () => { phase[item] = 'discarded'; host.postMessage({ type: 'decide', apply: false }); });
    $('undo')?.addEventListener('click', () => host.postMessage({ type: 'undo' }));
    $('build')?.addEventListener('click', () => host.postMessage({ type: 'build' }));
    $('output')?.addEventListener('click', () => host.postMessage({ type: 'output' }));
    $('restore')?.addEventListener('click', () => { const p = phase[item]; edits[item] = { ...(p.before || {}) }; delete phase[item]; render(); send(); });
    $('another')?.addEventListener('click', () => { edits[item] = {}; delete phase[item]; render(); send(); document.querySelector('[data-f="Name"]')?.focus(); });
    const ap = phase[item];
    const main0 = ap?.created?.find((f) => f.endsWith('.razor'));
    $('previewIt')?.addEventListener('click', () => host.postMessage({ type: 'preview', path: main0, address: ap.route }));
    $('siteMap')?.addEventListener('click', () => host.postMessage({ type: 'siteMap', path: main0 }));
    for (const b of document.querySelectorAll('[data-open]')) { b.addEventListener('click', () => host.postMessage({ type: 'openFile', path: b.dataset.open })); }
    for (const b of document.querySelectorAll('[data-diff]')) { b.addEventListener('click', () => host.postMessage({ type: 'openDiff', path: b.dataset.diff })); }
    barLine();
    // The name first, ready to type.
    if (!phase[item] || phase[item].kind === 'undone') { const nf = document.querySelector('[data-f="Name"]'); if (nf && !name()) { setTimeout(() => nf.focus(), 0); } }
  }

  host.postMessage({ type: 'ready' });
})();
