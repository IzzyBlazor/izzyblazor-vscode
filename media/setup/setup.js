// Set Up IzzyBlazor in This App (the Apps board's S1 and S2): what the app is, izzy init's settings, the bar with
// what izzy will change and its command, then the review in the page and the result with Undo and Build the App.
// Shared-ready: it knows izzy's settings and the messages in setupPage.ts, nothing about VS Code beyond
// acquireVsCodeApi, which the other IDEs' hosts provide.
(() => {
  const host = acquireVsCodeApi();
  const saved = host.getState() || {};
  let view = null;
  /** What was typed, by izzy's setting names. */
  const edits = {};
  let command = null;
  let summary = null;
  let moreOpen = !!saved.more;
  /** 'settings' | 'asking' | 'review' | 'applying' | 'applied' | 'refused'; with the review's or the result's data. */
  let phase = 'settings';
  let review = null, result = null, refusal = null, undone = false;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = (name, cls = '', extra = '') => `<vscode-icon name="${name}" class="${cls}" ${extra}></vscode-icon>`;
  const cmdHtml = (text) => (!text ? '' : String(text).split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' '));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const base = (p) => String(p).split('/').pop();
  const btn = (id, label, secondary, extra = '') => `<vscode-button id="${id}" ${secondary ? 'secondary' : ''} ${extra}>${label}</vscode-button>`;
  const card = (html, acts = '', ic = 'info', kind = 'gate') => `<div class="card2 ${kind}">${icon(ic, 'ic')}<div class="msg"><div>${html}</div>${acts ? `<div class="buttons">${acts}</div>` : ''}</div></div>`;
  const md = (t) => esc(t).replace(/`([^`]+)`/g, '<span class="mono">$1</span>');
  const keep = () => host.setState({ more: moreOpen });
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  const S = () => view?.settings || {};
  const F = () => view?.facts || {};
  /** MVC and Razor Pages choose a render mode; a Blazor app keeps its own (izzy's description). */
  const pagesApp = () => F().kind === 'Razor Pages' || F().kind === 'MVC';
  const defOf = (n) => { const s = S()[n] || {}; return s.type === 'boolean' ? s.default === true || s.default === 'true' : s.default ?? ''; };
  /** The board's defaults where izzy's differ: Keep Bootstrap is on when the app links it, so its pages look the same. */
  const startOf = (n) => (n === 'KeepCss' && F().bootstrap ? true : defOf(n));
  const val = (n) => (n in edits ? edits[n] : startOf(n));

  // ------------------------------------------------------------ izzy's settings, placed as the board has them

  const PLACED = ['Interactivity', 'Preset', 'Brand', 'KeepCss'];
  const LABELS = { Interactivity: 'Interactive mode', KeepCss: 'Keep Bootstrap', Mcp: 'Connect coding agents', Preview: 'Preview as a role', NoEditorFiles: 'Leave out editor files' };
  const CHOICE = { Interactivity: { None: 'Static only' } };
  const labelOf = (n) => LABELS[n] || S()[n]?.title || n;
  const choiceTitle = (n, v) => CHOICE[n]?.[v] || v;
  const HINTS = {
    Interactivity: {
      None: 'New pages are static, and IzzyBlazor’s components are interactive on them. You can add a mode later in Program.cs.',
      Server: 'New pages are static, and IzzyBlazor’s components are interactive on them. A page that needs more runs on the server over a live connection.',
    },
  };
  const parens = (n) => Object.fromEntries([...String(S()[n]?.description || '').matchAll(/(\w+) \(([^)]+)\)/g)].map((m) => [m[1], m[2]]));
  const sentence = (t) => (t ? `${cap(t)}.` : '');
  /** Shown only where it means something: the render mode in MVC and Razor Pages, Keep Bootstrap when the app links it, Preview as a role with sign-in. */
  function shows(n) {
    if (n === 'Interactivity') { return pagesApp(); }
    if (n === 'KeepCss') { return !!F().bootstrap; }
    if (n === 'Preview') { return !!F().login; }
    return true;
  }
  const shownNames = () => Object.keys(S()).filter((n) => shows(n) && !S()[n]['x-hidden']);
  /** What's sent: what differs from izzy's default, of the settings shown. */
  function values() {
    const out = {};
    for (const n of shownNames()) {
      const v = val(n);
      if (n === 'Brand') { const b = String(v).trim().toLowerCase(); if (b) { out.Brand = b; } continue; }
      if (v !== defOf(n)) { out[n] = v; }
    }
    return out;
  }
  const keyOf = () => JSON.stringify(values());
  function problems() {
    const p = {};
    const b = String(edits.Brand ?? '').trim();
    const pat = S().Brand?.pattern;
    if (b && pat && !new RegExp(pat).test(b.toLowerCase())) { p.Brand = 'Pick a color above, or type a hex color such as #0a7d5a.'; }
    return p;
  }
  const ready = () => !!view && !view.error && !F().reason && !Object.keys(problems()).length;
  const answered = () => summary && summary.key === keyOf() && !summary.error;
  const canReview = () => ready() && answered() && phase === 'settings';

  // ------------------------------------------------------------ fields

  const lab = (t, title = '') => `<div class="lab"><span class="ln" ${title ? `title="${esc(title)}"` : ''}>${esc(t)}</span></div>`;
  const under = (n, help = '') => {
    const bad = problems()[n];
    if (bad) { return `<p class="fl bad" id="under-${n}">${icon('error', 'ei')}<span>${esc(bad)}</span></p>`; }
    return `<p class="fl help" id="under-${n}" ${help ? '' : 'hidden'}>${md(help)}</p>`;
  };
  const mod = (n) => n in values();
  function seg(n) {
    const v = String(val(n));
    return `<div class="seg" role="radiogroup" aria-label="${esc(labelOf(n))}">${S()[n].enum.map((x) => `<button role="radio" data-seg="${esc(n)}" data-v="${esc(x)}" aria-pressed="${v === x}">${esc(choiceTitle(n, x))}</button>`).join('')}</div>`;
  }
  const check = (n, label = labelOf(n)) => `<vscode-checkbox data-f="${esc(n)}" label="${esc(label)}" title="${esc(S()[n]?.description || '')}" ${val(n) === true ? 'checked' : ''}></vscode-checkbox>`;
  function field(n, help = '') {
    const s = S()[n];
    if (!s) { return ''; }
    if (s.type === 'boolean') { return `<div class="f${mod(n) ? ' mod' : ''}" data-field="${esc(n)}">${check(n)}${under(n, help)}</div>`; }
    const f = s.enum && s.enum.length > 1 && s.enum.length <= 5 ? seg(n)
      : s.enum ? `<vscode-single-select data-f="${esc(n)}" aria-label="${esc(labelOf(n))}">${s.enum.map((x) => `<vscode-option value="${esc(x)}" ${String(val(n)) === x ? 'selected' : ''}>${esc(choiceTitle(n, x))}</vscode-option>`).join('')}</vscode-single-select>`
      : `<vscode-textfield data-f="${esc(n)}" value="${esc(val(n))}" aria-label="${esc(labelOf(n))}"></vscode-textfield>`;
    return `<div class="f${mod(n) ? ' mod' : ''}" data-field="${esc(n)}">${lab(labelOf(n), s.description)}${f}${under(n, help)}</div>`;
  }

  // Brand: izzy's named colors as dots, the preset's own picked while Brand is left to it.
  const brandNames = () => /\^\(([a-z|]+)\)\$/.exec(S().Brand?.pattern || '')?.[1]?.split('|') || [];
  const BRAND_HEX = { blue: '#2563eb', ink: '#18181b', indigo: '#4f46e5', violet: '#7c3aed', teal: '#0d9488', green: '#16a34a', rose: '#e11d48' };
  const PRESET_BRAND = { Standard: 'blue', Compact: 'indigo', Soft: 'teal', Editorial: 'ink' };
  const presetBrand = () => PRESET_BRAND[val('Preset')] || 'blue';
  function brandHelp() {
    const v = String(val('Brand') || '').trim().toLowerCase();
    if (!v) { return `${cap(presetBrand())}, the ${val('Preset')} preset’s color. Buttons, links and selection use it.`; }
    return `${brandNames().includes(v) ? cap(v) : v}. Buttons, links and selection use it.`;
  }
  function brandField() {
    if (!S().Brand) { return ''; }
    const v = String(val('Brand') || '').trim().toLowerCase();
    const names = brandNames();
    const custom = v && !names.includes(v);
    const shown = v || presetBrand();
    const dots = names.map((x) => `<button class="bdot" data-brand="${esc(x)}" aria-pressed="${!custom && shown === x}" title="${esc(cap(x))}" aria-label="${esc(x)}" style="background:${BRAND_HEX[x] || 'var(--vscode-foreground)'}"></button>`).join('');
    return `<div class="f${mod('Brand') ? ' mod' : ''}" data-field="Brand">${lab('Brand color', S().Brand.description)}<div class="brandrow"><div class="bdots" role="group" aria-label="Brand color">${dots}</div>
      <vscode-textfield data-f="Brand" class="hexin mono" value="${esc(custom ? String(edits.Brand ?? '') : BRAND_HEX[shown] || '')}" aria-label="A hex color"></vscode-textfield></div>${under('Brand', brandHelp())}</div>`;
  }
  function bootstrapHelp() {
    const where = /linked in (.+)$/.exec(F().styles || '')?.[1] || 'your layout';
    return val('KeepCss') ? `izzy leaves Bootstrap where ${where} links it, so your pages look the same.` : 'izzy puts Bootstrap in a cascade layer under IzzyBlazor’s styles, so IzzyBlazor’s components win.';
  }
  const rest = () => shownNames().filter((n) => !PLACED.includes(n));
  function moreSum() {
    const on = (n) => val(n) === true;
    const parts = [];
    if (S().Mcp) { parts.push(`coding agents ${on('Mcp') ? 'on' : 'off'}`); }
    if (S().NoEditorFiles) { parts.push(`editor files ${on('NoEditorFiles') ? 'left out' : 'kept'}`); }
    if (S().Preview && shows('Preview')) { parts.push(`preview as a role ${on('Preview') ? 'on' : 'off'}`); }
    for (const n of rest()) { if (!['Mcp', 'NoEditorFiles', 'Preview'].includes(n) && mod(n)) { parts.push(labelOf(n).toLowerCase()); } }
    return cap(parts.join(' · '));
  }

  // ------------------------------------------------------------ the page

  function intro() {
    const f = F();
    return pagesApp() ? `izzy adds a Blazor root beside your ${f.kind === 'MVC' ? 'MVC views' : 'Razor Pages'}, with IzzyBlazor’s components and theme. Your pages keep working.`
      : f.kind === 'Blazor Web App' ? 'izzy adds IzzyBlazor’s components and theme to your Blazor app. Your pages keep working.'
      : 'izzy adds IzzyBlazor’s components and theme to your app.';
  }
  function factsHtml() {
    const f = F();
    const rows = [['App', view.name], ['Kind', f.kind], ['Framework', f.framework], ['Styles', f.styles || 'No Bootstrap linked']].filter(([, v]) => v);
    return `<dl class="facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  }
  function settingsHtml() {
    if (view.error) { return card(`<b>izzy couldn’t read the settings for this app.</b> ${esc(view.error)}`, btn('output', 'Show izzy’s Output', true), 'error', 'err'); }
    // izzy init's own refusal, from what it found (hand-off 59): said before anything is filled in.
    if (F().reason) { return card(`<b>izzy can’t set up IzzyBlazor in ${esc(view.name)}.</b> ${esc(F().reason)}`, '', 'error', 'err'); }
    const s = S();
    let h = '';
    if (s.Interactivity && shows('Interactivity')) { h += field('Interactivity', HINTS.Interactivity[val('Interactivity')] || ''); }
    if (s.Preset) { h += field('Preset', sentence(parens('Preset')[val('Preset')])); }
    h += brandField();
    if (s.KeepCss && shows('KeepCss')) { h += `<div class="f${mod('KeepCss') ? ' mod' : ''}" data-field="KeepCss">${lab('Bootstrap')}${check('KeepCss')}${under('KeepCss', bootstrapHelp())}</div>`; }
    const more = rest();
    if (more.length) {
      h += `<details class="more amore" id="more" ${moreOpen ? 'open' : ''}><summary><span class="mt">More settings</span><span class="dim" id="moreSum">${esc(moreSum())}</span></summary>
        <div class="dbody">${more.map((n) => field(n)).join('')}</div></details>`;
    }
    return `<div class="form aform">${h}</div>`;
  }
  function page() {
    const head = `<div class="thd"><h2 class="title">Set Up IzzyBlazor in This App</h2></div><p class="sub">${esc(intro())}</p>`;
    if (phase === 'review' && review) { return reviewHtml(review); }
    if (phase === 'applied' && result) { return appliedHtml(result); }
    if (phase === 'refused') { return `${head}${card(`<b>izzy couldn’t set up IzzyBlazor.</b> ${refusal ? `Here is what it said: “${esc(refusal)}”` : 'izzy stopped before it finished. Nothing was written.'}`, btn('back', 'Back to Settings') + btn('output', 'Show izzy’s Output', true), 'error', 'err')}`; }
    const done = undone ? card('Undone. The app is as it was before the setup.', '', 'discard', 'plain') : '';
    return `${head}${done}${factsHtml()}${settingsHtml()}`;
  }

  // ------------------------------------------------------------ the bar

  function barHtml() {
    return `<div class="bar" id="bar"><div class="line"><vscode-icon id="whatIc" name="info" class="dim"></vscode-icon><span class="what" id="what" role="status"></span></div>
      <div class="row">${btn('review', 'Review Changes')}<span class="cmd" id="cmd">${cmdHtml(command?.text || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy the izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }
  /** "izzy changes Program.cs and _Layout.cshtml, creates App.razor, Routes.razor and 6 other files, and adds the IzzyBlazor package." */
  function changes(s) {
    const razor = s.created.filter((f) => /\.razor$/i.test(f)).map(base);
    const others = s.created.length - razor.length;
    const made = razor.length > 4 ? `${razor.slice(0, 3).join(', ')} and ${plural(s.created.length - 3, 'other file', 'other files')}`
      : andList([...razor, ...(others ? [plural(others, razor.length ? 'other file' : 'file', razor.length ? 'other files' : 'files')] : [])]);
    const parts = [s.changed.length ? `changes ${andList(s.changed.map(base))}` : '', s.created.length ? `creates ${made}` : '', s.packages.length ? `adds the ${andList(s.packages)} ${s.packages.length === 1 ? 'package' : 'packages'}` : ''].filter(Boolean);
    if (!parts.length) { return 'izzy has nothing to change.'; }
    let t = `izzy ${andList(parts)}.`;
    if (s.conflicts?.length) { t += ` ${andList(s.conflicts.map(base))} already ${s.conflicts.length === 1 ? 'exists' : 'exist'}: the review asks before replacing ${s.conflicts.length === 1 ? 'it' : 'them'}.`; }
    return t;
  }
  const BAR_KINDS = { info: ['info', 'dim'], error: ['error', 'errc'], warn: ['warning', 'warnc'], busy: ['loading', 'dim'] };
  function barLine() {
    const el = $('what');
    if (!el) { return; }
    const fields = IzzyFields.bar();
    let t = '', kind = 'info';
    if (fields) { kind = 'error'; }
    else if (!summary || summary.key !== keyOf()) { t = 'izzy is working out the changes…'; kind = 'busy'; }
    else if (summary.error) { t = summary.error; kind = 'error'; }
    else { t = changes(summary); kind = summary.conflicts?.length || summary.warnings?.length ? 'warn' : 'info'; if (summary.warnings?.length) { t += ` ${summary.warnings.join(' ')}`; } }
    const html = fields ? fields.html : esc(t);
    if (el.dataset.was !== html) { el.innerHTML = html; el.dataset.was = html; }
    const ic = $('whatIc');
    const [n, cls] = BAR_KINDS[kind];
    if (ic) { if (ic.getAttribute('name') !== n) { ic.setAttribute('name', n); } ic.setAttribute('class', cls); if (kind === 'busy') { ic.setAttribute('spin', ''); } else { ic.removeAttribute('spin'); } }
    IzzyFields.button($('review'), canReview());
    IzzyFields.update();
  }

  // ------------------------------------------------------------ the review, the result

  function reviewHtml(r) {
    const n = r.files.length, pk = (r.packages || []).length;
    const count = `${plural(n, 'file', 'files')}${pk ? ` and ${plural(pk, 'package', 'packages')}` : ''}.`;
    const files = r.files.map((f) => `<li><button class="file" data-diff="${esc(f.path)}" title="${f.kind === 'new' ? 'Show the new file' : 'Show the change'} beside this page">
      ${icon(f.kind === 'new' ? 'new-file' : 'edit')}<span class="p">${esc(f.path)}</span><span class="chip">${f.kind === 'new' ? 'New' : 'Changed'}</span>
      <span class="plus">${f.added ? `+${f.added}` : ''}</span>${f.removed ? `<span class="minus">−${f.removed}</span>` : ''}</button></li>`).join('');
    const pkgs = (r.packages || []).map((p) => card(`This adds the ${esc(p)} package.`, '', 'package', 'plain')).join('');
    const notes = [...(F().bootstrap ? [['info', val('KeepCss') ? `Bootstrap stays: ${/linked in (.+)$/.exec(F().styles || '')?.[1] || 'your layout'} still links it.` : 'Bootstrap goes in a cascade layer under IzzyBlazor’s styles.']] : []), ...(r.warnings || []).map((w) => ['warning', w])];
    const notesHtml = notes.length ? `<div class="card2 plain notes">${notes.map(([ic, w]) => `<div class="nl">${icon(ic, 'ic')}<span>${md(w)}</span></div>`).join('')}</div>` : '';
    const stale = r.stale ? card('Nothing was written. A file changed after the review, so izzy looked again. These are the changes now.', '', 'refresh', 'warn') : '';
    return `<section class="review" aria-label="Review">${stale}<h2 class="title">Set Up IzzyBlazor: review the changes</h2>
      <p class="sub">${esc(intro())} ${n ? cap(count) : ''}</p>
      <ul class="files">${files}</ul>
      <p class="dim">Click a file to see it in the diff editor. Nothing is written until you apply.</p>
      ${pkgs}${notesHtml}
      <div class="buttons">${btn('apply', 'Apply')}${btn('back', 'Back to Settings', true)}${btn('discard', 'Discard', true)}</div>
      <details class="izcmd" open><summary>izzy command</summary><div class="cmdline"><span class="cmd">${cmdHtml(command?.text || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy the izzy command" title="Copy the izzy command"></vscode-icon></div></details></section>`;
  }
  function appliedHtml(p) {
    const did = [p.changed.length ? `changed ${andList(p.changed.map(base))}` : '', p.created.length ? `created ${plural(p.created.length, 'file', 'files')}` : ''].filter(Boolean);
    return `${card(`<b>IzzyBlazor is set up in ${esc(view.name)}.</b> ${did.length ? `izzy ${andList(did)}.` : ''} The side bar now shows your app.`, btn('undo', `${icon('discard')} Undo`, true) + btn('build', 'Build the App', true), 'pass', 'ok')}
      <h3 class="next">Next</h3><div class="buttons">${btn('appearance', 'Open Appearance')}${btn('newPage', 'New Blank Page…', true)}</div>`;
  }

  // ------------------------------------------------------------ drawing, typing, clicking

  function render() {
    const app = $('app');
    app.removeAttribute('aria-busy');
    const top = document.querySelector('.pane')?.scrollTop ?? 0;
    const bar = phase === 'settings' && view && !view.error && !F().reason;
    app.innerHTML = `<div class="addcols solo"><div class="pane"><main id="main" class="apps setup"><div class="tpl">${view ? page() : ''}</div></main>${bar ? barHtml() : ''}</div></div>`;
    const pane = document.querySelector('.pane');
    if (pane) { pane.scrollTop = top; }
    after();
  }

  let sendTimer;
  function send() {
    if (!view || view.error || F().reason) { return; }
    clearTimeout(sendTimer);
    sendTimer = setTimeout(() => { host.postMessage({ type: 'values', values: values(), preview: ready() }); barLine(); }, 120);
    barLine();
  }
  function lines() {
    const u = $('under-Brand');
    if (u) {
      const bad = problems().Brand;
      u.className = `fl ${bad ? 'bad' : 'help'}`;
      u.innerHTML = bad ? `${icon('error', 'ei')}<span>${esc(bad)}</span>` : esc(brandHelp());
      document.querySelector('vscode-textfield[data-f="Brand"]')?.toggleAttribute('invalid', !!bad);
    }
    const ms = $('moreSum'); if (ms) { ms.textContent = moreSum(); }
    barLine();
  }
  function again(sel) { render(); send(); document.querySelector(sel)?.focus(); }
  function startReview() {
    if (!canReview()) { if (phase === 'settings') { IzzyFields.press(); } return; }
    phase = 'asking'; undone = false;
    render();
    host.postMessage({ type: 'review', values: values() });
  }

  /** The Brand box left empty holds the preset's own color again. */
  function brandLeft(e) {
    const el = e.target.closest?.('vscode-textfield[data-f="Brand"]');
    if (!el || String(el.value ?? '').trim()) { return; }
    el.value = BRAND_HEX[presetBrand()] || '';
    for (const d of document.querySelectorAll('[data-brand]')) { d.setAttribute('aria-pressed', String(d.dataset.brand === presetBrand())); }
  }
  function after() {
    const main = $('main');
    main?.addEventListener('focusout', brandLeft);
    main?.addEventListener('input', (e) => {
      const el = e.target.closest?.('vscode-textfield[data-f]');
      if (!el) { return; }
      edits[el.dataset.f] = String(e.composedPath()[0].value ?? el.value ?? '');
      if (el.dataset.f === 'Brand') { for (const d of document.querySelectorAll('[data-brand]')) { d.setAttribute('aria-pressed', 'false'); } }
      lines(); send();
    });
    main?.addEventListener('change', (e) => {
      const el = e.target.closest?.('[data-f]');
      if (!el || el.tagName === 'VSCODE-TEXTFIELD') { return; }
      edits[el.dataset.f] = el.tagName === 'VSCODE-CHECKBOX' ? el.checked : String(el.value);
      again(`[data-f="${el.dataset.f}"]`);
    });
    main?.addEventListener('click', (e) => {
      const sg = e.target.closest?.('[data-seg]');
      if (sg) { edits[sg.dataset.seg] = sg.dataset.v; again(`[data-seg="${sg.dataset.seg}"][data-v="${sg.dataset.v}"]`); return; }
      const bd = e.target.closest?.('[data-brand]');
      if (bd) { edits.Brand = bd.dataset.brand === presetBrand() ? '' : bd.dataset.brand; again(`[data-brand="${bd.dataset.brand}"]`); return; }
      const df = e.target.closest?.('[data-diff]');
      if (df) { host.postMessage({ type: 'openDiff', path: df.dataset.diff }); }
    });
    main?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); startReview(); } }, true);
    $('more')?.addEventListener('toggle', () => { moreOpen = $('more').open; keep(); });
    $('review')?.addEventListener('click', startReview);
    for (const c of document.querySelectorAll('#copy')) { c.addEventListener('click', () => host.postMessage({ type: 'copy', values: values() })); }
    $('apply')?.addEventListener('click', () => { phase = 'applying'; host.postMessage({ type: 'decide', apply: true }); });
    $('discard')?.addEventListener('click', () => { host.postMessage({ type: 'decide', apply: false }); });
    $('back')?.addEventListener('click', () => { if (phase === 'review') { host.postMessage({ type: 'decide', apply: false }); } phase = 'settings'; render(); send(); });
    $('undo')?.addEventListener('click', () => host.postMessage({ type: 'undo' }));
    $('build')?.addEventListener('click', () => host.postMessage({ type: 'build' }));
    $('appearance')?.addEventListener('click', () => host.postMessage({ type: 'appearance' }));
    $('newPage')?.addEventListener('click', () => host.postMessage({ type: 'newPage' }));
    $('output')?.addEventListener('click', () => host.postMessage({ type: 'output' }));
    barLine();
  }

  window.addEventListener('message', (e) => {
    const m = e.data;
    switch (m.type) {
      case 'state': view = m.view; render(); send(); break;
      case 'command': command = m; if ($('cmd')) { for (const c of document.querySelectorAll('#cmd, .cmdline .cmd')) { c.innerHTML = cmdHtml(m.text); } } break;
      case 'summary': if (m.key === keyOf()) { summary = m; barLine(); } break;
      case 'review': review = m; phase = 'review'; render(); break;
      case 'reviewEnd': if (phase !== 'applied') { phase = 'settings'; review = null; render(); send(); } break;
      case 'applied': result = m; phase = 'applied'; render(); break;
      case 'refused': refusal = m.message; phase = 'refused'; render(); break;
      case 'undone': if (m.done) { undone = true; phase = 'settings'; result = null; summary = null; render(); send(); } break;
    }
  });

  // Nothing is required here: izzy has a value for each setting. A wrong one is named in the bar like on every page.
  IzzyFields.start({
    key: () => 'setup', required: () => [],
    wrong: () => (view && phase === 'settings' ? Object.keys(problems()).map((n) => ({ name: n, label: n === 'Brand' ? 'Brand color' : labelOf(n) })) : []),
    changed: () => lines(),
  });
  host.postMessage({ type: 'ready' });
})();
