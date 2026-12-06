// Get Started in the side bar (the Apps board's Get Started frames): the steps with their state, the one to do now
// open with one line and only the buttons that fit the folder. Shared-ready: it knows the steps from `state` and asks
// the host to `run` a step's command, nothing more.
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
      const buttons = s.buttons.map((b) => `<vscode-button data-run="${esc(b.command)}" ${b.primary ? '' : 'secondary'}>${esc(b.label)}</vscode-button>`).join('');
      const foot = s.foot ? `<p class="foot">${esc(s.foot.before)}<button class="link" data-run="${esc(s.foot.link.command)}">${esc(s.foot.link.label)}</button>${esc(s.foot.after)}</p>` : '';
      return `<li class="step open">${head}<div class="body"><p class="line">${esc(s.line)}</p>${buttons ? `<div class="buttons">${buttons}</div>` : ''}${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}${foot}</div></li>`;
    }).join('');
  }

  document.addEventListener('click', (e) => {
    const run = e.target.closest?.('[data-run]');
    if (run) { host.postMessage({ type: 'run', command: run.dataset.run }); return; }
    const head = e.target.closest?.('[data-step]');
    if (head && !head.disabled) { open = head.dataset.step; host.setState({ open }); render(); }
  });
  window.addEventListener('message', (e) => { if (e.data?.type === 'state') { steps = e.data.steps; render(); } });
  host.postMessage({ type: 'ready' });
})();
