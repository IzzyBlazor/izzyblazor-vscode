// What a form field says about itself, the same on every page (docs/design/form-fields.md, the FormFields board):
// "Required" after the label only while the field is empty; a missing value said once the person has been there, or has
// pressed the button; the value izzy will use shown as the field's value with an Auto tag; the bar's sentence, each name
// in it a link to its field; a closed section's heading naming what's wrong inside. Shared-ready: plain JS, no VS Code.
//
// A field is a [data-field="<name>"] holding a .lab and its control. The page gives start() what's required and wrong,
// calls update() after it draws or changes, and reads said(name) for the line under a field.
const IzzyFields = (() => {
  let page = null;
  /** The required fields the person has left empty, or pressed the button without: '<key>:<name>'. */
  const visited = new Set();
  let pointerDown = false;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const icon = (n, cls) => `<span class="codicon codicon-${n} ${cls}" aria-hidden="true"></span>`;
  const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const id = (n) => `${page?.key() ?? ''}:${n}`;
  const fieldOf = (n) => document.querySelector(`[data-field="${CSS.escape(n)}"]`);
  const CONTROL = 'vscode-textfield, vscode-textarea, vscode-single-select, input, select, textarea, vscode-checkbox, [role="radio"], button, vscode-button';

  /** What's required and still empty: [{ name, label, say }]. */
  const missing = () => (page?.required() ?? []).filter((r) => r.empty);
  /** The missing ones the person has been to. */
  const missed = () => missing().filter((r) => visited.has(id(r.name)));
  /** The line under a missing field, once it's been left empty: { text }. */
  const said = (n) => { const m = missed().find((r) => r.name === n); return m ? { text: m.say } : undefined; };

  // ------------------------------------------------------------ a value izzy will use

  /** A text field's attributes: what's typed, else izzy's value. */
  const attrs = (typed, auto) => `value="${esc(String(typed ?? '').trim() ? typed : auto)}" data-auto="${esc(auto)}" ${String(typed ?? '').trim() ? '' : 'data-isauto'}`;
  function tag(el) {
    const on = el.hasAttribute('data-isauto') && !!el.dataset.auto;
    const has = el.querySelector(':scope > .autotag');
    if (on && !has) {
      const t = document.createElement('span');
      t.slot = 'content-after';
      t.className = 'autotag';
      t.textContent = 'Auto';
      t.title = 'izzy’s value. Type to replace it.';
      el.append(t);
    } else if (!on && has) { has.remove(); }
  }
  /** izzy's value changed (the address follows the name): a field that shows it follows. */
  function follow(el, auto) {
    if (!el) { return; }
    el.dataset.auto = auto;
    if (el.hasAttribute('data-isauto') && el.value !== auto) { el.value = auto; }
    tag(el);
  }

  // ------------------------------------------------------------ what's drawn on a field

  /** The control people type in, inside Elements' shadow root once it's drawn. */
  function inner(el, fn) {
    if (!el.tagName.startsWith('VSCODE-')) { fn(el); return; }
    void customElements.whenDefined(el.tagName.toLowerCase()).then(() => el.updateComplete).then(() => {
      const x = el.shadowRoot?.querySelector('input, textarea, [role="combobox"]');
      if (x && el.isConnected) { fn(x); }
    });
  }
  const setAttr = (el, n, v) => { if (v === null) { el.removeAttribute(n); } else if (el.getAttribute(n) !== v) { el.setAttribute(n, v); } };

  function update() {
    if (!page) { return; }
    const req = new Map(page.required().map((r) => [r.name, r]));
    const bad = new Set(page.wrong().map((w) => w.name));
    for (const f of document.querySelectorAll('[data-field]')) {
      const n = f.dataset.field, r = req.get(n);
      const miss = !!r?.empty && visited.has(id(n));
      const lab = f.querySelector('.lab');
      let word = lab?.querySelector('.req');
      if (r?.empty && lab) {
        if (!word) { word = document.createElement('span'); word.className = 'req'; word.setAttribute('aria-hidden', 'true'); word.textContent = 'Required'; (lab.querySelector('.ln, vscode-label') || lab).after(word); }
        word.classList.toggle('missed', miss);
      } else { word?.remove(); }
      const c = f.querySelector('vscode-textfield, vscode-textarea, vscode-single-select');
      if (!c) { continue; }
      if (r) { if (miss) { c.setAttribute('invalid', ''); } else if (!bad.has(n)) { c.removeAttribute('invalid'); } }
      const line = [...f.querySelectorAll('.fl, .help, .fnote')].filter((x) => !x.hidden && x.closest('[data-field]') === f).map((x) => x.textContent.trim()).filter(Boolean).join(' ');
      inner(c, (x) => {
        setAttr(x, 'aria-required', r ? 'true' : null);
        setAttr(x, 'aria-invalid', miss || bad.has(n) ? 'true' : null);
        setAttr(x, 'aria-description', line || null);
        if (c.getAttribute('aria-label')) { setAttr(x, 'aria-label', c.getAttribute('aria-label')); }
      });
    }
    for (const el of document.querySelectorAll('[data-auto]')) { tag(el); }
    folds();
  }

  /** A closed section names what's wrong inside: "1 to fix: Route". */
  function folds() {
    const all = [...page.wrong(), ...missed()];
    for (const d of document.querySelectorAll('details')) {
      const s = d.querySelector(':scope > summary');
      if (!s) { continue; }
      const inside = d.open ? [] : all.filter((w) => d.querySelector(`[data-field="${CSS.escape(w.name)}"]`));
      let m = s.querySelector('.tofix');
      if (!inside.length) { m?.remove(); continue; }
      if (!m) { m = document.createElement('span'); m.className = 'tofix'; s.append(m); }
      m.innerHTML = `${icon('error', '')}<span>${inside.length} to fix: ${links(inside)}</span>`;
    }
  }

  const links = (xs) => andList(xs.map((w) => `<button type="button" class="link" data-goto="${esc(w.name)}">${esc(w.label)}</button>`));

  /** The ones a bar speaks for, on a page with more than one form. */
  const of = (xs, scope) => (scope === undefined ? xs : xs.filter((x) => x.scope === scope));
  /**
   * The bar's sentence while something is missing or wrong: { html, error }, else null. Red only once it's been said.
   * A missing choice has its own `verb` ("Choose who gets in.").
   */
  function bar(scope) {
    const wrong = of(page?.wrong() ?? [], scope), miss = of(missing(), scope);
    if (!wrong.length && !miss.length) { return null; }
    const fill = miss.filter((m) => !m.verb);
    return {
      html: [wrong.length ? `Fix ${links(wrong)}.` : '', fill.length ? `Fill in ${links(fill)}.` : '', ...miss.filter((m) => m.verb).map((m) => `${m.verb} ${links([m])}.`)].filter(Boolean).join(' '),
      error: !!wrong.length || !!of(missed(), scope).length,
    };
  }

  /** The cursor in a field, its section opened first. */
  function go(n) {
    const d = fieldOf(n)?.closest('details:not([open])');
    if (d) { if (page.open) { page.open(d); } else { d.open = true; } }
    setTimeout(() => {
      const f = fieldOf(n);
      const c = f?.dataset.focus ? document.querySelector(f.dataset.focus) : f?.querySelector(CONTROL);
      f?.scrollIntoView({ block: 'nearest' });
      c?.focus();
    }, 0);
  }

  // ------------------------------------------------------------ the button

  /** A button that can't work yet looks disabled, but answers: pressing it says what's missing and goes there. */
  function button(el, can) {
    if (!el) { return; }
    el.classList.toggle('notyet', !can);
    setAttr(el, 'aria-disabled', can ? null : 'true');
  }
  /** The button pressed with something missing or wrong: said under every field, the cursor in the first. True when it was. */
  function press(scope) {
    const miss = of(missing(), scope), all = [...of(page?.wrong() ?? [], scope), ...miss];
    if (!all.length) { return false; }
    for (const m of miss) { visited.add(id(m.name)); }
    page.changed();
    const order = [...document.querySelectorAll('[data-field]')].map((f) => f.dataset.field);
    all.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    go(all[0].name);
    return true;
  }

  /** What was typed is gone (added, discarded): the fields start clean. */
  const forget = (key) => { for (const v of [...visited]) { if (v.startsWith(`${key}:`)) { visited.delete(v); } } };

  function left(n, was) {
    // Another page or tab was picked with that click.
    if (id(n) !== was) { return; }
    // The page was drawn again, or the person went to another window: they haven't left the field.
    if (!document.hasFocus() || fieldOf(n)?.contains(document.activeElement)) { return; }
    if (!missing().some((m) => m.name === n) || visited.has(id(n))) { return; }
    visited.add(id(n));
    page.changed();
  }

  function start(p) {
    page = p;
    document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
    for (const e of ['pointerup', 'pointercancel']) { document.addEventListener(e, () => { pointerDown = false; }, true); }
    document.addEventListener('input', (e) => {
      const el = e.target.closest?.('[data-auto]');
      if (el) { el.removeAttribute('data-isauto'); tag(el); }
    }, true);
    document.addEventListener('focusin', (e) => {
      // Typing replaces izzy's value, so it's selected; a click that then places the cursor keeps it there.
      const el = e.target.closest?.('[data-isauto]');
      if (el?.dataset.auto) { inner(el, (x) => x.select?.()); }
    });
    document.addEventListener('focusout', (e) => {
      const el = e.target.closest?.('[data-auto]');
      if (el && !String(el.value ?? '').trim()) { el.setAttribute('data-isauto', ''); el.value = el.dataset.auto; tag(el); }
      const f = e.target.closest?.('[data-field]');
      if (!f || f.contains(e.relatedTarget)) { return; }
      const n = f.dataset.field, was = id(n);
      // The line under the field moves what's below it, so a click that's under way lands first.
      if (pointerDown) { document.addEventListener('pointerup', () => setTimeout(() => left(n, was), 0), { once: true }); } else { setTimeout(() => left(n, was), 0); }
    });
    document.addEventListener('click', (e) => {
      const g = e.target.closest?.('[data-goto]');
      if (g) { e.preventDefault(); e.stopPropagation(); go(g.dataset.goto); }
    }, true);
    // Opening or closing a section shows or drops its line.
    document.addEventListener('toggle', () => folds(), true);
  }

  return { start, update, said, bar, press, button, attrs, follow, forget, go };
})();
