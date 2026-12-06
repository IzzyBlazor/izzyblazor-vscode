// The Appearance page's Icons tab (board A3): the icon set and how to use an icon, and a searchable grid of izzy's
// icons (`izzy list icons --json`), the ones the app's pages already use first, with Copy Name and Insert at Cursor
// (izzy puts the tag at the last .razor editor's cursor). Styles, markup and script for the page in theme.ts, which
// sends `icons` ({ sets, icons, used, target }) when the tab is first shown, `iconTarget` as the cursor moves and
// `iconDone` after an insert. No vscode here.

export const ICONS_CSS = String.raw`
  .icons { padding: 18px 24px 40px; max-width: 1000px; display: flex; flex-direction: column; gap: 6px; }
  .icons .ihead { display: flex; gap: 8px; align-items: baseline; }
  .icons .ihead b { font-size: 15px; } .icons .ihead .grow { flex: 1; }
  .icons .idim { color: var(--vscode-descriptionForeground); }
  .icons dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 7px 16px; margin: 4px 0 0; }
  .icons dt { color: var(--vscode-descriptionForeground); } .icons dd { margin: 0; color: var(--vscode-foreground); }
  /* Plain monospace in the text's own color: VS Code's webview style colors and boxes every code element. */
  .icons code { font-family: var(--vscode-editor-font-family, Consolas, monospace); font-size: 12px; line-height: 19px; color: inherit; background: none; padding: 0; }
  .ipick code { color: var(--vscode-descriptionForeground); }
  .ifind { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
  .ifind > b { font-weight: 600; }
  .ifilters { display: flex; gap: 8px; flex-wrap: wrap; }
  .ifilters .isearch { flex: 1 1 260px; box-sizing: border-box; height: 26px; padding: 0 6px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background);
    border: 1px solid var(--vscode-settings-textInputBorder, var(--vscode-input-border, transparent)); border-radius: 2px; }
  .ifilters .isearch:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .ifilters vscode-single-select { width: 180px; }
  .igrid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 6px; }
  @media (max-width: 760px) { .igrid { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
  .igrid button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 2px; font: inherit; color: var(--vscode-foreground); background: none;
    border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); border-radius: 4px; cursor: pointer; min-width: 0; }
  .igrid button:hover { background: var(--vscode-list-hoverBackground); }
  .igrid button[aria-pressed="true"] { border-color: var(--vscode-focusBorder); }
  .igrid button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .igrid svg { width: 18px; height: 18px; flex: none; }
  .igrid .iname { font-size: 11px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .imore { align-self: flex-start; }
  .ipick { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding-top: 6px; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); }
  .ipick .grow { flex: 1; } .ipick svg { width: 20px; height: 20px; }
  .inote { font-size: 12px; color: var(--vscode-descriptionForeground); }
  .inote.err { color: var(--vscode-errorForeground); }`;

export const ICONS_HTML = String.raw`
<section class="icons" aria-label="Icons">
  <div class="ihead"><b>Icons</b><span class="grow"></span><a href="https://lucide.dev/icons">lucide.dev/icons ↗</a></div>
  <div class="idim">The icons your pages and IzzyBlazor’s components draw come from one icon set.</div>
  <dl><dt>Icon set</dt><dd id="iconSet">Lucide, ISC License. IzzyBlazor has no other set yet.</dd>
  <dt>Using one</dt><dd>Write its name in an icon option, such as <code>StartIcon="Lucide.Pencil"</code>, or <code>&lt;Icon Name="Lucide.House" /&gt;</code>.</dd></dl>
  <div class="ifind">
    <b>Find an icon</b>
    <div id="iconsBody"><p class="inote">Reading the icons…</p></div>
  </div>
  <p class="inote">Later, you will be able to choose another set here once IzzyBlazor has more than one. The Properties view will also let you pick icons from pictures.</p>
</section>`;

/** The tab's script. Uses the page's `vscode`; asks for the icons the first time the tab shows (`iconsWanted`). */
export const ICONS_JS = String.raw`
  let iconData = null, iconAsked = false, iconQuery = '', iconFilter = 'all', iconPicked = '', iconShown = 144, iconTarget = null, iconMsg = '';
  const escI = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  function iconsWanted() { if (iconAsked) return; iconAsked = true; vscode.postMessage({ type: 'icons.load' }); }
  const svgOf = (i) => '<svg viewBox="' + escI(i.viewBox || '0 0 24 24') + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (i.body || '') + '</svg>';
  // Best first: the name, then a keyword; with nothing typed, the ones the app uses, then by name.
  const iconScore = (i, q) => {
    const n = i.name.toLowerCase();
    if (!q) return 0;
    if (n === q) return 0; if (n.startsWith(q)) return 1; if (n.includes(q)) return 2;
    const k = i.keywords || [];
    if (k.some((w) => w.toLowerCase() === q)) return 3; if (k.some((w) => w.toLowerCase().startsWith(q))) return 4; if (k.some((w) => w.toLowerCase().includes(q))) return 5;
    return -1;
  };
  const iconList = () => {
    const q = iconQuery.trim().toLowerCase().replace(/^(lucide|brands)\./, ''), used = iconData.used || {};
    return iconData.icons
      .filter((i) => iconFilter === 'all' || (iconFilter === 'used' ? used[i.write] : i.set === iconFilter))
      .map((i) => ({ i, s: iconScore(i, q), u: used[i.write] || 0 }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s || (b.u > 0) - (a.u > 0) || b.u - a.u || a.i.name.localeCompare(b.i.name))
      .map((x) => x.i);
  };
  const targetText = () => (iconTarget ? iconTarget.file + ' at line ' + iconTarget.line : '');
  const renderIcons = () => {
    const box = document.getElementById('iconsBody');
    if (!iconData) return;
    if (iconData.error) { box.innerHTML = '<p class="inote err">' + escI(iconData.error) + '</p>'; return; }
    const total = iconData.icons.length, list = iconList(), used = iconData.used || {};
    const sets = iconData.sets || [];
    const opts = '<vscode-option value="all"' + (iconFilter === 'all' ? ' selected' : '') + '>All icons</vscode-option><vscode-option value="used"' + (iconFilter === 'used' ? ' selected' : '') + '>Used in your app</vscode-option>'
      + sets.map((s) => '<vscode-option value="' + escI(s.id) + '"' + (iconFilter === s.id ? ' selected' : '') + '>' + escI(s.name) + '</vscode-option>').join('');
    const pick = iconData.icons.find((i) => i.write === iconPicked);
    const grid = list.slice(0, iconShown).map((i) => '<button type="button" data-icon="' + escI(i.write) + '" aria-pressed="' + (i.write === iconPicked) + '" title="' + escI(i.write + (used[i.write] ? ' · your app uses it ' + used[i.write] + (used[i.write] === 1 ? ' time' : ' times') : '')) + '">' + svgOf(i) + '<span class="iname' + (used[i.write] ? ' used' : '') + '">' + escI(i.name) + '</span></button>').join('');
    const more = list.length > iconShown ? '<vscode-button secondary class="imore" data-imore>Show ' + Math.min(list.length - iconShown, 144) + ' More Icons</vscode-button>' : '';
    const pickBar = pick
      ? '<div class="ipick">' + svgOf(pick) + '<b>' + escI(pick.write) + '</b><code class="idim">' + escI(pick.set === 'lucide' ? 'StartIcon="' + pick.write + '"' : '<Icon Name="' + pick.write + '" />') + '</code><span class="grow"></span>'
        + '<vscode-button secondary icon="copy" data-icopy>Copy Name</vscode-button><vscode-button data-iinsert' + (iconTarget ? '' : ' disabled') + '>Insert at Cursor</vscode-button></div>'
        + '<p class="inote' + (iconMsg && iconMsg.err ? ' err' : '') + '" role="status">' + escI(iconMsg ? iconMsg.text : iconTarget ? 'Insert at Cursor adds <Icon Name="' + pick.write + '" /> to ' + targetText() + '.' : 'Open a .razor page and put the cursor where you want the icon.') + '</p>'
      : '<p class="inote">Icons your pages already use come first. Pick one to copy its name or insert it at the cursor.</p>';
    const focusKey = document.activeElement && document.activeElement.dataset ? (document.activeElement.dataset.icon || (document.activeElement.id === 'isearch' ? 'search' : '')) : '';
    const caret = document.activeElement && document.activeElement.id === 'isearch' ? document.activeElement.selectionStart : null;
    box.innerHTML = '<div style="display:flex;flex-direction:column;gap:8px">'
      + '<div class="ifilters"><input id="isearch" class="isearch" type="search" value="' + escI(iconQuery) + '" placeholder="Search ' + total.toLocaleString('en-US') + ' icons" aria-label="Search the icons" spellcheck="false"><vscode-single-select id="ifilter" aria-label="Which icons">' + opts + '</vscode-single-select></div>'
      + (list.length ? '<div class="igrid" role="group" aria-label="Icons">' + grid + '</div>' + more : '<p class="inote">No icon matches ' + escI(iconQuery) + '.</p>')
      + pickBar + '</div>';
    if (focusKey === 'search') { const s = document.getElementById('isearch'); s.focus(); if (caret !== null) s.setSelectionRange(caret, caret); }
    else if (focusKey) { const b = box.querySelector('[data-icon="' + CSS.escape(focusKey) + '"]'); if (b) b.focus(); }
  };
  document.addEventListener('input', (e) => { if (e.target.id === 'isearch') { iconQuery = e.target.value; iconShown = 144; renderIcons(); } });
  document.addEventListener('change', (e) => { if (e.target.id === 'ifilter') { iconFilter = e.target.value || 'all'; iconShown = 144; renderIcons(); } }, true); // Elements' change doesn't bubble
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-icon]');
    if (b) { iconPicked = b.dataset.icon; iconMsg = ''; renderIcons(); return; }
    if (e.target.closest && e.target.closest('[data-imore]')) { iconShown += 144; renderIcons(); return; }
    if (e.target.closest && e.target.closest('[data-icopy]') && iconPicked) { vscode.postMessage({ type: 'icons.copy', value: iconPicked }); iconMsg = { text: 'Copied ' + iconPicked + '.' }; renderIcons(); return; }
    const ins = e.target.closest && e.target.closest('[data-iinsert]');
    if (ins && !ins.disabled && iconPicked) { iconMsg = { text: 'Inserting…' }; renderIcons(); vscode.postMessage({ type: 'icons.insert', value: iconPicked }); }
  });
  // Arrow keys move through the grid, a row at a time up and down.
  document.addEventListener('keydown', (e) => {
    const b = e.target.closest && e.target.closest('.igrid [data-icon]');
    if (!b || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const all = [...document.querySelectorAll('.igrid [data-icon]')], i = all.indexOf(b);
    const cols = getComputedStyle(b.parentElement).gridTemplateColumns.split(' ').length;
    const to = i + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -cols : cols);
    if (all[to]) { e.preventDefault(); all[to].focus(); }
  });
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'icons') {
      iconData = data; iconTarget = data.target || null;
      const sets = data.sets || [];
      const main = sets.find((s) => s.current) || sets[0];
      if (main) document.getElementById('iconSet').textContent = main.name + ': ' + Number(main.count).toLocaleString('en-US') + ' icons, ' + main.license + ' License. IzzyBlazor has no other set yet.' + (sets.some((s) => s.id === 'brands') ? ' Brands has logos too, such as Brands.GitHub.' : '');
      renderIcons();
    }
    if (data.type === 'iconTarget') { iconTarget = data.target || null; if (!iconMsg) renderIcons(); }
    if (data.type === 'iconDone') { iconMsg = { text: data.text, err: !data.ok }; renderIcons(); }
  });
`;
