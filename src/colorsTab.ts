// The Appearance page's Colors tab: the app's own colors as a table to change, add to, rename and remove, and
// IzzyBlazor's colors under it as the theme draws them. Styles, markup and script for the page in theme.ts, which
// sends `colors` ({ own, groups, canEdit }) and `colorDone` after each change, and measures the library's colors in
// the sample's frames. Every change is izzy's, written at once with Undo (Israel, Nov 29: a review per color was too
// slow): adding a row, closing a picker, finishing a hex value or a new name. Remove asks first. No vscode here.

/** The library's color groups shown, in order, from `describe tokens`. The rest (charts, code, components) aren't. */
export const COLOR_GROUPS = ['Brand', 'Status', 'Page and surfaces', 'Text and lines', 'Made from other colors'];

export const COLORS_CSS = String.raw`
  /* One column, one width: the headings, their buttons and the tables share the same edges. */
  .colors { padding: 16px 24px 40px; max-width: 960px; }
  .colors section + section { margin-top: 32px; }
  .shead { display: flex; align-items: center; gap: 12px; margin: 0 0 4px; }
  .shead h2 { font-size: 1.1em; font-weight: 600; margin: 0; text-transform: none; letter-spacing: 0; color: var(--vscode-foreground); }
  .shead vscode-button { margin-left: auto; }
  .colors .lede { color: var(--vscode-descriptionForeground); margin: 0 0 8px; line-height: 1.45; }
  .cstatus { min-height: 20px; margin: 0 0 6px; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .cstatus .warn { color: var(--vscode-editorWarning-foreground); }
  .colors table { border-collapse: collapse; width: 100%; max-width: none; table-layout: fixed; }
  .colors th, .colors td { padding: 6px 8px; text-align: left; vertical-align: middle; border-bottom: 1px solid var(--vscode-widget-border, #8883); }
  .colors thead th { font-weight: 600; color: var(--vscode-descriptionForeground); white-space: nowrap; }
  .colors code { font-size: .92em; }
  /* Your colors */
  .ctable col.c-name { width: 15%; } .ctable col.c-light, .ctable col.c-dark { width: 16%; } .ctable col.c-on { width: 23%; } .ctable col.c-acts { width: 84px; }
  .ctable td.nm { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ctable td.nm vscode-textfield { width: 100%; font-weight: normal; }
  .pick { display: flex; align-items: center; gap: 6px; }
  .pick input[type=color] { flex: none; width: 28px; height: 24px; }
  .pick vscode-textfield { flex: 1; min-width: 0; }
  td.oncell { white-space: nowrap; } .on { display: inline-flex; gap: 4px; align-items: center; white-space: nowrap; margin-right: 8px; } .on:last-child { margin-right: 0; }
  .chip { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 22px; border-radius: 4px; font-weight: 600; box-shadow: inset 0 0 0 1px #0002; }
  .uses { overflow: hidden; } .uses code { white-space: nowrap; margin-right: 6px; }
  .acts { text-align: right; white-space: nowrap; }
  tr.busy td { opacity: .55; }
  tr.newrow td { border-bottom: 0; }
  tr.newbar td { padding-top: 0; }
  .rowbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 0 0 6px; }
  .err { color: var(--vscode-errorForeground); }
  .empty { padding: 16px; border: 1px dashed var(--vscode-widget-border, #8886); border-radius: 4px; color: var(--vscode-descriptionForeground); line-height: 1.5; margin-bottom: 8px; }
  /* IzzyBlazor's colors: the same columns in every group, each group folding on its own (all open but Made from other colors). */
  .ltable col.l-light, .ltable col.l-dark { width: 52px; } .ltable col.l-name { width: 34%; }
  .ltable th.lsw { text-align: center; }
  .ltable td.lsw { text-align: center; padding: 4px 0; }
  .ltable td.n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ltable td.n .var { color: var(--vscode-descriptionForeground); margin-left: 6px; font-size: .92em; }
  .ltable td.d { color: var(--vscode-descriptionForeground); }
  .lgroup > summary { cursor: pointer; padding: 8px 8px 6px; font-weight: 600; border-bottom: 1px solid var(--vscode-widget-border, #8883); list-style-position: inside; }
  .lgroup > summary .count { color: var(--vscode-descriptionForeground); font-weight: normal; margin-left: 6px; }
  .lgroup > summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .big { display: inline-block; width: 22px; height: 22px; border-radius: 4px; box-shadow: inset 0 0 0 1px #8885; vertical-align: middle; }
  .big.none { background: repeating-linear-gradient(45deg, transparent 0 3px, #8884 3px 4px); }`;

export const COLORS_HTML = String.raw`
<div class="colors">
  <section aria-labelledby="ownTitle">
    <div class="shead"><h2 id="ownTitle">Your colors</h2><vscode-button id="addColor" icon="add">Add Color</vscode-button></div>
    <p class="lede">Colors of your app's own, for what IzzyBlazor's don't cover. Pages use each as <code>Accent.Name</code> or <code>Color.Name</code>, and CSS as <code>var(--ib-color-name)</code>. Changes are saved as you make them, and Undo takes them back.</p>
    <p id="cstatus" class="cstatus" role="status" aria-live="polite"></p>
    <div id="own"><p class="muted">Reading your app's colors…</p></div>
  </section>
  <section aria-labelledby="libTitle">
    <div class="shead"><h2 id="libTitle">IzzyBlazor's colors</h2></div>
    <p class="lede">As your theme draws them, in light and dark mode. Change them on the Theme tab, with Brand and Gray.</p>
    <div id="libColors"><p class="muted">These show once the sample has loaded on the Theme tab.</p></div>
  </section>
</div>`;

/** The tab's script. Uses the page's `vscode`, `ratio` (CONTRAST_JS) and `send`; `libTokens` is measured by `send`. */
export const COLORS_JS = String.raw`
  let colorData = null, libColors = {}, libTokens = [], adding = null, renaming = null, busy = null, openGroups = { 'Made from other colors': false };
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  const full = (h) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h || '').trim()); return m ? '#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toLowerCase() : null; };
  const rgbOf = (h) => { const f = full(h); return f ? [1, 3, 5].map((i) => parseInt(f.slice(i, i + 2), 16)) : null; };
  const member = (n) => n.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  const fresh = () => ({ name: '', light: '#0e7490', dark: '' });
  // A color: its picker and its hex. An empty dark one is "Same as light" (izzy then uses the light color).
  const pick = (key, scheme, value, swatch) => '<span class="pick"><input type="color" data-ckey="' + escH(key) + '" data-cs="' + scheme + '" value="' + escH(full(swatch || value) || '#000000') + '" aria-label="' + escH(key === '+' ? 'New color' : key) + ' in ' + scheme + ' mode" title="Pick the ' + scheme + ' color">'
    + '<vscode-textfield data-ckey="' + escH(key) + '" data-cs="' + scheme + '" value="' + escH(value || '') + '" placeholder="' + (scheme === 'dark' ? 'Same as light' : '#0e7490') + '" aria-label="' + escH(key === '+' ? 'New color' : key) + ' in ' + scheme + ' mode, as hex"></vscode-textfield></span>';
  // The text on a color and its contrast, in one scheme: a chip drawn as pages draw it.
  const onChip = (fill, text) => {
    const f = rgbOf(fill), t = rgbOf(text);
    if (!f || !t) return '';
    const r = ratio(f, t), ok = r >= 4.5 - 0.005;
    return '<span class="on"><span class="chip" style="background:' + escH(full(fill)) + ';color:' + escH(full(text)) + '">Aa</span><span class="' + (ok ? 'pass' : 'fail') + '">' + r.toFixed(r < 10 ? 1 : 0) + ':1 ' + (ok ? '✓' : '✗') + '</span></span>';
  };
  const nameError = (n, except) => {
    if (!n) return 'Give it a name, such as promo.';
    if (!NAME_RE.test(n)) return 'Use lowercase letters, digits and dashes, such as promo or sale-green.';
    if ((colorData.library || []).includes(n)) return 'IzzyBlazor already has ' + n + '. Pick another name.';
    if (n !== except && colorData.own.some((c) => c.name === n)) return 'Your app already has ' + n + '.';
    return '';
  };
  const status = (html) => { document.getElementById('cstatus').innerHTML = html; };
  const icon = (name, attrs, label) => '<vscode-icon name="' + name + '" action-icon ' + attrs + ' title="' + escH(label) + '" label="' + escH(label) + '"></vscode-icon>';

  const renderOwn = () => {
    const box = document.getElementById('own');
    if (!colorData) return;
    const add = document.getElementById('addColor');
    add.disabled = !colorData.canEdit;
    add.title = colorData.canEdit ? 'Add a color of your own' : 'This izzy can’t change your app’s colors. Update izzy.';
    const own = colorData.own;
    let rows = '';
    for (const c of own) {
      const same = full(c.dark) === full(c.light);
      const isBusy = busy === c.name;
      const nameCell = renaming === c.name
        ? '<vscode-textfield id="renameField" value="' + escH(c.name) + '" aria-label="New name for ' + escH(c.name) + '"></vscode-textfield>'
        : escH(c.name);
      const uses = c.members.length ? c.members.map((m) => '<code>' + escH(m.write) + '</code>').join('') : '<span class="muted">CSS only</span>';
      const on = c.on ? onChip(c.light, c.on.light) + onChip(c.dark, c.on.dark) : '';
      const acts = (c.members[0] ? icon('go-to-file', 'data-copen="' + escH(c.members[0].path) + '" data-line="' + c.members[0].line + '"', 'Open where ' + c.name + ' is defined') : '')
        + (colorData.canEdit ? icon('edit', 'data-cmsg="rename" data-cname="' + escH(c.name) + '"', 'Rename ' + c.name) + icon('trash', 'data-cmsg="remove" data-cname="' + escH(c.name) + '"', 'Remove ' + c.name) : '');
      rows += '<tr data-row="' + escH(c.name) + '"' + (isBusy ? ' class="busy"' : '') + '><td class="nm">' + nameCell + '</td><td>' + pick(c.name, 'light', c.light) + '</td><td>' + pick(c.name, 'dark', same ? '' : c.dark, c.dark) + '</td>'
        + '<td class="oncell">' + (isBusy ? '<span class="muted">Saving…</span>' : on) + '</td><td class="uses">' + uses + '</td><td class="acts">' + acts + '</td></tr>';
      if (renaming === c.name) {
        const err = renamingError(c.name);
        rows += '<tr class="newbar"><td colspan="6"><div class="rowbar"><vscode-button data-cmsg="renameOk" data-cname="' + escH(c.name) + '">Rename</vscode-button><vscode-button secondary data-cmsg="renameCancel">Cancel</vscode-button><span class="' + (err ? 'err' : 'muted') + '" id="renameNote">' + escH(err || 'Pages that use it are changed too.') + '</span></div></td></tr>';
      }
    }
    if (adding) {
      const err = adding.name ? nameError(adding.name) : '';
      const isBusy = busy === '+';
      rows += '<tr class="newrow' + (isBusy ? ' busy' : '') + '"><td class="nm"><vscode-textfield id="newName" value="' + escH(adding.name) + '" placeholder="Name, such as promo" aria-label="Name of the new color"' + (err ? ' invalid' : '') + '></vscode-textfield></td>'
        + '<td>' + pick('+', 'light', adding.light) + '</td><td>' + pick('+', 'dark', adding.dark, adding.dark || adding.light) + '</td>'
        + '<td class="muted">' + (isBusy ? 'Adding…' : 'izzy works it out') + '</td><td class="uses" id="newUses">' + (NAME_RE.test(adding.name) ? '<code>Accent.' + escH(member(adding.name)) + '</code><code>Color.' + escH(member(adding.name)) + '</code>' : '') + '</td><td></td></tr>'
        + '<tr class="newbar"><td colspan="6"><div class="rowbar"><vscode-button data-cmsg="saveNew"' + (err || !adding.name || isBusy ? ' disabled' : '') + '>Add</vscode-button><vscode-button secondary data-cmsg="cancelNew">Cancel</vscode-button>'
        + '<span id="newNote" class="' + (err ? 'err' : 'muted') + '">' + escH(err || 'Press Enter to add it. Another row follows for the next one.') + '</span></div></td></tr>';
    }
    if (!own.length && !adding) {
      box.innerHTML = '<div class="empty">Your app has no colors of its own yet. ' + (colorData.canEdit
        ? 'Add one with Add Color, for something such as a promotion, a plan or a category.' : 'This izzy can’t add them: update izzy.') + '</div>';
      return;
    }
    const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-ckey], #newName, #renameField');
    const key = focused ? (focused.id || focused.dataset.ckey + '|' + focused.dataset.cs + '|' + focused.tagName) : '';
    box.innerHTML = '<table class="ctable"><colgroup><col class="c-name"><col class="c-light"><col class="c-dark"><col class="c-on"><col class="c-uses"><col class="c-acts"></colgroup>'
      + '<thead><tr><th>Name</th><th>Light mode</th><th>Dark mode</th><th>Text on it</th><th>Pages use it as</th><th><span hidden>Actions</span></th></tr></thead><tbody>' + rows + '</tbody></table>';
    if (key) { const again = [...box.querySelectorAll('[data-ckey], #newName, #renameField')].find((el) => (el.id || el.dataset.ckey + '|' + el.dataset.cs + '|' + el.tagName) === key); if (again) again.focus(); }
  };
  let renameTo = '';
  const renamingError = (from) => renameTo === from || !renameTo ? '' : nameError(renameTo, from);

  const renderLibrary = () => {
    const box = document.getElementById('libColors');
    if (!colorData || !colorData.groups) return;
    if (!libColors.light && !libColors.dark) return;
    const sw = (c, scheme, n) => '<td class="lsw">' + (c ? '<span class="big" style="background:rgb(' + c.join(',') + ')" title="' + escH(n) + ' in ' + scheme + ' mode"></span>' : '<span class="big none" title="Not measured"></span>') + '</td>';
    const words = (v) => { const w = v.replace(/^--ib-(color-)?/, '').split('-'); return w.map((x, i) => (i ? x : x[0].toUpperCase() + x.slice(1))).join(' '); };
    const cols = '<colgroup><col class="l-light"><col class="l-dark"><col class="l-name"><col></colgroup>';
    let html = '<table class="ltable">' + cols + '<thead><tr><th class="lsw">Light</th><th class="lsw">Dark</th><th>Name</th><th>What it’s for</th></tr></thead></table>';
    for (const g of colorData.groups) {
      html += '<details class="lgroup" data-group="' + escH(g.name) + '"' + (openGroups[g.name] !== false ? ' open' : '') + '><summary>' + escH(g.name) + '<span class="count">' + g.colors.length + '</span></summary><table class="ltable">' + cols + '<tbody>' + g.colors.map((t) =>
        '<tr>' + sw((libColors.light || {})[t.name], 'light', t.name) + sw((libColors.dark || {})[t.name], 'dark', t.name)
        + '<td class="n" title="' + escH(t.name) + '">' + escH(words(t.name)) + '<span class="var">' + escH(t.name) + '</span></td><td class="d">' + escH(t.description || '') + '</td></tr>').join('') + '</tbody></table></details>';
    }
    box.innerHTML = html;
  };
  document.addEventListener('toggle', (e) => { const d = e.target; if (d.classList && d.classList.contains('lgroup')) openGroups[d.dataset.group] = d.open; }, true);

  const saveNew = () => {
    if (!adding || busy || nameError(adding.name)) return;
    busy = '+';
    vscode.postMessage({ type: 'color.save', name: adding.name, light: full(adding.light), dark: adding.dark ? full(adding.dark) : undefined, isNew: true });
    renderOwn();
  };
  // A change to a color of the app's own: written at once.
  const saveColor = (name, scheme, value) => {
    const c = colorData.own.find((x) => x.name === name);
    if (!c || busy) return;
    const light = scheme === 'light' ? value : c.light;
    let dark = scheme === 'dark' ? value : (full(c.dark) === full(c.light) ? '' : c.dark);
    if (full(light) === full(c.light) && (full(dark || light) === full(c.dark))) return;
    busy = name;
    vscode.postMessage({ type: 'color.save', name, light: full(light), dark: dark ? full(dark) : undefined });
    renderOwn();
  };
  const startRename = (name) => { renaming = name; renameTo = name; renderOwn(); setTimeout(() => { const f = document.getElementById('renameField'); if (f) { f.focus(); } }, 0); };
  const commitRename = () => {
    const from = renaming;
    if (!from || busy) return;
    if (!renameTo || renameTo === from) { renaming = null; renderOwn(); return; }
    if (renamingError(from)) return;
    busy = from;
    vscode.postMessage({ type: 'color.rename', name: from, to: renameTo });
    renaming = null; renderOwn();
  };

  // What was typed: the inner input's value. A text field's own value catches up after this capturing listener
  // has run, so reading it here loses the last key ("promo" became "prom").
  const typed = (e) => { const inner = e.composedPath()[0]; return String((inner && 'value' in inner ? inner.value : e.target.value) || ''); };
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'newName' && adding) {
      adding.name = typed(e).trim();
      const err = adding.name ? nameError(adding.name) : '';
      el.invalid = !!err;
      const save = document.querySelector('[data-cmsg="saveNew"]'); if (save) save.disabled = !!err || !adding.name;
      const note = document.getElementById('newNote'); if (note) { note.className = err ? 'err' : 'muted'; note.textContent = err || 'Press Enter to add it. Another row follows for the next one.'; }
      const uses = document.getElementById('newUses'); if (uses) uses.innerHTML = NAME_RE.test(adding.name) ? '<code>Accent.' + escH(member(adding.name)) + '</code><code>Color.' + escH(member(adding.name)) + '</code>' : '';
      return;
    }
    if (el.id === 'renameField') {
      renameTo = typed(e).trim();
      const err = renamingError(renaming);
      el.invalid = !!err;
      const note = document.getElementById('renameNote'); if (note) { note.className = err ? 'err' : 'muted'; note.textContent = err || 'Pages that use it are changed too.'; }
      return;
    }
    if (!el.dataset || !el.dataset.ckey) return;
    const key = el.dataset.ckey, scheme = el.dataset.cs;
    if (el.tagName === 'INPUT') {
      // The picker moves: its hex follows; the change is written when the picker closes.
      const field = document.querySelector('vscode-textfield[data-ckey="' + CSS.escape(key) + '"][data-cs="' + scheme + '"]'); if (field) field.value = el.value;
      if (key === '+') adding[scheme] = el.value;
      return;
    }
    const v = typed(e).trim();
    el.invalid = !!v && !full(v);
    const sw = document.querySelector('input[data-ckey="' + CSS.escape(key) + '"][data-cs="' + scheme + '"]');
    if (full(v) && sw) sw.value = full(v);
    if (key === '+') { adding[scheme] = full(v) || (scheme === 'dark' && !v ? '' : adding[scheme]); if (scheme === 'light' && !adding.dark && sw) { const d = document.querySelector('input[data-ckey="+"][data-cs="dark"]'); if (d && full(v)) d.value = full(v); } }
  }, true);
  // Closing a picker or leaving a hex field writes the change (an own color); a new row waits for Add.
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.ckey || el.dataset.ckey === '+') return;
    const v = el.tagName === 'INPUT' ? el.value : String(el.value || '').trim();
    if (v && !full(v)) return;
    saveColor(el.dataset.ckey, el.dataset.cs, v ? full(v) : '');
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    const el = e.target;
    if (el.id === 'renameField') { e.preventDefault(); if (e.key === 'Enter') commitRename(); else { renaming = null; renderOwn(); } return; }
    if (el.closest && el.closest('tr.newrow')) { e.preventDefault(); if (e.key === 'Enter') saveNew(); else { adding = null; renderOwn(); } return; }
    if (e.key === 'Enter' && el.dataset && el.dataset.ckey && el.tagName === 'VSCODE-TEXTFIELD') { const v = typed(e).trim(); if (!v || full(v)) saveColor(el.dataset.ckey, el.dataset.cs, v ? full(v) : ''); }
  }, true);
  document.addEventListener('click', (e) => {
    const o = e.target.closest && e.target.closest('[data-copen]');
    if (o) { vscode.postMessage({ type: 'color.open', value: o.dataset.copen, line: Number(o.dataset.line) }); return; }
    if (e.target.closest && e.target.closest('[data-cundo]')) { status('<span class="muted">Undoing…</span>'); vscode.postMessage({ type: 'color.undo' }); return; }
    const t = e.target.closest && e.target.closest('[data-cmsg], #addColor');
    if (!t || t.disabled) return;
    const what = t.id === 'addColor' ? 'add' : t.dataset.cmsg, name = t.dataset.cname;
    if (what === 'add') { if (!adding) adding = fresh(); renderOwn(); setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 0); return; }
    if (what === 'cancelNew') { adding = null; renderOwn(); return; }
    if (what === 'saveNew') { saveNew(); return; }
    if (what === 'rename') { startRename(name); return; }
    if (what === 'renameOk') { commitRename(); return; }
    if (what === 'renameCancel') { renaming = null; renderOwn(); return; }
    if (what === 'remove' && !busy) { busy = name; renderOwn(); vscode.postMessage({ type: 'color.remove', name }); }
  });
  const said = { added: 'Added', changed: 'Changed', renamed: 'Renamed', removed: 'Removed' };
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'colors') {
      colorData = data;
      libTokens = (data.groups || []).flatMap((g) => g.colors.map((c) => c.name));
      renderOwn(); renderLibrary();
      send('light'); send('dark');
    }
    if (data.type === 'colorDone') {
      const wasNew = busy === '+';
      busy = null;
      if (data.what === 'undone') { status('<span class="muted">Undone.</span>'); renderOwn(); return; }
      if (data.what === 'cancelled') { status(''); renderOwn(); return; }
      if (data.ok) {
        const what = data.what === 'renamed' ? 'Renamed ' + escH(data.name) + ' to ' + escH(data.to) : said[data.what] + ' ' + escH(data.name);
        status('<span>' + what + '.</span>' + (data.undo ? '<button class="link" data-cundo>Undo</button>' : '') + (data.warnings || []).map((w) => '<span class="warn">' + escH(w) + '</span>').join(''));
        if (wasNew) adding = fresh();
      } else if (data.error) {
        status('<span class="err">' + escH(data.error) + '</span>');
      } else {
        status('');
      }
      renderOwn();
      if (wasNew && data.ok) setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 0);
    }
    if (data.type === 'tab') {
      const tabs = document.getElementById('tabs');
      const i = ['theme', 'colors', 'icons'].indexOf(data.tab);
      if (tabs && i >= 0) tabs.selectedIndex = i;
      if (data.add && colorData && colorData.canEdit && !adding) { adding = fresh(); renderOwn(); setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 50); }
    }
  });
`;
