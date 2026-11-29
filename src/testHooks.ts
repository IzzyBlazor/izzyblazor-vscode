// Hooks for the automated tests (src/test), which run inside VS Code and can't click a webview. Unset outside
// the tests, so they change nothing there. Messages and pickers need no hook: the tests answer them by replacing
// the vscode.window functions, which the extension shares with its own test files.
import type { ItemDescription } from './cli';
import type { Values } from './form';
import type { PanelOptions } from './formPanel';

export interface FormRequest {
  /** The Quick Pick steps or the editor-tab panel. */
  kind: 'quickPick' | 'panel';
  desc: ItemDescription;
  initial?: Values;
  /** The panel's options: its `args`, `defaults` and `placeholders` are what the form would show and run. */
  panel?: PanelOptions;
}

export const testHooks: {
  /** Answers a settings form in place of the person: the values to submit, or undefined to cancel. */
  form?: (request: FormRequest) => Promise<Values | undefined>;
} = {};
