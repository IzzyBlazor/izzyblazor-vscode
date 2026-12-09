// Get Started in the side bar (the Apps board's Get Started frames): the steps with their state, the one to do now
// open with one line and only the buttons that fit the folder. The start view (frames 5 and 6) is the same page given
// `home`: one line, the buttons and the recent apps. Shared-ready: it knows what to show from `state` or `home` and asks
// the host to `run` a command or `open` a recent app, nothing more.
(() => {
  const host = acquireVsCodeApi();
  let steps = [];
  /** The step the person opened; else the first one not done. */
  let open = (host.getState() || {}).open || '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const current = () => (steps.some((s) => s.id === open && !s.done) ? open : steps.find((s) => !s.done)?.id);

  function render() {
    const cur = current();
    const el = document.getElementById('steps');
    el.innerHTML = steps.map((s) => {
      const ic = s.done ? '<vscode-icon name="pass-filled" class="ok"></vscode-icon>' : '<vscode-icon name="circle-large-outline" class="dim"></vscode-icon>';
      const head = `<button class="head" data-step="${esc(s.id)}" ${s.done ? 'disabled' : ''} aria-expanded="${s.id === cur}">${ic}<span class="label">${esc(s.label)}</span>${s.done ? '<span class="done">Done</span>' : ''}</button>`;
      if (s.id !== cur) { return `<li class="step${s.done ? ' is-done' : ''}">${head}</li>`; }
      const buttons = buttonsHtml(s.buttons);
      const foot = footHtml(s.foot);
      return `<li class="step open">${head}<div class="body"><p class="line">${esc(s.line)}</p>${buttons ? `<div class="buttons">${buttons}</div>` : ''}${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}${foot}</div></li>`;
    }).join('');
  }

  const buttonsHtml = (list) => list.map((b) => `<vscode-button data-run="${esc(b.command)}" ${b.primary ? '' : 'secondary'}>${esc(b.label)}</vscode-button>`).join('');
  const footHtml = (f) => (f ? `<p class="foot">${esc(f.before)}<button class="link" data-run="${esc(f.link.command)}">${esc(f.link.label)}</button>${esc(f.after)}</p>` : '');

  /** The start view: no progress. */
  function renderHome(h) {
    document.getElementById('steps').hidden = true;
    const el = document.getElementById('home');
    el.hidden = false;
    const recent = h.recent.length ? `<h2 class="rh">Recent</h2><ul class="recent">${h.recent.map((r) =>
      `<li><vscode-icon name="folder" class="dim"></vscode-icon><button class="link" data-open="${esc(r.path)}" title="${esc(r.path)}">${esc(r.name)}</button><span class="parent">${esc(r.parent)}</span></li>`).join('')}</ul>` : '';
    el.innerHTML = `<p class="line">${esc(h.line)}</p><div class="buttons">${buttonsHtml(h.buttons)}</div>${footHtml(h.foot)}${recent}`;
  }

  document.addEventListener('click', (e) => {
    const openApp = e.target.closest?.('[data-open]');
    if (openApp) { host.postMessage({ type: 'open', path: openApp.dataset.open }); return; }
    const run = e.target.closest?.('[data-run]');
    if (run) { host.postMessage({ type: 'run', command: run.dataset.run }); return; }
    const head = e.target.closest?.('[data-step]');
    if (head && !head.disabled) { open = head.dataset.step; host.setState({ open }); render(); }
  });
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'state') { steps = e.data.steps; render(); }
    if (e.data?.type === 'home') { renderHome(e.data.home); }
  });
  host.postMessage({ type: 'ready' });
})();
