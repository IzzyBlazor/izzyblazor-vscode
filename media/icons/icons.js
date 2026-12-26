// The icon picker, shared by the pages (Properties, CRUD's Details, Settings › App) and, for its search and pictures,
// the Appearance page's Icons tab: a field showing the icon and its name (board D4), which opens izzy's icons as a
// searchable grid of pictures (board A3). Shared-ready: it knows izzy's icon list and nothing of the IDE. A page calls
// `start({ ask, pick })`: `ask` gets the list from the host (answered with an `icons` message: { sets, icons, used }),
// `pick(key, name)` is a choice (Lucide.Pencil, or '' for the option's default).
window.IzzyIcons = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const STEP = 120;
  let hooks = null, data = null, asked = false;
  /** The picker while it's open: the field's key, the search, how many are drawn. */
  let open = null, box = null;

  const svg = (i) => `<svg viewBox="${esc(i.viewBox || '0 0 24 24')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i.body || ''}</svg>`;
  const bare = (w) => String(w ?? '').replace(/^Lucide\./, '');
  const by = (w) => (w && data?.icons ? data.icons.find((i) => i.write === w || i.write === `Lucide.${w}`) : undefined);

  /** Best first: the name, then a keyword. -1: no match. */
  function score(i, q) {
    if (!q) { return 0; }
    const n = i.name.toLowerCase();
    if (n === q) { return 0; } if (n.startsWith(q)) { return 1; } if (n.includes(q)) { return 2; }
    const k = (i.keywords || []).map((w) => w.toLowerCase());
    if (k.some((w) => w === q)) { return 3; } if (k.some((w) => w.startsWith(q))) { return 4; } if (k.some((w) => w.includes(q))) { return 5; }
    return -1;
  }
  /** The icons for a search; with equal matches the ones the app uses come first, then by name. `filter`: all, used or a set. */
  function find(d, query, filter = 'all') {
    const q = String(query || '').trim().toLowerCase().replace(/^(lucide|brands)\./, ''), used = d.used || {};
    return d.icons
      .filter((i) => filter === 'all' || (filter === 'used' ? used[i.write] : i.set === filter))
      .map((i) => ({ i, s: score(i, q), u: used[i.write] || 0 }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s || (b.u > 0) - (a.u > 0) || b.u - a.u || a.i.name.localeCompare(b.i.name))
      .map((x) => x.i);
  }
  const tip = (i, used) => i.write + (used[i.write] ? ` · your app uses it ${used[i.write]} ${used[i.write] === 1 ? 'time' : 'times'}` : '');

  /** What the field says to a screen reader: its aria-label stands in for the text on it. */
  const says = (label, value, def, empty) => `${label}: ${value ? bare(value) : def ? `${bare(def)}, default` : empty}`;
  function face(value, def, empty) {
    const v = value || def, i = by(v);
    // Until izzy's list is here (or for a name it doesn't have) the name stands alone.
    return `${i ? svg(i) : ''}<span class="iname${v ? '' : ' unset'}">${esc(v ? bare(v) : empty)}</span>${!value && def ? '<span class="idef">default</span>' : ''}<span class="codicon codicon-chevron-down" aria-hidden="true"></span>`;
  }
  /**
   * The field. `def`: the icon the option has when it isn't set; `empty`: what not setting it means when there's none
   * ("None", "Automatic"); `clear: false`: the option can't go back to its default.
   */
  function field({ key, value = '', def = '', empty = 'None', label, clear = true, attrs = '' }) {
    return `<button type="button" class="icofield" data-icofield="${esc(key)}" data-value="${esc(value)}" data-def="${esc(def)}" data-empty="${esc(empty)}" data-label="${esc(label)}" ${clear ? 'data-clear' : ''} aria-haspopup="dialog" aria-expanded="${open?.key === key}" aria-label="${esc(says(label, value, def, empty))}" ${attrs}>${face(value, def, empty)}</button>`;
  }
  const anchor = (key = open?.key) => (key === undefined ? null : document.querySelector(`[data-icofield="${CSS.escape(key)}"]`));
  function paint(b, value = b.dataset.value) {
    b.dataset.value = value;
    b.innerHTML = face(value, b.dataset.def, b.dataset.empty);
    b.setAttribute('aria-label', says(b.dataset.label, value, b.dataset.def, b.dataset.empty));
  }
  /** After a page draws its fields: the list is asked for once, so the pictures can show. */
  function refresh() {
    const all = document.querySelectorAll('[data-icofield]');
    if (all.length) { want(); }
    for (const b of all) { paint(b); }
    if (open) { if (anchor()) { anchor().setAttribute('aria-expanded', 'true'); place(); } else { close(false); } }
  }
  function want() { if (!asked && (!data || data.error)) { asked = true; hooks?.ask(); } }

  function place() {
    const b = anchor();
    if (!b || !box) { return; }
    const r = b.getBoundingClientRect(), w = Math.min(352, innerWidth - 16), below = innerHeight - r.bottom - 10, above = r.top - 10;
    const up = below < 260 && above > below;
    box.style.width = `${w}px`;
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    box.style.maxHeight = `${Math.max(160, Math.min(380, up ? above : below))}px`;
    box.style.top = up ? 'auto' : `${r.bottom + 2}px`;
    box.style.bottom = up ? `${innerHeight - r.top + 2}px` : 'auto';
  }

  function drawList() {
    const list = box?.querySelector('.ilist'), b = anchor();
    if (!list || !b) { return; }
    if (!data) { list.innerHTML = '<p class="inote" role="status">Reading the icons…</p>'; return; }
    if (data.error) { list.innerHTML = `<p class="inote err" role="status">${esc(data.error)}</p>`; return; }
    const { value, def, empty } = b.dataset, used = data.used || {}, q = open.query.trim();
    // On the default, its own row is marked, not the icon in the grid too.
    const now = by(value || ('clear' in b.dataset ? '' : def))?.write;
    let hits = find(data, q);
    // With nothing typed, the picked one is first, so it's seen at once.
    if (!q && now) { hits = [by(now), ...hits.filter((i) => i.write !== now)]; }
    open.hits = hits;
    const back = !q && 'clear' in b.dataset
      ? `<button type="button" class="iback" data-ichoice="" aria-pressed="${!value}">${def && by(def) ? svg(by(def)) : ''}<span>${esc(def ? `${bare(def)} (default)` : `${empty} (default)`)}</span></button>` : '';
    list.innerHTML = back + (hits.length
      ? `<div class="igrid" role="group" aria-label="Icons">${hits.slice(0, open.shown).map((i) => `<button type="button" data-ichoice="${esc(i.write)}" aria-pressed="${i.write === now}" aria-label="${esc(i.write)}" title="${esc(tip(i, used))}">${svg(i)}<span class="iname">${esc(i.name)}</span></button>`).join('')}</div>`
      : `<p class="inote" role="status">No icon matches ${esc(q)}.</p>`);
    const s = box.querySelector('input');
    s.placeholder = `Search ${data.icons.length.toLocaleString('en-US')} icons`;
  }

  function show(b) {
    if (open) { const same = open.key === b.dataset.icofield; close(same); if (same) { return; } }
    open = { key: b.dataset.icofield, query: '', shown: STEP, hits: [] };
    b.setAttribute('aria-expanded', 'true');
    box = document.createElement('div');
    box.className = 'icopop';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', `Choose an icon: ${b.dataset.label}`);
    box.innerHTML = '<input type="search" class="isearch" placeholder="Search the icons" aria-label="Search the icons" spellcheck="false" autocomplete="off"><div class="ilist"></div>';
    document.body.append(box);
    const s = box.querySelector('input'), list = box.querySelector('.ilist');
    s.addEventListener('input', () => { open.query = s.value; open.shown = STEP; drawList(); list.scrollTop = 0; });
    list.addEventListener('scroll', () => {
      if (list.scrollTop + list.clientHeight < list.scrollHeight - 200 || open.shown >= open.hits.length) { return; }
      const at = list.scrollTop, had = document.activeElement?.dataset?.ichoice;
      open.shown += STEP; drawList(); list.scrollTop = at;
      if (had) { list.querySelector(`[data-ichoice="${CSS.escape(had)}"]`)?.focus({ preventScroll: true }); }
    });
    box.addEventListener('click', (e) => { const c = e.target.closest('[data-ichoice]'); if (c) { choose(c.dataset.ichoice); } });
    box.addEventListener('keydown', keys);
    box.addEventListener('focusout', (e) => { if (e.relatedTarget && !box?.contains(e.relatedTarget) && e.relatedTarget !== anchor()) { close(false); } });
    want(); place(); drawList();
    s.focus({ preventScroll: true });
  }
  function close(focus) {
    const b = anchor();
    const was = box;
    open = null; box = null;
    was?.remove();
    b?.setAttribute('aria-expanded', 'false');
    if (focus) { b?.focus({ preventScroll: true }); }
  }
  function choose(value) {
    const b = anchor(), key = open.key;
    const was = b?.dataset.value ?? '';
    // Picking the default by its picture is the same as not setting it.
    const v = value && 'clear' in b.dataset && by(b.dataset.def)?.write === value ? '' : value;
    if (b) { paint(b, v); }
    close(true);
    if (by(was)?.write !== v && was !== v) { hooks.pick(key, v); }
  }
  /** Escape closes; Enter in the search picks the first match; the arrows go through the grid, a row at a time up and down. */
  function keys(e) {
    // The page's own keys (Ctrl+Enter, Escape) aren't for the picker's.
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    const search = e.target.matches('input');
    if (search && e.key === 'Enter') { e.preventDefault(); if (open.query.trim() && open.hits[0]) { choose(open.hits[0].write); } return; }
    if (search && e.key !== 'ArrowDown') { return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) { return; }
    const all = [...box.querySelectorAll('.igrid [data-ichoice]')], back = box.querySelector('.iback');
    e.preventDefault();
    if (search) { (back || all[0])?.focus(); return; }
    const i = all.indexOf(e.target.closest('[data-ichoice]'));
    if (i < 0) { (e.key === 'ArrowUp' ? box.querySelector('input') : all[0])?.focus(); return; }
    const cols = getComputedStyle(all[0].parentElement).gridTemplateColumns.split(' ').length;
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - cols, ArrowDown: i + cols, Home: 0, End: all.length - 1 }[e.key];
    if (to < 0) { (back || box.querySelector('input')).focus(); } else { all[Math.min(to, all.length - 1)]?.focus(); }
  }

  function start(h) {
    hooks = h;
    document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-icofield]'); if (b) { e.preventDefault(); show(b); } });
    document.addEventListener('mousedown', (e) => { if (open && !box.contains(e.target) && !e.target.closest?.('[data-icofield]')) { close(false); } }, true);
    window.addEventListener('scroll', (e) => { if (open && !box.contains(e.target)) { place(); } }, true);
    window.addEventListener('resize', () => { if (open) { place(); } });
    window.addEventListener('message', ({ data: m }) => {
      if (m?.type !== 'icons') { return; }
      data = m; asked = false;
      for (const b of document.querySelectorAll('[data-icofield]')) { paint(b); }
      if (open) { drawList(); }
    });
  }
  return { start, field, refresh, find, svg, tip, bare, close: () => { if (open) { close(false); } } };
})();
