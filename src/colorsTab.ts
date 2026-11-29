// The Appearance page's Colors tab: the app's own colors as a table to change, add to, rename and remove, and
// IzzyBlazor's colors under it as the theme draws them. Styles, markup and script for the page in theme.ts, which
// sends `colors` ({ own, groups, canEdit }) and measures the library's colors in the sample's frames. Every change
// is izzy's (`add token` with the same name changes a color), reviewed like any other. No vscode here.

/** The library's color groups shown, in order, from `describe tokens`. The rest (charts, code, components) aren't. */
export const COLOR_GROUPS = ['Brand', 'Status', 'Page and surfaces', 'Text and lines', 'Made from other colors'];

export const COLORS_CSS = String.raw`
  .colors { padding: 12px 20px 32px; max-width: 1100px; }
  .colors header { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 4px 0 4px; }
  .colors header h1 { font-size: 1.25em; font-weight: 600; margin: 0; }
  .colors header .tools { margin-left: auto; }
  .colors .lede { color: var(--vscode-descriptionForeground); margin: 0 0 12px; max-width: 70ch; line-height: 1.45; }
  .ctable { border-collapse: collapse; width: 100%; max-width: none; }
  .ctable th { font-weight: 600; color: var(--vscode-descriptionForeground); white-space: nowrap; }
  .ctable td, .ctable th { padding: 6px 8px; vertical-align: middle; }
  .ctable td.nm { font-weight: 600; white-space: nowrap; }
  .ctable td.nm vscode-icon { vertical-align: middle; }
  .pick { display: inline-flex; align-items: center; gap: 6px; }
  .pick input[type=color] { width: 32px; height: 24px; }
  .pick vscode-textfield { width: 96px; }
  .on { display: inline-flex; gap: 6px; align-items: center; white-space: nowrap; }
  .chip { display: inline-flex; align-items: center; justify-content: center; min-width: 30px; height: 22px; padding: 0 6px; border-radius: 4px; font-weight: 600; box-shadow: inset 0 0 0 1px #0002; }
  .uses code { white-space: nowrap; }
  .acts { white-space: nowrap; text-align: right; }
  tr.edited td { border-bottom: 0; }
  tr.pending td { padding-top: 0; }
  tr.pending .bar { position: static; border: 0; padding: 4px 0 8px; margin: 0; background: transparent; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .err { color: var(--vscode-errorForeground); }
  .empty { padding: 20px 16px; border: 1px dashed var(--vscode-widget-border, #8886); border-radius: 4px; color: var(--vscode-descriptionForeground); line-height: 1.6; max-width: 70ch; }
  .lib h2 { margin-top: 28px; }
  .lib h3 { margin: 16px 0 4px; }
  .lib table { max-width: none; }
  .lib td.sw2 { white-space: nowrap; width: 1%; }
  .lib .big { display: inline-block; width: 22px; height: 22px; border-radius: 4px; box-shadow: inset 0 0 0 1px #0003; vertical-align: middle; margin-right: 4px; }
  .lib .big.none { background: repeating-linear-gradient(45deg, transparent 0 3px, #8884 3px 4px); }
  .lib td.d { color: var(--vscode-descriptionForeground); }
  .tabhint { color: var(--vscode-descriptionForeground); }
`;

export const COLORS_HTML = String.raw`
<section class="colors" aria-label="Colors">
  <header><h1>Your colors</h1><span class="tools"><vscode-button id="addColor" icon="add">Add Color</vscode-button></span></header>
  <p class="lede">Colors of your app's own, beside IzzyBlazor's. Pages use each as <code>Accent.Name</code> and <code>Color.Name</code>, and CSS as <code>var(--ib-color-name)</code>. Each change is shown for you to review before it's made.</p>
  <div id="own"><p class="muted">Reading your app's colors…</p></div>
  <div class="lib">
    <h2>IzzyBlazor's colors</h2>
    <p class="lede">As your theme draws them, in light and dark. Change them on the Theme tab: Brand and Gray.</p>
    <div id="libColors"><p class="muted">These show once the sample has loaded on the Theme tab.</p></div>
  </div>
</section>`;

/** The tab's script. Uses the page's `vscode`, `ratio` (CONTRAST_JS) and `fit`; `libTokens` is measured by `send`. */
export const COLORS_JS = String.raw`
  let colorData = null, libColors = {}, libTokens = [], edits = {}, adding = null;
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  const full = (h) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h || '').trim()); return m ? '#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toLowerCase() : null; };
  const rgbOf = (h) => { const f = full(h); return f ? [1, 3, 5].map((i) => parseInt(f.slice(i, i + 2), 16)) : null; };
  const member = (n) => n.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  const pick = (key, scheme, value) => '<span class="pick"><input type="color" data-ckey="' + escH(key) + '" data-cs="' + scheme + '" value="' + escH(full(value) || '#000000') + '" aria-label="' + escH(key) + ' in ' + scheme + ' mode" title="Pick the ' + scheme + ' color">'
    + '<vscode-textfield data-ckey="' + escH(key) + '" data-cs="' + scheme + '" value="' + escH(value || '') + '" aria-label="' + escH(key) + ' in ' + scheme + ' mode, as hex"></vscode-textfield></span>';
  // The text on a color and its contrast, in one scheme: a chip drawn as pages draw it.
  const onChip = (fill, text) => {
    const f = rgbOf(fill), t = rgbOf(text);
    if (!f || !t) return '<span class="muted">—</span>';
    const r = ratio(f, t), ok = r >= 4.5 - 0.005;
    return '<span class="on"><span class="chip" style="background:' + escH(full(fill)) + ';color:' + escH(full(text)) + '">Aa</span><span class="' + (ok ? 'pass' : 'fail') + '">' + r.toFixed(r < 10 ? 1 : 0) + ':1 ' + (ok ? '✓' : '✗') + '</span></span>';
  };
  const nameError = (n) => {
    if (!n) return 'Give it a name, such as promo.';
    if (!NAME_RE.test(n)) return 'Use lowercase letters, digits and dashes, such as promo or sale-green.';
    if ((colorData.library || []).includes(n)) return 'IzzyBlazor already has ' + n + '. Pick another name.';
    if (colorData.own.some((c) => c.name === n)) return 'Your app already has ' + n + '.';
    return '';
  };
  const renderOwn = () => {
    const box = document.getElementById('own');
    if (!colorData) return;
    const add = document.getElementById('addColor');
    add.disabled = !colorData.canEdit || !!adding;
    if (!colorData.canEdit) add.title = 'This izzy can’t change your app’s colors. Update izzy.';
    const own = colorData.own;
    if (!own.length && !adding) {
      box.innerHTML = '<div class="empty">Your app has no colors of its own yet. Add one for something IzzyBlazor’s colors don’t cover, such as a promotion, a plan or a category. '
        + (colorData.canEdit ? '<br><vscode-button data-cmsg="add" icon="add">Add Color</vscode-button>' : 'This izzy can’t add them: update izzy.') + '</div>';
      return;
    }
    let rows = '';
    if (adding) {
      const err = adding.name ? nameError(adding.name) : '';
      rows += '<tr class="edited"><td class="nm"><vscode-textfield id="newName" value="' + escH(adding.name) + '" placeholder="promo" aria-label="Name" ' + (err ? 'invalid' : '') + '></vscode-textfield></td>'
        + '<td>' + pick('+', 'light', adding.light) + '</td><td>' + pick('+', 'dark', adding.dark || adding.light) + '</td>'
        + '<td class="muted">izzy works it out</td><td class="uses">' + (NAME_RE.test(adding.name) ? '<code>Accent.' + escH(member(adding.name)) + '</code>' : '') + '</td><td></td></tr>'
        + '<tr class="pending"><td colspan="6"><div class="bar"><vscode-button data-cmsg="saveNew"' + (err || !adding.name ? ' disabled' : '') + '>Review Changes</vscode-button><vscode-button secondary data-cmsg="cancelNew">Cancel</vscode-button>'
        + '<span class="' + (err ? 'err' : 'muted') + '">' + escH(err || (adding.darkSet ? '' : 'Dark mode uses the light color unless you pick another.')) + '</span></div></td></tr>';
    }
    for (const c of own) {
      const e = edits[c.name], light = e ? e.light : c.light, dark = e ? e.dark : c.dark;
      const changed = !!e && (e.light !== c.light || e.dark !== c.dark);
      const open = c.members[0] ? '<vscode-icon name="go-to-file" action-icon data-copen="' + escH(c.members[0].path) + '" data-line="' + c.members[0].line + '" title="Open where ' + escH(c.name) + ' is defined" label="Open where ' + escH(c.name) + ' is defined"></vscode-icon>' : '';
      const uses = c.members.length ? c.members.map((m) => '<code>' + escH(m.write) + '</code>').join(' ') : '<span class="muted">CSS only: <code>var(--ib-color-' + escH(c.name) + ')</code></span>';
      const on = changed ? '<span class="muted">izzy works it out</span>' : c.on ? onChip(c.light, c.on.light) + ' ' + onChip(c.dark, c.on.dark) : '<span class="muted">—</span>';
      const acts = colorData.canEdit ? '<vscode-icon name="edit" action-icon data-cmsg="rename" data-cname="' + escH(c.name) + '" title="Rename ' + escH(c.name) + '…" label="Rename ' + escH(c.name) + '"></vscode-icon><vscode-icon name="trash" action-icon data-cmsg="remove" data-cname="' + escH(c.name) + '" title="Remove ' + escH(c.name) + '" label="Remove ' + escH(c.name) + '"></vscode-icon>' : '';
      rows += '<tr' + (changed ? ' class="edited"' : '') + '><td class="nm">' + escH(c.name) + ' ' + open + '</td><td>' + pick(c.name, 'light', light) + '</td><td>' + pick(c.name, 'dark', dark) + '</td><td>' + on + '</td><td class="uses">' + uses + '</td><td class="acts">' + acts + '</td></tr>';
      if (changed) rows += '<tr class="pending"><td colspan="6"><div class="bar"><vscode-button data-cmsg="save" data-cname="' + escH(c.name) + '">Review Changes</vscode-button><vscode-button secondary data-cmsg="discard" data-cname="' + escH(c.name) + '">Discard</vscode-button><span class="muted">izzy works out the text on it again.</span></div></td></tr>';
    }
    const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-ckey], #newName');
    const key = focused ? (focused.id || focused.dataset.ckey + '|' + focused.dataset.cs + '|' + focused.tagName) : '';
    box.innerHTML = '<table class="ctable"><thead><tr><th>Name</th><th>Light mode</th><th>Dark mode</th><th>Text on it (light, dark)</th><th>Pages use it as</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
    if (key) { const again = [...box.querySelectorAll('[data-ckey], #newName')].find((el) => (el.id || el.dataset.ckey + '|' + el.dataset.cs + '|' + el.tagName) === key); if (again) again.focus(); }
  };
  const renderLibrary = () => {
    const box = document.getElementById('libColors');
    if (!colorData || !colorData.groups) return;
    if (!libColors.light && !libColors.dark) return;
    const sw = (c) => c ? '<span class="big" style="background:rgb(' + c.join(',') + ')"></span>' : '<span class="big none"></span>';
    let html = '';
    for (const g of colorData.groups) {
      html += '<h3>' + escH(g.name) + '</h3><table><tbody>' + g.colors.map((t) =>
        '<tr><td class="sw2">' + sw((libColors.light || {})[t.name]) + sw((libColors.dark || {})[t.name]) + '</td><td><code>' + escH(t.name) + '</code></td><td class="d">' + escH(t.description || '') + '</td></tr>').join('') + '</tbody></table>';
    }
    box.innerHTML = html;
  };
  const editOf = (key) => {
    if (key === '+') return adding;
    const c = colorData.own.find((x) => x.name === key);
    return edits[key] || (edits[key] = { light: c.light, dark: c.dark });
  };
  // A swatch and its hex text stay together; the row shows Review Changes once it differs from the app.
  const setColor = (key, scheme, value, rerender) => {
    const e = editOf(key);
    if (!e) return;
    e[scheme] = value;
    if (key === '+' && scheme === 'dark') e.darkSet = true;
    if (key === '+' && scheme === 'light' && !e.darkSet) e.dark = '';
    for (const el of document.querySelectorAll('[data-ckey="' + CSS.escape(key) + '"][data-cs="' + scheme + '"]')) {
      if (el.tagName === 'INPUT') { const f = full(value); if (f && el.value !== f) el.value = f; } else if (el.value !== value) el.value = value;
    }
    if (rerender) renderOwn();
  };
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'newName' && adding) {
      adding.name = String(el.value || '').trim();
      const err = adding.name ? nameError(adding.name) : '';
      el.invalid = !!err;
      const save = document.querySelector('[data-cmsg="saveNew"]'); if (save) save.disabled = !!err || !adding.name;
      const msg = save && save.parentElement.querySelector('span'); if (msg) { msg.className = err ? 'err' : 'muted'; msg.textContent = err || (adding.darkSet ? '' : 'Dark mode uses the light color unless you pick another.'); }
      const uses = el.closest('tr').querySelector('.uses'); if (uses) uses.innerHTML = NAME_RE.test(adding.name) ? '<code>Accent.' + escH(member(adding.name)) + '</code>' : '';
      return;
    }
    if (!el.dataset || !el.dataset.ckey) return;
    if (el.tagName === 'INPUT') { setColor(el.dataset.ckey, el.dataset.cs, el.value, false); return; }
    const v = String(el.value || '').trim();
    el.invalid = !!v && !HEX_RE.test(v.replace(/^#?/, '#'));
    if (!el.invalid && v) setColor(el.dataset.ckey, el.dataset.cs, full(v), false);
  }, true);
  // Leaving a field or closing the picker: show Review Changes (or take it away) for the row.
  document.addEventListener('change', (e) => { if (e.target.dataset && e.target.dataset.ckey) renderOwn(); }, true);
  document.addEventListener('click', (e) => {
    const o = e.target.closest && e.target.closest('[data-copen]');
    if (o) { vscode.postMessage({ type: 'color.open', value: o.dataset.copen, line: Number(o.dataset.line) }); return; }
    const t = e.target.closest && e.target.closest('[data-cmsg], #addColor');
    if (!t || t.disabled) return;
    const what = t.id === 'addColor' ? 'add' : t.dataset.cmsg, name = t.dataset.cname;
    if (what === 'add') { adding = { name: '', light: '#0e7490', dark: '', darkSet: false }; renderOwn(); setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 0); return; }
    if (what === 'cancelNew') { adding = null; renderOwn(); return; }
    if (what === 'saveNew' && adding && !nameError(adding.name)) {
      vscode.postMessage({ type: 'color.save', name: adding.name, light: full(adding.light), dark: adding.darkSet ? full(adding.dark) : undefined, isNew: true });
      return;
    }
    if (what === 'save') { const ed = edits[name]; if (ed) vscode.postMessage({ type: 'color.save', name, light: full(ed.light), dark: full(ed.dark) }); return; }
    if (what === 'discard') { delete edits[name]; renderOwn(); return; }
    if (what === 'rename' || what === 'remove') vscode.postMessage({ type: 'color.' + what, name });
  });
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'colors') {
      colorData = data;
      libTokens = (data.groups || []).flatMap((g) => g.colors.map((c) => c.name));
      // A change izzy made: its row no longer differs. A color just added: the new row goes.
      for (const [n, e] of Object.entries(edits)) { const c = data.own.find((x) => x.name === n); if (!c || (full(c.light) === full(e.light) && full(c.dark) === full(e.dark))) delete edits[n]; }
      if (adding && data.own.some((c) => c.name === adding.name)) adding = null;
      renderOwn(); renderLibrary();
      send('light'); send('dark');
    }
    if (data.type === 'tab') {
      const tabs = document.getElementById('tabs');
      const i = ['theme', 'colors', 'icons'].indexOf(data.tab);
      if (tabs && i >= 0) tabs.selectedIndex = i;
      if (data.add && colorData && colorData.canEdit && !adding) { adding = { name: '', light: '#0e7490', dark: '', darkSet: false }; renderOwn(); setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 50); }
    }
  });
`;
