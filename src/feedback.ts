// Send feedback (Pro and its preview): a short form, a review of exactly what will be posted, then
// `izzy feedback "<words>" --about "<what you were doing>" --from "VS Code" --yes --json`, which posts to
// the public Pro preview feedback discussions on GitHub without the person's name, email or account.
import * as vscode from 'vscode';
import { copyText, COPY_FEEDBACK_JS } from './copy';
import { Account, hasPro, isSignedIn } from './account';
import { CliError, Izzy } from './cli';
import { tabIcon } from './icons';
import { LINKS } from './sidebar';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';

const SUPPORT = 'support@izzyblazor.com';
let open: vscode.WebviewPanel | undefined;

/** `about` prefills "What were you doing?" (the command or panel the person came from). */
export async function openFeedback(izzy: Izzy, account: Account, about?: string) {
  const plan = account.state.plan;
  if (!isSignedIn(plan)) {
    const c = await vscode.window.showInformationMessage(
      'Feedback is posted through your IzzyBlazor account.',
      { modal: true, detail: `Sign in to send it from here, or email ${SUPPORT}.` },
      'Sign In', 'Email Support',
    );
    if (c === 'Sign In') { await vscode.commands.executeCommand('izzy.signIn'); }
    if (c === 'Email Support') { void vscode.env.openExternal(vscode.Uri.parse(`mailto:${SUPPORT}?subject=${encodeURIComponent('IzzyBlazor for VS Code')}`)); }
    return;
  }
  if (!hasPro(plan)) {
    const c = await vscode.window.showInformationMessage(
      'Sending feedback from here is part of Pro and the Pro preview.',
      { modal: true, detail: `Email ${SUPPORT}, or start a discussion on GitHub.` },
      'Email Support', 'Open Discussions',
    );
    if (c === 'Email Support') { void vscode.env.openExternal(vscode.Uri.parse(`mailto:${SUPPORT}?subject=${encodeURIComponent('IzzyBlazor for VS Code')}`)); }
    if (c === 'Open Discussions') { void vscode.env.openExternal(vscode.Uri.parse(LINKS.discussions)); }
    return;
  }

  if (open) { open.reveal(); return; }
  const panel = (open = vscode.window.createWebviewPanel('izzy.feedback', 'Send Feedback', vscode.ViewColumn.Active, elementsOptions()));
  panel.iconPath = tabIcon();
  panel.onDidDispose(() => { open = undefined; });
  const nonce = Math.random().toString(36).slice(2);
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const doing = about ?? defaultAbout();

  panel.webview.onDidReceiveMessage(async (m: { type: string; about?: string; text?: string }) => {
    if (m.type === 'signin') { void vscode.commands.executeCommand('izzy.signIn'); return; }
    if (m.type === 'open' && m.text) { void vscode.env.openExternal(vscode.Uri.parse(m.text)); return; }
    if (m.type === 'copy') { await copyText(m.text ?? '', 'the message'); return; }
    if (m.type === 'email') { void vscode.env.openExternal(vscode.Uri.parse(`mailto:${SUPPORT}?subject=${encodeURIComponent('IzzyBlazor for VS Code')}&body=${encodeURIComponent(m.text ?? '')}`)); return; }
    if (m.type !== 'send') { return; }
    const args = ['feedback', m.text ?? '', '--yes'];
    if (m.about?.trim()) { args.splice(2, 0, '--about', m.about.trim()); }
    try {
      const r = await izzy.json<{ url: string }>(args);
      void panel.webview.postMessage({ type: 'sent', url: r.url });
    } catch (e) {
      if (e instanceof CliError && e.needsAccount) {
        void panel.webview.postMessage({ type: 'error', message: 'This machine isn’t signed in. Sign in, then send again.', signin: true });
      } else if (e instanceof CliError && e.needsPro) {
        void panel.webview.postMessage({ type: 'error', message: `Sending feedback is part of Pro and the Pro preview. You can email it to ${SUPPORT} instead.` });
      } else {
        // izzy's own sentence: too short, too long, a secret or an email address in the text, the daily limit, offline.
        void panel.webview.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    }
  });

  panel.webview.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
${elementsHead(panel.webview, nonce)}
<style>
  ${BASE_CSS}
  body { padding: 0 24px 32px; max-width: 720px; line-height: 1.5; }
  h1 { font-size: 1.5em; font-weight: 600; margin: 24px 0 4px; }
  .lead, .help, .meta { color: var(--vscode-descriptionForeground); }
  .lead { margin: 0 0 16px; }
  .notice { border-left: 3px solid var(--vscode-textLink-foreground); padding: 6px 10px; margin: 0 0 20px; background: var(--vscode-textBlockQuote-background); }
  vscode-label { display: block; font-weight: 600; margin: 16px 0 4px; padding: 0; }
  .help { margin: 0 0 6px; }
  vscode-textfield, vscode-textarea { width: 100%; }
  .count { text-align: right; color: var(--vscode-descriptionForeground); }
  h2 { font-size: 1.05em; font-weight: 600; margin: 24px 0 6px; }
  pre { white-space: pre-wrap; word-break: break-word; background: var(--vscode-textCodeBlock-background); padding: 10px 12px; border-radius: 4px; margin: 0; }
  .actions { display: flex; gap: 8px; align-items: center; margin: 20px 0 0; flex-wrap: wrap; }
  #error { color: var(--vscode-errorForeground); margin: 12px 0 0; }
  #done { display: none; }
</style></head><body>
<div id="form">
  <h1>Send feedback</h1>
  <p class="lead">Tell us what worked, what didn’t, and what you expected. Your feedback goes straight to the people building IzzyBlazor’s Pro tools.</p>
  <p class="notice">Your post is public: it goes to the Pro preview feedback discussions on GitHub, without your name, email or account. Don’t include passwords, keys or email addresses. For something private, email <button type="button" class="link" data-msg="email">${SUPPORT}</button>.</p>
  <vscode-label for="about">What were you doing?</vscode-label>
  <p class="help">Name the command or panel you were using, such as "Adding the hero block" or "Properties view".</p>
  <vscode-textfield id="about" maxlength="200" value="${esc(doing)}"></vscode-textfield>
  <vscode-label for="what">What happened?</vscode-label>
  <p class="help">Say what you did, what you saw, and what you expected instead.</p>
  <vscode-textarea id="what" maxlength="4000" rows="6" resize="vertical"></vscode-textarea>
  <div class="count"><span id="n">0</span> / 4,000</div>
  <vscode-label for="snippet">Markup or code (optional)</vscode-label>
  <p class="help">Paste a few lines that show it. Nothing from your project is sent unless you paste it here.</p>
  <vscode-textarea id="snippet" monospace maxlength="3000" rows="4" resize="vertical"></vscode-textarea>
  <h2>What will be posted</h2>
  <pre id="preview" aria-live="polite"></pre>
  <p class="meta">izzy adds its version, your operating system and your plan.</p>
  <p id="error" role="alert" hidden></p>
  <div class="actions">
    <vscode-button id="send" disabled>Send</vscode-button>
    <vscode-button secondary id="copy" icon="copy">Copy Text</vscode-button>
    <vscode-button secondary id="signin" hidden>Sign In</vscode-button>
  </div>
</div>
<div id="done" role="status">
  <h1>Thanks. Your feedback is posted.</h1>
  <p class="lead">You can follow replies on the post.</p>
  <div class="actions"><vscode-button id="openpost" icon="link-external">Open the Post</vscode-button></div>
</div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  // Elements' fields may not have upgraded yet: read their values defensively.
  const val = (id) => String($(id).value || '');
  const text = () => {
    const what = val('what').trim(), snippet = val('snippet').trimEnd();
    return snippet ? what + '\\n\\n\\u0060\\u0060\\u0060\\n' + snippet + '\\n\\u0060\\u0060\\u0060' : what;
  };
  const update = () => {
    const about = val('about').trim();
    $('preview').textContent = (about ? 'About: ' + about + '\\n\\n' : '') + (text() || '(what happened)');
    $('n').textContent = val('what').length.toLocaleString();
    $('send').disabled = val('what').trim().length < 10;
  };
  ['about', 'what', 'snippet'].forEach((id) => $(id).addEventListener('input', update));
  $('send').addEventListener('click', () => {
    $('send').disabled = true; $('send').textContent = 'Sending\\u2026'; $('error').hidden = true;
    vscode.postMessage({ type: 'send', about: val('about'), text: text() });
  });
  $('copy').addEventListener('click', () => { vscode.postMessage({ type: 'copy', text: $('preview').textContent }); izzyCopied($('copy')); });
  ${COPY_FEEDBACK_JS}
  $('signin').addEventListener('click', () => vscode.postMessage({ type: 'signin' }));
  document.querySelector('[data-msg="email"]').addEventListener('click', () => vscode.postMessage({ type: 'email', text: $('preview').textContent }));
  let postUrl = '';
  $('openpost').addEventListener('click', () => vscode.postMessage({ type: 'open', text: postUrl }));
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'sent') { postUrl = data.url; $('form').hidden = true; $('done').style.display = 'block'; }
    if (data.type === 'error') {
      $('error').textContent = data.message; $('error').hidden = false;
      $('send').textContent = 'Send'; $('send').disabled = false; $('signin').hidden = !data.signin;
    }
  });
  update();
  customElements.whenDefined('vscode-textarea').then(() => { update(); $('what').focus(); });
</script></body></html>`;
}

/** A starting guess for "What were you doing?": the page open in the editor, if any. */
function defaultAbout(): string {
  const doc = vscode.window.activeTextEditor?.document;
  if (doc?.fileName.endsWith('.razor')) { return `Editing ${doc.fileName.split(/[\\/]/).pop()}`; }
  return '';
}
