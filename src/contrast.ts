import * as vscode from 'vscode';
import { findThemeTag } from './themeTag';

/**
 * The theme's contrast checks as the Appearance page last measured them, kept per app so the Project row's badge and
 * the Accessibility view can say a check fails while the page is closed. The page measures izzy's sample in light and
 * dark; a result is kept with the `<IzzyTheme>` tag it was measured on and counts only while App.razor's tag is still
 * that text (an edit by hand, Undo, Reset All: the result is dropped until the page measures again).
 */

/** One failing check: a pair of colors in one scheme, its ratio and the minimum. */
export interface ContrastFail { id: string; label: string; scheme: 'light' | 'dark'; ratio: number; min: number; cause: string }

export interface ContrastResult {
  /** The app's .csproj and name (for the Accessibility row and opening its Appearance page). */
  csproj: string; name: string;
  /** App.razor, and the `<IzzyTheme …>` tag's text it was measured on ('' with no tag). */
  file: string; tag: string;
  /** How many checks there are, and the failing ones (each check can fail in light, dark or both). */
  checks: number; fails: ContrastFail[];
  at: number;
}

/** How many checks fail (a check failing in both schemes counts once, as the page's "N of M checks pass"). */
export const failingChecks = (r: ContrastResult) => new Set(r.fails.map((f) => f.id)).size;

const fmt = (r: number) => `${r.toFixed(r < 10 ? 1 : 0)}:1`;

/** "Text on brand buttons is 3.2:1 in dark; it needs 4.5:1." */
export function failText(f: ContrastFail): string {
  return `${f.label} is ${fmt(f.ratio)} in ${f.scheme}; it needs ${f.min}:1.`;
}

/** The tag's text in App.razor as it is now (an open editor's, else the file's), or undefined if it can't be read. */
async function tagNow(file: string): Promise<string | undefined> {
  try {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
    const text = doc.getText();
    const tag = findThemeTag(text);
    return tag ? text.slice(tag.start, tag.end) : '';
  } catch { return undefined; }
}

const KEY = 'izzy.theme.contrast';

export class ContrastChecks implements vscode.Disposable {
  private memento: vscode.Memento | undefined;
  /** Every kept result, by .csproj. */
  private saved: Record<string, ContrastResult> = {};
  /** The kept results whose tag is still App.razor's. */
  private readonly valid = new Map<string, ContrastResult>();
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private readonly subs: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;

  init(memento: vscode.Memento) {
    this.memento = memento;
    this.saved = memento.get<Record<string, ContrastResult>>(KEY, {});
    const later = (uri: vscode.Uri) => {
      if (!Object.values(this.saved).some((r) => r.file === uri.fsPath)) { return; }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.check(), 300);
    };
    this.subs.push(vscode.workspace.onDidChangeTextDocument((e) => later(e.document.uri)));
    void this.check();
  }

  dispose() { clearTimeout(this.timer); this.subs.forEach((d) => d.dispose()); this.emitter.dispose(); }

  /** The app's result while it still holds (none: never measured, or the theme changed since). */
  of(csproj: string): ContrastResult | undefined { return this.valid.get(csproj); }

  /** The apps with a failing check. */
  failing(): ContrastResult[] { return [...this.valid.values()].filter((r) => r.fails.length); }

  /** The page measured the theme as the tag is now. Fires only when what's shown would change. */
  async record(r: ContrastResult) {
    const old = this.saved[r.csproj];
    const same = old && old.tag === r.tag && old.checks === r.checks && JSON.stringify(old.fails) === JSON.stringify(r.fails);
    if (same && this.valid.get(r.csproj) === old) { return; }
    this.saved[r.csproj] = same ? old : r;
    await this.memento?.update(KEY, this.saved);
    await this.check();
  }

  /** Which kept results still match App.razor's tag. */
  private async check() {
    const before = this.signature();
    this.valid.clear();
    for (const r of Object.values(this.saved)) {
      if (await tagNow(r.file) === r.tag) { this.valid.set(r.csproj, r); }
    }
    if (this.signature() !== before) { this.emitter.fire(); }
  }

  private signature() { return JSON.stringify([...this.valid.entries()].map(([k, r]) => [k, r.fails])); }
}

export const contrastChecks = new ContrastChecks();
