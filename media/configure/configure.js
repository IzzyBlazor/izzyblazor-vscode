// The Configure page: Email, Database, Sign-in and Policies, each tab opening on what the app has. Shared-ready:
// it knows izzy's JSON and the messages it sends the IDE (see configurePage.ts), nothing about VS Code itself
// beyond acquireVsCodeApi, which the other IDEs' hosts provide the same way.
(() => {
  const host = acquireVsCodeApi();
  const saved = host.getState() || {};
  let view = null;
  let tab = saved.tab || 'database';
  /** Per tab: what the person typed, not yet reviewed. */
  const edits = { email: {}, database: {}, auth: {} };
  /** Per tab: 'preparing' while izzy previews, the review while it's shown. */
  const reviewing = {};
  const applied = {};
  const commands = {};
  const checking = {};
  let preset = null;
  let policy = saved.policy;
  let newPolicy = null;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = (name, cls = '') => `<vscode-icon name="${name}" class="${cls}"></vscode-icon>`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${plural(Math.round(s / 60), 'minute', 'minutes')} ago` : `${plural(Math.round(s / 3600), 'hour', 'hours')} ago`; };
  const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const keep = () => host.setState({ tab, policy });

  window.addEventListener('message', (e) => {
    const m = e.data;
    switch (m.type) {
      case 'state': view = m.view; if (m.tab) { tab = m.tab; } for (const k of Object.keys(checking)) { delete checking[k]; } render(); break;
      case 'tab': tab = m.tab; render(); break;
      case 'command': commands[m.tab] = m.text; const c = $('cmd'); if (c && tab === m.tab) { c.textContent = m.text; } break;
      case 'preparing': reviewing[m.tab] = 'preparing'; delete applied[m.tab]; render(); break;
      case 'review': reviewing[m.tab] = m; render(); break;
      case 'reviewEnd': delete reviewing[m.tab]; render(); break;
      case 'applied': delete reviewing[m.tab]; applied[m.tab] = m.what; edits[m.tab] = {}; preset = null; newPolicy = null; render(); break;
      case 'checking': checking[m.tab] = true; render(); break;
      case 'select': policy = m.name; keep(); render(); break;
    }
  });

  // ------------------------------------------------------------ the page

  const TABS = [
    // Each builds on the one before: accounts live in the database, policies use sign-in's roles, email is an add-on.
    { id: 'database', label: 'Database', icon: 'database' },
    { id: 'auth', label: 'Sign-in', icon: 'account' },
    { id: 'policies', label: 'Policies', icon: 'shield' },
    { id: 'email', label: 'Email', icon: 'mail' },
  ];

  function render() {
    if (!view) { return; }
    const count = view.auth?.policies?.length;
    const warns = { email: view.email?.warnings?.length, database: view.database?.warnings?.length, auth: view.auth?.warnings?.length };
    $('app').removeAttribute('aria-busy');
    $('app').innerHTML = `<header class="top"><h1>Configure · ${esc(view.app)}</h1>
      <div class="tabs" role="tablist">${TABS.map((t) => `<button class="tab" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}" tabindex="${t.id === tab ? 0 : -1}">${icon(t.icon)}${t.label}${t.id === 'policies' && count ? `<span class="count">${count}</span>` : ''}${warns[t.id] ? `<vscode-icon name="warning" class="warn" title="${plural(warns[t.id], 'thing', 'things')} to look at"></vscode-icon>` : ''}</button>`).join('')}</div></header>
      <main id="main" role="tabpanel">${body()}</main>`;
    after();
  }

  function body() {
    const r = reviewing[tab];
    if (r === 'preparing') { return `<div class="loading"><vscode-progress-ring></vscode-progress-ring><span>izzy is working out the changes…</span></div>`; }
    if (r) { return reviewHtml(r); }
    const done = applied[tab] ? doneHtml(tab) : '';
    if (tab === 'email') { return done + emailHtml(); }
    if (tab === 'database') { return done + databaseHtml(); }
    if (tab === 'auth') { return done + authHtml(); }
    return done + policiesHtml();
  }

  function status(kind, ic, html, acts = '') {
    return `<div class="status ${kind}">${icon(ic, 'ic')}<div class="msg">${html}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
  }
  const btn = (id, label, secondary, extra = '') => `<vscode-button id="${id}" ${secondary ? 'secondary' : ''} ${extra}>${label}</vscode-button>`;
  const unreadable = (id) => view.errors?.[id] && status('err', 'error', `<b>izzy couldn’t read this.</b> ${esc(view.errors[id])}`);
  const warnList = (ws) => (ws?.length ? `<ul class="warnings">${ws.map((w) => `<li>${icon('warning')}<span>${esc(w)}</span></li>`).join('')}</ul>` : '');

  // ------------------------------------------------------------ review, in place of the tab

  function reviewHtml(r) {
    const n = r.files.length;
    const head = n ? `Review: ${plural(n, 'file', 'files')} will change` : 'Review: no files change';
    const files = r.files.map((f) => `<li><button class="file" data-diff="${esc(f.path)}" title="${f.kind === 'new' ? 'Show the new file' : 'Show the change'} beside this page">
      ${icon(f.kind === 'new' ? 'new-file' : 'diff-modified')}<span class="p">${esc(f.path)}</span><span class="kind">${f.kind === 'new' ? 'New' : 'Changed'}</span>
      ${f.added ? `<span class="plus">+${f.added}</span>` : ''}${f.removed ? `<span class="minus">−${f.removed}</span>` : ''}</button></li>`).join('');
    const pkgs = (r.packages || []).map((p) => `<li class="pkg">${icon('package')}<span>${esc(p)} added to the project</span></li>`).join('');
    const secret = r.secret ? `<li class="secret">${icon('lock')}<span>${tab === 'email' || tab === 'database' ? 'The password' : 'The secret'} goes to user secrets on this machine, not shown (${esc(r.secret)})</span></li>` : '';
    return `<section class="review" aria-label="Review"><h2>${head}</h2>
      <p class="dim">${n ? 'The changes open beside this page: pick a file to see it. Nothing is written until you apply.' : 'Only the secret changes, kept on this machine and never in a file.'}</p>
      ${warnList(r.warnings)}
      <ul class="files">${files}${pkgs}${secret}</ul>
      <div class="buttons">${btn('apply', n ? 'Apply' : 'Save')}${btn('discard', 'Discard', true)}</div></section>`;
  }

  function doneHtml(t) {
    const files = /^(Created|Changed)/.test(applied[t]);
    return `<div class="done" role="status">${icon('pass')}<span class="t">${esc(applied[t])}.</span>${btn('undo', 'Undo', true)}${files ? btn('build', 'Build the App', true) : ''}</div>`;
  }

  // ------------------------------------------------------------ settings fields from izzy's settings

  /** The field's value as the app has it, as text. */
  const appValue = (s) => (s.default === undefined || s.default === null ? '' : String(s.default));
  /** The value shown: typed, else the app's. */
  const shownValue = (t, name, s) => (name in edits[t] ? edits[t][name] : (s.writeOnly ? '' : appValue(s)));
  const modified = (t, name, s) => name in edits[t] && (s.writeOnly ? edits[t][name] !== '' : edits[t][name] !== appValue(s));

  function field(t, name, s, overlay = {}) {
    const v = shownValue(t, name, s);
    const label = overlay.label || s.title || name;
    const help = overlay.help ?? s.description ?? '';
    let control;
    if (s.enum) {
      const titles = overlay.titles || s['x-enum-titles'] || [];
      control = `<vscode-single-select data-f="${esc(name)}" aria-label="${esc(label)}">${s.enum.map((o, i) => `<vscode-option value="${esc(o)}" ${String(v) === o ? 'selected' : ''}>${esc(titles[i] || o)}</vscode-option>`).join('')}</vscode-single-select>`;
    } else if (s.type === 'boolean') {
      control = `<vscode-checkbox data-f="${esc(name)}" label="${esc(label)}" ${String(v) === 'true' ? 'checked' : ''}></vscode-checkbox>`;
    } else if (s.writeOnly || s['x-secret']) {
      const has = s['x-has-value'] ?? overlay.has;
      control = `<vscode-textfield type="password" data-f="${esc(name)}" value="${esc(v)}" placeholder="${has ? 'Set on this machine. Leave empty to keep it.' : 'Not set on this machine'}" autocomplete="off" aria-label="${esc(label)}"></vscode-textfield>`;
    } else {
      control = `<vscode-textfield data-f="${esc(name)}" ${s.type === 'integer' ? 'type="number"' : ''} value="${esc(v)}" placeholder="${esc(overlay.placeholder || '')}" aria-label="${esc(label)}"></vscode-textfield>`;
    }
    const lab = s.type === 'boolean' ? '' : `<vscode-label>${esc(label)}</vscode-label>`;
    return `<div class="f ${modified(t, name, s) ? 'mod' : ''}" data-field="${esc(name)}">${lab}${control}${help ? `<p class="help">${esc(help)}</p>` : ''}</div>`;
  }

  /** What changed, for the bar: "2 changes: Port and Security." */
  function changes(t, props, overlay) {
    return Object.entries(props).filter(([n, s]) => modified(t, n, s)).map(([n, s]) => overlay[n]?.label || s.title || n);
  }

  /** The values sent to izzy: set up, every one filled in; a change, only what differs. */
  function values(t, props, setUp) {
    const out = {};
    for (const [n, s] of Object.entries(props)) {
      const v = shownValue(t, n, s);
      if (setUp ? modified(t, n, s) : v !== '') { out[n] = s.type === 'integer' && v !== '' ? Number(v) : s.type === 'boolean' ? v === 'true' : v; }
    }
    return out;
  }

  function barHtml(t, what, ready) {
    return `<div class="bar" id="bar">
      <div class="line"><span class="what">${what}</span>${btn('review', 'Review Changes', false, ready ? '' : 'disabled')}${Object.keys(edits[t]).length ? btn('revert', 'Undo Edits', true) : ''}</div>
      <div class="cmdline"><span class="cmd" id="cmd">${esc(commands[t] || '')}</span><vscode-icon name="copy" action-icon id="copy" label="Copy izzy command" title="Copy the izzy command"></vscode-icon></div></div>`;
  }

  // ------------------------------------------------------------ Email

  const SECURITY = ['Automatic', 'STARTTLS', 'SSL from the start', 'None (this machine only)'];
  const EMAIL = {
    Host: { label: 'Server', help: 'The SMTP server, such as smtp.example.com.', placeholder: 'smtp.example.com' },
    Port: { help: '587 for STARTTLS (most services), 465 for SSL from the start.' },
    Security: { titles: SECURITY, help: 'Automatic picks SSL on 465 and STARTTLS when the server offers it.' },
    UserName: { help: 'Empty: no sign-in. API-key services name it (apikey, resend).' },
    Password: { help: 'Or API key. Goes to user secrets on this machine, never to appsettings.json, never shown.' },
    From: { label: 'From address', placeholder: 'noreply@example.com', help: 'An address your email service lets you send from.' },
    FromName: { label: 'From name', help: 'Shown beside the address, such as your app’s name.' },
  };
  // The extension's own list until izzy gives one (hand-off 46).
  const PRESETS = [
    { id: 'mailpit', title: 'Mailpit on this machine', values: { Host: 'localhost', Port: '1025', Security: 'none', UserName: '' },
      note: 'A test inbox on this machine: email is caught, never sent. Start it with docker run -p 8025:8025 -p 1025:1025 axllent/mailpit, then open http://localhost:8025.' },
    { id: 'resend', title: 'Resend', values: { Host: 'smtp.resend.com', Port: '587', Security: 'starttls', UserName: 'resend' },
      note: 'Put an API key from resend.com in Password. The From address must be on a domain you verified there.' },
    { id: 'sendgrid', title: 'SendGrid', values: { Host: 'smtp.sendgrid.net', Port: '587', Security: 'starttls', UserName: 'apikey' },
      note: 'Put an API key from SendGrid in Password. The From address must be a sender you verified there.' },
    { id: 'other', title: 'Other server', values: { Host: '', Port: '587', Security: 'auto', UserName: '' }, note: 'Your email service’s SMTP settings: its server, port and sign-in.' },
  ];

  function emailHtml() {
    const e = view.email;
    if (!e) { return unreadable('email') || ''; }
    const p = e.settings.properties;
    const host = appValue(p.Host), port = appValue(p.Port), from = appValue(p.From), name = appValue(p.FromName), user = appValue(p.UserName);
    const sender = name ? `${name} <${from}>` : from;
    const set = !!e.provider;
    const chk = view.checks?.email;
    const noPassword = set && user && !e.password?.set;
    let st;
    if (!set) {
      st = status('none', 'mail', `<b>Email isn’t set up.</b> Your app can’t send email yet.${e.logsOnly ? ' In Development each message is written to the log, so sign-up and reset-password links show there.' : ''}`);
    } else if (noPassword) {
      st = status('warn', 'warning', '<b>Email is set up, but this machine has no password for it.</b> Passwords stay in user secrets on each machine, so each developer adds their own. Sending fails until then.', btn('addPassword', 'Add the Password…'));
    } else if (chk && !(chk.check?.ok)) {
      st = status('err', 'error', `<b>Email is set up, but the check failed.</b> ${esc(checkWhy(chk, host))} Your app can’t send email until that’s fixed.`, btn('check', checking.email ? 'Checking…' : 'Check Again', false, checking.email ? 'disabled' : ''));
    } else if (chk) {
      st = status('ok', 'pass', `<b>Email is set up and works.</b> Sends through ${esc(host)} as ${esc(sender)}. Checked ${ago(chk.at)}.`, btn('check', checking.email ? 'Checking…' : 'Check the Connection', true, checking.email ? 'disabled' : ''));
    } else {
      st = status('ok', 'pass', `<b>Email is set up.</b> Sends through ${esc(host || 'the log')}${from ? ` as ${esc(sender)}` : ''}. Not checked yet.`, btn('check', checking.email ? 'Checking…' : 'Check the Connection', false, checking.email ? 'disabled' : ''));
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
      ['Account emails', e.logsOnly ? 'Confirm-your-address and reset-password links go to the log in Development, and nowhere elsewhere.' : 'Not sent'],
    ];
    const card = chk ? (chk.check?.ok
      ? `<div class="card ok"><div class="head">${icon('pass')}Connected</div>Signed in to ${esc(host)}. Nothing was sent.</div>`
      : `<div class="card err"><div class="head">${icon('error')}${esc(checkTitle(chk, host))}</div>${esc(chk.check?.error?.message || chk.error || '')}</div>`) : '';
    const left = `<section><h2>What your app has</h2><dl class="facts">${facts.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${warnList(e.warnings)}${card}</section>`;
    // Settings: izzy's, in its order, Port beside Security.
    const f = (n) => (p[n] ? field('email', n, p[n], EMAIL[n]) : '');
    const presets = set ? '' : `<vscode-label>Start from</vscode-label><div class="seg" role="group" aria-label="Start from">${PRESETS.map((x) => `<button data-preset="${x.id}" aria-pressed="${preset === x.id}">${esc(x.title)}</button>`).join('')}</div>${preset ? `<p class="preset">${esc(PRESETS.find((x) => x.id === preset).note)}</p>` : ''}`;
    const right = `<section><h2>${set ? 'Settings' : 'Set Up Email'}</h2>${presets}
      ${f('Host')}<div class="row2">${f('Port')}${f('Security')}</div>${f('UserName')}${f('Password')}${f('From')}${f('FromName')}
      ${emailBar()}</section>`;
    return st + `<div class="cols">${left}${right}</div>`;
  }

  function emailBar() {
    const e = view.email, p = e.settings.properties, set = !!e.provider;
    if (!set) {
      const ready = shownValue('email', 'Host', p.Host) !== '' && shownValue('email', 'From', p.From) !== '';
      return barHtml('email', ready ? 'izzy shows the files it changes before anything is written.' : 'Fill in Server and From address. Then izzy shows the files it will change before anything is written.', ready);
    }
    const ch = changes('email', p, EMAIL);
    return ch.length ? barHtml('email', `${plural(ch.length, 'change', 'changes')}: ${esc(andList(ch))}.`, true) : '';
  }

  const checkTitle = (c, host) => ({ auth: `Couldn’t sign in to ${host}`, network: `Couldn’t reach ${host}`, tls: `The secure connection to ${host} failed` }[c.check?.error?.kind] || 'The check failed');
  const checkWhy = (c, host) => ({ auth: 'The server turned down the sign-in.', network: `${host} didn’t answer.`, tls: 'The secure connection failed.' }[c.check?.error?.kind] || (c.check?.error?.message || c.error || ''));

  // ------------------------------------------------------------ Database (its settings still open the form)

  const KINDS = { sqlite: 'SQLite', sqlserver: 'SQL Server', postgres: 'PostgreSQL' };
  function databaseHtml() {
    const d = view.database;
    if (!d) { return unreadable('database') || ''; }
    if (!d.provider) {
      return status('none', 'database', '<b>Your app has no database.</b> Give it one with Entity Framework Core: SQLite (a file beside the app), SQL Server or PostgreSQL.', btn('form', 'Set Up a Database…'));
    }
    const kind = KINDS[d.provider] || d.provider;
    const f = d.connection?.fields || {};
    const where = d.provider === 'sqlite' ? f.File : [f.Host, f.Name].filter(Boolean).join(' · ');
    const chk = view.checks?.database;
    const pending = chk?.check?.migrations?.pending || [];
    let st;
    if (chk && !chk.check?.ok) {
      st = status('err', 'error', `<b>The database didn’t answer.</b> ${esc(chk.check?.error?.message || chk.error || '')}`, btn('check', checking.database ? 'Checking…' : 'Check Again', false, checking.database ? 'disabled' : ''));
    } else if (chk && pending.length) {
      st = status('warn', 'warning', `<b>The database answered, but ${plural(pending.length, 'migration isn’t', 'migrations aren’t')} applied yet:</b> ${esc(pending.join(', '))}. The app applies them when it starts, or run dotnet ef database update.`, btn('check', 'Check Again', true));
    } else if (chk) {
      st = status('ok', 'pass', `<b>Your app keeps its data in ${kind}, and it answers.</b> ${where ? esc(where) + '. ' : ''}Every migration is applied. Checked ${ago(chk.at)}.`, btn('check', checking.database ? 'Checking…' : 'Check the Connection', true, checking.database ? 'disabled' : ''));
    } else {
      st = status('ok', 'database', `<b>Your app keeps its data in ${kind}.</b> ${where ? esc(where) + '. ' : ''}Not checked yet.`, btn('check', checking.database ? 'Checking…' : 'Check the Connection', false, checking.database ? 'disabled' : ''));
    }
    const facts = [
      ['Kind', esc(kind)],
      where ? [d.provider === 'sqlite' ? 'File' : 'Server', esc(where)] : null,
      d.connection ? ['Connection', `${esc(d.connection.name)}, from ${esc(d.connection.source)}`] : null,
      d.context ? ['Through', `<button class="link" data-open="${esc(d.context.path)}" data-line="${d.context.line}">${esc(d.context.name)}</button> in ${esc(d.context.path)}`] : null,
      d.package ? ['Package', `${esc(d.package.id)} ${esc(d.package.version)}`] : null,
      d.migrations ? ['Migrations', `${plural(d.migrations.ids.length, 'migration', 'migrations')} in ${esc(d.migrations.folder)}`] : null,
    ];
    return st + `<div class="cols"><section><h2>What your app has</h2><dl class="facts">${facts.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${warnList(d.warnings)}</section>
      <section><h2>Settings</h2><p class="dim">Another kind changes Program.cs, the package and the starter’s migrations; the data isn’t moved. A password goes to user secrets on this machine.</p><div class="buttons">${btn('form', 'Change Settings…')}</div></section></div>`;
  }

  // ------------------------------------------------------------ Sign-in (its settings still open the form)

  function authHtml() {
    const a = view.auth;
    if (!a) { return unreadable('auth') || ''; }
    if (!a.providers.length) {
      return status('none', 'account', '<b>Nobody signs in to your app.</b> Add accounts kept in its database (with Google, Microsoft or GitHub logins on top), Microsoft Entra ID, or another OpenID Connect provider.', btn('form', 'Set Up Sign-in…'));
    }
    const i = a.individual;
    const st = status(a.warnings.length ? 'warn' : 'ok', a.warnings.length ? 'warning' : 'pass', `<b>People sign in with ${esc(andList(a.providers.map((p) => p.title)))}.</b>${a.warnings.length ? ` ${plural(a.warnings.length, 'thing', 'things')} to look at below.` : ''}`);
    const ways = a.providers.map((p) => {
      const opts = p.id === 'individual' && i ? [i.registration ? 'people register' : 'no Register page', i.passwords ? 'passwords' : 'no passwords', i.confirmEmail ? 'email confirmed before sign-in' : '', i.twoFactor ? 'two-factor' : '', i.passkeys ? 'passkeys' : ''].filter(Boolean).join(', ') : '';
      const uris = (p.redirectUris || []).map((u) => `<code>${esc(u)}</code>`).join(', ');
      return `<dt>${esc(p.title)}</dt><dd>${esc(opts)}${uris ? `Redirect URI ${uris}` : ''}${p.secret && !p.secret.set ? ` ${icon('warning')} No client secret on this machine` : ''}</dd>`;
    }).join('');
    return st + `<div class="cols"><section><h2>What your app has</h2><dl class="facts">${ways}</dl>${warnList(a.warnings)}</section>
      <section><h2>Settings</h2><p class="dim">Change a way of signing in, or add Google, Microsoft or GitHub logins.</p>
      <div class="buttons">${btn('form', 'Change or Add a Way…')}${i ? btn('giveRoles', 'Give a User Roles…', true) : ''}</div></section></div>`;
  }

  // ------------------------------------------------------------ Policies

  function policiesHtml() {
    const a = view.auth, pv = view.policies;
    if (!a) { return unreadable('auth') || ''; }
    if (!a.providers.length) { return status('none', 'shield', '<b>Policies need sign-in.</b> A policy lets people in by their roles or claims, so your app needs sign-in first.', btn('toAuth', 'Set Up Sign-in…')); }
    const all = pv?.policies || [];
    if (!all.length && newPolicy === null) { newPolicy = {}; }
    if (newPolicy === null && !all.some((p) => p.name === policy)) { policy = all[0]?.name; }
    const list = all.map((p) => `<button class="item" data-policy="${esc(p.name)}" aria-selected="${newPolicy === null && p.name === policy}"><span class="name">${esc(p.name)}</span><span class="rule">${esc(p.rule)}</span></button>`).join('')
      + `<button class="item new" id="newPolicy" aria-selected="${newPolicy !== null}">${icon('add')}New Policy</button>`;
    const intro = `<p class="dim" style="margin:0 0 14px">Who may open a page, or use a part of one.${pv?.file ? ` In <button class="link" data-open="${esc(pv.file)}" data-line="1">${esc(pv.file)}</button>.` : ''}</p>`;
    return intro + `<div class="split"><nav class="list" aria-label="Policies">${list}</nav><section>${newPolicy !== null ? policyForm(pv) : policyDetail(all.find((p) => p.name === policy))}</section></div>`;
  }

  function policyDetail(p) {
    if (!p) { return ''; }
    const who = [];
    if (p.roles.length) { who.push(`<div class="who"><span>People with ${p.roles.length > 1 ? 'any of the roles' : 'the role'}</span>${p.roles.map((r) => `<span class="chip">${esc(r)}</span>`).join('<span class="dim">or</span>')}</div>`); }
    for (const c of p.claims) { who.push(`<div class="who"><span>People with the claim</span><span class="chip">${esc(c.replace('=', ' = '))}</span></div>`); }
    if (p.authenticated) { who.push('<div>Anyone signed in</div>'); }
    const uses = (xs, row) => `<ul class="uses">${xs.map((u) => `<li><button data-open="${esc(u.path)}" data-line="${u.line}" title="Open ${esc(u.path)}">${row(u)}</button></li>`).join('')}</ul>`;
    return `<h2>${esc(p.name)}</h2>${p.summary ? `<p style="margin:0">${esc(p.summary)}</p>` : ''}
      <h3>Who gets in</h3>${who.join('<div class="dim" style="margin:4px 0">or</div>') || '<div>Anyone</div>'}
      <p class="note">${icon('info')}<span>izzy can’t change a policy yet. To change who gets in, edit it in ${p.path ? `<button class="link" data-open="${esc(p.path)}" data-line="${p.line || 1}">${esc(p.path)}</button>` : 'the policies file'}.</span></p>
      <h3>Pages behind it <span class="dim">${p.pages.length}</span></h3>${p.pages.length ? uses(p.pages, (u) => `<span>${esc(u.title)}</span><span class="addr">${esc(u.address || '')}</span>`) : '<p class="dim">No page names it.</p>'}
      <h3>Also checked in <span class="dim">${p.parts.length}</span></h3>${p.parts.length ? uses(p.parts, (u) => `<span>${esc(u.path)}</span><span class="addr">line ${u.line}</span>`) : '<p class="dim">Nowhere else.</p>'}`;
  }

  function policyForm(pv) {
    const d = newPolicy || {};
    const roles = (pv?.roles || []).map((r) => `<vscode-checkbox data-role="${esc(r)}" label="${esc(r)}" ${(d.Roles || []).includes(r) ? 'checked' : ''}></vscode-checkbox>`).join('');
    return `<h2>New Policy</h2><p class="dim" style="margin:0 0 12px">It goes in ${esc(pv?.file || 'Security/Policies.cs')}, registered in Program.cs. Pages name it to let in only these people.</p>
      <div class="f"><vscode-label>Name</vscode-label><vscode-textfield id="pName" placeholder="EditInvoices" value="${esc(d.Name || '')}"></vscode-textfield><p class="help">The name pages use, in C#: a capital letter, then letters and digits.</p><p class="bad" id="pNameBad" hidden></p></div>
      <div class="f"><vscode-label>What it allows</vscode-label><vscode-textfield id="pDesc" placeholder="Editing invoices" value="${esc(d.Description || '')}"></vscode-textfield></div>
      <div class="f"><vscode-label>Who gets in</vscode-label>${roles ? `<p class="help">People with any of these roles:</p><div class="checks">${roles}</div>` : ''}
        <vscode-textfield id="pMore" placeholder="${roles ? 'Other roles, separated by commas' : 'Roles, separated by commas: Admin, Billing'}" value="${esc(d.more || '')}"></vscode-textfield>
        <div class="checks" style="margin-top:8px"><vscode-checkbox id="pAuth" label="Anyone signed in" ${d.Authenticated ? 'checked' : ''}></vscode-checkbox></div>
        <vscode-textfield id="pClaims" placeholder="Claims: department=Sales, team" value="${esc(d.claims || '')}"></vscode-textfield>
        <p class="help">A claim as type=value, or a type alone.</p><p class="bad" id="pWhoBad" hidden></p></div>
      <div class="buttons" style="margin-top:12px">${btn('pReview', 'Review Changes')}${(pv?.policies || []).length ? btn('pCancel', 'Cancel', true) : ''}</div>`;
  }

  const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  function readPolicy() {
    newPolicy = {
      Name: $('pName').value.trim(), Description: $('pDesc').value.trim(),
      Roles: [...document.querySelectorAll('[data-role]')].filter((c) => c.checked).map((c) => c.dataset.role),
      more: $('pMore').value, Authenticated: $('pAuth').checked, claims: $('pClaims').value,
    };
  }
  function submitPolicy() {
    readPolicy();
    const d = newPolicy, all = view.policies?.policies || [];
    const why = !d.Name ? 'Name the policy.' : !/^[A-Z][A-Za-z0-9]*$/.test(d.Name) ? 'A C# name: a capital letter, then letters and digits.'
      : all.some((p) => p.name.toLowerCase() === d.Name.toLowerCase()) ? `Your app has a policy named ${d.Name} already.` : '';
    $('pNameBad').hidden = !why; $('pNameBad').textContent = why;
    const roles = [...new Set([...d.Roles, ...split(d.more)])], claims = split(d.claims);
    const none = !roles.length && !claims.length && !d.Authenticated;
    $('pWhoBad').hidden = !none; $('pWhoBad').textContent = none ? 'Choose who gets in: a role, a claim or anyone signed in.' : '';
    if (why || none) { return; }
    host.postMessage({ type: 'addPolicy', values: { Name: d.Name, Roles: roles, Authenticated: d.Authenticated, Claims: claims, Description: d.Description } });
  }

  // ------------------------------------------------------------ events

  let timer;
  /** The command for what's typed, from the IDE (it knows the shell), a moment after typing stops. */
  function askCommand() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (tab !== 'email' || !view.email) { return; }
      host.postMessage({ type: 'command', tab: 'email', values: values('email', view.email.settings.properties, !!view.email.provider) });
    }, 250);
  }

  /** After typing: the field's changed bar and the bar under the form, without drawing the fields again. */
  function refreshEmail() {
    if (tab !== 'email' || !view.email) { return; }
    const p = view.email.settings.properties;
    for (const el of document.querySelectorAll('[data-field]')) { el.classList.toggle('mod', modified('email', el.dataset.field, p[el.dataset.field])); }
    const old = $('bar');
    const t = document.createElement('div');
    t.innerHTML = emailBar();
    const neu = t.firstElementChild;
    if (old && neu) { old.replaceWith(neu); } else if (old) { old.remove(); } else if (neu) { document.querySelector('.cols section:last-child')?.append(neu); }
    wireBar();
    askCommand();
  }

  function wireBar() {
    $('review')?.addEventListener('click', () => {
      const e = view.email;
      host.postMessage({ type: 'review', tab: 'email', values: values('email', e.settings.properties, !!e.provider) });
    });
    $('revert')?.addEventListener('click', () => { edits.email = {}; preset = null; render(); });
    $('copy')?.addEventListener('click', () => host.postMessage({ type: 'copy', tab: 'email', values: values('email', view.email.settings.properties, !!view.email.provider) }));
  }

  function after() {
    for (const b of document.querySelectorAll('.tab')) {
      b.addEventListener('click', () => { tab = b.dataset.tab; keep(); host.postMessage({ type: 'tab', tab }); render(); $('main')?.focus(); });
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') { return; }
        const all = [...document.querySelectorAll('.tab')];
        const next = all[(all.indexOf(b) + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
        next.click(); document.querySelector('.tab[aria-selected="true"]')?.focus();
      });
    }
    $('apply')?.addEventListener('click', () => host.postMessage({ type: 'decide', apply: true }));
    $('discard')?.addEventListener('click', () => host.postMessage({ type: 'decide', apply: false }));
    $('undo')?.addEventListener('click', () => { delete applied[tab]; host.postMessage({ type: 'undo' }); });
    $('build')?.addEventListener('click', () => host.postMessage({ type: 'build' }));
    $('check')?.addEventListener('click', () => host.postMessage({ type: 'check', tab }));
    $('form')?.addEventListener('click', () => host.postMessage({ type: 'form', tab }));
    $('giveRoles')?.addEventListener('click', () => host.postMessage({ type: 'giveRoles' }));
    $('toAuth')?.addEventListener('click', () => { tab = 'auth'; keep(); render(); });
    $('addPassword')?.addEventListener('click', () => document.querySelector('[data-f="Password"]')?.focus());
    for (const b of document.querySelectorAll('[data-preset]')) {
      b.addEventListener('click', () => {
        preset = b.dataset.preset;
        Object.assign(edits.email, PRESETS.find((x) => x.id === preset).values);
        render();
        askCommand();
      });
    }
    // Typing in a field: kept as an edit (Elements updates value after a capturing listener: read the inner input).
    const main = $('main');
    main?.addEventListener('input', (e) => {
      if (tab === 'policies' && $('pName')) { setTimeout(readPolicy); return; }
      const el = e.target.closest?.('[data-f]');
      if (!el || tab !== 'email') { return; }
      edits.email[el.dataset.f] = String(e.composedPath()[0].value ?? el.value ?? '');
      refreshEmail();
    });
    main?.addEventListener('change', (e) => {
      if (tab === 'policies' && $('pName')) { readPolicy(); return; }
      const el = e.target.closest?.('[data-f]');
      if (!el || tab !== 'email') { return; }
      edits.email[el.dataset.f] = el.tagName === 'VSCODE-CHECKBOX' ? String(el.checked) : String(el.value);
      refreshEmail();
    });
    for (const b of document.querySelectorAll('[data-diff]')) { b.addEventListener('click', () => host.postMessage({ type: 'openDiff', path: b.dataset.diff })); }
    for (const b of document.querySelectorAll('[data-open]')) { b.addEventListener('click', () => host.postMessage({ type: 'openFile', path: b.dataset.open, line: Number(b.dataset.line || 1) })); }
    for (const b of document.querySelectorAll('[data-policy]')) { b.addEventListener('click', () => { newPolicy = null; policy = b.dataset.policy; keep(); render(); }); }
    $('newPolicy')?.addEventListener('click', () => { newPolicy = {}; render(); $('pName')?.focus(); });
    $('pCancel')?.addEventListener('click', () => { newPolicy = null; render(); });
    $('pReview')?.addEventListener('click', submitPolicy);
    wireBar();
    if (tab === 'email' && view.email && Object.keys(edits.email).length) { askCommand(); }
  }

  host.postMessage({ type: 'ready' });
})();
