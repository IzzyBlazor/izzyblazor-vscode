// The Settings page: App, Appearance, Database, Sign-in, Policies and Email, each opening on what the app has. Shared-ready:
// it knows izzy's JSON and the messages it sends the IDE (see configurePage.ts), nothing about VS Code itself
// beyond acquireVsCodeApi, which the other IDEs' hosts provide the same way.
(() => {
  const host = acquireVsCodeApi();
  const saved = host.getState() || {};
  let view = null;
  let tab = saved.tab || 'app';
  /** Per tab (Sign-in: per way of signing in): what the person typed, not yet reviewed. */
  const edits = {};
  /** The Sign-in tab's way shown. */
  let way = saved.way;
  const ekey = (t) => (t === 'auth' ? 'auth:' + way : t);
  const E = (t) => (edits[ekey(t)] ??= {});
  /** Accounts: izzy's `user --json` (`{ users, roles }` or `{ error }`), the filter, the row opened and its picks, Add a Person, izzy's last answer. */
  const accts = { data: null, asked: false, filter: '', open: null, picks: [], confirm: false, add: null, busy: false, result: null };
  /** Per tab: 'preparing' while izzy previews, the review while it's shown. */
  const reviewing = {};
  /** izzy's refusal of a tab's change, by tab: shown in the bar. */
  const barRefused = {};
  const applied = {};
  const commands = {};
  const checking = {};
  let preset = null;
  /** Pictures of files picked with Browse, before they're in the app (data: addresses from the IDE). */
  const pics = {};
  let policy = saved.policy;
  let newPolicy = null;
  /**
   * Database › Tables: the tables picked (by key; a new read starts again from the pulled ones), the rows opened,
   * the store of a first pull, whether the not-pulled list is open, izzy reading, a pull being reviewed.
   */
  const pull = { at: 0, picked: new Set(), open: new Set(), store: 'ef', locked: false, reading: false, busy: false, command: '' };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = (name, cls = '') => `<vscode-icon name="${name}" class="${cls}"></vscode-icon>`;
  /** A command with each word kept whole, so a line breaks between words, never at a flag's hyphen. */
  const cmdHtml = (text) => (!text ? '' : String(text).split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' '));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${plural(Math.round(s / 60), 'minute', 'minutes')} ago` : `${plural(Math.round(s / 3600), 'hour', 'hours')} ago`; };
  const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  /** The fields whose (i) is open, kept while the page is. */
  const infoOpen = new Set();
  /** The policies' long lists shown whole (`<policy>.pages`). */
  const showAll = new Set();
  /** The Sign-in status line's Why? open. */
  let proxyWhy = false;
  const keep = () => host.setState({ tab, policy, way });

  // The tabs are bound once, on their strip (drawn in the first HTML, then again with each state). Arrow keys, Home and
  // End move between them, as in VS Code's own tab lists.
  $('areas')?.addEventListener('click', (e) => { const b = e.target.closest?.('[data-area]'); if (b) { go(b.dataset.area); } });
  $('areas')?.addEventListener('keydown', (e) => {
    const tabs = [...$('areas').querySelectorAll('[data-area]')];
    const at = tabs.findIndex((t) => t.dataset.area === tab);
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (to === null || !tabs.length) { return; }
    e.preventDefault();
    const t = tabs[(to + tabs.length) % tabs.length];
    go(t.dataset.area, true);
  });
  /** The App tab's pictures: when they're all that changed, Apply writes them at once (a review of a picture shows nothing). */
  const IMAGES = ['Icons', 'SocialImage'];
  let imageBusy = false;
  function saveImage(values, what) {
    imageBusy = true; delete applied.app; render();
    host.postMessage({ type: 'image', values, what });
  }

  window.addEventListener('message', (e) => {
    const m = e.data;
    switch (m.type) {
      case 'state': view = m.view; if (!view.dbMissing) { dbu.running = false; dbu.making = false; dbu.error = ''; } if (m.tab) { tab = m.tab; } if (accts.data?.error) { accts.asked = false; accts.data = null; } ppl.asked = false; for (const k of Object.keys(checking)) { delete checking[k]; } tablesRead(); render(); break;
      // A database that isn't made yet: Run the App started it, Make It Now is running or failed.
      case 'appStarting': dbu.running = true; dbu.error = ''; render(); break;
      case 'dbMaking': dbu.making = true; dbu.error = ''; render(); break;
      case 'dbUpdateFailed': dbu.making = false; dbu.error = m.error || 'izzy couldn’t make it. The log has the details.'; render(); break;
      case 'readingTables': pull.reading = true; if (tab === 'database') { render(); } break;
      case 'pullCommand': pull.command = m.text; { const c = $('pullCmd'); if (c && pullReady()) { c.innerHTML = cmdHtml(m.text); } } break;
      case 'tab': tab = m.tab; keep(); render(); break;
      case 'command': {
        if (barRefused[m.tab] && commands[m.tab] !== undefined && commands[m.tab] !== m.text) { delete barRefused[m.tab]; $('barRefused')?.remove(); }
        commands[m.tab] = m.text; const c = $('cmd'); if (c && tab === m.tab) { c.innerHTML = cmdHtml(m.text); } break;
      }
      case 'preparing': reviewing[m.tab] = 'preparing'; delete applied[m.tab]; delete barRefused[m.tab]; render(); break;
      // izzy wouldn't make the change: its sentence by the bar, until the settings change or it's asked again.
      case 'refused': barRefused[m.tab] = m.message; break;
      case 'review': reviewing[m.tab] = m; render(); break;
      case 'reviewEnd': delete reviewing[m.tab]; pull.busy = false; render(); break;
      case 'applied': {
        delete reviewing[m.tab]; applied[m.tab] = m.what;
        // A pull leaves the database's settings as typed.
        if (!pull.busy) { edits[ekey(m.tab)] = {}; IzzyFields.forget(ekey(m.tab)); preset = null; useString = false; newPolicy = null; if (m.tab === 'policies') { renaming = null; pRefused = null; for (const k of Object.keys(pEdits)) { delete pEdits[k]; } } }
        pull.busy = false; render(); break;
      }
      case 'checking': checking[m.tab] = true; render(); break;
      case 'imageDone': imageBusy = false; if (m.what) { for (const f of m.fields) { delete E(m.tab)[f]; } applied[m.tab] = m.what; } render(); break;
      case 'select': policy = m.name; renaming = null; pRefused = null; delete pEdits[m.name]; keep(); render(); break;
      case 'policyRefused': pRefused = m; render(); break;
      // A removal izzy refused (its sentence), or one applied with izzy's notes (what stays, what's next).
      case 'wayRefused': wayRefused = m; way = m.way; switching = null; keep(); render(); break;
      case 'wayRemoved': removed = m; if (!m.then) { switching = null; } render(); break;
      case 'users': accts.data = m; if (tab === 'auth') { render(); } break;
      // People to preview as: izzy's list (only the people and the list's row drawn again), the command, a change done.
      case 'personas': {
        // Drawn again only when the list changed: izzy reads it again after each change in the app, maybe while someone types.
        const was = ppl.data ? JSON.stringify([ppl.data.error, ppl.data.installed, ppl.data.personas, peopleRoles()]) : null;
        const had = !!ppl.data?.accounts;
        ppl.data = m;
        // The accounts' rows get their Preview As once izzy says the app takes accounts (not while a row or the form is open).
        if (tab === 'auth' && had !== !!m.accounts && !accts.open && !accts.add) { redrawAccounts(document.activeElement?.id === 'acctFilter' ? 'acctFilter' : undefined); }
        if ($('peopleState')) { $('peopleState').textContent = peopleState(); }
        if (tab === 'auth' && way === 'people' && !reviewing.auth && had !== !!m.accounts) { render(); }
        else if (tab === 'auth' && way === 'people' && !reviewing.auth && was !== JSON.stringify([m.error, m.installed, m.personas, peopleRoles()])) { redrawPeople(); }
        // A policy's Preview as buttons: only their row, so a field being edited keeps its focus.
        if (tab === 'policies' && $('pAs')) { const p = (view.policies?.policies || []).find((x) => x.name === policy); if (p) { $('pAs').innerHTML = policyAsHtml(p); wirePolicyAs(); } }
        break;
      }
      case 'personaCommand': ppl.command = m.text; { const c = $('pnCmd'); if (c && personValues().name && !nameTaken()) { c.innerHTML = cmdHtml(m.text); } } break;
      case 'personaDone': ppl.busy = false; if (m.applied && m.op === 'add') { IzzyFields.forget(ekey('auth')); ppl.form = { name: '', roles: [], claims: [], user: '' }; ppl.command = ''; } if (tab === 'auth' && way === 'people') { render(); } break;
      case 'way': tab = 'auth'; way = m.way; removing = null; wayRefused = null; keep(); render(); break;
      case 'userDone': userDone(m); break;
      case 'browsed': {
        const files = m.files || [{ value: m.value, image: m.image }];
        for (const f of files) { if (f.image) { pics[f.value] = f.image; } if (f.kind) { kinds[f.value] = f.kind; } }
        // A list (the site icons): the file is added to it, in place of the one of its kind and size (izzy takes one of each).
        const s = view?.[m.tab]?.settings?.properties?.[m.field];
        if (s?.type === 'array') { const list = [...shownList(m.tab, m.field, s)]; for (const { value: v } of files) { if (list.includes(v)) { continue; } const k = kindOf(v), i = k ? list.findIndex((x) => kindOf(x) === k) : -1; if (i < 0) { list.push(v); } else { list[i] = v; } } E(m.tab)[m.field] = list; } else { E(m.tab)[m.field] = m.value; }
        if (tab === m.tab) { render(); askCommand(); }
        break;
      }
    }
  });

  // ------------------------------------------------------------ the page

  // The Settings page (Israel, Dec 5, the side bar doc): a tab per area across the top, as on the canvas's Settings
  // boards. A tab carries only short state (a warning icon, the count of policies); the rest is the area's status line.
  const ICONS = { app: 'project', database: 'database', auth: 'account', policies: 'shield', email: 'mail' };

  function tabsHtml() {
    return (view.areas || []).map((a) => {
      const on = a.id === tab;
      const tip = [a.state, a.warnings ? plural(a.warnings, 'warning', 'warnings') : ''].filter(Boolean).join(' · ');
      const ic = a.warnings ? '<span class="codicon codicon-warning warn" aria-hidden="true"></span>' : `<span class="codicon codicon-${ICONS[a.id]}" aria-hidden="true"></span>`;
      const count = a.count !== undefined ? `<span class="count">${a.count}</span>` : '';
      return `<button role="tab" class="stab" id="tab-${a.id}" data-area="${a.id}" aria-selected="${on}" tabindex="${on ? 0 : -1}"${tip ? ` title="${esc(tip)}"` : ''}>${ic}<span>${esc(a.label)}</span>${count}</button>`;
    }).join('');
  }
  /** Another area. From the keyboard the focus stays on the tabs. */
  function go(id, keys) {
    if (!id || id === tab) { return; }
    tab = id; keep(); host.postMessage({ type: 'tab', tab }); render();
    if (keys) { $('tab-' + tab)?.focus(); } else { $('main')?.focus(); }
  }

  function render() {
    if (!view) { return; }
    $('app').removeAttribute('aria-busy');
    $('areas').innerHTML = tabsHtml();
    $('app').setAttribute('aria-labelledby', 'tab-' + tab);
    $('app').innerHTML = `<main id="main" tabindex="-1">${body()}</main>`;
    after();
  }

  function body() {
    const r = reviewing[tab];
    if (r === 'preparing') { return `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>izzy is working out the changes…</span></div>`; }
    if (r) { return reviewHtml(r); }
    const done = tab === 'app' && imageBusy ? `<div class="done" role="status"><vscode-progress-ring></vscode-progress-ring><span class="t">Saving…</span></div>` : applied[tab] ? doneHtml(tab) : '';
    if (tab === 'email') { return done + emailHtml(); }
    if (tab === 'database') { return done + databaseHtml(); }
    // After a removal, izzy's notes under the line with Undo: what stays (the accounts' data) and what's next.
    const notes = tab === 'auth' && applied.auth && removed?.notes?.length ? `<ul class="warnings notes">${removed.notes.map((x) => `<li>${icon('info')}<span>${esc(x)}</span></li>`).join('')}</ul>` : '';
    if (tab === 'auth') { return done + notes + authHtml(); }
    if (tab === 'app') { return done + appHtml(); }
    return done + policiesHtml();
  }

  function status(kind, ic, html, acts = '') {
    return `<div class="status ${kind}">${icon(ic, 'ic')}<div class="msg">${html}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
  }
  /** A tab's status as its heading, a line under it and its buttons (the roles board's S0 and P1), on every tab. */
  const shead = (h, line = '', acts = '') => `<div class="shead-row"><h1 class="shead">${h}</h1>${line ? `<p class="dim sline">${line}</p>` : ''}${acts ? `<div class="buttons sacts">${acts}</div>` : ''}</div>`;
  /** Something wrong under the heading: a banner with its one action. */
  const sbanner = (kind, msg, act = '') => `<div class="sbanner ${kind}" role="${kind === 'err' ? 'alert' : 'note'}">${icon({ err: 'error', info: 'info' }[kind] || 'warning', 'ic')}<span class="msg">${msg}</span>${act}</div>`;
  const btn = (id, label, secondary, extra = '') => `<vscode-button id="${id}" ${secondary ? 'secondary' : ''} ${extra}>${label}</vscode-button>`;
  const unreadable = (id) => view.errors?.[id] && status('err', 'error', `<b>izzy couldn’t read this.</b> ${esc(view.errors[id])}`);
  /** izzy's detail for a warning (`warningsDetail`): its id, the fix as an izzy command, a docs link. */
  const detailOf = (state, w) => (state?.warningsDetail || []).find((d) => d.message === w);
  const SMALL = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'with']);
  /** izzy's fix label as a button: Title Case, an ellipsis for the review that follows ("Change Them to AppTitle…"). */
  const fixLabel = (l) => `${String(l).split(' ').map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ')}…`;
  const fixBtn = (d) => (d?.fix && d.id ? `<button class="link" data-fix="${esc(d.id)}">${esc(fixLabel(d.fix.label))}</button>` : '');
  /** Claims, wherever a field takes them: "claims" is ASP.NET Core's word, but new to many, so an (i) says what one is, with Microsoft's page. */
  const CLAIMS_DOCS = 'https://learn.microsoft.com/aspnet/core/security/authorization/claims';
  const claimsInfo = (key) => {
    const open = infoOpen.has(key);
    return [`<vscode-icon name="info" action-icon data-info="${key}" title="What’s a claim?" label="What’s a claim?" aria-expanded="${open}"></vscode-icon>`,
      `<p class="help more" id="info-${key}" ${open ? '' : 'hidden'}>A claim is a fact about the person, such as Region=EU. Policies and pages can check it, as they check roles. <button class="link" data-link="${CLAIMS_DOCS}">Learn More</button></p>`];
  };
  const docsBtn = (d) => (d?.docs ? `<button class="link" data-link="${esc(d.docs)}">Learn More</button>` : '');
  /**
   * izzy's warnings, each with its fix and docs link when izzy gives them (`state`: the tab's state, for
   * `warningsDetail`; an entry the page reworded is `{ text, d }`).
   */
  const warnList = (ws, state) => (ws?.length ? `<ul class="warnings">${ws.map((x) => { const w = typeof x === 'string' ? x : x.text; const d = typeof x === 'string' ? detailOf(state, x) : x.d; return `<li>${icon(d?.level === 'suggestion' ? 'lightbulb' : 'warning')}<span>${esc(w)}${d?.fix || d?.docs ? ` ${fixBtn(d)} ${docsBtn(d)}` : ''}</span></li>`; }).join('')}</ul>` : '');

  // ------------------------------------------------------------ review, in place of the tab

  function reviewHtml(r) {
    const n = r.files.length;
    const head = n ? `Review: ${plural(n, 'file', 'files')} will change` : 'Review: no files change';
    const KIND = { new: ['new-file', 'New', 'Show the new file'], changed: ['diff-modified', 'Changed', 'Show the change'], deleted: ['trash', 'Deleted', 'Show the file as it is now'] };
    const row = (f) => `<li><button class="file" data-diff="${esc(f.path)}" title="${KIND[f.kind][2]} beside this page">
      ${icon(KIND[f.kind][0])}<span class="p">${esc(f.path)}</span><span class="kind">${KIND[f.kind][1]}</span>
      ${f.added ? `<span class="plus">+${f.added}</span>` : ''}${f.removed ? `<span class="minus">−${f.removed}</span>` : ''}</button></li>`;
    // Deleted files (removing a way to sign in deletes dozens): folded under one line when there are many.
    const gone = r.files.filter((f) => f.kind === 'deleted');
    const files = r.files.filter((f) => f.kind !== 'deleted').map(row).join('')
      + (gone.length > 5 ? `<li><details class="gone"><summary>${icon('trash')}<span>Deletes ${gone.length} files</span>${icon('chevron-down', 'chev')}</summary><ul class="files">${gone.map(row).join('')}</ul></details></li>` : gone.map(row).join(''));
    const pkgs = (r.packages || []).map((p) => `<li class="pkg">${icon('package')}<span>${esc(p)} added to the project</span></li>`).join('');
    const secret = r.secret ? `<li class="secret">${icon('lock')}<span>${tab === 'email' || tab === 'database' ? 'The password' : 'The secret'} goes to user secrets on this machine, not shown (${esc(r.secret)})</span></li>` : '';
    return `<section class="review" aria-label="Review"><h2>${head}</h2>
      <p class="dim">${n ? 'The changes open beside this page: pick a file to see it. Nothing is written until you apply.' : 'Only the secret changes, kept on this machine and never in a file.'}</p>
      ${warnList(r.warnings)}
      <ul class="files">${files}${pkgs}${secret}</ul>
      <div class="buttons">${btn('apply', n ? 'Apply' : 'Save')}${btn('discard', 'Discard', true)}</div></section>`;
  }

  function doneHtml(t) {
    const files = /^(Created|Changed|Deleted)/.test(applied[t]);
    return `<div class="done" role="status">${icon('pass')}<span class="t">${esc(applied[t])}.</span>${btn('undo', 'Undo', true)}${files ? btn('build', 'Build the App', true) : ''}<vscode-icon name="close" action-icon id="doneClose" label="Dismiss" title="Dismiss (Undo Last Change in the Project view still takes it back)"></vscode-icon></div>`;
  }

  // ------------------------------------------------------------ settings fields from izzy's settings

  /** The field's value as the app has it, as text. */
  const appValue = (s) => (s.default === undefined || s.default === null ? '' : String(s.default));
  /** The value shown: typed, else the app's. */
  const shownValue = (t, name, s) => (name in E(t) ? E(t)[name] : (s.writeOnly ? '' : appValue(s)));
  /** A list's entries: as edited, else the app's. */
  const shownList = (t, name, s) => (Array.isArray(E(t)[name]) ? E(t)[name] : Array.isArray(s.default) ? s.default : []);
  const modified = (t, name, s) => name in E(t) && (s.type === 'array' ? JSON.stringify(shownList(t, name, s)) !== JSON.stringify(s.default || [])
    : s.writeOnly ? E(t)[name] !== '' : E(t)[name] !== appValue(s));

  function field(t, name, s, overlay = {}) {
    const v = shownValue(t, name, s);
    const label = overlay.label || s.title || name;
    // Under the field: one short line, only when it's needed to fill it in right or is about safety. An (i) beside
    // the label only for rare, optional detail (a syntax, jargon), chosen field by field: never izzy's description by
    // default, or nearly every field would have one.
    let help = overlay.help ?? '';
    const info = overlay.info ?? '';
    let control;
    if (s.enum) {
      const titles = overlay.titles || s['x-enum-titles'] || [];
      // Not set: what that means ("Prefer (the default)"), not the first choice, which would look like a setting.
      const unset = v === '' && overlay.unset ? `<vscode-option value="" selected>${esc(overlay.unset)}</vscode-option>` : '';
      const opts = s.enum.map((o, i) => (unset && o === overlay.same ? '' : `<vscode-option value="${esc(o)}" ${String(v) === o ? 'selected' : ''}>${esc(titles[i] || o)}</vscode-option>`)).join('');
      control = `<vscode-single-select data-f="${esc(name)}" aria-label="${esc(label)}">${unset}${opts}</vscode-single-select>`;
    } else if (s.type === 'boolean') {
      control = `<vscode-checkbox data-f="${esc(name)}" label="${esc(label)}" ${String(v) === 'true' ? 'checked' : ''}></vscode-checkbox>`;
    } else if (s.writeOnly || s['x-secret']) {
      const has = overlay.has ?? s['x-has-value'];
      if (has) { help = 'This machine has one in user secrets. Leave the field empty to keep it.'; }
      control = `<vscode-textfield type="password" data-f="${esc(name)}" value="${esc(v)}" placeholder="${esc(overlay.placeholder || '')}" autocomplete="off" aria-label="${esc(label)}"></vscode-textfield>`;
    } else if (s['x-kind'] === 'icon') {
      // izzy's icons by picture. The app's own icon can be changed, not taken out (izzy refuses an empty one).
      control = IzzyIcons.field({ key: name, value: v, empty: overlay.unset || 'None', label, clear: false });
    } else if (overlay.rows) {
      control = `<vscode-textarea data-f="${esc(name)}" rows="${overlay.rows}" resize="vertical" value="${esc(v)}" placeholder="${esc(overlay.placeholder || '')}" aria-label="${esc(label)}"></vscode-textarea>`;
    } else {
      control = `<vscode-textfield data-f="${esc(name)}" ${s.type === 'integer' ? 'type="number"' : ''} ${overlay.auto === undefined ? `value="${esc(v)}"` : IzzyFields.attrs(name in E(t) || v !== overlay.auto ? v : '', overlay.auto)} placeholder="${esc(overlay.placeholder || '')}" aria-label="${esc(label)}"></vscode-textfield>`;
      if (overlay.browse) { control = `<div class="withbtn">${control}<vscode-button secondary data-browse="${esc(name)}">Browse…</vscode-button></div>`; }
    }
    const key = `${t}.${name}`, open = infoOpen.has(key);
    const tip = info ? `<vscode-icon name="info" action-icon data-info="${esc(key)}" title="${esc(info)}" label="About ${esc(label)}" aria-expanded="${open}"></vscode-icon>` : '';
    const lab = s.type === 'boolean' ? (tip ? `<div class="lab">${control}${tip}</div>` : control) : `<div class="lab"><vscode-label>${esc(label)}</vscode-label>${tip}</div>`;
    const more = info ? `<p class="help more" id="info-${esc(key)}" ${open ? '' : 'hidden'}>${esc(info)}</p>` : '';
    return `<div class="f ${modified(t, name, s) ? 'mod' : ''}" data-field="${esc(name)}">${lab}${s.type === 'boolean' ? '' : control}${help || overlay.live ? `<p class="help" ${help ? '' : 'hidden'}>${esc(help)}</p>` : ''}${overlay.note || ''}${more}</div>`;
  }

  /** What changed, for the bar: "2 changes: Port and Security." */
  function changes(t, props, overlay) {
    return Object.entries(props).filter(([n, s]) => modified(t, n, s)).map(([n, s]) => overlay[n]?.label || s.title || n);
  }

  /** The values sent to izzy: set up, every one filled in; a change, only what differs. */
  function values(t, props, setUp) {
    const out = {};
    for (const [n, s] of Object.entries(props)) {
      if (s.type === 'array') { if (modified(t, n, s)) { out[n] = shownList(t, n, s); } continue; }
      const v = shownValue(t, n, s);
      if (setUp ? modified(t, n, s) : v !== '') { out[n] = s.type === 'integer' && v !== '' ? Number(v) : s.type === 'boolean' ? v === 'true' : v; }
    }
    return out;
  }

  // ------------------------------------------------------------ what's required and what's wrong (fields.js)

  /** A button that waits for the form: it looks disabled, and pressing it says what's missing. */
  const notYet = (ready) => (ready ? '' : 'class="notyet" aria-disabled="true"');
  const nobodyIn = (v) => !(v.Role || []).length && !(v.Claim || []).length && !v.Authenticated;
  const whoAsk = () => { const p = policyProps(); const xs = ['choose a role', ...(p.Claim ? ['add a claim'] : []), ...(p.Authenticated ? ['tick Anyone signed in'] : [])]; return `Let someone in: ${xs.length < 2 ? xs[0] : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`}.`; };
  /** What the area shown can't go on without; `scope` is the bar it belongs to. izzy marks its settings; the sentences, and the fields that aren't izzy's, are the page's. */
  function required() {
    if (!view || reviewing[tab]) { return []; }
    const f = (p, n, label, say, scope = 'form') => ({ name: n, label, say, scope, empty: String(shownValue(tab, n, p[n]) ?? '').trim() === '' });
    const SAY = { email: { Host: 'Enter your email service’s server.', From: 'Enter the address your email comes from.' },
      database: { File: 'Enter the database file’s path.', Host: 'Enter the server’s name or address.', Name: 'Enter the database’s name.' } };
    const LABEL = { Host: 'Server', From: 'From address', Name: 'Database' };
    const needed = (p, kind) => Object.entries(p).filter(([, s]) => s['x-required-for']?.includes(kind))
      .map(([n, s]) => { const label = LABEL[n] || s.title || n; return f(p, n, label, SAY[tab][n] || `Enter a value for ${label}.`); });
    if (tab === 'email' && view.email && !view.email.provider) { return needed(view.email.settings.properties, 'smtp'); }
    if (tab === 'database' && view.database) {
      const d = view.database, p = d.settings.properties, kind = dbKind();
      if (useString) { return d.provider === kind ? [] : [f(p, 'ConnectionString', 'Connection string', 'Paste the connection string.')]; }
      return needed(p, kind);
    }
    if (tab === 'auth' && view.auth) {
      const w = signInWay(), out = [];
      if (!w || w.blocked) { return out; }
      if (w.id === 'people') { return ppl.data && !ppl.data.error ? [{ name: 'pnName', label: 'Name', scope: 'person', empty: !personValues().name, say: 'Give the person a name.' }] : out; }
      for (const [n, x] of Object.entries(w.props)) { if (x['x-required']) { out.push(f(w.props, n, x.title || n, n === 'Authority' ? 'Enter the address of your sign-in provider.' : `Paste the ${x.title || n} from the registration.`)); } }
      if (accts.add) { out.push({ name: 'addEmail', label: 'Email', scope: 'add', empty: !accts.add.email.trim(), say: 'Enter the person’s email address.' }); }
      return out;
    }
    if (tab === 'policies' && view.auth?.providers?.length) {
      const who = (empty, scope) => ({ name: 'who', label: 'who gets in', verb: 'Choose', scope, empty, say: whoAsk() });
      if (newPolicy) { return [{ name: 'pName', label: 'Name', scope: 'new', empty: !newPolicy.Name, say: 'Give the policy a name.' }, who(nobodyIn(policyValues(newPolicy)), 'new')]; }
      if (renaming) { return [{ name: 'pTo', label: 'New name', scope: 'rename', empty: !renaming.to, say: 'Enter the new name.' }]; }
      const p = (view.policies?.policies || []).find((x) => x.name === policy);
      const ch = p && !p.permission ? policyChanges(p) : {};
      return p && !p.permission ? [who(!!ch.Role && nobodyIn(ch), 'set')] : [];
    }
    return [];
  }
  /** A policy's name izzy wouldn't take, in words. */
  function policyNameBad(v, self) {
    if (!v) { return ''; }
    if (!new RegExp(policyProps().Name?.pattern || '^[A-Z][A-Za-z0-9_]*$').test(v)) { return 'Start the name with a capital letter, then use only letters, digits and underscores.'; }
    if (v === self) { return `${v} is the policy’s name now. Enter another one.`; }
    return (view.policies?.policies || []).some((p) => p.name !== self && p.name.toLowerCase() === v.toLowerCase()) ? `Your app already has a policy named ${v}. Enter another name.` : '';
  }
  /** Values izzy would refuse, said as they're typed: { name, label, scope, text }. */
  function wrong() {
    if (!view || reviewing[tab]) { return []; }
    const out = [];
    const add = (name, label, scope, text) => { if (text) { out.push({ name, label, scope, text }); } };
    if (tab === 'email' && view.email) { add('From', 'From address', 'form', fromBad() ? FROM_BAD : ''); }
    if (tab === 'auth' && way === 'people') { add('pnName', 'Name', 'person', nameTaken() ? 'You already have someone with this name. Enter another one.' : ''); }
    if (tab === 'auth' && accts.add) { const v = accts.add.email.trim(); add('addEmail', 'Email', 'add', v && !/^[^@\s]+@[^@\s]+$/.test(v) ? 'Enter an email address, such as morgan@example.com.' : ''); }
    if (tab === 'policies' && newPolicy) { add('pName', 'Name', 'new', policyNameBad(newPolicy.Name)); }
    if (tab === 'policies' && renaming) { add('pTo', 'New name', 'rename', policyNameBad(renaming.to, renaming.name)); }
    return out;
  }
  /** The bar's sentence while something is missing or wrong, else ''. */
  function askHtml(scope) {
    const b = IzzyFields.bar(scope);
    return b ? `${icon(b.error ? 'error' : 'info', `askic ${b.error ? 'errc' : ''}`)}<span>${b.html}</span>` : '';
  }
  /** The lines under the fields: what's wrong or missing in place of the field's note; then Required, the Auto tags and the rest. */
  function fieldLines() {
    const bad = new Map(wrong().map((w) => [w.name, w.text]));
    for (const f of document.querySelectorAll('[data-field]')) {
      const n = f.dataset.field, text = bad.get(n) || IzzyFields.said(n)?.text;
      const help = f.querySelector(':scope > .help:not(.more)');
      let line = f.querySelector(':scope > .fl');
      if (text) {
        if (!line) { line = document.createElement('p'); line.className = 'fl bad'; if (help) { help.before(line); } else { f.append(line); } }
        if (line.dataset.text !== text) { line.dataset.text = text; line.innerHTML = `<span class="codicon codicon-error ei" aria-hidden="true"></span><span>${esc(text)}</span>`; }
      } else { line?.remove(); }
      if (help) { help.hidden = !!text || !help.textContent; }
      if (bad.has(n) || line) { f.querySelector('vscode-textfield')?.toggleAttribute('invalid', !!text); }
    }
    IzzyFields.update();
  }
  /** A field just drawn takes the focus once Elements has drawn its input. */
  const focusSoon = (id) => setTimeout(() => $(id)?.focus(), 0);
  /** A bar drawn again keeps the focus on its button. */
  function keepingFocus(draw) {
    const id = document.activeElement?.closest?.('.bar') ? document.activeElement.id : '';
    draw();
    if (id && document.activeElement?.id !== id) { $(id)?.focus(); }
  }

  /** `now`: Apply and Cancel, written without a review (the App tab's pictures). */
  function barHtml(t, what, ready, now = false) {
    const buttons = now ? btn('applyNow', 'Apply') + btn('revert', 'Cancel', true)
      : btn('review', 'Review Changes', false, notYet(ready)) + (Object.keys(E(t)).length ? btn('revert', 'Undo Edits', true) : '');
    return `<div class="bar" id="bar">${barRefused[t] ? `<div id="barRefused">${sbanner('err', esc(barRefused[t]))}</div>` : ''}
      <div class="line"><span class="what">${what}</span>${buttons}</div>
      <div class="cmdline"><span class="cmd" id="cmd">${cmdHtml(commands[t] || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }

  // ------------------------------------------------------------ Email

  const SHOWS = 'izzy shows the files it changes before anything is written.';
  const SECURITY = ['Automatic', 'STARTTLS', 'SSL from the start', 'None (this machine only)'];
  const EMAIL = {
    Host: { label: 'Server', placeholder: 'e.g. smtp.example.com', live: true },
    Port: { placeholder: 'e.g. 587', live: true },
    Security: { titles: SECURITY, help: '', info: 'Automatic uses SSL on port 465, and STARTTLS when the server offers it.' },
    UserName: { help: 'Leave empty if the server needs no sign-in.' },
    Password: { help: 'The password or API key is kept in user secrets on this machine.' },
    From: { label: 'From address', placeholder: 'e.g. noreply@example.com', help: 'Use an address your email service lets you send from.' },
    FromName: { label: 'From name', placeholder: 'e.g. Northwind' },
  };
  /** izzy's starting points for email (`x-presets`): a service's server, port and security; the password stays the person's. */
  const presetsOf = () => view.email?.settings?.['x-presets'] || [];

  function emailHtml() {
    const e = view.email;
    if (!e) { return unreadable('email') || ''; }
    const p = e.settings.properties;
    const host = appValue(p.Host), port = appValue(p.Port), from = appValue(p.From), name = appValue(p.FromName), user = appValue(p.UserName);
    const sender = name ? `${name} <${from}>` : from;
    const set = !!e.provider;
    const chk = view.checks?.email;
    const noPassword = set && user && !e.password?.set;
    const sendsThrough = host ? `Your app sends through ${esc(host)}${from ? ` as ${esc(sender)}` : ''}.` : 'Your app writes each email to the log.';
    let st;
    if (!set) {
      st = shead('Email isn’t set up.', `Your app can’t send email yet.${e.logsOnly ? ' In Development each message is written to the log, so sign-up and reset-password links show there.' : ''}`);
    } else if (noPassword) {
      st = shead('Email is set up.', sendsThrough) + sbanner('warn', '<b>This machine has no password for it, so sending fails.</b> Each machine keeps its own password in user secrets, so each developer adds theirs.', btn('addPassword', 'Add the Password…', true));
    } else if (chk && !(chk.check?.ok)) {
      st = shead('Email is set up.', sendsThrough) + sbanner('err', `<b>The check failed.</b> ${esc(checkWhy(chk, host))} Your app can’t send email until that’s fixed.`, btn('check', checking.email ? 'Checking…' : 'Check Again', true, checking.email ? 'disabled' : ''));
    } else if (chk) {
      st = shead('Email is set up and works.', `${sendsThrough} izzy checked it ${ago(chk.at)}.`, btn('check', checking.email ? 'Checking…' : 'Check the Connection', true, checking.email ? 'disabled' : ''));
    } else {
      st = shead('Email is set up.', `${sendsThrough} izzy hasn’t checked the connection yet.`, btn('check', checking.email ? 'Checking…' : 'Check the Connection', false, checking.email ? 'disabled' : ''));
    }
    const facts = set ? [
      ['Sends through', host ? `${esc(host)}, port ${esc(port)}` : 'The log (no server set)'],
      user ? ['Signs in as', esc(user)] : null,
      user ? ['Password', e.password?.set ? 'Set in user secrets on this machine' : `${icon('warning')} Not on this machine`] : null,
      ['From', esc(sender) || '<span class="dim">Not set</span>'],
      ['Account emails', e.identity?.throughEmailSender ? 'Sent through it (confirm address, reset password)' : 'Not sent through it'],
      ['In Development', e.logsOnly ? 'Written to the log' : 'Sent for real'],
    ] : [
      ['Sends through', '<span class="dim">Nothing yet</span>'],
      ['Account emails', e.logsOnly ? 'Confirm-your-address and reset-password links go to the log in Development and aren’t sent anywhere else.' : 'Not sent'],
    ];
    const card = chk ? (chk.check?.ok
      ? `<div class="card ok"><div class="head">${icon('pass')}Connected</div>izzy signed in to ${esc(host)}. Nothing was sent.</div>`
      : `<div class="card err"><div class="head">${icon('error')}${esc(checkTitle(chk, host))}</div>${esc(chk.check?.error?.message || chk.error || '')}</div>`) : '';
    const left = `<section><h2>What your app has</h2><dl class="facts">${facts.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${warnList(e.warnings, e)}${card}</section>`;
    // Settings: izzy's, in its order, Port beside Security.
    const picked = set ? undefined : presetsOf().find((x) => x.id === preset);
    // A preset's password hint replaces the field's own line.
    const f = (n) => (p[n] ? field('email', n, p[n], n === 'Password' ? { ...EMAIL[n], has: !!e.password?.set, ...(picked?.passwordHint ? { help: picked.passwordHint } : {}) }
      : { ...EMAIL[n], ...(n === 'Host' || n === 'Port' ? { help: presetNote(n) } : {}), ...(n === 'Port' && !set ? { auto: port } : {}) }) : '');
    const list = presetsOf();
    const presets = set || !list.length ? '' : `<vscode-label>Start from</vscode-label><div class="seg" role="group" aria-label="Start from">${list.map((x) => `<button data-preset="${esc(x.id)}" aria-pressed="${preset === x.id}">${esc(x.title)}</button>`).join('')}</div>${picked ? `<p class="preset">${esc(picked.description)}${picked.docs ? ` <button class="link" data-link="${esc(picked.docs)}">Learn More</button>` : ''}</p>` : ''}`;
    const right = `<section data-barhost><h2>${set ? 'Settings' : 'Set Up Email'}</h2>${presets}
      ${f('Host')}<div class="row2">${f('Port')}${f('Security')}</div>${f('UserName')}${f('Password')}${f('From')}${f('FromName')}
      ${emailBar()}</section>`;
    return st + `<div class="cols">${left}${right}</div>`;
  }

  /** Where a server or port came from, while it's still the picked service's. */
  function presetNote(n) {
    const x = view.email.provider ? undefined : presetsOf().find((y) => y.id === preset);
    const v = x?.values?.Host ? x.values[n] : undefined;
    return v !== undefined && String(edits.email?.[n] ?? '') === String(v) ? `${x.title.replace(/ on this machine$/, '')} uses this ${n === 'Host' ? 'server' : 'port'}.` : '';
  }

  /** izzy refuses a From that isn't an email address; its schema's `pattern` is that check, so the page says so as it's typed and waits. */
  const FROM_BAD = 'Add an email address, such as noreply@example.com. Put the name in From name.';
  function fromBad() {
    const f = view.email?.settings?.properties?.From;
    if (!f?.pattern) { return false; }
    const v = String(shownValue('email', 'From', f) || '').trim();
    try { return !!v && !new RegExp(f.pattern).test(v); } catch { return false; }
  }

  function emailBar() {
    const e = view.email, p = e.settings.properties, set = !!e.provider;
    const ask = askHtml('form');
    if (ask || !set) { return barHtml('email', ask || SHOWS, !ask); }
    const ch = changes('email', p, EMAIL);
    return ch.length ? barHtml('email', `${plural(ch.length, 'change', 'changes')}: ${esc(andList(ch))}.`, true) : '';
  }

  const checkTitle = (c, host) => ({ auth: `Couldn’t sign in to ${host}`, network: `Couldn’t reach ${host}`, tls: `The secure connection to ${host} failed` }[c.check?.error?.kind] || 'The check failed');
  const checkWhy = (c, host) => ({ auth: 'The server refused the sign-in.', network: `${host} didn’t answer.`, tls: 'The secure connection failed.' }[c.check?.error?.kind] || (c.check?.error?.message || c.error || ''));

  // ------------------------------------------------------------ Database

  const KINDS = { sqlite: 'SQLite', sqlserver: 'SQL Server', postgres: 'PostgreSQL' };
  const KIND_WHAT = { sqlite: 'SQLite, a file beside the app, no server', sqlserver: 'SQL Server or Azure SQL', postgres: 'PostgreSQL' };
  const PORTS = { sqlserver: '1433', postgres: '5432' };
  const DB = {
    Provider: { label: 'Kind' },
    File: { placeholder: 'e.g. Data/app.db', browse: true },
    Host: { label: 'Server', placeholder: 'e.g. localhost', help: '', info: 'Use the server’s name or address. For SQL Server it can name an instance too, such as localhost\\SQLEXPRESS or (localdb)\\mssqllocaldb.' },
    Port: {},
    Name: { label: 'Database', placeholder: 'e.g. northwind' },
    Auth: { label: 'Sign-in', unset: 'A user and password', same: 'sql', titles: ['A user and password', 'Windows (the account the app runs as)', 'Microsoft Entra ID, as you’re signed in to Azure', 'An Azure managed identity (no password)', 'An app registration (client id and secret)'] },
    User: {},
    Password: { help: 'The password is kept in user secrets on this machine.' },
    TrustServerCertificate: { help: 'Use this for development only.', info: 'This accepts a certificate nothing vouches for, such as a local SQL Server’s own. Anyone between the app and the server could read the connection.' },
    Encrypt: { unset: 'Yes (the default)', same: 'true', titles: ['Yes', 'Strict (the certificate always checked)', 'No'] },
    SslMode: { label: 'SSL mode', help: '', info: 'This sets how the connection to PostgreSQL uses TLS. For production, check the certificate and host.', unset: 'Prefer (the default)', same: 'prefer', titles: ['Off', 'Allow', 'Prefer', 'Require', 'Check the certificate', 'Check the certificate and host (for production)'] },
    ConnectionString: { label: 'Connection string', help: 'The connection string’s password is kept in user secrets on this machine.' },
  };
  /** The connection string field in place of the fields. */
  let useString = false;

  const dbKind = () => shownValue('database', 'Provider', view.database.settings.properties.Provider) || 'sqlite';
  /** A field shown for the kind picked (x-providers) and, for SQL Server, the way it signs in (x-auth). */
  function dbShown(name, s) {
    const kind = dbKind();
    if (name === 'Provider') { return true; }
    if (name === 'ConnectionString') { return useString; }
    if (useString) { return false; }
    if (s['x-providers'] && !s['x-providers'].includes(kind)) { return false; }
    if (s['x-auth'] && kind === 'sqlserver') {
      const auth = shownValue('database', 'Auth', view.database.settings.properties.Auth) || 'sql';
      if (!s['x-auth'].includes(auth)) { return false; }
    }
    return true;
  }

  /** A database that isn't made yet: Run the App started, Make It Now running, or izzy's refusal. */
  const dbu = { running: false, making: false, error: '' };
  /** The two ways to make it: Run the App only when the app makes it on start (izzy's `migratesOnStart`). */
  const missActs = (miss) => (miss.migratesOnStart ? `<vscode-button secondary data-dbact="run">Run the App</vscode-button>` : '')
    + `<vscode-button secondary data-dbact="make" ${dbu.making ? 'disabled' : ''}>${dbu.making ? 'Making…' : 'Make It Now'}</vscode-button>`;
  const missName = (miss) => (miss.file ? miss.file : 'the database');
  /** "Data/app.db isn't made yet. Your app makes it, with its tables, the first time it runs." */
  function missText(miss) {
    const what = miss.file ? `${esc(miss.file)} isn’t made yet.` : `${esc(view.name)}’s database isn’t made yet${miss.host ? ` on ${esc(miss.host)}` : ''}.`;
    return miss.migratesOnStart
      ? `${what} Your app makes it, with its tables, the first time it runs${miss.file ? '' : ' while the server is up'}. Make It Now makes it and its tables; your app adds its starting records when it first runs.`
      : `${what} Make It Now makes it, with its tables.`;
  }
  /** The line for a database that isn't made yet, as it stands: starting, making, izzy's refusal, or what to do. */
  function missBanner(miss) {
    if (dbu.making) { return sbanner('info', `izzy is making ${esc(missName(miss))} and its tables…`); }
    if (dbu.error) { return sbanner('err', `<b>izzy couldn’t make ${esc(missName(miss))}.</b> ${esc(dbu.error)}`, missActs(miss)); }
    if (dbu.running) { return sbanner('info', `${esc(view.name)} is starting in the Preview. This page updates as soon as ${esc(missName(miss))} appears.`); }
    return sbanner('info', missText(miss), missActs(miss));
  }

  function databaseHtml() {
    const d = view.database;
    if (!d) { return unreadable('database') || ''; }
    const p = d.settings.properties;
    const set = !!d.provider;
    const kind = KINDS[d.provider] || d.provider;
    const f = d.connection?.fields || {};
    const where = d.provider === 'sqlite' ? f.File : [f.Name, f.Host].filter(Boolean).join(' on ');
    const chk = view.checks?.database;
    const c = chk?.check;
    const pending = c?.migrations?.pending || [];
    const checkBtn = (label, secondary) => btn('check', checking.database ? 'Checking…' : label, secondary, checking.database ? 'disabled' : '');
    const keeps = `Your app keeps its data in ${esc(kind)}${where ? ` (${esc(where)})` : ''}.`;
    const miss = set ? view.dbMissing : null;
    // Made while the page was open (Run the App, Make It Now): said once, with izzy's check.
    const justMade = !miss && view.dbMade && chk && chk.at >= view.dbMade && c?.ok;
    let st;
    if (!set) {
      st = shead('Your app has no database.', 'Give it one with Entity Framework Core: SQLite (a file beside the app, no server), SQL Server or PostgreSQL.');
    } else if (miss) {
      st = shead(keeps, '', checkBtn('Check the Connection', true)) + missBanner(miss);
    } else if (justMade) {
      st = shead(keeps, `${esc(where || 'The database')} is made, and the database answers.`, checkBtn('Check the Connection', true));
    } else if (chk && !c?.ok) {
      st = shead(keeps) + sbanner('err', `<b>The database didn’t answer.</b> ${esc(c?.error?.message || chk.error || '')}`, checkBtn('Check Again', true));
    } else if (chk && pending.length) {
      st = shead(keeps) + sbanner('warn', `<b>The database answered, but ${plural(pending.length, 'migration isn’t', 'migrations aren’t')} applied.</b> Its tables aren’t all there yet.`, checkBtn('Check Again', true));
    } else if (chk && c?.migrations?.modelChanges) {
      st = shead(keeps) + sbanner('warn', '<b>The database answered, but your models have changes that aren’t in a migration yet.</b>', checkBtn('Check Again', true));
    } else if (chk) {
      st = shead(keeps, `The database answers. izzy checked it ${ago(chk.at)}.`, checkBtn('Check the Connection', true));
    } else {
      st = shead(keeps, 'izzy hasn’t checked the connection yet.', checkBtn('Check the Connection'));
    }
    const name = (id) => id.replace(/^\d+_/, '');
    const m = d.migrations;
    const facts = set ? [
      ['Kind', esc(KIND_WHAT[d.provider] || kind)],
      where ? [d.provider === 'sqlite' ? 'File' : 'Database', miss ? `${esc(where)} <span class="dim">· Not made yet</span>` : `${esc(where)}${d.provider === 'sqlite' ? ` <vscode-icon name="go-to-file" action-icon data-reveal="${esc(f.File)}" label="Show in the Explorer" title="Show in the Explorer"></vscode-icon>` : ''}`] : null,
      d.connection ? ['Connection', `${esc(d.connection.name)}, from ${esc(d.connection.source)}${d.connection.environment ? ` (${esc(d.connection.environment)})` : ''}`] : null,
      d.context ? ['Kept by', `${esc(d.context.name)}, <button class="link" data-open="${esc(d.context.path)}" data-line="${d.context.line}">${esc(d.context.path)} line ${d.context.line}</button>`] : null,
      d.package ? ['Package', `${esc(d.package.id)} ${esc(d.package.version)}`] : null,
      m ? ['Migrations', m.ids.length ? `<button class="link" data-reveal="${esc(m.folder)}">${esc(m.folder)}</button>: ${esc(andList(m.ids.map(name)))}` : 'None yet'] : null,
      miss?.migratesOnStart ? ['Made by', 'Your app, the first time it runs'] : null,
    ] : [['Keeps its data', '<span class="dim">Nowhere yet</span>']];
    let card = '';
    if (miss) {
      // Not made yet is expected, not an error: the check says nothing else is wrong.
      card = chk ? `<p class="dim chkline">${icon('info')}<span>izzy checked ${ago(chk.at)}. ${miss.file ? esc(miss.file) : 'The database'} isn’t there yet, as expected, and nothing else is wrong.</span></p>` : '';
    } else if (c?.ok) {
      const mm = c.migrations || { applied: [], pending: [], notInApp: [] };
      const extra = (mm.notInApp || []).length ? ` The database has ${plural(mm.notInApp.length, 'migration', 'migrations')} the app doesn’t know: ${esc(andList(mm.notInApp.map(name)))}.` : '';
      card = pending.length
        ? `<div class="card warn" role="alert"><div class="head">${icon('warning')}Connected${c.database ? ` to ${esc(c.database)}` : ''}. ${plural(pending.length, 'migration isn’t', 'migrations aren’t')} applied.</div>
            <div>Apply ${esc(andList(pending.map(name)))} to make ${pending.length === 1 ? 'its' : 'their'} tables: run this in the app’s folder.${extra}</div>
            <div class="cmdline" style="margin-top:6px"><code class="cmd">izzy database update</code><vscode-icon name="copy" action-icon data-copytext="izzy database update" label="Copy the command" title="Copy the command"></vscode-icon></div></div>`
        : mm.modelChanges ? `<div class="card warn"><div class="head">${icon('warning')}Connected, but a migration is missing</div>${esc(mm.modelChangesNote || '')}${extra}</div>`
        : `<div class="card ok"><div class="head">${icon('pass')}Connected</div>${(mm.applied || []).length ? (mm.applied.length === 1 ? 'The migration is applied.' : `All ${mm.applied.length} migrations are applied.`) : 'There are no migrations to apply.'}${c.serverVersion ? ` The server is version ${esc(c.serverVersion)}.` : ''}${extra}</div>`;
    } else if (chk) {
      card = `<div class="card err"><div class="head">${icon('error')}Couldn’t open the database</div>${esc(c?.error?.message || chk.error || '')}</div>`;
    }
    const left = `<section><h2>What your app has</h2><dl class="facts">${facts.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${warnList(d.warnings, d)}${card}</section>`;

    const picked = dbKind();
    const kinds = `<div class="f ${modified('database', 'Provider', p.Provider) ? 'mod' : ''}" data-field="Provider"><vscode-label id="kindLabel">Kind</vscode-label>
      <div class="seg" role="radiogroup" aria-labelledby="kindLabel" style="margin-left:0">${p.Provider.enum.map((k, i) => `<button role="radio" data-kind="${k}" aria-checked="${k === picked}" aria-pressed="${k === picked}">${esc(p.Provider['x-enum-titles']?.[i] || KINDS[k] || k)}</button>`).join('')}</div></div>`;
    // What another kind does to the data and the migrations, before anything else.
    const moving = set && picked !== d.provider
      ? `<p class="note warnnote">${icon('info')}<span>Your data stays in ${esc(where || kind)}. The review has the izzy command that copies it. ${m && m.ids.length ? (m.fromStarter ? `izzy makes the starter’s migrations again for ${esc(KINDS[picked])}.` : `Your migrations were made for ${esc(kind)}, so izzy replaces them with one for ${esc(KINDS[picked])}, made from your models. The review lists the files that change, and anything in your old migrations that your models can’t make again.`) : ''}</span></p>` : '';
    // Settings of another kind of database are left out, and said so.
    const left0 = set && picked !== d.provider && !useString && (picked === 'sqlite' || d.provider === 'sqlite')
      ? `<p class="help dim kindnote">${picked === 'sqlite' ? 'The server’s settings are hidden because SQLite keeps its data in a file.' : 'File is hidden because only SQLite uses it.'}</p>` : '';
    const g = (n) => (p[n] && dbShown(n, p[n]) ? field('database', n, p[n], dbOverlay(n)) : '');
    const fields = useString ? g('ConnectionString')
      : `${g('File')}<div class="row2 wide">${g('Host')}${g('Port')}</div>${g('Name')}${g('Auth')}${g('User')}${g('Password')}${g('Encrypt')}${g('TrustServerCertificate')}${g('SslMode')}`;
    const swap = `<p style="margin:6px 0 0 12px"><button class="link" id="useString">${useString ? 'Use the Fields Instead' : 'Use a Connection String Instead'}</button></p>`;
    const right = `<section data-barhost><h2>${set ? 'Settings' : 'Set Up a Database'}</h2>${kinds}${left0}${moving}${fields}${swap}${databaseBar()}</section>`;
    return st + `<div class="cols">${left}${right}</div>` + (set && !miss ? tablesHtml() : '');
  }

  // ------------------------------------------------------------ Database › Tables

  const tkey = (t) => (t.schema ? `${t.schema}.${t.name}` : t.name);
  /** A new read of the tables: the picks start again from the ones pulled before. */
  function tablesRead() {
    const t = view?.tables;
    if (!t || t.at === pull.at) { return; }
    pull.at = t.at; pull.reading = false;
    pull.picked = new Set((t.result?.tables || []).filter((x) => x.pullable && x.pulled).map(tkey));
    askPull();
  }
  const GENERATED = { 'on-add': 'Made by the database', 'on-add-or-update': 'Set by the database' };
  /** What deleting the row a foreign key points at does here. */
  function onDelete(f) {
    const p = esc(f.principal.table), cols = esc(andList(f.columns));
    return { cascade: `Deleting a row of ${p} deletes the rows here that use it.`, 'set-null': `Deleting a row of ${p} empties ${cols} here.`,
      'set-default': `Deleting a row of ${p} sets ${cols} here to its default.` }[f.onDelete] || `A row of ${p} can’t be deleted while rows here use it.`;
  }

  function tablesHtml() {
    const tv = view.tables, r = tv?.result;
    const head = (extra = '') => `<div class="thead"><h2>Tables</h2>${extra}</div>`;
    if (pull.reading) { return `<section class="tables">${head()}<div class="loading" style="padding:8px 0"><vscode-progress-ring></vscode-progress-ring><span>Reading the tables…</span></div></section>`; }
    if (!tv) {
      return `<section class="tables">${head()}<p class="dim">See the tables in your database, and make C# models of the ones your app doesn’t have a model of yet.</p>
        <div class="buttons">${btn('readTables', 'Show Tables', true)}</div></section>`;
    }
    if (!r) { return `<section class="tables">${head()}${status('err', 'error', `<b>izzy couldn’t read the tables.</b> ${esc(tv.error || '')}`, btn('readTables', 'Try Again'))}</section>`; }
    const again = `<span class="dim">Read ${ago(tv.at)}.</span><button class="link" id="readTables">Read Again</button>`;
    const all = r.tables || [];
    const open = all.filter((t) => t.pullable), locked = all.filter((t) => !t.pullable);
    const pulled = open.filter((t) => t.pulled);
    const intro = pulled.length
      ? `Your app has models of ${plural(pulled.length, 'table', 'tables')}, in ${esc(andList([...new Set(pulled.map((t) => t.pulled))]))}. Bring them up to date after the database changes, or pick more.`
      : open.length ? 'Pick the tables to make C# models of. izzy keeps them in step with the database when you pull again.' : 'No table here can be made into a model yet.';
    const picks = open.length > 1 ? `<span class="picks"><button class="link" id="pickAll">All</button><button class="link" id="pickNone">None</button></span>` : '';
    const list = open.length ? `<div class="sel"><h3 class="first">Tables you can make models of <span class="dim">${open.length}</span></h3>${picks}</div><ul class="tlist">${open.map((t) => tableRow(t, true)).join('')}</ul>` : '';
    // The ones that can't be pulled, under their reason: most are the app's own, which has their models.
    const why = new Map();
    for (const t of locked) { const k = t.notPulled || 'This table can’t be made into a model.'; if (!why.has(k)) { why.set(k, []); } why.get(k).push(t); }
    const lockedHtml = locked.length ? `<details class="locked" id="locked" ${pull.locked ? 'open' : ''}><summary>${plural(locked.length, 'table or view', 'tables and views')} can’t be made into models</summary>
      ${[...why].map(([w, ts]) => `<p class="why">${icon('lock')}<span>${esc(w)}</span></p><ul class="tlist">${ts.map((t) => tableRow(t, false)).join('')}</ul>`).join('')}</details>` : '';
    const store = open.length && !pulled.length ? `<div class="f" data-field="store"><vscode-label id="storeLabel">Models for</vscode-label>
      <div class="seg" role="radiogroup" aria-labelledby="storeLabel" style="margin-left:0">${[['ef', 'Entity Framework Core'], ['dapper', 'Dapper']].map(([k, l]) => `<button role="radio" data-store="${k}" aria-checked="${pull.store === k}" aria-pressed="${pull.store === k}">${l}</button>`).join('')}</div>
      <p class="help">${pull.store === 'dapper' ? 'The models are plain classes for CRUD’s Dapper store, with no context.' : 'The models get a context, registered on your app’s connection.'}</p></div>` : '';
    return `<section class="tables">${head(again)}<p class="sub dim">${intro}</p>${warnList(r.warnings)}${list}${lockedHtml}${open.length ? store + pullBar(all) : ''}</section>`;
  }

  function tableRow(t, pickable) {
    const k = tkey(t), open = pull.open.has(k);
    const pick = pickable ? `<vscode-checkbox data-pick="${esc(k)}" ${pull.picked.has(k) ? 'checked' : ''} label="" aria-label="Make a model of ${esc(k)}"></vscode-checkbox>` : '';
    const chips = [
      t.pulled ? `<span class="chip" title="The model is in ${esc(t.pulled)}">Pulled</span>` : '',
      t.joinTable ? '<span class="chip" title="A join table: pulled, it links the two tables, with no model of its own.">Many-to-many</span>' : '',
      t.kind === 'view' ? '<span class="chip">View</span>' : '',
      t.notes?.length && !open ? `<vscode-icon name="info" class="dim" title="${esc(t.notes.join(' '))}"></vscode-icon>` : '',
    ].join('');
    const model = pickable && t.class && !t.joinTable ? `<span class="dim" title="The model’s name">${esc(t.class)}</span>` : '';
    return `<li class="t"><div class="trow">${pick}<button class="tname" data-topen="${esc(k)}" aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} its columns">${icon(open ? 'chevron-down' : 'chevron-right')}<span class="n">${esc(k)}</span></button>${model}${chips}
      <span class="dim cnt">${plural(t.columns.length, 'column', 'columns')}</span></div>${open ? tableDetail(t) : ''}</li>`;
  }

  function tableDetail(t) {
    const fk = new Map();
    for (const f of t.foreignKeys) { for (const c of f.columns) { fk.set(c, f); } }
    const rows = t.columns.map((c) => {
      const f = fk.get(c.name);
      const what = [GENERATED[c.generated] || c.generated, c.computed ? 'Computed' : '', c.default ? `Default ${c.default}` : '', f ? `Links to ${f.principal.table}` : ''].filter(Boolean).map(esc).join(' · ');
      return `<tr><td>${c.key ? `<vscode-icon name="key" class="k" title="Key"></vscode-icon>` : ''}${esc(c.name)}</td><td class="mono">${esc(c.type)}</td><td class="mono">${esc(c.clrType)}</td><td class="dim">${what}</td></tr>`;
    }).join('');
    const links = t.foreignKeys.map((f) => `<li>${icon('link')}<span><b>${esc(andList(f.columns))}</b> links to ${esc(f.principal.table)}. ${onDelete(f)}</span></li>`).join('');
    return `<div class="tdetail"><table class="tcols"><thead><tr><th>Column</th><th>In the database</th><th>In C#</th><th><span class="sr">Notes</span></th></tr></thead><tbody>${rows}</tbody></table>
      ${links ? `<ul class="links">${links}</ul>` : ''}${(t.notes || []).map((n) => `<p class="note">${icon('info')}<span>${esc(n)}</span></p>`).join('')}</div>`;
  }

  /** What a pull will do: the new tables, the ones taken out, the rest brought up to date. */
  function pullChoice() {
    const all = view.tables?.result?.tables || [];
    const open = all.filter((t) => t.pullable);
    const pulled = open.filter((t) => t.pulled).map(tkey);
    const picked = open.map(tkey).filter((k) => pull.picked.has(k));
    return { pulled, picked, adds: picked.filter((k) => !pulled.includes(k)), removes: pulled.filter((k) => !pull.picked.has(k)), kept: pulled.filter((k) => pull.picked.has(k)) };
  }
  /** Something to pull: a table picked, or a pulled one to take out. */
  const pullReady = () => { const c = pullChoice(); return c.picked.length > 0 || c.removes.length > 0; };
  const pullMsg = (extra = {}) => { const c = pullChoice(); return { type: 'pull', pull: { tables: c.picked, remove: c.removes, store: pull.store }, ...extra }; };

  function pullBar() {
    const c = pullChoice();
    let what, label;
    if (!c.pulled.length) {
      label = 'Make Models…';
      what = c.picked.length ? `${plural(c.picked.length, 'table', 'tables')}: ${esc(andList(c.picked))}.` : 'Pick the tables to make models of.';
    } else {
      label = 'Bring Models Up to Date…';
      const parts = [];
      if (c.kept.length) { parts.push(`brings ${esc(andList(c.kept))} up to date`); }
      if (c.adds.length) { parts.push(`adds ${esc(andList(c.adds))}`); }
      if (c.removes.length) { parts.push(`takes out the ${c.removes.length === 1 ? 'model' : 'models'} of ${esc(andList(c.removes))}`); }
      what = parts.length ? `izzy ${parts.join(', ')}.` : 'Pick the tables to keep models of.';
    }
    const ready = pullReady();
    const pro = view.pro ? '' : '<span class="pro" title="Part of IzzyBlazor Pro">Pro</span>';
    return `<div class="bar" id="pullBar"><div class="line"><span class="what">${what}</span>${pro}${btn('pull', label, false, ready && !pull.busy ? '' : 'disabled')}</div>
      <div class="cmdline"><span class="cmd" id="pullCmd">${cmdHtml(ready ? pull.command : '')}</span><vscode-icon name="copy" action-icon id="pullCopy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }

  let pullTimer;
  /** The pull's command, from the IDE (it knows the shell). */
  function askPull() {
    clearTimeout(pullTimer);
    pullTimer = setTimeout(() => { if (view?.tables?.result) { host.postMessage(pullMsg({ command: true })); } }, 150);
  }
  /** After a pick: the bar again, not the list (the checkbox keeps its focus). */
  function refreshPull() {
    const old = $('pullBar');
    if (!old) { return; }
    const t = document.createElement('div');
    t.innerHTML = pullBar();
    old.replaceWith(t.firstElementChild);
    wirePull();
    askPull();
  }
  function wirePull() {
    $('pull')?.addEventListener('click', () => { pull.busy = true; host.postMessage(pullMsg()); });
    $('pullCopy')?.addEventListener('click', () => host.postMessage(pullMsg({ copy: true })));
  }

  /** The kind's own port, which izzy leaves out; none for a named SQL Server instance or LocalDB, which find their own. */
  function autoPort() {
    const h = String(shownValue('database', 'Host', view.database.settings.properties.Host) || '');
    return /[\\]|^\(localdb\)/i.test(h) ? '' : PORTS[dbKind()] || '';
  }
  /** The overlay for a database field: the port izzy uses, the connection string the app has. */
  function dbOverlay(n) {
    const o = { ...DB[n] };
    if (n === 'Port') { o.auto = autoPort(); }
    if (n === 'ConnectionString') {
      const c = view.database.connection?.value;
      o.placeholder = dbKind() === 'sqlite' ? 'e.g. Data Source=Data/app.db' : dbKind() === 'postgres' ? 'e.g. Host=localhost;Database=northwind' : 'e.g. Server=localhost;Database=northwind';
      if (view.database.provider === dbKind()) { o.help = `Your app keeps its connection string unless you enter another one.${c ? ` The current one is ${c}` : ''}`; }
    }
    if (n === 'Password') { o.has = !!view.database.connection?.fields?.HasPassword; }
    return o;
  }

  function databaseBar() {
    const d = view.database, p = d.settings.properties, set = !!d.provider;
    const ch = changes('database', Object.fromEntries(Object.entries(p).filter(([n, s]) => dbShown(n, s))), DB);
    if (set && !ch.length) { return ''; }
    const ask = askHtml('form');
    return barHtml('database', ask || (set ? `${plural(ch.length, 'change', 'changes')}: ${esc(andList(ch))}.` : SHOWS), !ask);
  }

  // ------------------------------------------------------------ Sign-in

  const GROUPS = [['accounts', 'Accounts'], ['login', 'Logins on top of accounts'], ['instead', 'Instead of accounts, one at a time']];
  const SUMMARY = {
    individual: 'Your app keeps accounts in its database, with its own sign-in, register and account pages.',
    entra: 'Everyone signs in with your organization’s Microsoft Entra ID, instead of accounts kept in the app.',
    oidc: 'Everyone signs in through another OpenID Connect provider, such as Auth0, Okta or Keycloak, instead of accounts kept in the app.',
  };
  const summaryOf = (w) => SUMMARY[w.id] || `People sign in with their ${w.title} account, on top of your app’s accounts.`;
  /** The way shown: the one picked, else the first the app has, else accounts. */
  function signInWay() {
    const ws = view?.signIn?.ways || [];
    if (way === 'people' && view?.auth?.providers?.length) { return PEOPLE; }
    if (!ws.some((w) => w.id === way)) { way = (ws.find((w) => w.has) || ws.find((w) => w.id === 'individual') || ws[0])?.id; }
    return ws.find((w) => w.id === way);
  }
  /** A row's state, short: "In use", "Not added", "Needs Individual accounts". */
  /** How many accounts izzy read, once it has. */
  const acctCount = () => (Array.isArray(accts.data?.users) ? accts.data.users.length : null);
  const wayState = (w) => {
    if (w.has) {
      if (w.noSecret) { return 'In use · no secret on this machine'; }
      const n = w.id === 'individual' ? acctCount() : null;
      return n === null ? 'In use' : `In use · ${plural(n, 'account', 'accounts')}`;
    }
    if (w.blocked && w.replaces?.length) { return `Switch from ${andList(w.replaces.map(titleOf))}`; }
    return w.blocked ? w.blocked.split(/[,:.]/)[0] : 'Not added';
  };
  const CLIENT_ID = { google: 'e.g. 1234-abc.apps.googleusercontent.com', microsoft: 'e.g. 11111111-2222-3333-4444-555555555555', entra: 'e.g. 11111111-2222-3333-4444-555555555555' };
  const AUTH_EXAMPLES = { TenantId: 'e.g. contoso.onmicrosoft.com', Authority: 'e.g. https://login.example.com' };
  /** A way's field: an example, izzy's own value while it isn't added yet, and what happens without the secret. */
  function authOverlay(w, n, s) {
    if (s.writeOnly || s['x-secret']) {
      return { has: w.has && !w.noSecret, ...(w.has ? {} : { help: `You can add ${w.title} without the secret, but signing in fails until this machine has it. The secret is kept in user secrets.` }) };
    }
    return { placeholder: (n === 'ClientId' ? CLIENT_ID[w.id] : AUTH_EXAMPLES[n]) || '', ...(!w.has && s.type === 'string' && !s.enum && appValue(s) ? { auto: appValue(s) } : {}) };
  }
  const AUTH = { ClientSecret: { help: 'The client secret is kept in user secrets on this machine.' } };

  function authHtml() {
    const a = view.auth;
    if (!a) { return unreadable('auth') || ''; }
    const ws = view.signIn?.ways || [];
    const w = signInWay();
    const i = a.individual;
    const missing = ws.filter((x) => x.has && x.noSecret);
    // Forwarded headers (izzy's `forwarded-headers` warning): the status line says it with izzy's fix, the why folded
    // under it. It's about deploying, not this machine: one line, not a card.
    const proxyD = (a.warningsDetail || []).find((d) => d.id === 'forwarded-headers');
    const proxy = !!proxyD;
    const rest = proxy ? a.warnings.filter((x) => x !== proxyD.message) : a.warnings;
    const n = i ? acctCount() : null;
    const heading = !a.providers.length ? 'Your app has no sign-in yet.'
      : `${esc(andList(a.providers.map((p) => p.title)))}.${n === null ? '' : n ? ` ${plural(n, 'account', 'accounts')}.` : ' No accounts yet.'}`;
    const why = proxy ? ` <button class="link" id="proxyWhy" aria-expanded="${proxyWhy}" aria-controls="proxyMore">Why?</button>
      <div class="more" id="proxyMore" ${proxyWhy ? '' : 'hidden'}><p>Behind Fly, Cloudflare or a load balancer, your app sees the proxy’s http request instead of the browser’s https one, so sign-in’s redirect addresses are wrong. On this machine nothing is wrong.</p>
      <p>The fix has Program.cs read the real address from the proxy’s X-Forwarded headers. It trusts those headers from anyone, so the app must be reachable only through the proxy. ${docsBtn(proxyD)}</p></div>` : '';
    const fix = proxy && proxyD.fix ? `<vscode-button secondary data-fix="forwarded-headers">${esc(fixLabel(proxyD.fix.label))}</vscode-button>` : '';
    const banner = (msg, act = '') => `<div class="sbanner" role="note">${icon('warning', 'ic')}<span class="msg">${msg}</span>${act}</div>`;
    const st = `<h1 class="shead">${heading}</h1>`
      + (!a.providers.length ? '<p class="dim sline">Choose how people sign in: accounts kept in your app’s database, with Google, Microsoft or GitHub logins on top if you want them, or Microsoft Entra ID or OpenID Connect instead.</p>' : '')
      + (missing.length ? banner(`<b>Signing in with ${esc(andList(missing.map((x) => x.title)))} fails on this machine because it has no client secret here.</b> Secrets are kept in user secrets on each machine. Paste the client secret on ${missing.length > 1 ? 'each one’s' : 'its'} page to fix it.`) : '')
      + (proxy ? banner(`<b>Sign-in can fail behind a proxy.</b> Program.cs doesn’t read the forwarded headers.${why}`, fix) : '');
    const nav = GROUPS.map(([g, label]) => {
      const rows = ws.filter((x) => x.group === g);
      return rows.length ? `<div class="grp">${label}</div>${rows.map((x) => `<button class="item ${x.blocked ? 'blocked' : ''}" data-way="${esc(x.id)}" aria-selected="${x.id === way}"><span class="name">${esc(x.title)}</span><span class="rule">${x.has ? icon(x.noSecret ? 'warning' : 'pass', 'st') : ''}${esc(wayState(x))}</span></button>`).join('')}` : '';
    }).join('')
      // Who the Preview can show the app as: only once there's sign-in.
      + (a.providers.length ? `<div class="grp">Preview</div><button class="item" data-way="people" aria-selected="${way === 'people'}"><span class="name">${PEOPLE.title}</span><span class="rule" id="peopleState">${esc(peopleState())}</span></button>` : '');
    // Narrow: the list is a menu above the way (the board's 600 frames).
    const menu = `<div class="waymenu"><vscode-label for="wayMenu">Way to sign in</vscode-label><vscode-single-select id="wayMenu">${GROUPS.flatMap(([g]) => ws.filter((x) => x.group === g)).map((x) => `<vscode-option value="${esc(x.id)}" ${x.id === way ? 'selected' : ''}>${esc(x.title)} · ${esc(wayState(x))}</vscode-option>`).join('')}${a.providers.length ? `<vscode-option value="people" ${way === 'people' ? 'selected' : ''}>${PEOPLE.title} · ${esc(peopleState())}</vscode-option>` : ''}</vscode-single-select></div>`;
    return `<div class="signin">${st}${warnList(rest, a)}${menu}<div class="split"><nav class="list" aria-label="Ways of signing in">${nav}</nav><section data-barhost>${w ? wayHtml(w) : ''}</section></div></div>`;
  }

  /** The way whose Remove card is open, the one a Switch is going to, izzy's refusal, and what izzy said after a removal. */
  let removing = null, switching = null, wayRefused = null, removed = null;
  const titleOf = (id) => (view.signIn?.ways || []).find((x) => x.id === id)?.title || id;
  /** Logins on top of the accounts: izzy takes them out first. Each a button to that way. */
  const onTopHtml = (ids) => `<p>${esc(andList(ids.map(titleOf)))} sign-in ${ids.length > 1 ? 'need' : 'needs'} Individual accounts. Remove ${ids.length > 1 ? 'them' : `${esc(titleOf(ids[0]))} sign-in`} first.</p>
    <div class="buttons">${ids.map((id) => `<vscode-button secondary data-way="${esc(id)}">Go to ${esc(titleOf(id))} Sign-in</vscode-button>`).join('')}</div>`;

  /** A way's name for a button: "Individual Accounts", "Google Sign-in". */
  const wayButton = (w) => w.group === 'login' ? `${w.title} Sign-in` : w.title.split(' ').map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');

  /** Remove… opened on a way the app has: what people lose and what stays, then Remove, written at once with Undo (Israel: no review after this card). */
  function removeCard(w) {
    if (w.id === 'individual' && w.onTop?.length) {
      return `<div class="card warn"><div class="head">${icon('warning')}<span>Remove Individual accounts</span></div>${onTopHtml(w.onTop)}<div class="buttons">${btn('wayRemoveCancel', 'Cancel', true)}</div></div>`;
    }
    const lose = w.group === 'login'
      ? `People who signed in with ${esc(w.title)} keep their accounts, but they can’t sign in until they set a password or you add ${esc(w.title)} sign-in back.`
      : w.id === 'individual'
        ? 'Nobody can sign in with these accounts until you add another way to sign in. The accounts stay in the database.'
        : `Nobody can sign in until you add another way to sign in.`;
    const secret = w.secret ? `<p>The client secret stays in your user secrets on this machine. Remove it there when you no longer need it.</p>` : '';
    return `<div class="card"><div class="head">${icon('trash')}<span>Remove ${esc(w.group === 'login' ? `${w.title} sign-in` : w.title)}</span></div>
      <p>${lose}</p>${secret}
      <div class="buttons">${btn('wayRemoveReview', `Remove ${esc(wayButton(w))}`)}${btn('wayRemoveCancel', 'Cancel', true)}<span class="dim">You can undo this afterwards.</span></div></div>`;
  }

  /** "Replaces Individual accounts": Switch removes them at once (with Undo), then this way's own form adds it, reviewed. */
  function switchCard(w) {
    const from = w.replaces[0];
    const fromW = (view.signIn?.ways || []).find((x) => x.id === from);
    const blockedBy = fromW?.onTop || [];
    return `<div class="card"><div class="head">${icon('arrow-swap')}<span>Switch to ${esc(w.title)}</span></div>
      <p>Switching takes two changes, and you can undo each one. Nobody can sign in between them, so make both now.</p>
      <ol class="sw">
        <li><b>Remove ${esc(titleOf(from))}.</b> <span class="dim">${from === 'individual' ? 'izzy removes them now. The accounts stay in the database.' : 'izzy removes it now.'}</span></li>
        <li><b>Add ${esc(w.title)}.</b> <span class="dim">You fill in ${esc(w.title)}’s settings, then review the change.</span></li></ol>
      ${blockedBy.length ? onTopHtml(blockedBy) : `<div class="buttons">${btn('switchStep1', `Remove ${esc(fromW ? wayButton(fromW) : titleOf(from))}`)}${btn('switchCancel', 'Cancel', true)}</div>`}</div>`;
  }

  function wayHtml(w) {
    if (w.id === 'people') { return peopleHtml(); }
    const title = `<h2 class="title">${esc(w.title)}</h2>`;
    const refused = wayRefused?.way === w.id ? `<div class="card warn" role="alert"><div class="head">${icon('warning')}<span>izzy didn’t remove ${esc(w.group === 'login' ? `${w.title} sign-in` : w.title)}</span></div><p>${esc(wayRefused.message)}</p>${w.onTop?.length ? onTopHtml(w.onTop) : ''}</div>` : '';
    const step2 = switching === w.id && !w.blocked && !w.has ? status('warn', 'arrow-swap', `<b>Step 2 of 2: add ${esc(w.title)}.</b> Nobody can sign in until you do.`) : '';
    const head = (w.has ? `<div class="titlerow">${title}<span class="tacts"><button class="link" id="wayRemove">Remove…</button></span></div>` : title)
      + `<p class="sub">${esc(summaryOf(w))}</p>` + step2 + refused + (removing === w.id && w.has ? removeCard(w) : '');
    const fields = () => Object.entries(w.props).map(([n, s]) => field('auth', n, s, { ...AUTH[n], ...authOverlay(w, n, s) })).join('');
    const register = () => (w.registerAt ? `<p>Make one at ${w.registerAt.url ? `<button class="link" data-link="${esc(w.registerAt.url)}">${esc(w.registerAt.url.replace(/^https:\/\//, ''))}</button>` : ''} ${esc(w.registerAt.text)}.</p>` : '')
      + (w.redirectUris.length ? `<p class="dim" style="margin-top:8px;margin-bottom:4px">${w.redirectUris.length > 1 ? 'Redirect URIs' : 'Redirect URI'}:</p>${w.redirectUris.map((u) => `<div class="cmdline uri"><code class="cmd">${esc(u)}</code><vscode-icon name="copy" action-icon data-copytext="${esc(u)}" label="Copy the address" title="Copy the address"></vscode-icon></div>`).join('')}` : '');

    if (w.blocked) {
      const needs = w.group === 'login';
      const asks = Object.values(w.props).map((s) => s.title).filter(Boolean);
      const swap = !needs && w.replaces?.length;
      return head + (swap
        ? (switching === w.id ? switchCard(w) : status('warn', 'arrow-swap', `<b>${esc(w.title)} can’t be used with ${esc(andList(w.replaces.map(titleOf)))}.</b> Switching removes ${esc(andList(w.replaces.map(titleOf)))} first, then adds ${esc(w.title)}.`, btn('switchOpen', `Switch to ${esc(w.title)}…`)))
        : status('warn', 'warning', `<b>${esc(w.title)} ${esc(w.blocked.charAt(0).toLowerCase() + w.blocked.slice(1))}</b>`, needs ? `<vscode-button data-way="individual">Set Up Individual Accounts…</vscode-button>` : ''))
        + `<h3>What it will ask for</h3>${register()}${asks.length ? `<p>Then you fill in ${esc(andList(asks))}.</p>` : ''}`;
    }
    if (w.id === 'individual') {
      const locked = w.locked.map((l) => `<div class="kv"><span>${esc(l.title)}</span><span class="dim">${l.on ? 'On' : 'Off'}${l.why === 'always' ? ' · can’t be turned off' : ' · chosen when the accounts were added'}</span></div>`).join('');
      const confirm = shownValue('auth', 'ConfirmEmail', w.props.ConfirmEmail || {}) === 'true' || (!w.props.ConfirmEmail && view.auth.individual?.confirmEmail);
      const noMail = confirm && view.email && !view.email.provider
        ? `<p class="note">${icon('info')}<span>Confirm-your-address emails need email set up. Until then they’re written to the log in Development. <button class="link" data-totab="email">Set Up Email</button></span></p>` : '';
      return head + `<h3 class="sec first">${w.has ? 'How people sign up' : 'Set Up Accounts'}</h3>${locked ? `<div class="kvs">${locked}</div>` : ''}${fields()}${noMail}${authBar()}${w.has ? `<section id="accts" aria-label="Accounts">${accountsHtml()}</section>` : ''}`;
    }
    const secretNote = w.noSecret ? status('warn', 'warning', '<b>This machine has no client secret for it.</b> Paste the secret below. It stays in user secrets on this machine.') : '';
    if (w.has) {
      return head + secretNote + `<h3 class="first">Registration</h3>${register()}<h3>Settings</h3>${fields()}${authBar()}`;
    }
    return head + `<ol class="steps">
      <li><h3 class="first">Register your app</h3>${register()}</li>
      <li><h3 class="first">Paste what it gives you</h3>${fields()}</li></ol>${authBar()}`;
  }

  function authBar() {
    const w = signInWay();
    if (!w || w.blocked) { return ''; }
    const p = w.props;
    const ch = changes('auth', p, {});
    if (w.has && !ch.length) { return ''; }
    const ask = askHtml('form');
    return barHtml('auth', ask || (w.has ? `${plural(ch.length, 'change', 'changes')}: ${esc(andList(ch))}.` : SHOWS), !ask);
  }

  /**
   * Accounts, under Individual accounts (the board's U1 to U6): izzy's `user --json` (read when the tab shows, again after a
   * change), a filter, the first 50, Change Roles and Confirm Email in place, Add a Person…. Each is a database change:
   * said in words before the button, with no Undo.
   */
  function accountsHtml() {
    const u = accts.data;
    const list = Array.isArray(u?.users) ? u.users : [];
    const head = `<h3 class="sec rule">Accounts${u && !u.error ? `<span class="count">${list.length.toLocaleString()}</span>` : ''}</h3>`;
    if (!u) { return head + `<p class="dim">${icon('loading', 'spin')} Reading the accounts…</p>`; }
    if (u.error && view.dbMissing) {
      return head + `<p class="dim">The accounts are kept in the database, which isn’t made yet. ${view.dbMissing.migratesOnStart ? 'Run the app once to make it, and the accounts show here.' : 'Make It Now makes it, with its tables.'}</p><div class="buttons">${missActs(view.dbMissing)}</div>`;
    }
    if (u.error) {
      return head + `<div class="card warn" role="alert"><div class="head">${icon('warning')}<span>izzy can’t read the accounts</span></div><p>“${esc(u.error)}”</p>
        <div class="buttons"><vscode-button secondary data-totab="database">Open the Database Tab</vscode-button><vscode-button secondary data-copytext="izzy database update" icon="copy">Copy izzy database update</vscode-button></div></div>`;
    }
    const res = accts.result;
    const result = !res ? '' : res.error
      ? `<div class="card err" role="alert"><div class="head">${icon('error')}<span>Nothing changed</span></div><p>${esc(res.error)}</p></div>`
      : `<div class="done" role="status">${icon('pass')}<span class="t">${esc(res.text)}${res.link ? ` Send ${esc(res.who)} this link to choose a password:` : res.byEmail ? ` ${esc(res.who)} signs in with an email link from your app’s login page.` : ''}</span><vscode-icon name="close" action-icon id="acctDone" label="Dismiss" title="Dismiss"></vscode-icon></div>${res.link ? linkHtml(res) : ''}`;
    const addBtn = btn('acctAdd', 'Add a Person…', true, 'icon="add"');
    if (accts.add) { return head + result + addPersonHtml(u); }
    if (!list.length) {
      const reg = view.auth?.individual?.registration;
      return head + result + `<p>Nobody has an account yet. Add the first one below${reg ? ', or let people register on your app’s Register page' : ''}.</p><div class="buttons">${addBtn}</div>`;
    }
    const f = accts.filter.trim().toLowerCase();
    const found = f ? list.filter((x) => x.email.toLowerCase().includes(f) || (x.roles || []).some((r) => r.toLowerCase().includes(f))) : list;
    const shown = found.slice(0, 50);
    const ctx = view.database?.context?.name;
    const foot = `These accounts are in ${esc(view.name || 'your app')}’s database${ctx ? ` (${esc(ctx)})` : ''}.`
      + (found.length > shown.length ? ` The list shows 50 of ${found.length.toLocaleString()} accounts. Filter to find the others.` : f ? ` ${plural(found.length, 'match', 'matches')}.` : '');
    return head + result
      + `<div class="accttop"><vscode-textfield id="acctFilter" placeholder="Filter ${plural(list.length, 'account', 'accounts')} by email or role" value="${esc(accts.filter)}"></vscode-textfield>${addBtn}</div>
      <table class="accts"><thead><tr><th>Account</th><th>Roles</th><th></th></tr></thead><tbody>${shown.map((x) => acctRow(x, u)).join('')}</tbody></table>
      <p class="note">${foot}</p>`;
  }

  /** "alex@northstar.example" → "Alex", for buttons that name the result; else the whole address. */
  const nameOf = (email) => { const n = String(email).split('@')[0]; return /^[a-z]+$/i.test(n) ? n[0].toUpperCase() + n.slice(1) : email; };
  const roleChips = (rs) => (rs.length ? rs.map((r) => `<span class="chip">${esc(r)}</span>`).join(' ') : '<span class="dim">None</span>');

  function acctRow(x, u) {
    if (accts.open === x.email) { return `<tr class="open"><td colspan="3"><b>${esc(x.email)}</b>${changeHtml(x, u)}</td></tr>`; }
    const unconfirmed = x.confirmed ? '' : '<span class="pro acct">Not confirmed</span>';
    // The Preview as this account, when the app's izzy takes accounts (izzy's `accounts`), confirmed or not.
    const acts = [ppl.data?.accounts ? `<button class="link" data-pas="user:${esc(x.email)}">Preview As</button>` : '', `<button class="link" data-acctroles="${esc(x.email)}">Change Roles</button>`, x.confirmed ? '' : `<button class="link" data-acctconfirm="${esc(x.email)}">Confirm Email</button>`].filter(Boolean).join(' · ');
    return `<tr><td>${esc(x.email)}${unconfirmed}</td><td>${roleChips(x.roles || [])}</td><td class="acts">${acts}</td></tr>`;
  }

  /** The roles izzy offers, and any the account has that it doesn't. */
  const roleNames = (u, x) => [...new Set([...(u.roles || []).map((r) => r.name), ...((x && x.roles) || [])])];

  function changeHtml(x, u) {
    const had = x.roles || [];
    const give = accts.picks.filter((r) => !had.includes(r)), take = had.filter((r) => !accts.picks.includes(r));
    const who = nameOf(x.email);
    // Confirm Email opens the row for that alone; Change Roles for the roles alone (the board's U1).
    if (accts.confirm) {
      return `<p class="note rownote">${esc(who)} can sign in once the email is confirmed. Changes go straight to the database, and there’s no Undo.</p>
      <div class="rowbar">${btn('acctSet', accts.busy ? 'Confirming…' : 'Confirm Email', false, accts.busy ? 'disabled' : '')}${btn('acctCancel', 'Cancel', true)}</div>`;
    }
    const boxes = roleNames(u, x).map((r) => `<vscode-checkbox data-acctrole="${esc(r)}" label="${esc(r)}" ${accts.picks.includes(r) ? 'checked' : ''}></vscode-checkbox>`).join('');
    // The button stays one verb whatever the roles; the line above it says who gets what (Israel: names in the button don't scale).
    const what = [give.length ? `gets ${andList(give)}` : '', take.length ? `loses ${andList(take)}` : ''].filter(Boolean).join(' and ');
    const gets = what ? `${esc(who)} ${esc(what)}. ` : '';
    return `<div class="rolechecks">${boxes}</div>
      <p class="note rownote">${gets}Changes go straight to the database, and there’s no Undo.</p>
      <div class="rowbar">${btn('acctSet', accts.busy ? 'Changing…' : take.length ? 'Change Roles' : 'Give Roles', false, accts.busy || !(give.length || take.length) ? 'disabled' : '')}${btn('acctCancel', 'Cancel', true)}</div>`;
  }

  function addPersonHtml(u) {
    const a = accts.add;
    const picks = a.picks || [];
    const who = addWho();

    return `<div class="card addp"><div class="head"><span>Add a Person</span></div>
      <p class="dim">izzy makes an account in your app’s database, with its email confirmed. Use this when nobody can sign in yet.</p>
      <div class="f" data-field="addEmail"><div class="lab"><vscode-label>Email</vscode-label></div><vscode-textfield id="addEmail" aria-label="Email" placeholder="e.g. morgan@example.com" value="${esc(a.email)}"></vscode-textfield><p class="help">Their email is their user name, and izzy marks it confirmed.</p></div>
      ${roleNames(u).length ? `<div class="f"><vscode-label>Roles</vscode-label><div class="rolechecks">${roleNames(u).map((r) => `<vscode-checkbox data-addrole="${esc(r)}" label="${esc(r)}" ${picks.includes(r) ? 'checked' : ''}></vscode-checkbox>`).join('')}</div></div>` : ''}
      <p class="note rownote">${addPersonLine(who, picks)}</p>
      <div class="rowbar">${btn('addGo', accts.busy ? 'Adding…' : 'Add the Person', false, accts.busy ? 'disabled' : notYet(!!who))}${btn('addCancel', 'Cancel', true)}</div></div>`;
  }

  /** izzy's link to choose a password, after Add a Person. */
  const linkHtml = (r) => `<div class="cmdline uri"><code class="cmd">${esc(r.link)}</code><vscode-icon name="copy" action-icon data-copytext="${esc(r.link)}" label="Copy the link" title="Copy the link"></vscode-icon></div>
    <div class="buttons"><vscode-button secondary data-pwlink="preview">Open in the Preview</vscode-button><vscode-button secondary data-pwlink="browser" icon="link-external">Open in Browser</vscode-button></div>
    <p class="note">The link works once, within a day, and only while your app runs in Development.</p>`;

  /** `alone`: drawn again by itself, so the page-wide links inside it (copy, another tab) are wired here too. */
  function wireAccounts(alone) {
    const box = $('accts');
    if (!box) { return; }
    // Elements' checkbox change doesn't bubble: heard on the way down. #accts outlives its redraws: listened to once.
    if (!box.izzyWired) box.addEventListener('change', (e) => {
      const r = e.target.closest?.('[data-acctrole]'), a = e.target.closest?.('[data-addrole]');
      if (r) { accts.picks = r.checked ? [...new Set([...accts.picks, r.dataset.acctrole])] : accts.picks.filter((x) => x !== r.dataset.acctrole); }
      else if (a) { accts.add.picks = a.checked ? [...new Set([...(accts.add.picks || []), a.dataset.addrole])] : accts.add.picks.filter((x) => x !== a.dataset.addrole); }
      else { return; }
      redrawAccounts();
    }, true);
    box.izzyWired = true;
    // The inner input, taken while the event is going on: composedPath() is empty once it's done.
    const typed = (e) => e.composedPath()[0] || e.target;
    $('acctFilter')?.addEventListener('input', (e) => { const t = typed(e); setTimeout(() => { accts.filter = String(t.value ?? ''); redrawAccounts('acctFilter'); }); });
    // Email: kept as typed, and only the line and the button follow (a redraw would move the caret).
    $('addEmail')?.addEventListener('input', (e) => { const t = typed(e); setTimeout(() => { accts.add.email = String(t.value ?? ''); addPersonBar(); }); });
    for (const b of box.querySelectorAll('[data-acctroles]')) { b.addEventListener('click', () => openAcct(b.dataset.acctroles, false)); }
    for (const b of box.querySelectorAll('[data-pas]')) { b.addEventListener('click', () => host.postMessage({ type: 'previewAs', as: b.dataset.pas })); }
    for (const b of box.querySelectorAll('[data-acctconfirm]')) { b.addEventListener('click', () => openAcct(b.dataset.acctconfirm, true)); }
    $('acctCancel')?.addEventListener('click', () => { accts.open = null; redrawAccounts(); });
    $('acctDone')?.addEventListener('click', () => { accts.result = null; redrawAccounts(); });
    $('acctAdd')?.addEventListener('click', () => { IzzyFields.forget(ekey('auth')); accts.add = { email: '', picks: [] }; accts.open = null; accts.result = null; redrawAccounts(); focusSoon('addEmail'); });
    $('addCancel')?.addEventListener('click', () => { accts.add = null; redrawAccounts(); });
    $('acctSet')?.addEventListener('click', () => {
      const x = (accts.data.users || []).find((y) => y.email === accts.open);
      if (!x) { return; }
      accts.busy = true; redrawAccounts();
      const had = x.roles || [], roles = accts.confirm ? [] : accts.picks.filter((r) => !had.includes(r));
      const removeRoles = accts.confirm ? [] : had.filter((r) => !accts.picks.includes(r));
      host.postMessage({ type: 'user', op: 'set', email: x.email, roles, removeRoles, confirmEmail: !x.confirmed && accts.confirm });
    });
    $('addGo')?.addEventListener('click', () => {
      if (IzzyFields.press('add')) { return; }
      accts.busy = true; redrawAccounts();
      host.postMessage({ type: 'user', op: 'add', email: accts.add.email.trim(), roles: accts.add.picks || [], removeRoles: [], confirmEmail: false });
    });
    for (const b of box.querySelectorAll('[data-pwlink]')) { b.addEventListener('click', () => host.postMessage({ type: 'passwordLink', url: accts.result?.link, where: b.dataset.pwlink })); }
    if (!alone) { return; }
    fieldLines();
    for (const b of box.querySelectorAll('[data-copytext]')) { b.addEventListener('click', () => host.postMessage({ type: 'copyText', text: b.dataset.copytext })); }
    for (const b of box.querySelectorAll('[data-totab]')) { b.addEventListener('click', () => { tab = b.dataset.totab; keep(); host.postMessage({ type: 'tab', tab }); render(); }); }
  }

  /** Who Add a Person is for, once the email is one. */
  const addWho = () => (accts.add?.email.trim() && !wrong().some((w) => w.name === 'addEmail') ? nameOf(accts.add.email.trim()) : '');
  /** Add a Person's line and button, from what's typed. */
  function addPersonBar() {
    const a = accts.add, who = addWho();
    const note = $('accts')?.querySelector('.addp .rownote'), go = $('addGo');
    if (note) { note.innerHTML = addPersonLine(who, a.picks || []); }
    IzzyFields.button(go, !!who);
    fieldLines();
  }
  const addPersonLine = (who, picks) => `${who ? `${esc(who)} gets an account${picks.length ? ` with ${esc(andList(picks))}` : ''}. ` : ''}Changes go straight to the database, and there’s no Undo.`;

  /** Change Roles starts from the roles the account has: unticking one takes it away (`--remove-role`). */
  function openAcct(email, confirm) {
    const x = (accts.data?.users || []).find((y) => y.email === email);
    accts.open = email; accts.picks = confirm ? [] : [...((x && x.roles) || [])]; accts.confirm = confirm; accts.add = null; accts.result = null; redrawAccounts();
  }

  /** Only the Accounts section is drawn again (typing in its filter keeps the focus). */
  function redrawAccounts(focus) {
    const box = $('accts');
    if (!box) { return; }
    box.innerHTML = accountsHtml();
    wireAccounts(true);
    if (focus) { const el = $(focus); if (el) { el.focus(); const i = el.shadowRoot?.querySelector('input'); if (i) { i.selectionStart = i.selectionEnd = i.value.length; } } }
  }

  /** izzy's answer to a change: the sentence, then the accounts read again. */
  function userDone(m) {
    accts.busy = false;
    if (m.error) { accts.result = { error: m.error }; redrawAccounts(); return; }
    const r = m.result || {};
    const email = r.user?.email || m.email;
    const who = nameOf(email);
    const given = r.rolesGiven || [], removed = r.rolesRemoved || [];
    const confirmed = r.emailConfirmed && !r.emailConfirmedBefore;
    if (m.op === 'add') {
      accts.result = { text: `Added ${email}${given.length ? ` as ${andList(given)}` : ''}.`, who, link: r.passwordLink || '', byEmail: !!r.logsInByEmail };
      accts.add = null;
    } else {
      const x = (accts.data?.users || []).find((y) => y.email === email);
      const now = [...new Set([...((x && x.roles) || []), ...given])].filter((r) => !removed.includes(r));
      // izzy renews the account's security stamp: the app sees the change when it next checks the sign-in (30 minutes by default).
      const changed = given.length || removed.length;
      accts.result = { text: [changed ? `${who} ${now.length ? `now has ${andList(now)}` : 'has no roles now'}. The change counts at ${who}’s next sign-in, or within 30 minutes.` : '',
        confirmed ? `${email} is confirmed and can sign in.` : '',
        !changed && !confirmed ? `${email} already had that, so nothing changed.` : ''].filter(Boolean).join(' ') };
      accts.open = null;
    }
    accts.picks = []; accts.confirm = false;
    host.postMessage({ type: 'users' });
    redrawAccounts();
  }

  // ------------------------------------------------------------ Sign-in › People to preview as (the roles board's A10)

  /** The Sign-in list's item for your own people: not a way of signing in, but it sits in the same list. */
  const PEOPLE = { id: 'people', title: 'People to preview as', group: 'preview' };
  /** izzy's `preview --json` (`personas`, or `error`), New person as typed, a change on its way, its command. */
  const ppl = { data: null, asked: false, form: { name: '', roles: [], claims: [], user: '' }, busy: false, command: '' };
  const ownPeople = () => (ppl.data?.personas || []).filter((p) => p.source === 'custom');
  /** Everyone izzy offers but Me: Signed out, a person per role and per policy, your own. */
  const peopleState = () => {
    if (!ppl.data || ppl.data.error) { return 'Who you can preview as'; }
    const n = (ppl.data.personas || []).filter((p) => p.as !== 'me').length, own = ownPeople().length;
    return `${plural(n, 'person', 'people')}${own ? ` · ${own} of your own` : ''}`;
  };
  /** izzy's own people, by group: what each one is. */
  const IZZY_PEOPLE = [['builtin', 'Built-in'], ['derived', 'A person for each role'], ['policy', 'Someone each policy lets in']];
  const izzyLine = (p) => (p.as === 'signed-out' ? 'A visitor who isn’t signed in'
    : p.source === 'policy' ? [p.name !== p.as.slice(7) ? p.name : '', p.roles.join(', ')].filter(Boolean).join(' · ')
      : p.user ? `Acts as ${p.user}` : 'A made-up person with the role');
  /** The app's roles: izzy's people for each role first (its order), then any the policies or the accounts name. */
  const peopleRoles = () => [...new Set([...(ppl.data?.personas || []).filter((p) => p.source === 'derived').flatMap((p) => p.roles),
    ...(view.signIn?.roles || []), ...((accts.data?.roles || []).map((r) => r.name))])];
  /** "Viewer · Region=EU · no account". */
  const personLine = (p) => [p.roles.join(', '), ...Object.entries(p.claims || {}).map(([k, v]) => `${k}=${v}`), p.user || 'no account'].filter(Boolean).join(' · ');
  const nameTaken = () => { const n = ppl.form.name.trim().toLowerCase(); return !!n && ownPeople().some((p) => p.name.toLowerCase() === n); };
  /** What's sent to izzy: the claims with a type, trimmed. */
  const personValues = () => ({ name: ppl.form.name.trim(), roles: ppl.form.roles, claims: ppl.form.claims.filter((c) => c.type.trim()), user: ppl.form.user.trim() });

  function peopleHtml() {
    return `<h2 class="title">People to preview as</h2><p class="sub">izzy gives you a person for each role and each policy, with nothing to set up. Add your own for anyone else, such as someone with a claim.${ppl.data?.accounts ? ' To preview as one of your app’s accounts, go to <button class="link" data-way="individual">Individual accounts</button> and choose <b>Preview As</b> beside the account.' : ''}</p>`
      + `<section id="people" aria-label="People to preview as">${peopleBody()}</section>`;
  }

  function peopleBody() {
    const d = ppl.data;
    if (!d) { return `<p class="dim">${icon('loading', 'spin')} Reading the people to preview as…</p>`; }
    if (d.error) { return `<div class="card warn" role="alert"><div class="head">${icon('warning')}<span>izzy couldn’t read the people to preview as</span></div><p>“${esc(d.error)}”</p></div>`; }
    const own = ownPeople();
    const all = d.personas || [];
    const preview = (p) => `<button class="link" data-pas="${esc(p.as)}">Preview As</button>`;
    const head = (t) => `<tr class="grp"><th colspan="3">${t}</th></tr>`;
    // izzy's people first: they need nothing set up, so the list reads as who you can be, not a list to fill in.
    const izzys = IZZY_PEOPLE.map(([src, title]) => {
      const list = all.filter((p) => p.source === src && p.as !== 'me');
      return list.length ? head(title) + list.map((p) => `<tr><td><b>${esc(p.source === 'policy' ? p.as.slice(7) : p.name)}</b></td><td class="dim">${esc(izzyLine(p))}</td><td class="acts">${preview(p)}<span class="ipad"></span></td></tr>`).join('') : '';
    }).join('');
    const mine = head('Your own') + (own.length
      ? own.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td class="dim">${esc(personLine(p))}</td><td class="acts">${preview(p)}`
        + `<vscode-icon name="trash" action-icon data-premove="${esc(p.name)}" label="Remove ${esc(p.name)} from the Preview’s list" title="Take ${esc(p.name)} out of the Preview’s list"></vscode-icon></td></tr>`).join('')
      : '<tr><td colspan="3" class="dim">You haven’t added anyone yet. Add someone below when you need a person the list doesn’t have.</td></tr>');
    // An app made before izzy alpha.34 lacks the piece that makes this work: offered here, before the first pick.
    const piece = d.installed === false ? status('warn', 'warning', '<b>Preview as needs a few lines in Program.cs.</b> They let the Preview show your app as these people, only in Development and only for requests from your computer.', btn('addPiece', 'Add to Program.cs…', true)) : '';
    return piece + `<table class="accts people"><tbody>${izzys}${mine}</tbody></table>` + newPersonHtml();
  }

  function newPersonHtml() {
    const f = ppl.form, roles = peopleRoles();
    const users = Array.isArray(accts.data?.users) ? accts.data.users : null;
    const claims = f.claims.map((c, i) => `<div class="claimrow"><vscode-textfield data-ctype="${i}" placeholder="e.g. Region" value="${esc(c.type)}" aria-label="Claim type"></vscode-textfield><span class="dim">=</span>`
      + `<vscode-textfield data-cvalue="${i}" placeholder="e.g. EU" value="${esc(c.value)}" aria-label="Claim value"></vscode-textfield>`
      + `<vscode-icon name="close" action-icon data-cdel="${i}" label="Take out this claim" title="Take out this claim"></vscode-icon></div>`).join('');
    // The accounts izzy read, when the app keeps them; else an email typed (izzy takes any).
    const acct = users
      ? `<vscode-single-select id="pnUser" aria-label="Acts as an account"><vscode-option value="" ${f.user ? '' : 'selected'}>None: a made-up person</vscode-option>${users.map((u) => `<vscode-option value="${esc(u.email)}" ${f.user === u.email ? 'selected' : ''}>${esc(u.email)}</vscode-option>`).join('')}</vscode-single-select>`
      : `<vscode-textfield id="pnUser" placeholder="e.g. taylor@example.com" value="${esc(f.user)}" aria-label="Acts as an account"></vscode-textfield>`;
    return `<h3 class="sec rule">New person to preview as</h3>
      <div class="f" data-field="pnName"><div class="lab"><vscode-label for="pnName">Name</vscode-label></div><vscode-textfield id="pnName" aria-label="Name" placeholder="e.g. Support agent" value="${esc(f.name)}"></vscode-textfield></div>
      ${roles.length ? `<div class="f"><vscode-label>Roles</vscode-label><div class="rolechecks">${roles.map((r) => `<vscode-checkbox data-prole="${esc(r)}" label="${esc(r)}" ${f.roles.includes(r) ? 'checked' : ''}></vscode-checkbox>`).join('')}</div><p class="help">These are the roles your app’s pages ask for.</p></div>` : ''}
      <div class="f"><div class="lab"><vscode-label>Claims</vscode-label>${claimsInfo('people.claims')[0]}</div>${claimsInfo('people.claims')[1]}${claims}<div><button class="link" id="pnClaim">+ Add Claim</button></div></div>
      <div class="f"><div class="lab"><vscode-label for="pnUser">Acts as an account</vscode-label></div>${acct}<p class="help">${users ? 'Pick an account' : 'Enter an account’s email'} when pages show data that belongs to someone.${users ? '' : ' Without an account, the person is made up.'}</p></div>
      ${peopleBar()}`;
  }

  function peopleBar() {
    const v = personValues();
    const who = [...v.roles, ...v.claims.map((c) => `${c.type.trim()}=${c.value.trim()}`)];
    const ready = v.name && !nameTaken();
    const what = askHtml('person') || `izzy adds ${esc(v.name)}${who.length ? ` (${esc(who.join(', '))})` : ''} to .izzy/preview.json.${v.user ? ` ${esc(v.name)} acts as ${esc(v.user)}.` : ''}`;
    return `<div class="bar" id="pnBar"><div class="line"><span class="what">${what}</span>${btn('pnReview', 'Review Changes', false, ppl.busy ? 'disabled' : notYet(ready))}</div>
      <div class="cmdline"><span class="cmd" id="pnCmd">${cmdHtml(ready ? ppl.command : '')}</span><vscode-icon name="copy" action-icon id="pnCopy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }

  let pnTimer;
  /** The bar and the name's note follow what's typed (drawing the form again would move the caret); the command from the IDE. */
  function refreshPeopleBar() {
    const old = $('pnBar');
    if (old) { const t = document.createElement('div'); t.innerHTML = peopleBar(); keepingFocus(() => old.replaceWith(t.firstElementChild)); wirePeopleBar(); }
    fieldLines();
    clearTimeout(pnTimer);
    pnTimer = setTimeout(() => { if (personValues().name && !nameTaken()) { host.postMessage({ type: 'persona', op: 'add', values: personValues(), command: true }); } }, 150);
  }
  function wirePeopleBar() {
    $('pnReview')?.addEventListener('click', () => { if (IzzyFields.press('person')) { return; } ppl.busy = true; host.postMessage({ type: 'persona', op: 'add', values: personValues() }); });
    $('pnCopy')?.addEventListener('click', () => { if (personValues().name) { host.postMessage({ type: 'persona', op: 'add', values: personValues(), copy: true }); } });
  }

  /** Only the people are drawn again (a claim added or taken out, izzy's answer), keeping the focus where it's asked. */
  function redrawPeople(focus) {
    const box = $('people');
    if (!box) { return; }
    box.innerHTML = peopleBody();
    wirePeople(true);
    fieldLines();
    if (focus) { const el = box.querySelector(focus); if (el) { el.focus(); } }
  }

  /** `alone`: drawn again by itself, so the (i) and its link inside it are wired here too. */
  function wirePeople(alone) {
    const box = $('people');
    if (!box) { return; }
    // The inner input, taken while the event is going on: composedPath() is empty once it's done.
    const typed = (e) => e.composedPath()[0] || e.target;
    if (!box.izzyWired) {
      box.addEventListener('input', (e) => {
        const el = e.target.closest?.('#pnName, [data-ctype], [data-cvalue], vscode-textfield#pnUser');
        if (!el) { return; }
        const t = typed(e);
        setTimeout(() => {
          const v = String(t.value ?? '');
          if (el.id === 'pnName') { ppl.form.name = v; } else if (el.id === 'pnUser') { ppl.form.user = v; }
          else if (el.dataset.ctype) { ppl.form.claims[+el.dataset.ctype].type = v; } else { ppl.form.claims[+el.dataset.cvalue].value = v; }
          refreshPeopleBar();
        });
      });
      // Elements' checkbox and select change don't bubble: heard on the way down.
      box.addEventListener('change', (e) => {
        const r = e.target.closest?.('[data-prole]');
        if (r) { ppl.form.roles = r.checked ? [...new Set([...ppl.form.roles, r.dataset.prole])] : ppl.form.roles.filter((x) => x !== r.dataset.prole); refreshPeopleBar(); return; }
        if (e.target.id === 'pnUser' && e.target.tagName === 'VSCODE-SINGLE-SELECT') { ppl.form.user = String(e.target.value || ''); refreshPeopleBar(); }
      }, true);
      box.izzyWired = true;
    }
    $('pnClaim')?.addEventListener('click', () => { ppl.form.claims.push({ type: '', value: '' }); redrawPeople(`[data-ctype="${ppl.form.claims.length - 1}"]`); refreshPeopleBar(); });
    for (const b of box.querySelectorAll('[data-cdel]')) { b.addEventListener('click', () => { ppl.form.claims.splice(+b.dataset.cdel, 1); redrawPeople('#pnClaim'); refreshPeopleBar(); }); }
    // Drawn again alone: the claims' (i) and its Learn More are wired here.
    if (alone) { wireInfo(box); for (const b of box.querySelectorAll('[data-link]')) { b.addEventListener('click', () => host.postMessage({ type: 'link', url: b.dataset.link })); } }
    $('addPiece')?.addEventListener('click', () => host.postMessage({ type: 'previewPiece' }));
    for (const b of box.querySelectorAll('[data-pas]')) { b.addEventListener('click', () => host.postMessage({ type: 'previewAs', as: b.dataset.pas })); }
    // Taken out at once, with Undo on the line above (a small change to a file of izzy's; the review would only show the JSON).
    for (const b of box.querySelectorAll('[data-premove]')) { b.addEventListener('click', () => host.postMessage({ type: 'persona', op: 'remove', values: { name: b.dataset.premove } })); }
    wirePeopleBar();
  }

  // ------------------------------------------------------------ Policies

  function policiesHtml() {
    const a = view.auth, pv = view.policies;
    if (!a) { return unreadable('auth') || ''; }
    const head = shead;
    if (!a.providers.length) { return head('Policies need sign-in.', 'A policy lets people in by their roles or claims, so your app needs sign-in first.', btn('toAuth', 'Set Up Sign-in…')); }
    const all = pv?.policies || [];
    if (!all.length && newPolicy === null) { newPolicy = {}; }
    if (newPolicy === null && !all.some((p) => p.name === policy)) { policy = all[0]?.name; }
    const count = (p) => p.pages.length + p.parts.length;
    const who = (p) => (p.roles.length && !p.claims.length && !p.authenticated ? p.roles.join(', ') : p.rule);
    const list = all.map((p) => `<button class="item" data-policy="${esc(p.name)}" aria-selected="${newPolicy === null && p.name === policy}"><span class="name">${esc(p.name)}</span><span class="rule">${esc(who(p))} · ${plural(count(p), 'use', 'uses')}</span></button>`).join('')
      + `<div class="newp">${btn('newPolicy', 'New Policy…', true, 'icon="add"')}</div>`;
    const where = pv?.file ? `They’re in <button class="link" data-open="${esc(pv.file)}" data-line="1">${esc(pv.file)}</button>, and izzy lists where each one is used.` : 'izzy lists where each one is used.';
    const places = all.reduce((n, p) => n + count(p), 0);
    const intro = all.length
      ? head(`${plural(all.length, 'policy guards', 'policies guard')} ${plural(places, 'place', 'places')} in ${esc(pv.app)}.`, where)
      : head('Your app has no policies yet.', 'A policy lets people in by their roles or claims, and pages name it.');
    return intro + `<div class="split"><nav class="list" aria-label="Policies">${list}</nav><section>${newPolicy !== null ? policyForm(pv) : policyDetail(all.find((p) => p.name === policy))}</section></div>`;
  }

  /** A policy's edits on the page, by name: the rule and description as changed, or a new name. */
  const pEdits = {};
  let renaming = null;
  /** izzy's refusal to remove one: `{ name, message, uses }`. */
  let pRefused = null;
  const sameSet = (x, y) => x.length === y.length && x.every((v) => y.includes(v));
  /** What's edited of a policy, by izzy's setting names; only what differs from the policy as it is. */
  function policyChanges(p) {
    const e = pEdits[p.name];
    if (!e) { return {}; }
    const out = {};
    const roles = e.Role ?? p.roles, claims = e.Claim ?? p.claims, auth = e.Authenticated ?? p.authenticated;
    if (!sameSet(roles, p.roles) || !sameSet(claims, p.claims) || auth !== p.authenticated) { Object.assign(out, { Role: roles, Claim: claims, Authenticated: auth }); }
    if (e.Description !== undefined && e.Description.trim() !== (p.summary || '').trim()) { out.Description = e.Description; }
    return out;
  }
  /** "Changes EditRecords: Viewer gets in too. 14 places use it." */
  function setSentence(p, ch) {
    const parts = [];
    if (ch.Role) {
      const added = ch.Role.filter((r) => !p.roles.includes(r)), gone = p.roles.filter((r) => !ch.Role.includes(r));
      if (added.length) { parts.push(`${list(added)} ${added.length > 1 ? 'get' : 'gets'} in too`); }
      if (gone.length) { parts.push(`${list(gone)} no longer ${gone.length > 1 ? 'get' : 'gets'} in`); }
      if (ch.Authenticated !== p.authenticated) { parts.push(ch.Authenticated ? 'anyone signed in gets in' : 'being signed in is no longer enough'); }
      if (!sameSet(ch.Claim, p.claims)) { parts.push('the claims change'); }
    }
    if ('Description' in ch) { parts.push('the description changes'); }
    const n = p.pages.length + p.parts.length;
    const text = parts.join(', ');
    return `izzy changes ${p.name}: ${text.charAt(0).toUpperCase()}${text.slice(1)}.${n ? ` ${plural(n, 'place uses', 'places use')} it.` : ''}`;
  }
  const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  /** "Renames EditRecords to ChangeRecords in 12 files (14 places)." The policies file counts as one. */
  function renameSentence(p, to) {
    const uses = [...p.pages, ...p.parts];
    const files = new Set([...(p.path ? [p.path] : []), ...uses.map((u) => u.path)]).size;
    return `izzy renames ${p.name} to ${to || '…'} in ${plural(files, 'file', 'files')}${uses.length ? ` (${plural(uses.length, 'place', 'places')})` : ''}.`;
  }
  /** The bar's sentence on a policy: what's missing or wrong, else what izzy changes. */
  const policyWhat = (scope, what) => askHtml(scope) || esc(what);
  const policyBar = (id, scope, what, label) => `<div class="bar" id="${id}Bar"><div class="line"><span class="what" id="${id}What">${policyWhat(scope, what)}</span>${btn(`${id}Review`, label, false, notYet(!IzzyFields.bar(scope)))}${btn(`${id}Cancel`, 'Cancel', true)}</div>
    <div class="cmdline"><span class="cmd" id="cmd">${cmdHtml(commands.policies || '')}</span><vscode-icon name="copy" action-icon id="${id}Copy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;

  /** "Who gets in", the heading a policy's roles, claims and Anyone signed in are under: one of them is needed. */
  const whoHead = (first) => `<div class="f whohead" data-field="who" data-focus="${esc(first)}"><div class="lab"><h3 class="ln first">Who gets in</h3></div><p class="help">A policy needs at least one of these.</p></div>`;

  function policyDetail(p) {
    if (!p) { return ''; }
    const LONG = 3;
    const cut = (key, xs) => (xs.length > LONG && !showAll.has(`${p.name}.${key}`) ? xs.slice(0, LONG) : xs);
    const more = (key, xs) => (xs.length > LONG && !showAll.has(`${p.name}.${key}`) ? `<button class="link showall" data-showall="${esc(p.name)}.${key}">Show All ${xs.length}</button>` : '');
    const uses = (xs, row) => `<ul class="uses">${xs.map((u) => `<li><button data-open="${esc(u.path)}" data-line="${u.line}" title="Open ${esc(u.path)} at line ${u.line}">${row(u)}</button></li>`).join('')}</ul>`;
    const at = (u) => `${esc(u.path)}:${u.line}`;
    const code = (u) => (u.text ? `<code class="useline">${esc(u.text)}</code>` : '');
    const usesHtml = `<h3>Pages behind it <span class="dim">${p.pages.length}</span></h3>${p.pages.length ? uses(cut('pages', p.pages), (u) => `<span class="use"><span class="usehead"><span>${esc(u.address || u.path)}</span><span class="addr">${at(u)}</span></span>${code(u)}</span>`) + more('pages', p.pages) : '<p class="dim">No page names it.</p>'}
      <h3>Also checked in <span class="dim">${p.parts.length}</span></h3>${p.parts.length ? uses(cut('parts', p.parts), (u) => `<span class="use"><span class="usehead"><span>${at(u)}</span></span>${code(u)}</span>`) + more('parts', p.parts) : '<p class="dim">No other file checks it.</p>'}`;
    const refused = pRefused?.name === p.name ? `<div class="card warn" role="alert"><div class="head">${icon('warning')}<span>${esc(p.name)} is used in ${plural((pRefused.uses || []).length || p.pages.length + p.parts.length, 'place', 'places')}. Take it out of these first, then remove it.</span></div>
      ${(pRefused.uses || []).length ? `<ul class="uses">${pRefused.uses.map((u) => `<li><button data-open="${esc(u.path)}" data-line="${u.line}">${u.route ? `<span>${esc(u.route)}</span>` : ''}<span class="addr">${esc(u.path)}:${u.line}</span></button></li>`).join('')}</ul>` : `<p>${esc(pRefused.message)}</p>`}</div>` : '';

    // A Roles page's permission: who gets in is set in the running app.
    if (p.permission) {
      return `<h2 class="title">${esc(p.name)}</h2>${p.summary ? `<p class="sub">${esc(p.summary)}</p>` : ''}<div id="pAs">${policyAsHtml(p)}</div>
        <h3 class="first">Who gets in</h3><div class="who">${p.roles.map((r) => `<span class="chip">${esc(r)}</span>`).join('') || '<span class="dim">No role yet</span>'}</div>
        <p class="note">${icon('info')}<span>This app uses permissions, so who gets in is set on the Roles page while your app runs. You can’t change or rename these policies here.</span></p>
        <div class="pacts">${btn('pRolesPage', 'Open the Roles Page in the Preview', true)}</div>${usesHtml}`;
    }

    const e = pEdits[p.name] || {};
    const props = policyProps();
    const roles = e.Role ?? p.roles, claims = e.Claim ?? p.claims, authd = e.Authenticated ?? p.authenticated;
    const known = [...new Set([...(props.Role?.items?.['x-suggestions'] || view.policies?.roles || []), ...p.roles])];
    const ch = policyChanges(p);
    const changed = Object.keys(ch).length > 0;
    const head = renaming?.name === p.name
      ? `<div class="f" data-field="pTo"><div class="lab"><vscode-label for="pTo">New name for ${esc(p.name)}</vscode-label></div><vscode-textfield id="pTo" aria-label="New name" value="${esc(renaming.to)}" placeholder="e.g. EditInvoices"></vscode-textfield>
          <p class="help">Start with a capital letter, then use only letters, digits and underscores. izzy changes every use in the app too.</p></div>${p.summary ? `<p class="sub">${esc(p.summary)}</p>` : ''}`
        + policyBar('pRen', 'rename', renameSentence(p, renaming.to), 'Review Changes')
      : `<div class="titlerow"><h2 class="title">${esc(p.name)}</h2><span class="tacts">${btn('pRename', 'Rename…', true, 'icon="edit"')}${btn('pRemove', 'Remove…', true, 'icon="trash"')}</span></div>${p.summary ? `<p class="sub">${esc(p.summary)}</p>` : ''}<div id="pAs">${policyAsHtml(p)}</div>`;
    const form = renaming?.name === p.name ? '' : `${whoHead('[data-erole]')}
      <div class="f"><vscode-label>Roles</vscode-label><div class="checks">${known.map((r) => `<vscode-checkbox data-erole="${esc(r)}" label="${esc(r)}" ${roles.includes(r) ? 'checked' : ''}></vscode-checkbox>`).join('')}</div></div>
      ${props.Authenticated ? `<div class="f"><vscode-checkbox id="eAuth" label="Or anyone signed in" ${authd ? 'checked' : ''}></vscode-checkbox><p class="help">Every account gets in, whatever its roles.</p></div>` : ''}
      ${props.Claim ? `<div class="f"><div class="lab"><vscode-label>Claims</vscode-label>${claimsInfo('policy.claims')[0]}</div>${claimsInfo('policy.claims')[1]}<vscode-textfield id="eClaims" placeholder="e.g. department=Sales, team" value="${esc(claims.join(', '))}"></vscode-textfield></div>` : ''}
      <div class="f"><vscode-label>Description</vscode-label><vscode-textfield id="eDesc" value="${esc(e.Description ?? p.summary ?? '')}" placeholder="e.g. Editing invoices"></vscode-textfield><p class="help">The description shows here and when you preview your app as someone this policy lets in.</p></div>
      ${changed ? policyBar('pSet', 'set', setSentence(p, ch), 'Review Changes') : ''}`;
    return head + refused + form + usesHtml;
  }

  /**
   * Preview as someone the policy lets in (izzy's `policy:<Name>` person) and someone it keeps out: a visitor when anyone
   * signed in gets in, else izzy's first role person with none of its roles, else a visitor. Both open its first page
   * with no `{parameter}` in its address. Shown once izzy's people are read and it has one for the policy.
   */
  function policyAsHtml(p) {
    const all = ppl.data && !ppl.data.error ? ppl.data.personas || [] : [];
    const has = all.find((x) => x.as === `policy:${p.name}`);
    if (!has) { return ''; }
    const visitor = all.find((x) => x.as === 'signed-out');
    const out = (!p.authenticated && all.find((x) => x.source === 'derived' && !x.roles.some((r) => p.roles.includes(r)))) || visitor;
    const page = p.pages.find((u) => u.address && !u.address.includes('{'));
    const path = page ? ` data-path="${esc(page.address)}"` : '';
    const hasTip = `${p.name} lets in ${has.roles.length ? list(has.roles) : 'this person'}. ${has.user ? `The Preview acts as ${has.user}.` : 'This made-up person has no account.'}`;
    const outBtn = !out ? '' : out.as === 'signed-out'
      ? `<vscode-button secondary data-pas="signed-out"${path} title="${esc(p.name)} keeps out visitors who aren’t signed in.">Preview as a Visitor</vscode-button>`
      : `<vscode-button secondary data-pas="${esc(out.as)}"${path} title="${esc(`${p.name} keeps ${out.name} out.${out.user ? ` The Preview acts as ${out.user}.` : ''}`)}">Preview as ${esc(out.name)}</vscode-button>`;
    return `<div class="pacts pas"><vscode-button secondary icon="eye" data-pas="${esc(has.as)}"${path} title="${esc(hasTip)}">Preview as Someone Allowed In</vscode-button>${outBtn}</div>`
      + `<p class="pashelp">${page ? `The Preview opens ${esc(page.address)} as the person you pick.` : 'The Preview stays on the page it shows now, as the person you pick.'}</p>`;
  }

  function wirePolicyAs() {
    for (const b of document.querySelectorAll('#pAs [data-pas]')) {
      b.addEventListener('click', () => host.postMessage({ type: 'previewAs', as: b.dataset.pas, ...(b.dataset.path ? { path: b.dataset.path } : {}) }));
    }
  }

  /** izzy's settings for `policy add` in this app: the CRM kit's have no Authenticated or Claim. */
  const policyProps = () => view.policies?.desc?.parameters?.properties || {};

  function policyForm(pv) {
    const d = newPolicy || {};
    const props = policyProps();
    const known = props.Role?.items?.['x-suggestions'] || pv?.roles || [];
    const roles = known.map((r) => `<vscode-checkbox data-role="${esc(r)}" label="${esc(r)}" ${(d.Roles || []).includes(r) ? 'checked' : ''}></vscode-checkbox>`).join('');
    return `<h2 class="title">New Policy</h2><p class="sub">The policy goes in ${esc(pv?.file || 'Security/Policies.cs')}. A page that names it lets in only the people below.</p>
      <div class="f" data-field="pName"><div class="lab"><vscode-label>Name</vscode-label></div><vscode-textfield id="pName" aria-label="Name" placeholder="e.g. EditInvoices" value="${esc(d.Name || '')}"></vscode-textfield><p class="help">The name starts with a capital letter and uses only letters, digits and underscores.</p></div>
      <div class="f"><vscode-label>What it allows</vscode-label><vscode-textfield id="pDesc" placeholder="e.g. Editing invoices" value="${esc(d.Description || '')}"></vscode-textfield></div>
      ${whoHead('[data-role], #pMore')}
      <div class="f"><vscode-label>Roles</vscode-label>${roles ? `<div class="checks">${roles}</div>` : ''}
        <vscode-textfield id="pMore" aria-label="${roles ? 'Other roles' : 'Roles'}" placeholder="${roles ? 'e.g. Billing, Support' : 'e.g. Admin, Billing'}" value="${esc(d.more || '')}"></vscode-textfield><p class="help">${roles ? 'Add other roles here, separated by commas.' : 'Separate roles with commas.'}</p></div>
      ${props.Claim ? `<div class="f"><div class="lab"><vscode-label>Claims</vscode-label>${claimsInfo('newpolicy.claims')[0]}</div>${claimsInfo('newpolicy.claims')[1]}<vscode-textfield id="pClaims" placeholder="e.g. department=Sales, team" value="${esc(d.claims || '')}"></vscode-textfield>
        <p class="help">Use type=value, or a type alone, separated by commas.</p></div>` : ''}
      ${props.Authenticated ? `<div class="f"><vscode-checkbox id="pAuth" label="Anyone signed in" ${d.Authenticated ? 'checked' : ''}></vscode-checkbox></div>` : ''}
      <div class="bar"><div class="line"><span class="what" id="pWhat">${policyWhat('new', SHOWS)}</span>${btn('pReview', 'Review Changes', false, notYet(!IzzyFields.bar('new')))}${(pv?.policies || []).length ? btn('pCancel', 'Cancel', true) : ''}</div>
        <div class="cmdline"><span class="cmd" id="cmd">${cmdHtml(commands.policies || '')}</span><vscode-icon name="copy" action-icon id="pCopy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }

  const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  function readPolicy() {
    newPolicy = {
      Name: $('pName').value.trim(), Description: $('pDesc').value.trim(),
      Roles: [...document.querySelectorAll('[data-role]')].filter((c) => c.checked).map((c) => c.dataset.role),
      more: $('pMore').value, Authenticated: !!$('pAuth')?.checked, claims: $('pClaims')?.value || '',
    };
  }
  /** What `policy add` takes, by izzy's setting names. */
  const policyValues = (d) => ({ Name: d.Name, Role: [...new Set([...(d.Roles || []), ...split(d.more)])], Authenticated: d.Authenticated, Claim: split(d.claims), Description: d.Description });
  let policyTimer;
  /** The command for what's typed, a moment after typing stops. */
  function askPolicyCommand() {
    clearTimeout(policyTimer);
    policyTimer = setTimeout(() => { if (newPolicy && $('pName')) { host.postMessage({ type: 'command', tab: 'policies', values: policyValues(newPolicy) }); } }, 250);
  }
  function submitPolicy() {
    readPolicy();
    if (IzzyFields.press('new')) { return; }
    const d = newPolicy;
    host.postMessage({ type: 'policy', op: 'add', values: policyValues(d) });
  }

  /** The policy form's lines and its bar, after typing or once something was left empty. */
  function policyLines() {
    fieldLines();
    const p = (view.policies?.policies || []).find((x) => x.name === policy);
    const at = newPolicy ? ['p', 'new', () => SHOWS] : renaming ? ['pRen', 'rename', () => renameSentence(p, renaming.to)] : ['pSet', 'set', () => setSentence(p, policyChanges(p))];
    const w = $(`${at[0]}What`);
    if (!w) { return; }
    const html = policyWhat(at[1], at[2]());
    if (w.dataset.was !== html) { w.innerHTML = html; w.dataset.was = html; }
    IzzyFields.button($(`${at[0]}Review`), !IzzyFields.bar(at[1]));
  }

  /** An edit on the selected policy: kept, then the page drawn again with the focus where it was. */
  function editPolicy(e) {
    const p = (view.policies?.policies || []).find((x) => x.name === policy);
    if (!p) { return; }
    const target = e.composedPath?.()[0];
    if (renaming?.name === p.name) {
      renaming.to = String($('pTo')?.value ?? '').trim();
      policyLines();
      askPolicyChange();
      return;
    }
    const ed = pEdits[p.name] = pEdits[p.name] || {};
    ed.Role = [...document.querySelectorAll('[data-erole]')].filter((c) => c.checked).map((c) => c.dataset.erole);
    if ($('eAuth')) { ed.Authenticated = !!$('eAuth').checked; }
    if ($('eClaims')) { ed.Claim = split($('eClaims').value); }
    ed.Description = String($('eDesc')?.value ?? '');
    const ch = policyChanges(p);
    const shown = !!$('pSetBar'), want = Object.keys(ch).length > 0;
    if (shown !== want) {
      // The bar comes or goes: draw again, then put the focus (and the caret) back.
      const field = e.target?.closest?.('vscode-textfield[id], vscode-checkbox[id], vscode-checkbox[data-erole]');
      const sel = field ? (field.id ? `#${field.id}` : `[data-erole="${CSS.escape(field.dataset.erole)}"]`) : '';
      const pos = target?.selectionStart;
      render();
      const el = sel && document.querySelector(sel);
      if (el) { el.focus(); if (pos != null) { setTimeout(() => { const inner = el.shadowRoot?.querySelector('input'); inner?.setSelectionRange?.(pos, pos); }); } }
    } else { policyLines(); }
    if (want) { askPolicyChange(); }
  }
  /** What the bar shown would send: the rename, or the rule and description as changed. */
  function policyChangeValues() {
    const p = (view.policies?.policies || []).find((x) => x.name === policy);
    if (!p) { return null; }
    if (renaming?.name === p.name) { return { op: 'rename', Name: p.name, To: renaming.to }; }
    const ch = policyChanges(p);
    return Object.keys(ch).length ? { op: 'set', Name: p.name, ...ch } : null;
  }
  let changeTimer;
  function askPolicyChange() {
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => { const v = policyChangeValues(); if (v && (v.op !== 'rename' || v.To)) { host.postMessage({ type: 'command', tab: 'policies', values: v }); } else { commands.policies = ''; const c = $('cmd'); if (c) { c.innerHTML = ''; } } }, 250);
  }
  function submitRename() {
    if (IzzyFields.press('rename')) { return; }
    const to = renaming.to;
    host.postMessage({ type: 'policy', op: 'rename', values: { Name: renaming.name, To: to } });
  }
  function submitSet() {
    const v = policyChangeValues();
    if (!v) { return; }
    if (IzzyFields.press('set')) { return; }
    const { op, ...values } = v;
    host.postMessage({ type: 'policy', op, values });
  }

  // ------------------------------------------------------------ App

  const APP = {
    NameInTitle: { label: 'End page titles with the name' },
    ShortName: { help: 'Phones show the short name under the app’s icon. Use 12 characters at most.' },
    Description: { rows: 2, placeholder: 'e.g. Customers, deals and invoices for a small team', help: 'Search results and link previews show the description.' },
    Language: { placeholder: 'e.g. en' },
    Author: {}, Company: {},
    Copyright: { placeholder: `e.g. © ${new Date().getFullYear()} Northwind` },
    License: { placeholder: 'e.g. MIT' },
    Repository: { placeholder: 'e.g. https://github.com/you/app' },
    Version: { placeholder: 'e.g. 1.0.0' },
    BrandIcon: { label: 'Header icon', unset: 'Choose an Icon…', help: 'The icon shows beside the name in the app’s header.' },
    SocialImage: { label: 'Link preview image' },
    SocialTitle: { label: 'Link preview title' },
    Icons: { label: 'Site icons' },
  };
  const pic = (p) => pics[p] || view.images?.[p];
  /** "32 × 32 PNG", "SVG", from izzy's reading of the file. */
  /** What izzy takes one of: svg, ico, or a PNG of a size. The app's own from izzy, a picked file's from the host. */
  const kinds = {};
  function kindOf(path) {
    const i = (view.app?.icons || []).find((x) => x.path === path);
    return i ? { 'image/svg+xml': 'svg', 'image/png': `png ${i.sizes}`, 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' }[i.type] : kinds[path];
  }
  function iconFacts(path) {
    const i = (view.app.icons || []).find((x) => x.path === path);
    if (!i) { return 'New'; }
    if (!i.exists) { return 'Missing'; }
    const kind = { 'image/svg+xml': 'SVG', 'image/png': 'PNG', 'image/x-icon': 'ICO', 'image/vnd.microsoft.icon': 'ICO' }[i.type] || (path.split('.').pop() || '').toUpperCase();
    return [i.sizes && i.sizes !== 'any' ? i.sizes.split(' ').map((x) => x.replace('x', ' × ')).join(', ') : '', kind].filter(Boolean).join(' ');
  }

  /** A warning under the field it's about: one short line, html. */
  const fieldNote = (html) => `<p class="fnote">${icon('warning')}<span>${html}</span></p>`;
  /**
   * izzy's warnings put by the fields they're about, short, so the tab doesn't open on a list (Israel: too much
   * noise). What fits no field stays at the top; one the empty field already says (no description) is left out.
   */
  function appNotes(a) {
    const notes = {}, top = [], brands = {}, sizes = [];
    const add = (f, html) => { (notes[f] ??= []).push(html); };
    for (const w of a.warnings) {
      let m;
      const d = detailOf(a, w);
      if (/AppName/.test(w) || d?.id === 'description-missing') { continue; }
      if ((m = /^(.+?):(\d+)'s AppBrand says "(.+?)"/.exec(w))) { (brands[m[1]] ??= []).push({ line: m[2], says: m[3] }); continue; }
      if (d?.id === 'page-titles') {
        const n = Number(/^(\d+) pages?/.exec(w)?.[1] || 0);
        add('NameInTitle', `${n ? plural(n, 'page sets its', 'pages set their') : 'Some pages set their'} own title with &lt;PageTitle&gt;, which leaves the name off. ${fixBtn(d)}`);
        continue;
      }
      if (/180px PNG/.test(w)) { sizes.push('180 px for an iPhone’s home screen'); continue; }
      if (/192 and 512px PNG/.test(w)) { sizes.push('192 and 512 px for Android and installed apps'); continue; }
      if ((m = /og:image is (\S+?),/.exec(w))) { add('SocialImage', `In production, link previews need the whole address (https://your-site${esc(m[1])}). izzy can only write the path.`); continue; }
      top.push({ text: w.replace(/\s*izzy app set\b.*?\bsets it\./, ''), d });
    }
    if (sizes.length) { add('Icons', `Add these PNG sizes: ${esc(sizes.join('; '))}.`); }
    // One line for the header, however many places in a layout say another name.
    for (const [path, xs] of Object.entries(brands)) {
      const says = [...new Set(xs.map((b) => `“${b.says}”`))];
      add('Name', `The header still says ${esc(andList(says))} in <button class="link" data-open="${esc(path)}" data-line="${xs[0].line}">${esc(path.split('/').pop())}</button> (${xs.length > 1 ? 'lines' : 'line'} ${esc(andList(xs.map((b) => b.line)))}).`);
    }
    return { html: Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, v.map(fieldNote).join('')])), top };
  }

  function appHtml() {
    const a = view.app;
    if (!a) { return unreadable('app') || ''; }
    const p = a.settings.properties;
    const name = appValue(p.Name);
    const inTitle = appValue(p.NameInTitle) !== 'false';
    // The name's own warning is the status line; the others sit under their fields.
    const notes = appNotes(a);
    const st = name
      ? shead(`Your app is ${esc(name)}.`, inTitle ? `Page titles end with it: Home · ${esc(name)}.` : 'Page titles leave it out.')
      : shead('Your app has no name yet.', 'Page titles don’t end with one, and the header may show another.');
    const f = (n, extra = {}) => (p[n] ? field('app', n, p[n], { ...APP[n], note: notes.html[n], ...extra }) : '');
    const shownName = shownValue('app', 'Name', p.Name) || view.name;
    const left = `<section><h2>Name and description</h2>
      ${f('Name', { placeholder: `e.g. ${view.name}`, note: '' })}${f('NameInTitle', { note: (notes.html.Name || '') + (notes.html.NameInTitle || '') })}${f('ShortName', { placeholder: `e.g. ${shownName.slice(0, 12).trim()}` })}${f('Description')}${f('Language')}
      <h3>Publishing</h3><p class="help dim" style="margin:0 0 4px 12px">These are kept in the project file.</p>
      <div class="grid2">${f('Author')}${f('Company')}${f('Copyright')}${f('License')}${f('Repository')}${f('Version')}</div></section>`;

    const icons = shownList('app', 'Icons', p.Icons);
    const iconRows = icons.map((x, i) => `<li>${pic(x) ? `<img class="pic" src="${esc(pic(x))}" alt="">` : `<span class="pic">${icon('file-media')}</span>`}
      <span class="p" title="${esc(x)}">${esc(x)}</span><span class="dim">${esc(iconFacts(x))}</span>
      <vscode-icon name="trash" action-icon data-unicon="${i}" label="Take out ${esc(x)}" title="Take it out"></vscode-icon></li>`).join('');
    const iconsField = `<div class="f ${modified('app', 'Icons', p.Icons) ? 'mod' : ''}" data-field="Icons"><div class="lab"><vscode-label>Site icons</vscode-label></div>
      ${icons.length ? `<ul class="icons">${iconRows}</ul>` : '<p class="dim" style="margin:0">The app has none, so the browser shows its own.</p>'}
      <div><vscode-button secondary data-browse="Icons">Add Icons…</vscode-button></div>
      <p class="help">Use SVG, PNG or ICO files. izzy copies them into wwwroot and doesn’t resize them, so add each size you have. A new SVG or ICO replaces the one you have, and a new PNG replaces the one of the same size.</p>${notes.html.Icons || ''}</div>`;
    const social = shownValue('app', 'SocialImage', p.SocialImage);
    const socialField = `<div class="f ${modified('app', 'SocialImage', p.SocialImage) ? 'mod' : ''}" data-field="SocialImage"><div class="lab"><vscode-label>Link preview image</vscode-label></div>
      ${social
        ? `<div class="social">${pic(social) ? `<img src="${esc(pic(social))}" alt="The link preview image">` : `<span class="dim">${esc(social)}</span>`}</div>
           <div class="buttons"><vscode-button secondary data-browse="SocialImage">Choose Another…</vscode-button><button class="link" id="noSocial">Take It Out</button></div>`
        : '<div class="social empty"><vscode-button secondary data-browse="SocialImage">Choose an Image…</vscode-button></div>'}
      <p class="help">Sites show this image when someone shares a link to the app. 1200 × 630 is usual.</p>${social ? notes.html.SocialImage || '' : ''}</div>`;
    const right = `<section><h2>Icons and link preview</h2>${iconsField}${f('BrandIcon')}${socialField}${f('SocialTitle', { placeholder: `e.g. ${shownName}` })}</section>`;
    return st + warnList(notes.top, a) + `<div class="appcols" data-barhost>${left}${right}${appBar()}</div>`;
  }

  function appBar() {
    const p = view.app.settings.properties;
    const ch = changes('app', p, APP);
    return ch.length ? barHtml('app', `${plural(ch.length, 'change', 'changes')}: ${esc(andList(ch))}.`, true, imagesOnly()) : '';
  }

  /** Only the pictures changed on the App tab. */
  function imagesOnly() {
    const p = view.app.settings.properties;
    const mod = Object.keys(p).filter((n) => modified('app', n, p[n]));
    return mod.length > 0 && mod.every((n) => IMAGES.includes(n));
  }

  /** The tabs whose settings are edited in the page: what izzy is sent, and the bar under them. */
  const FORMS = {
    email: { props: () => view.email.settings.properties, set: () => !!view.email.provider, bar: () => emailBar() },
    database: { props: () => Object.fromEntries(Object.entries(view.database.settings.properties).filter(([n, s]) => dbShown(n, s))), set: () => !!view.database.provider, bar: () => databaseBar() },
    auth: { props: () => signInWay()?.props ?? {}, set: () => !!signInWay()?.has, bar: () => authBar() },
    // Always set up: only what changed is sent.
    app: { props: () => view.app.settings.properties, set: () => true, bar: () => appBar() },
  };
  const formValues = (t) => values(t, FORMS[t].props(), FORMS[t].set());
  const hasForm = (t) => !!FORMS[t] && !!view?.[t] && (t !== 'auth' || !!signInWay());
  const formMsg = (type) => ({ type, tab, values: formValues(tab), ...(tab === 'auth' ? { way } : {}) });

  // ------------------------------------------------------------ events

  let timer;
  /** The command for what's typed, from the IDE (it knows the shell), a moment after typing stops. */
  function askCommand() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!hasForm(tab)) { return; }
      host.postMessage(formMsg('command'));
    }, 250);
  }

  /** After typing: the field's changed bar and the bar under the form, without drawing the fields again. */
  function refreshForm() {
    if (!hasForm(tab)) { return; }
    const p = FORMS[tab].props();
    for (const el of document.querySelectorAll('[data-field]')) { if (p[el.dataset.field]) { el.classList.toggle('mod', modified(tab, el.dataset.field, p[el.dataset.field])); } }
    if (tab === 'email') {
      for (const n of ['Host', 'Port']) { const h = document.querySelector(`[data-field="${n}"] > .help`); if (h) { h.textContent = presetNote(n); } }
    }
    if (tab === 'database') { IzzyFields.follow(document.querySelector('[data-f="Port"]'), autoPort()); }
    const old = $('bar');
    const t = document.createElement('div');
    t.innerHTML = FORMS[tab].bar();
    const neu = t.firstElementChild;
    keepingFocus(() => { if (old && neu) { old.replaceWith(neu); } else if (old) { old.remove(); } else if (neu) { document.querySelector('[data-barhost]')?.append(neu); } });
    wireBar();
    fieldLines();
    askCommand();
  }

  function wireBar() {
    $('review')?.addEventListener('click', () => { if (!IzzyFields.press('form')) { host.postMessage(formMsg('review')); } });
    $('applyNow')?.addEventListener('click', () => {
      const p = view.app.settings.properties;
      const was = (n) => p[n].type === 'array' ? (p[n].default || []) : [p[n].default].filter(Boolean);
      const now = (n) => p[n].type === 'array' ? shownList('app', n, p[n]) : [shownValue('app', n, p[n])].filter(Boolean);
      const name = (v) => String(v).split(/[\\/]/).pop();
      const said = [];
      for (const n of IMAGES.filter((n) => modified('app', n, p[n]))) {
        const added = now(n).filter((v) => !was(n).includes(v)), gone = was(n).filter((v) => !now(n).includes(v));
        // An icon in place of another is one change, not two.
        const swapped = n === 'Icons' ? gone.filter((g) => added.some((v) => kindOf(v) && kindOf(v) === kindOf(g))) : [];
        if (added.length) { said.push(`added ${added.length === 1 ? name(added[0]) : `${added.length} pictures`}`); }
        const out = gone.filter((g) => !swapped.includes(g));
        if (out.length) { said.push(`took out ${out.length === 1 ? name(out[0]) : `${out.length} pictures`}`); }
      }
      const what = said.join(' and ') || 'saved the pictures';
      saveImage(formValues('app'), what.charAt(0).toUpperCase() + what.slice(1));
    });
    $('revert')?.addEventListener('click', () => { edits[ekey(tab)] = {}; IzzyFields.forget(ekey(tab)); if (tab === 'email') { preset = null; } else { useString = false; } render(); });
    $('copy')?.addEventListener('click', () => host.postMessage(formMsg('copy')));
  }

  /** An (i)'s detail opens and closes under it, and its links go out; `root`: the page, or a part drawn again alone. */
  function wireInfo(root) {
    for (const b of root.querySelectorAll('[data-info]')) {
      b.addEventListener('click', () => {
        const k = b.dataset.info, p = document.getElementById('info-' + k);
        if (infoOpen.has(k)) { infoOpen.delete(k); } else { infoOpen.add(k); }
        if (p) { p.hidden = !infoOpen.has(k); }
        b.setAttribute('aria-expanded', String(infoOpen.has(k)));
      });
    }
  }

  function after() {
    $('apply')?.addEventListener('click', () => host.postMessage({ type: 'decide', apply: true }));
    $('discard')?.addEventListener('click', () => host.postMessage({ type: 'decide', apply: false }));
    // The note closes on any of its buttons.
    $('undo')?.addEventListener('click', () => { delete applied[tab]; render(); host.postMessage({ type: 'undo' }); });
    $('doneClose')?.addEventListener('click', () => { delete applied[tab]; render(); });
    $('build')?.addEventListener('click', () => { delete applied[tab]; render(); host.postMessage({ type: 'build' }); });
    $('check')?.addEventListener('click', () => host.postMessage({ type: 'check', tab }));
    $('toAuth')?.addEventListener('click', () => { tab = 'auth'; keep(); render(); });
    $('addPassword')?.addEventListener('click', () => document.querySelector('[data-f="Password"]')?.focus());
    for (const b of document.querySelectorAll('[data-preset]')) {
      b.addEventListener('click', () => {
        preset = b.dataset.preset;
        // izzy's values as the fields hold them (Port is a number in izzy's list).
        const values = presetsOf().find((x) => x.id === preset)?.values || {};
        Object.assign(edits.email, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])));
        render();
        askCommand();
      });
    }
    // Typing in a field: kept as an edit (Elements updates value after a capturing listener: read the inner input).
    const main = $('main');
    main?.addEventListener('input', (e) => {
      if (tab === 'policies' && $('pName')) { setTimeout(() => { readPolicy(); policyLines(); askPolicyCommand(); }); return; }
      if (tab === 'policies') { setTimeout(() => editPolicy(e)); return; }
      const el = e.target.closest?.('[data-f]');
      if (!el || !hasForm(tab)) { return; }
      E(tab)[el.dataset.f] = String(e.composedPath()[0].value ?? el.value ?? '');
      refreshForm();
    });
    main?.addEventListener('change', (e) => {
      if (tab === 'policies') { return; } // the capture listener below
      const el = e.target.closest?.('[data-f]');
      if (!el || !hasForm(tab)) { return; }
      E(tab)[el.dataset.f] = el.tagName === 'VSCODE-CHECKBOX' ? String(el.checked) : String(el.value);
      // SQL Server's sign-in decides which fields show.
      if (el.dataset.f === 'Auth') { render(); askCommand(); } else { refreshForm(); }
    });
    // A policy's checkboxes: Elements' change doesn't bubble, so it's heard on the way down.
    main?.addEventListener('change', (e) => { if (tab === 'policies' && $('pName')) { readPolicy(); policyLines(); askPolicyCommand(); } else if (tab === 'policies' && e.target.closest?.('[data-erole], #eAuth')) { editPolicy(e); } }, true);
    for (const b of document.querySelectorAll('[data-diff]')) { b.addEventListener('click', () => host.postMessage({ type: 'openDiff', path: b.dataset.diff })); }
    for (const b of document.querySelectorAll('[data-open]')) { b.addEventListener('click', () => host.postMessage({ type: 'openFile', path: b.dataset.open, line: Number(b.dataset.line || 1) })); }
    for (const b of document.querySelectorAll('[data-policy]')) { b.addEventListener('click', () => { newPolicy = null; renaming = null; pRefused = null; policy = b.dataset.policy; keep(); render(); }); }
    $('pRename')?.addEventListener('click', () => { IzzyFields.forget('policies'); renaming = { name: policy, to: '' }; pRefused = null; render(); focusSoon('pTo'); askPolicyChange(); });
    $('pRemove')?.addEventListener('click', () => { pRefused = null; host.postMessage({ type: 'policy', op: 'remove', values: { Name: policy } }); });
    $('pRenCancel')?.addEventListener('click', () => { renaming = null; render(); });
    $('pSetCancel')?.addEventListener('click', () => { delete pEdits[policy]; render(); });
    $('pRenReview')?.addEventListener('click', submitRename);
    $('pSetReview')?.addEventListener('click', submitSet);
    for (const id of ['pRenCopy', 'pSetCopy']) { $(id)?.addEventListener('click', () => { const v = policyChangeValues(); if (v) { host.postMessage({ type: 'copy', tab: 'policies', values: v }); } }); }
    $('pRolesPage')?.addEventListener('click', () => host.postMessage({ type: 'rolesPage' }));
    wirePolicyAs();
    if (tab === 'policies' && view.auth?.providers?.length && !ppl.asked) { ppl.asked = true; host.postMessage({ type: 'personas' }); }
    if ($('pSetBar') || $('pRenBar')) { askPolicyChange(); }
    $('newPolicy')?.addEventListener('click', () => { IzzyFields.forget('policies'); renaming = null; newPolicy = {}; render(); focusSoon('pName'); });
    $('pCancel')?.addEventListener('click', () => { newPolicy = null; render(); });
    $('pReview')?.addEventListener('click', submitPolicy);
    $('pCopy')?.addEventListener('click', () => { readPolicy(); host.postMessage({ type: 'copy', tab: 'policies', values: policyValues(newPolicy) }); });
    if ($('pName')) { askPolicyCommand(); }
    wireBar();
    for (const b of document.querySelectorAll('[data-kind]')) {
      b.addEventListener('click', () => { edits.database.Provider = b.dataset.kind; render(); askCommand(); document.querySelector(`[data-kind="${b.dataset.kind}"]`)?.focus(); });
    }
    $('useString')?.addEventListener('click', () => {
      useString = !useString;
      if (!useString) { delete edits.database.ConnectionString; }
      render(); askCommand();
      document.querySelector(useString ? '[data-f="ConnectionString"]' : '[data-f="File"], [data-f="Host"]')?.focus();
    });
    for (const b of document.querySelectorAll('[data-browse]')) {
      const s = view[tab].settings.properties[b.dataset.browse];
      const accept = s['x-accept'] || s.items?.['x-accept'];
      const value = s.type === 'array' ? shownList(tab, b.dataset.browse, s).slice(-1)[0] : shownValue(tab, b.dataset.browse, s);
      b.addEventListener('click', () => host.postMessage({ type: 'browse', tab, field: b.dataset.browse, value, ...(accept ? { accept } : {}), ...(s.type === 'array' ? { many: true } : {}) }));
    }
    // The App tab: a site icon taken out of the list, the link preview image taken out.
    for (const b of document.querySelectorAll('[data-unicon]')) {
      b.addEventListener('click', () => {
        const p = view.app.settings.properties.Icons;
        E('app').Icons = shownList('app', 'Icons', p).filter((_, i) => i !== Number(b.dataset.unicon));
        render(); askCommand();
      });
    }
    $('noSocial')?.addEventListener('click', () => { E('app').SocialImage = ''; render(); askCommand(); });
    wireInfo(document);
    for (const b of document.querySelectorAll('[data-showall]')) { b.addEventListener('click', () => { showAll.add(b.dataset.showall); render(); }); }
    for (const b of document.querySelectorAll('[data-way]')) { b.addEventListener('click', () => { if (b.dataset.way !== way) { removing = null; wayRefused = null; } way = b.dataset.way; keep(); render(); document.querySelector(`[data-way="${way}"]`)?.focus(); }); }
    $('wayMenu')?.addEventListener('change', (e) => { const v = e.target.value; if (v && v !== way) { removing = null; wayRefused = null; way = v; keep(); render(); } });
    $('wayRemove')?.addEventListener('click', () => { removing = way; wayRefused = null; render(); });
    $('wayRemoveCancel')?.addEventListener('click', () => { removing = null; render(); });
    $('wayRemoveReview')?.addEventListener('click', () => { const w = way; removing = null; host.postMessage({ type: 'removeWay', way: w }); });
    $('switchOpen')?.addEventListener('click', () => { switching = way; render(); });
    $('switchCancel')?.addEventListener('click', () => { switching = null; render(); });
    $('switchStep1')?.addEventListener('click', () => { const w = signInWay(); if (w?.replaces?.length) { host.postMessage({ type: 'removeWay', way: w.replaces[0], then: w.id }); } });
    for (const b of document.querySelectorAll('[data-totab]')) { b.addEventListener('click', () => { tab = b.dataset.totab; keep(); host.postMessage({ type: 'tab', tab }); render(); }); }
    if (tab === 'auth' && view.auth?.individual && !accts.data && !accts.asked) { accts.asked = true; host.postMessage({ type: 'users' }); }
    wireAccounts();
    if (tab === 'auth' && view.auth?.providers?.length && !ppl.asked) { ppl.asked = true; host.postMessage({ type: 'personas' }); }
    // Acts as an account lists the accounts, when the app keeps them.
    if (tab === 'auth' && way === 'people' && view.auth?.individual && !accts.data && !accts.asked) { accts.asked = true; host.postMessage({ type: 'users' }); }
    wirePeople();
    $('proxyWhy')?.addEventListener('click', () => { proxyWhy = !proxyWhy; $('proxyMore').hidden = !proxyWhy; $('proxyWhy').setAttribute('aria-expanded', String(proxyWhy)); });
    for (const b of document.querySelectorAll('[data-fix]')) { b.addEventListener('click', () => host.postMessage({ type: 'fix', tab, id: b.dataset.fix })); }
    for (const b of document.querySelectorAll('[data-link]')) { b.addEventListener('click', () => host.postMessage({ type: 'link', url: b.dataset.link })); }
    for (const b of document.querySelectorAll('[data-reveal]')) { b.addEventListener('click', () => host.postMessage({ type: 'reveal', path: b.dataset.reveal })); }
    for (const b of document.querySelectorAll('[data-dbact]')) { b.addEventListener('click', () => host.postMessage({ type: b.dataset.dbact === 'run' ? 'runApp' : 'dbUpdate' })); }
    for (const b of document.querySelectorAll('[data-copytext]')) { b.addEventListener('click', () => host.postMessage({ type: 'copyText', text: b.dataset.copytext })); }
    // Database › Tables
    $('readTables')?.addEventListener('click', () => { pull.reading = true; render(); host.postMessage({ type: 'tables' }); });
    for (const b of document.querySelectorAll('[data-pick]')) {
      b.addEventListener('change', () => { if (b.checked) { pull.picked.add(b.dataset.pick); } else { pull.picked.delete(b.dataset.pick); } refreshPull(); });
    }
    const pickAll = (on) => { for (const t of (view.tables?.result?.tables || []).filter((x) => x.pullable)) { if (on) { pull.picked.add(tkey(t)); } else { pull.picked.delete(tkey(t)); } } render(); askPull(); };
    $('pickAll')?.addEventListener('click', () => pickAll(true));
    $('pickNone')?.addEventListener('click', () => pickAll(false));
    for (const b of document.querySelectorAll('[data-topen]')) {
      b.addEventListener('click', () => { const k = b.dataset.topen; if (pull.open.has(k)) { pull.open.delete(k); } else { pull.open.add(k); } render(); document.querySelector(`[data-topen="${CSS.escape(k)}"]`)?.focus(); });
    }
    $('locked')?.addEventListener('toggle', () => { pull.locked = $('locked').open; });
    for (const b of document.querySelectorAll('[data-store]')) {
      b.addEventListener('click', () => { pull.store = b.dataset.store; render(); askPull(); document.querySelector(`[data-store="${pull.store}"]`)?.focus(); });
    }
    wirePull();
    IzzyIcons.refresh();
    fieldLines();
    if (hasForm(tab) && Object.keys(E(tab)).length) { askCommand(); }
  }

  IzzyIcons.start({ ask: () => host.postMessage({ type: 'icons' }), pick: (n, v) => { E(tab)[n] = v; refreshForm(); } });
  IzzyFields.start({
    key: () => ekey(tab), required, wrong,
    changed: () => { if (tab === 'policies') { policyLines(); return; } if (hasForm(tab) && $('bar')) { refreshForm(); } if ($('pnBar')) { refreshPeopleBar(); } fieldLines(); },
  });
  host.postMessage({ type: 'ready' });
})();
