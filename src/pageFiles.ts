// The Site Map's file actions, on a page's right-click menu: Rename File… and Delete File…. Neither touches the page's
// address, which is its @page line (Israel, Dec 26: the two are separate; Change Address… is in pageAddress.ts).
// The rename itself is VS Code's: applying it asks the C# extension, which renames the page's .razor.cs and .razor.css
// with it and updates its class, its tags and C# that names it (tried with C# 11.10.7).
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Route, routesIn } from './audit';
import { LinkPlace } from './cli';
import { plainAddress } from './pages';

const CSHARP = 'ms-dotnettools.csharp';

const exists = async (uri: vscode.Uri) => { try { await vscode.workspace.fs.stat(uri); return true; } catch { return false; } };
const beside = (uri: vscode.Uri, name: string) => vscode.Uri.joinPath(uri, '..', name);

/** The files that belong to a page's: its code-behind, styles and script. */
export async function partsOf(uri: vscode.Uri): Promise<vscode.Uri[]> {
  const all = ['.cs', '.css', '.js'].map((e) => uri.with({ path: uri.path + e }));
  const there = await Promise.all(all.map(exists));
  return all.filter((_, i) => there[i]);
}

/** What's wrong with a new name, or undefined. A page's file name is its C# class. */
export async function nameProblem(uri: vscode.Uri, typed: string): Promise<string | undefined> {
  const name = typed.trim().replace(/\.razor$/i, '');
  if (!name) { return 'Type a name.'; }
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(name)) { return 'Use a C# name, like InvoiceList: letters and digits, starting with a capital letter.'; }
  const now = path.basename(uri.path, '.razor');
  if (name.toLowerCase() !== now.toLowerCase() && await exists(beside(uri, `${name}.razor`))) { return `${name}.razor is already in this folder.`; }
  return undefined;
}

/** "a", "a and b", "a, b and c". */
const list = (all: string[], and = 'and') => (all.length > 1 ? `${all.slice(0, -1).join(', ')} ${and} ${all[all.length - 1]}` : all[0] ?? '');

/**
 * Renames the file through VS Code, so the C# extension updates the code with it. Undefined when VS Code couldn't, else
 * the page's files that kept the old name (the C# extension renames its code and styles).
 */
export async function renameFile(uri: vscode.Uri, name: string): Promise<vscode.Uri[] | undefined> {
  const parts = await partsOf(uri);
  const edit = new vscode.WorkspaceEdit();
  edit.renameFile(uri, beside(uri, `${name}.razor`));
  const unsaved = new Set(vscode.workspace.textDocuments.filter((d) => d.isDirty).map((d) => d.uri.toString()));
  for (const p of [uri, ...parts]) {
    if (unsaved.has(p.toString())) { unsaved.add(beside(uri, name + path.basename(p.path).slice(path.basename(uri.path, ".razor").length)).toString()); }
  }
  if (!await vscode.workspace.applyEdit(edit, { isRefactoring: true })) { return undefined; }
  // The files the C# extension changed are left unsaved, and a build or the running app would still see the old name.
  // One that already had edits of the person's own stays unsaved.
  for (const d of vscode.workspace.textDocuments.filter((x) => x.isDirty && !x.isUntitled && !unsaved.has(x.uri.toString()))) { await d.save(); }
  const still = await Promise.all(parts.map(exists));
  return parts.filter((_, i) => still[i]);
}

/** Rename File…: asks for the name (`to` skips the question, for the tests). */
export async function renamePage(route: Route, build: () => unknown, to?: string) {
  const csharp = vscode.extensions.getExtension<{ initializationFinished?: () => Promise<void> }>(CSHARP);
  if (!csharp) {
    const pick = await vscode.window.showInformationMessage('Renaming a page needs the C# extension, which updates the code that uses the page’s name.', 'Install C# Extension');
    if (pick) { await vscode.commands.executeCommand('workbench.extensions.installExtension', CSHARP); }
    return;
  }
  const now = path.basename(route.uri.path, '.razor');
  const typed = to ?? await vscode.window.showInputBox({
    title: 'Rename File', value: now, ignoreFocusOut: true,
    prompt: `The page stays at ${plainAddress(route.template || '/')}. Code that uses its name is updated.`,
    validateInput: (v) => nameProblem(route.uri, v),
  });
  const name = typed?.trim().replace(/\.razor$/i, '');
  if (!name || name === now || await nameProblem(route.uri, name)) { return; }
  const left = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `Renaming ${now}.razor…` }, async () => {
    // Before it has read the app, the C# extension has nothing to update, and only the .razor file would move.
    const api = await csharp.activate();
    await Promise.race([api?.initializationFinished?.(), new Promise((r) => setTimeout(r, 60_000))]);
    return renameFile(route.uri, name);
  });
  if (!left) {
    void vscode.window.showErrorMessage(`VS Code couldn’t rename ${now}.razor. Check that the file isn’t read-only, then try again.`);
  } else if (left.length) {
    const old = left.map((p) => path.basename(p.path));
    void vscode.window.showWarningMessage(`${list(old)} kept the old name. Rename ${list(old.map((f) => `${f} to ${name}${f.slice(now.length)}`))}, then build the app.`, 'Build the App')
      .then((b) => b && build());
  }
}

/**
 * Delete File…: the page's file and the ones that belong to it, to the Recycle Bin, after asking. `links`: what in the
 * app links to the page (undefined when izzy couldn't say); `show` lists them.
 */
export async function deletePage(route: Route, links: LinkPlace[] | undefined, show: () => Promise<void>) {
  const parts = await partsOf(route.uri);
  const files = [route.uri, ...parts];
  const file = path.basename(route.uri.path);
  const text = Buffer.from(await vscode.workspace.fs.readFile(route.uri)).toString('utf8');
  const at = routesIn(route.uri, text).map((r) => plainAddress(r.template));
  const bin = process.platform === 'win32' ? 'Recycle Bin' : 'Trash';
  const names = parts.map((p) => path.basename(p.path));
  const sure = links?.filter((l) => l.sure !== false).length ?? 0, maybe = (links?.length ?? 0) - sure;
  const inFiles = [...new Set((links ?? []).map((l) => path.basename(l.path)))];
  const more = inFiles.length - 4;
  const where = more > 0 ? `${inFiles.slice(0, 4).join(', ')} and ${more} more ${more === 1 ? 'file' : 'files'}` : list(inFiles);
  const stops = sure ? `${sure} ${sure === 1 ? 'link' : 'links'} to ${list(at)} will stop working` : '';
  const may = !maybe ? '' : sure ? `${maybe} more ${maybe === 1 ? 'place' : 'places'} may link to ${at.length > 1 ? 'them' : 'it'}` : `${maybe} ${maybe === 1 ? 'place' : 'places'} may link to ${list(at)}`;
  const linked = !links ? `Any links to ${list(at)} in your app will stop working.`
    : !links.length ? `izzy found no links to ${list(at, 'or')} in your app.`
      : `${[stops, may].filter(Boolean).join(', and ')}. Look in ${where}.`;
  const go = await vscode.window.showWarningMessage(`Delete ${file}?`, {
    modal: true,
    detail: `${names.length ? `${list(names)} will be deleted too. ` : ''}You can restore ${files.length > 1 ? 'the files' : 'the file'} from the ${bin}.\n\n${linked}`,
  }, 'Delete File', ...(links?.length ? ['Show Links'] : []));
  if (go === 'Show Links') { return show(); }
  if (!go) { return; }
  for (const f of files) {
    try { await vscode.workspace.fs.delete(f, { useTrash: true }); } catch (e) {
      void vscode.window.showErrorMessage(`VS Code couldn’t delete ${path.basename(f.path)}: ${(e as Error).message.replace(/\.$/, '')}. Check the file in the Explorer, then try again.`);
      return;
    }
  }
}
