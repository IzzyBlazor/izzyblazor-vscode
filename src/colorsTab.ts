// The Appearance page's Colors tab (board A2b): the app's own colors as a table to change, add to, rename and
// delete, and IzzyBlazor's colors under it as the theme draws them, as a matrix of families and roles. Styles,
// markup and script for the page in theme.ts, which sends `colors` ({ own, groups }) and `colorDone` after each
// change, and measures the library's colors in the sample's frames. Every change is izzy's, written at once with
// Undo (Israel, Nov 29: a review per color was too slow): closing the picker, a new name, Add. Delete asks first.
// No vscode here.

/** The library's color groups measured, in order, from `list tokens`. The rest (charts, code, components) aren't. */
export const COLOR_GROUPS = ['Brand', 'Status', 'Page and surfaces', 'Text and lines', 'Made from other colors'];

export const COLORS_CSS = String.raw`
  /* One left edge for the headings, notes and lines; the tables reach 8px past it so their text lines up with it. */
  .colors { position: relative; padding: 18px 24px 40px; max-width: 808px; box-sizing: border-box; }
  .chd { display: flex; gap: 8px; align-items: baseline; }
  .chd h1 { font-size: 16px; font-weight: 700; margin: 0; }
  .chd .grow, .csec .grow { flex: 1; }
  .csub { font-size: 12px; color: var(--vscode-descriptionForeground); margin: 2px 0 20px; }
  .csec { display: flex; gap: 8px; align-items: center; min-height: 26px; }
  .csec b { font-size: 13px; }
  .csec .cn, .lib > summary .cn { color: var(--vscode-descriptionForeground); font-weight: 400; }
  .csnote { font-size: 12px; color: var(--vscode-descriptionForeground); margin: 2px 0 0; }
  .colors table { border-collapse: collapse; table-layout: fixed; margin: 8px -8px 0; }
  .ctable { width: 776px; }
  .matrix { width: 656px; }
  .colors th { font-size: 12px; font-weight: 600; color: var(--vscode-descriptionForeground); text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); vertical-align: bottom; }
  .colors th .cn { font-weight: 400; }
  .colors td { padding: 7px 8px; border-bottom: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); vertical-align: middle; }
  .colors code, .colors .mono { font-family: var(--vscode-editor-font-family, Consolas, monospace); font-size: 12px; background: none; padding: 0; }
  .ctable th.addcell { text-align: right; }
  .ctable td.nm { font-weight: 700; }
  .ctable td.nm vscode-textfield { width: 100%; max-width: 220px; font-weight: normal; }
  .ctable tbody tr:hover, .ctable tbody tr:focus-within { background: var(--vscode-list-hoverBackground); }
  .ctable td.more { width: 32px; text-align: right; }
  .ctable td.more .mbtn { visibility: hidden; }
  .ctable tr:hover .mbtn, .ctable tr:focus-within .mbtn, .mbtn[aria-expanded="true"] { visibility: visible; }
  .ctable tr.busy td { opacity: .55; }
  /* A row being added or renamed and its buttons read as one block: no rule between them, one shade, room under. */
  .ctable tr:has(+ tr.newbar) td { border-bottom: 0; padding-top: 10px; padding-bottom: 6px; }
  .ctable tr:has(+ tr.newbar), .ctable tr.newbar, .ctable tbody tr.newbar:hover { background: var(--vscode-list-inactiveSelectionBackground, var(--vscode-list-hoverBackground)); }
  .ctable tr.newbar td { padding: 4px 8px 12px; }
  .ctable tr.newbar .rowbar .cnote { margin-left: 4px; }
  .cval { display: inline-flex; gap: 8px; align-items: center; }
  .cval .dk { color: var(--vscode-descriptionForeground); font-size: 12px; }
  /* A color as a pair: light | dark, each half with its own edge so dark ones don't vanish. */
  .pair2 { display: inline-flex; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8886)); border-radius: 4px; overflow: hidden; flex: none; }
  .pair2 i { width: 20px; height: 20px; display: block; }
  button.pair2 { padding: 0; background: none; cursor: pointer; }
  button.pair2:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
  .ratio { white-space: nowrap; }
  .ratio .codicon { vertical-align: -3px; margin-right: 2px; }
  .ratio .ok { color: var(--vscode-testing-iconPassed, #3a3); } .ratio .no { color: var(--vscode-editorWarning-foreground, #c90); }
  .usechip { display: inline-flex; gap: 4px; align-items: center; font: inherit; color: var(--vscode-foreground); background: none; border: 0; padding: 0; cursor: pointer; }
  .usechip code { padding: 0 5px !important; border-radius: 3px; background: var(--vscode-badge-background, #8883) !important; color: var(--vscode-badge-foreground, inherit); line-height: 20px; }
  .usechip:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
  .mbtn { font: inherit; background: none; border: 0; color: var(--vscode-foreground); padding: 2px; border-radius: 3px; cursor: pointer; }
  .mbtn:hover { background: var(--vscode-toolbar-hoverBackground, #8883); }
  .mbtn:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
  /* What a change did, with Undo: one inline line, as Theme's under a setting. */
  .cstatus { display: flex; gap: 6px; align-items: center; font-size: 12px; margin: 8px 0 0; }
  .cstatus:empty { display: none; }
  .cstatus .codicon { font-size: 14px; }
  .cstatus .codicon-pass { color: var(--vscode-testing-iconPassed, #3a3); } .cstatus .codicon-warning { color: var(--vscode-editorWarning-foreground, #c90); } .cstatus .codicon-error { color: var(--vscode-errorForeground); }
  .cnote { font-size: 12px; color: var(--vscode-descriptionForeground); } .cnote.err { color: var(--vscode-errorForeground); }
  .rowbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .cempty { display: flex; gap: 12px; align-items: center; padding: 10px 12px; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); border-radius: 4px; background: var(--vscode-sideBar-background, transparent); }
  .cempty .t { flex: 1; color: var(--vscode-descriptionForeground); } .cempty b { color: var(--vscode-foreground); }
  .chead { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; } .chead b { flex: 1; }
  /* The picker and the … menu, drawn over the page beside what opened them. */
  .cpop, .cmenu { position: absolute; z-index: 20; background: var(--vscode-editorWidget-background, var(--vscode-editor-background)); color: var(--vscode-editorWidget-foreground, var(--vscode-foreground));
    border: 1px solid var(--vscode-editorWidget-border, var(--vscode-widget-border, #8886)); border-radius: 6px; box-shadow: 0 6px 24px var(--vscode-widget-shadow, rgba(0,0,0,.3)); }
  .cpop { width: 240px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .cpop .sv { position: relative; height: 110px; border-radius: 4px; cursor: crosshair; touch-action: none; }
  .cpop .knob { position: absolute; width: 12px; height: 12px; margin: -7px 0 0 -7px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px #0008; pointer-events: none; }
  .cpop .hue { -webkit-appearance: none; appearance: none; width: 100%; height: 10px; border-radius: 5px; margin: 0; background: linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red); }
  .cpop .hue::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #fff; border: 1px solid #0008; }
  .cpop .pf { display: flex; flex-direction: column; gap: 4px; }
  .cpop .pf.on > label { color: var(--vscode-textLink-foreground); }
  .cpop label { font-weight: 600; }
  .cpop .hx { box-sizing: border-box; width: 100%; height: 26px; padding: 0 6px; font-family: var(--vscode-editor-font-family, Consolas, monospace); font-size: 12px;
    color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-settings-textInputBorder, var(--vscode-input-border, transparent)); border-radius: 2px; }
  .cpop .hx:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .cpop .hx[aria-invalid="true"] { border-color: var(--vscode-inputValidation-errorBorder, #d33); }
  .cpop .segs { align-self: flex-start; }
  .cpop .acts { display: flex; gap: 8px; justify-content: flex-end; }
  .cmenu { min-width: 220px; padding: 4px; display: flex; flex-direction: column; }
  .cmenu button { font: inherit; text-align: left; background: none; border: 0; color: inherit; padding: 3px 8px; border-radius: 3px; cursor: pointer; }
  .cmenu button:hover, .cmenu button:focus { background: var(--vscode-menu-selectionBackground, var(--vscode-list-activeSelectionBackground)); color: var(--vscode-menu-selectionForeground, var(--vscode-list-activeSelectionForeground)); outline: 0; }
  .cmenu hr { border: 0; height: 1px; background: var(--vscode-menu-separatorBackground, var(--vscode-widget-border, #8884)); margin: 4px 0; }
  /* IzzyBlazor's colors: families by role, then the page's colors as named chips. */
  .lib { margin-top: 32px; padding-top: 24px; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); }
  .lib > summary { cursor: pointer; font-weight: 700; font-size: 13px; }
  .lib > summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
  .matrix th .r { font-weight: 400; }
  .matrix td { padding: 6px 8px; }
  .matrix td.na { color: var(--vscode-descriptionForeground); }
  .lgrp { display: flex; gap: 8px; align-items: baseline; font-weight: 700; margin-top: 20px; } .lgrp .cn { font-weight: 400; color: var(--vscode-descriptionForeground); }
  .lchips { display: grid; grid-template-columns: repeat(4, 154px); gap: 8px; margin-top: 8px; }
  .lchip { display: inline-flex; gap: 6px; align-items: center; min-width: 0; padding: 3px 8px 3px 3px; white-space: nowrap; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, #8884)); border-radius: 4px; }
  .lchip .w { overflow: hidden; text-overflow: ellipsis; }
  .nomeasure { background: repeating-linear-gradient(45deg, transparent 0 3px, #8884 3px 4px); }`;

export const COLORS_HTML = String.raw`
<div class="colors" id="colorsTab">
  <div class="chd"><h1>Colors</h1><span class="grow"></span><button class="link" data-msg="docs" title="IzzyBlazor's theming docs">Docs ↗</button></div>
  <p class="csub">Changes save as you make them.</p>
  <div id="own"><p class="cnote">Reading your app’s colors…</p></div>
  <div id="cstatus" class="cstatus" role="status" aria-live="polite"></div>
  <details class="lib" id="lib" open><summary>IzzyBlazor’s colors <span class="cn" id="libCount"></span></summary>
    <p class="csnote">For reference: change them with Brand and Gray on the <button class="link" data-totab="theme">Theme tab</button>. Each swatch is light | dark; hover one for its CSS variable and what it’s for.</p>
    <div id="libColors"><p class="cnote">IzzyBlazor’s colors show once the sample has loaded on the Theme tab.</p></div>
  </details>
</div>`;

/** The tab's script. Uses the page's `vscode`, `ratio` (CONTRAST_JS), `send` and `showTab`; `libTokens` is measured by `send`. */
export const COLORS_JS = String.raw`
  let colorData = null, libColors = {}, libTokens = [], adding = null, renaming = null, busy = null, doing = '';
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  const full = (h) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h || '').trim()); return m ? '#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toLowerCase() : null; };
  const rgbOf = (h) => { const f = full(h); return f ? [1, 3, 5].map((i) => parseInt(f.slice(i, i + 2), 16)) : null; };
  const hexOf = (c) => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  const member = (n) => n.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  const fresh = () => ({ name: '', light: '#0e7490', dark: '' });
  const ownOf = (name) => colorData && colorData.own.find((x) => x.name === name);
  // The dark color a person picked; '' when it's izzy's own (Auto), made from the light one. When izzy can't say
  // (darkFrom null), it counts as picked, so a change to the light color keeps it.
  const darkOf = (c) => (c.darkFrom === 'light' ? '' : full(c.dark) || '');
  const darkWord = (c) => (c.darkFrom === 'light' ? 'Auto' : 'Custom');
  // The dark half while the picker is open: the one picked, else izzy's own for the light color as it was saved.
  const popDark = (p, c) => p.dark || (c && full(p.light) === full(c.light) ? full(c.dark) : '');
  const pairHtml = (light, dark, tag, attrs) => '<' + tag + ' class="pair2"' + (attrs || '') + '><i style="background:' + escH(full(light) || '#000') + '"></i><i style="background:' + escH(full(dark || light) || '#000') + '"></i></' + tag + '>';
  // The text on a color: the lower of its light and dark contrast, both in the tooltip.
  const ratioHtml = (c) => {
    if (!c.on) return '<span class="cnote">—</span>';
    const r = ['light', 'dark'].map((s) => { const f = rgbOf(s === 'light' ? c.light : (c.dark || c.light)), t = rgbOf(c.on[s]); return f && t ? ratio(f, t) : null; });
    if (r.some((x) => x === null)) return '<span class="cnote">—</span>';
    const low = Math.min(r[0], r[1]), ok = low >= 4.5 - 0.005, fmt = (x) => x.toFixed(x < 10 ? 1 : 0) + ':1';
    return '<span class="ratio" title="Text on this color is ' + fmt(r[0]) + ' in light and ' + fmt(r[1]) + ' in dark. Text needs at least 4.5:1."><span class="codicon ' + (ok ? 'codicon-pass ok' : 'codicon-warning no') + '" aria-hidden="true"></span>' + fmt(low) + (ok ? '' : ' <span class="cnote">needs 4.5:1</span>') + '</span>';
  };
  const useAs = (c) => (c.members && c.members[0] ? c.members[0].write : 'var(--ib-color-' + c.name + ')');
  const nameError = (n, except) => {
    if (!n) return 'Give it a name, such as promo.';
    if (!NAME_RE.test(n)) return 'Use lowercase letters, digits and dashes, such as promo or sale-green.';
    if ((colorData.library || []).includes(n)) return 'IzzyBlazor already has ' + n + '. Pick another name.';
    if (n !== except && colorData.own.some((c) => c.name === n)) return 'Your app already has ' + n + '. Pick another name.';
    return '';
  };
  const status = (html) => { document.getElementById('cstatus').innerHTML = html; };
  const statusLine = (icon, text, undo) => status('<span class="codicon codicon-' + icon + '" aria-hidden="true"></span><span>' + text + '</span>' + (undo ? '<button class="link" data-cundo>Undo</button>' : ''));

  const renderOwn = () => {
    const box = document.getElementById('own');
    if (!colorData) return;
    const own = colorData.own;
    if (colorData.failed) {
      box.innerHTML = '<div class="csec"><b>Your colors</b></div><p class="cnote">izzy couldn’t read your app’s colors. The IzzyBlazor log has the details.</p>';
      return;
    }
    if (!own.length && !adding) {
      box.innerHTML = '<div class="csec"><b>Your colors</b></div><div class="cempty"><span class="t"><b>You have no colors of your own yet.</b> Add one for anything IzzyBlazor’s colors don’t cover, like a stage or a category.</span><vscode-button icon="add" data-cmsg="add">Add Color</vscode-button></div>';
      return;
    }
    let rows = '';
    for (const c of own) {
      const isBusy = busy === c.name;
      const nameCell = renaming === c.name
        ? '<vscode-textfield id="renameField" value="' + escH(c.name) + '" aria-label="New name for ' + escH(c.name) + '"></vscode-textfield>'
        : escH(c.name);
      const cpick = pop && pop.key === c.name ? pop : null;
      const val = '<span class="cval">' + pairHtml(cpick ? cpick.light : c.light, cpick ? popDark(cpick, c) : c.dark, 'button', ' data-cpick="' + escH(c.name) + '" aria-haspopup="dialog" title="Change ' + escH(c.name) + '’s colors" aria-label="' + escH(c.name) + ': light ' + escH(full(c.light)) + ', dark ' + escH(full(c.dark) || '') + (c.darkFrom === 'light' ? ' (made from light)' : '') + '"')
        + '<code>' + escH(full(c.light)) + '</code><span class="dk" title="Dark mode uses ' + escH(full(c.dark) || '') + (c.darkFrom === 'light' ? ', which izzy makes from the light color' : '') + '.">dark: ' + (cpick ? (cpick.dark ? 'Custom' : 'Auto') : darkWord(c)) + '</span></span>';
      rows += '<tr data-row="' + escH(c.name) + '"' + (isBusy ? ' class="busy"' : '') + '><td class="nm">' + nameCell + '</td><td>' + val + '</td><td>' + (isBusy ? '<span class="cnote">Saving…</span>' : ratioHtml(c)) + '</td>'
        + '<td><button class="usechip" data-cmenu="' + escH(c.name) + '" data-copyonly="1" aria-haspopup="menu" aria-expanded="false" title="Copy how pages use it"><code>' + escH(useAs(c)) + '</code><span class="codicon codicon-chevron-down" aria-hidden="true"></span></button></td>'
        + '<td class="more"><button class="mbtn" data-cmenu="' + escH(c.name) + '" aria-haspopup="menu" aria-expanded="false" aria-label="More for ' + escH(c.name) + '" title="More for ' + escH(c.name) + '"><span class="codicon codicon-ellipsis" aria-hidden="true"></span></button></td></tr>';
      if (renaming === c.name) {
        const err = renamingError(c.name);
        rows += '<tr class="newbar"><td colspan="5"><div class="rowbar"><vscode-button data-cmsg="renameOk" data-cname="' + escH(c.name) + '">Rename</vscode-button><vscode-button secondary data-cmsg="renameCancel">Cancel</vscode-button><span class="cnote' + (err ? ' err' : '') + '" id="renameNote">' + escH(err || 'Pages that use the color are changed too.') + '</span></div></td></tr>';
      }
    }
    if (adding) {
      const err = adding.name ? nameError(adding.name) : '';
      const isBusy = busy === '+', cpick = pop && pop.key === '+' ? pop : adding;
      rows += '<tr class="newrow' + (isBusy ? ' busy' : '') + '"><td class="nm"><vscode-textfield id="newName" value="' + escH(adding.name) + '" placeholder="Name, such as promo" aria-label="Name of the new color"' + (err ? ' invalid' : '') + '></vscode-textfield></td>'
        + '<td><span class="cval">' + pairHtml(cpick.light, cpick.dark, 'button', ' data-cpick="+" aria-haspopup="dialog" title="Pick the new color" aria-label="The new color"') + '<code>' + escH(full(cpick.light)) + '</code><span class="dk">dark: ' + (cpick.dark ? 'Custom' : 'Auto') + '</span></span></td>'
        + '<td class="cnote">' + (isBusy ? 'Adding…' : 'izzy works it out') + '</td><td id="newUses">' + (NAME_RE.test(adding.name) ? '<code>Accent.' + escH(member(adding.name)) + '</code>' : '') + '</td><td></td></tr>'
        + '<tr class="newbar"><td colspan="5"><div class="rowbar"><vscode-button data-cmsg="saveNew"' + (err || !adding.name || isBusy ? ' disabled' : '') + '>Add</vscode-button><vscode-button secondary data-cmsg="cancelNew">Cancel</vscode-button>'
        + '<span id="newNote" class="cnote' + (err ? ' err' : '') + '">' + escH(err || 'Press Enter to add it. Another row follows for the next one.') + '</span></div></td></tr>';
    }
    const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('#newName, #renameField, [data-cpick], [data-cmenu]');
    const key = focused ? (focused.id || (focused.dataset.cpick ? 'p:' + focused.dataset.cpick : 'm:' + focused.dataset.cmenu + (focused.dataset.copyonly ? '+' : ''))) : '';
    box.innerHTML = '<div class="csec"><b>Your colors</b><span class="cn">' + own.length + '</span><span class="grow"></span><vscode-button icon="add" data-cmsg="add" title="Add a color of your own">Add Color</vscode-button></div>'
      + '<p class="csnote">These are your app’s own colors, for what IzzyBlazor’s don’t cover.</p>'
      + '<table class="ctable"><colgroup><col style="width:136px"><col style="width:272px"><col style="width:120px"><col style="width:208px"><col style="width:40px"></colgroup>'
      + '<thead><tr><th>Name</th><th>Light · dark</th><th>Text on it</th><th>Use it as</th><th aria-label="Actions"></th></tr></thead><tbody>' + rows + '</tbody></table>';
    if (key) {
      const again = [...box.querySelectorAll('#newName, #renameField, [data-cpick], [data-cmenu]')].find((el) => (el.id || (el.dataset.cpick ? 'p:' + el.dataset.cpick : 'm:' + el.dataset.cmenu + (el.dataset.copyonly ? '+' : ''))) === key);
      if (again) again.focus();
    }
  };
  let renameTo = '';
  const renamingError = (from) => renameTo === from || !renameTo ? '' : nameError(renameTo, from);

  // ---- IzzyBlazor's colors: a row per family, a column per role; then the page's colors as named chips ----
  const FAMILIES = ['primary', 'success', 'warning', 'danger', 'info', 'neutral'];
  const ROLES = [['Fill', 'buttons, badges', (f) => f], ['On it', 'text on the fill', (f) => 'on-' + f], ['As text', 'text on a surface', (f) => f + '-text'], ['Soft', 'tints, selections', (f) => f + '-soft']];
  const NAMES = { 'on-surface': 'Text', muted: 'Muted text', subtle: 'Subtle text', disabled: 'Disabled text', outline: 'Input border', focus: 'Focus ring' };
  const words = (v) => { const n = v.replace(/^--ib-(color-)?/, ''); if (NAMES[n]) return NAMES[n]; const w = n.split('-'); return w.map((x, i) => (i ? x : x[0].toUpperCase() + x.slice(1))).join(' '); };
  const libSwatch = (t) => {
    const l = (libColors.light || {})[t.name], d = (libColors.dark || {})[t.name];
    const tip = words(t.name) + '  ' + t.name + '\n' + (t.description || '') + (l || d ? ' Light ' + (l ? hexOf(l).toUpperCase() : '—') + ' · dark ' + (d ? hexOf(d).toUpperCase() : '—') + '.' : '');
    return '<span class="pair2" title="' + escH(tip) + '" tabindex="0" aria-label="' + escH(tip) + '"><i' + (l ? ' style="background:rgb(' + l.join(',') + ')"' : ' class="nomeasure"') + '></i><i' + (d ? ' style="background:rgb(' + d.join(',') + ')"' : ' class="nomeasure"') + '></i></span>';
  };
  const renderLibrary = () => {
    const box = document.getElementById('libColors');
    if (!colorData || !colorData.groups) return;
    const all = colorData.groups.flatMap((g) => g.colors.map((c) => Object.assign({ group: g.name }, c)));
    const byName = Object.fromEntries(all.map((t) => [t.name.replace(/^--ib-color-/, ''), t]));
    const inMatrix = new Set();
    let rows = '';
    for (const f of FAMILIES) {
      if (!byName[f]) continue;
      rows += '<tr><td><b>' + escH(f[0].toUpperCase() + f.slice(1)) + '</b></td>' + ROLES.map(([, , n]) => { const t = byName[n(f)]; if (t) inMatrix.add(t.name); return t ? '<td>' + libSwatch(t) + '</td>' : '<td class="na">—</td>'; }).join('') + '</tr>';
    }
    const chips = (list) => '<div class="lchips">' + list.map((t) => '<span class="lchip">' + libSwatch(t) + '<span class="w" title="' + escH(words(t.name)) + '">' + escH(words(t.name)) + '</span></span>').join('') + '</div>';
    const rest = (g) => all.filter((t) => t.group === g && !inMatrix.has(t.name));
    let html = '<table class="matrix"><colgroup><col style="width:112px">' + ROLES.map(() => '<col style="width:136px">').join('') + '</colgroup><thead><tr><th>Family</th>' + ROLES.map(([n, r]) => '<th>' + n + '<div class="r">' + r + '</div></th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table>';
    let count = inMatrix.size;
    for (const g of ['Page and surfaces', 'Text and lines', 'Made from other colors']) {
      const list = rest(g).filter((t) => t.name.startsWith('--ib-color-'));
      if (!list.length) continue;
      count += list.length;
      html += '<div class="lgrp">' + escH(g) + '<span class="cn">' + list.length + '</span></div>' + chips(list);
    }
    document.getElementById('libCount').textContent = String(count);
    box.innerHTML = html;
  };

  // ---- The picker: the light color, and the dark one as Auto (made from light) or Custom ----
  let pop = null;
  const toHsv = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [((h * 60) + 360) % 360, mx ? d / mx : 0, mx]; };
  const fromHsv = ([h, s, v]) => { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; };
  const popHtml = () => {
    const t = pop.target, v = pop[t] || pop.light, [h, s, b] = pop.hsv || toHsv(rgbOf(v) || [0, 0, 0]);
    return '<div class="sv" id="sv" style="background:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(' + h + ',100%,50%))" aria-label="Saturation and brightness"><span class="knob" style="left:' + (s * 100) + '%;top:' + ((1 - b) * 100) + '%"></span></div>'
      + '<input type="range" class="hue" id="hue" min="0" max="359" value="' + Math.round(h) + '" aria-label="Hue">'
      + '<div class="pf' + (t === 'light' ? ' on' : '') + '"><label for="pxLight">Light</label><input class="hx" id="pxLight" data-px="light" value="' + escH(full(pop.light) || '') + '" spellcheck="false"></div>'
      + '<div class="pf' + (t === 'dark' ? ' on' : '') + '"><label>Dark</label><span class="segs" role="radiogroup" aria-label="Dark"><button type="button" role="radio" class="seg" data-pdark="auto" aria-pressed="' + !pop.dark + '" aria-checked="' + !pop.dark + '">Auto</button><button type="button" role="radio" class="seg" data-pdark="custom" aria-pressed="' + !!pop.dark + '" aria-checked="' + !!pop.dark + '">Custom</button></span>'
      + (pop.dark ? '<input class="hx" id="pxDark" data-px="dark" value="' + escH(full(pop.dark) || '') + '" spellcheck="false" aria-label="Dark">' : '<span class="cnote">Auto makes it from the light color.</span>') + '</div>';
  };
  const drawPop = () => {
    let el = document.getElementById('cpop');
    if (!pop) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'cpop'; el.className = 'cpop'; el.setAttribute('role', 'dialog'); document.getElementById('colorsTab').appendChild(el); }
    el.setAttribute('aria-label', pop.key === '+' ? 'The new color' : pop.key + '’s colors');
    el.innerHTML = popHtml();
    placeOver(el, pop.anchor);
  };
  const placeOver = (el, key) => {
    const a = document.querySelector(key), host = document.getElementById('colorsTab');
    if (!a) return;
    const ar = a.getBoundingClientRect(), hr = host.getBoundingClientRect();
    el.style.left = Math.max(0, Math.min(ar.left - hr.left, host.clientWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = (ar.bottom - hr.top + 6) + 'px';
  };
  // Paint the row's swatch as the picker moves, without drawing the table again.
  const paintRow = () => {
    const b = document.querySelector('[data-cpick="' + CSS.escape(pop.key) + '"]');
    if (!b) return;
    const i = b.querySelectorAll('i'); i[0].style.background = full(pop.light) || '#000'; i[1].style.background = full(popDark(pop, ownOf(pop.key)) || pop.light) || '#000';
    const code = b.parentElement.querySelector('code'); if (code) code.textContent = full(pop.light) || '';
    const dk = b.parentElement.querySelector('.dk'); if (dk) dk.textContent = 'dark: ' + (pop.dark ? 'Custom' : 'Auto');
  };
  const openPop = (key) => {
    closeMenu();
    if (pop) closePop(true);
    const c = key === '+' ? adding : ownOf(key);
    if (!c) return;
    pop = { key, light: full(c.light) || '#000000', dark: key === '+' ? (full(c.dark) || '') : darkOf(c), target: 'light', anchor: '[data-cpick="' + CSS.escape(key) + '"]' };
    pop.orig = { light: pop.light, dark: pop.dark };
    drawPop();
    const f = document.getElementById('pxLight'); if (f) f.focus();
  };
  // Closing writes what changed (Escape puts it back as it was).
  const closePop = (keep) => {
    if (!pop) return;
    const p = pop; pop = null; drawPop();
    const light = full(p.light), dark = p.dark ? full(p.dark) : '';
    if (!keep || !light || (p.dark && !dark)) { renderOwn(); return; }
    if (p.key === '+') { if (adding) { adding.light = light; adding.dark = dark; } renderOwn(); return; }
    if (light === p.orig.light && dark === p.orig.dark) { renderOwn(); return; }
    saveColor(p.key, light, dark, p.orig);
    const b = document.querySelector('[data-cpick="' + CSS.escape(p.key) + '"]'); if (b) b.focus();
  };
  const setFromHsv = () => { pop[pop.target] = hexOf(fromHsv(pop.hsv)); const f = document.getElementById(pop.target === 'light' ? 'pxLight' : 'pxDark'); if (f) { f.value = pop[pop.target]; f.removeAttribute('aria-invalid'); } paintRow(); };
  const svAt = (e) => {
    const sv = document.getElementById('sv'), r = sv.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), b = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    pop.hsv = [(pop.hsv || toHsv(rgbOf(pop[pop.target]) || [0, 0, 0]))[0], s, b];
    const k = sv.querySelector('.knob'); k.style.left = (s * 100) + '%'; k.style.top = ((1 - b) * 100) + '%';
    setFromHsv();
  };
  document.addEventListener('pointerdown', (e) => {
    if (pop && e.target.id === 'sv') { e.target.setPointerCapture(e.pointerId); svAt(e); return; }
    if (pop && !e.target.closest('#cpop') && !e.target.closest('[data-cpick]')) closePop(true);
    if (menu && !e.target.closest('#cmenu') && !e.target.closest('[data-cmenu]')) closeMenu();
  }, true);
  document.addEventListener('pointermove', (e) => { if (pop && e.target.id === 'sv' && e.buttons) svAt(e); });
  document.addEventListener('input', (e) => {
    if (!pop) return;
    if (e.target.id === 'hue') {
      const base = pop.hsv || toHsv(rgbOf(pop[pop.target]) || [0, 0, 0]);
      pop.hsv = [Number(e.target.value), base[1] || 1, base[2] || 1];
      document.getElementById('sv').style.background = 'linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(' + pop.hsv[0] + ',100%,50%))';
      setFromHsv(); return;
    }
    if (e.target.dataset && e.target.dataset.px) {
      const v = full(e.target.value);
      e.target.setAttribute('aria-invalid', String(!v));
      if (v) { pop[e.target.dataset.px] = v; pop.hsv = null; paintRow(); }
    }
  });
  document.addEventListener('focusin', (e) => {
    if (!pop || !e.target.dataset || !e.target.dataset.px || pop.target === e.target.dataset.px) return;
    pop.target = e.target.dataset.px; pop.hsv = null;
    const at = e.target.id; drawPop(); const f = document.getElementById(at); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  });

  // ---- The … menu: copy each form of the name, Rename, Delete ----
  let menu = null;
  const closeMenu = () => { const el = document.getElementById('cmenu'); if (el) el.remove(); document.querySelectorAll('[data-cmenu][aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false')); const m = menu; menu = null; return m; };
  const openMenu = (btn) => {
    const name = btn.dataset.cmenu, c = ownOf(name);
    if (!c) return;
    closeMenu(); if (pop) closePop(true);
    menu = { name, btn };
    const copies = [...(c.members || []).map((m) => m.write), 'var(--ib-color-' + name + ')'];
    let html = copies.map((t) => '<button role="menuitem" data-ccopy="' + escH(t) + '">Copy ' + escH(t) + '</button>').join('');
    if (!btn.dataset.copyonly) {
      html += '<hr>' + (c.members && c.members[0] ? '<button role="menuitem" data-copen="' + escH(c.members[0].path) + '" data-line="' + c.members[0].line + '">Open ' + escH(c.members[0].path.replace(/^.*\//, '')) + '</button>' : '')
        + '<button role="menuitem" data-cmsg="rename" data-cname="' + escH(name) + '">Rename…</button><button role="menuitem" data-cmsg="remove" data-cname="' + escH(name) + '">Delete…</button>';
    }
    const el = document.createElement('div'); el.id = 'cmenu'; el.className = 'cmenu'; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', name);
    el.innerHTML = html; document.getElementById('colorsTab').appendChild(el);
    btn.setAttribute('aria-expanded', 'true');
    const a = btn.getBoundingClientRect(), hr = document.getElementById('colorsTab').getBoundingClientRect();
    el.style.top = (a.bottom - hr.top + 4) + 'px';
    el.style.left = Math.max(0, (btn.dataset.copyonly ? a.left : a.right - el.offsetWidth) - hr.left) + 'px';
    el.querySelector('button').focus();
  };
  document.addEventListener('keydown', (e) => {
    if (menu && e.target.closest && e.target.closest('#cmenu')) {
      const items = [...document.querySelectorAll('#cmenu button')], i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); const m = closeMenu(); if (m) m.btn.focus(); }
      return;
    }
    if (pop && e.target.closest && e.target.closest('#cpop')) {
      if (e.key === 'Escape') { e.preventDefault(); const k = pop.key; pop.light = pop.orig.light; pop.dark = pop.orig.dark; paintRow(); closePop(false); const b = document.querySelector('[data-cpick="' + CSS.escape(k) + '"]'); if (b) b.focus(); }
      else if (e.key === 'Enter') { e.preventDefault(); closePop(true); }
    }
  }, true);

  const saveNew = () => {
    if (!adding || busy || nameError(adding.name)) return;
    busy = '+'; doing = 'Added ' + adding.name + '.';
    vscode.postMessage({ type: 'color.save', name: adding.name, light: full(adding.light), dark: adding.dark ? full(adding.dark) : undefined, isNew: true });
    renderOwn();
  };
  // A change to a color of the app's own: written at once.
  const saveColor = (name, light, dark, was) => {
    if (busy) return;
    busy = name;
    doing = light !== was.light && dark !== was.dark ? 'Changed ' + name + '’s colors.'
      : light !== was.light ? 'Changed ' + name + '’s light color to ' + light + '.'
      : dark ? 'Changed ' + name + '’s dark color to ' + dark + '.' : 'Set ' + name + '’s dark color back to Auto.';
    vscode.postMessage({ type: 'color.save', name, light, dark: dark || undefined });
    renderOwn();
  };
  const startRename = (name) => { renaming = name; renameTo = name; renderOwn(); setTimeout(() => { const f = document.getElementById('renameField'); if (f) { f.focus(); } }, 0); };
  const commitRename = () => {
    const from = renaming;
    if (!from || busy) return;
    if (!renameTo || renameTo === from) { renaming = null; renderOwn(); return; }
    if (renamingError(from)) return;
    busy = from; doing = 'Renamed ' + from + ' to ' + renameTo + '.';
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
      const note = document.getElementById('newNote'); if (note) { note.className = 'cnote' + (err ? ' err' : ''); note.textContent = err || 'Press Enter to add it. Another row follows for the next one.'; }
      const uses = document.getElementById('newUses'); if (uses) uses.innerHTML = NAME_RE.test(adding.name) ? '<code>Accent.' + escH(member(adding.name)) + '</code>' : '';
      return;
    }
    if (el.id === 'renameField') {
      renameTo = typed(e).trim();
      const err = renamingError(renaming);
      el.invalid = !!err;
      const note = document.getElementById('renameNote'); if (note) { note.className = 'cnote' + (err ? ' err' : ''); note.textContent = err || 'Pages that use the color are changed too.'; }
    }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    const el = e.target;
    if (el.id === 'renameField') { e.preventDefault(); if (e.key === 'Enter') commitRename(); else { renaming = null; renderOwn(); } return; }
    if (el.id === 'newName') { e.preventDefault(); if (e.key === 'Enter') saveNew(); else { adding = null; renderOwn(); } }
  }, true);
  document.addEventListener('click', (e) => {
    const t0 = e.target.closest && e.target.closest('[data-totab]');
    if (t0) { showTab(['theme', 'colors', 'icons'].indexOf(t0.dataset.totab), true); return; }
    const p = e.target.closest && e.target.closest('[data-cpick]');
    if (p) { if (pop && pop.key === p.dataset.cpick) closePop(true); else openPop(p.dataset.cpick); return; }
    const d = e.target.closest && e.target.closest('[data-pdark]');
    if (d && pop) { pop.dark = d.dataset.pdark === 'custom' ? (pop.dark || full(pop.light)) : ''; pop.target = pop.dark ? 'dark' : 'light'; pop.hsv = null; drawPop(); paintRow(); const f = document.getElementById(pop.dark ? 'pxDark' : 'pxLight'); if (f) f.focus(); return; }
    const mb = e.target.closest && e.target.closest('[data-cmenu]');
    if (mb) { if (menu && menu.btn === mb) closeMenu(); else openMenu(mb); return; }
    const cp = e.target.closest && e.target.closest('[data-ccopy]');
    if (cp) { closeMenu(); vscode.postMessage({ type: 'color.copy', value: cp.dataset.ccopy }); statusLine('copy', 'Copied ' + escH(cp.dataset.ccopy) + '.'); return; }
    const o = e.target.closest && e.target.closest('[data-copen]');
    if (o) { closeMenu(); vscode.postMessage({ type: 'color.open', value: o.dataset.copen, line: Number(o.dataset.line) }); return; }
    if (e.target.closest && e.target.closest('[data-cundo]')) { status('<span class="cnote">Undoing…</span>'); vscode.postMessage({ type: 'color.undo' }); return; }
    const t = e.target.closest && e.target.closest('[data-cmsg]');
    if (!t || t.disabled) return;
    closeMenu();
    const what = t.dataset.cmsg, name = t.dataset.cname;
    if (what === 'add') { if (!adding) adding = fresh(); renderOwn(); setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 0); return; }
    if (what === 'cancelNew') { adding = null; renderOwn(); return; }
    if (what === 'saveNew') { saveNew(); return; }
    if (what === 'rename') { startRename(name); return; }
    if (what === 'renameOk') { commitRename(); return; }
    if (what === 'renameCancel') { renaming = null; renderOwn(); return; }
    if (what === 'remove' && !busy) { busy = name; doing = 'Deleted ' + name + '.'; renderOwn(); vscode.postMessage({ type: 'color.remove', name }); }
  });
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'colors') {
      colorData = data;
      libTokens = (data.groups || []).flatMap((g) => g.colors.map((c) => c.name));
      if (!pop) renderOwn();
      renderLibrary();
      send('light'); send('dark');
    }
    if (data.type === 'colorDone') {
      const wasNew = busy === '+';
      busy = null;
      if (data.what === 'undone') { statusLine('discard', 'Undid the change.'); renderOwn(); return; }
      if (data.what === 'cancelled') { status(''); renderOwn(); return; }
      if (data.ok) {
        statusLine('pass', escH(doing) + (data.warnings || []).map((w) => ' ' + escH(w)).join(''), data.undo);
        if (wasNew) adding = fresh();
      } else if (data.error) {
        statusLine('error', escH(data.error));
      } else {
        status('');
      }
      renderOwn();
      if (wasNew && data.ok) setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 0);
    }
    if (data.type === 'tab') {
      showTab(['theme', 'colors', 'icons'].indexOf(data.tab));
      if (data.add && colorData && !adding) { adding = fresh(); renderOwn(); setTimeout(() => { const n = document.getElementById('newName'); if (n) n.focus(); }, 50); }
    }
  });
`;
