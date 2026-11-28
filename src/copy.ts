// Copying, the same way everywhere: to the clipboard, confirmed in the status bar for a few seconds.
// On a page, a value (a command, a selector) gets a copy icon right after it that turns into a check for a
// moment; a whole document (a report, a message) gets a labeled button that reads "Copied" for a moment.
import * as vscode from 'vscode';

/** Copy `text` and say so in the status bar: "Copied: izzy add block hero", or "Copied the setup report." */
export async function copyText(text: string, what?: string): Promise<void> {
  await vscode.env.clipboard.writeText(text);
  const shown = what ?? (text.length > 80 ? `${text.slice(0, 77)}…` : text);
  vscode.window.setStatusBarMessage(`$(check) ${what ? `Copied ${shown}.` : `Copied: ${shown}`}`, 3000);
}

/**
 * Page script: copy icons (`vscode-icon[data-copied]`) and buttons (`[data-copied-label]`) confirm a click:
 * an icon shows a check, a button reads "Copied", then they go back. Enter and Space work on the icons.
 */
export const COPY_FEEDBACK_JS = `
  window.izzyCopied = (el) => {
    if (!el) return;
    if (el.tagName === 'VSCODE-ICON') {
      const label = el.getAttribute('label');
      el.setAttribute('name', 'check'); el.setAttribute('label', 'Copied');
      setTimeout(() => { el.setAttribute('name', 'copy'); el.setAttribute('label', label); }, 1500);
    } else {
      const text = el.dataset.copiedLabel || el.textContent;
      el.dataset.copiedLabel = text;
      el.textContent = 'Copied';
      setTimeout(() => { el.textContent = text; }, 1500);
    }
  };
  document.addEventListener('keydown', (e) => {
    const i = e.target.closest && e.target.closest('vscode-icon[action-icon]');
    if (i && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); i.click(); }
  });
`;
