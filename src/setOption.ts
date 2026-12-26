// Native ways into a component's options, beside the Properties view:
// - Set Option… in the light bulb menu (Ctrl+. on a tag): search every option, pick one, set its value.
//   Keyboard-first and screen-reader friendly, through VS Code's own Quick Pick.
// - A hover on a component's tag name: what it is, and links to change its options.
// Both use the same `izzy inspect` and `izzy set` as the Properties view.
import * as vscode from 'vscode';
import { Account, handleCliError } from './account';
import { CliError, ItemDescription, Izzy, kebab, SettingSchema, settingLabel } from './cli';
import { applyToBuffer, ComponentData, iconsUsed, where } from './components';
import { iconPicks, iconValue, IconLists } from './iconList';
import { choiceEntries, ChoiceEntry, choicesFor } from './inspector';
import { tagAt } from './markup';
import { pickProject, ProjectInfo } from './project';

const SETTABLE = ['bool', 'enum', 'string', 'number', 'icon'];

/** The component tag at an offset: its name and where its `<` is. Closing tags and HTML elements don't count. */
function componentTag(doc: vscode.TextDocument, offset: number): { name: string; start: number } | undefined {
  const text = doc.getText();
  // On the "<" itself, or just inside the name, count it as that tag.
  const t = tagAt(text, offset) ?? (text[offset] === '<' ? tagAt(text, offset + 1) : undefined);
  if (!t || text[t.start + 1] === '/' || !/^[A-Z]/.test(t.name)) { return undefined; }
  return { name: t.name, start: t.start };
}

async function describe(componentData: ComponentData, doc: vscode.TextDocument, name: string): Promise<ItemDescription | undefined> {
  const project = await pickProject({ requireIzzy: true, uri: doc.uri, quiet: true });
  if (!project) { return undefined; }
  const catalog = await componentData.get(project).catch(() => undefined);
  return catalog?.components.find((c) => c.name === name || c.id === name);
}

export class TagActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.RefactorRewrite];

  provideCodeActions(doc: vscode.TextDocument, range: vscode.Range): vscode.CodeAction[] {
    const tag = componentTag(doc, doc.offsetAt(range.start));
    if (!tag) { return []; }
    const set = new vscode.CodeAction(`Set an Option on ${tag.name}…`, vscode.CodeActionKind.RefactorRewrite);
    set.command = { command: 'izzy.setOption', title: set.title, arguments: [doc.uri, tag.start + 1] };
    const show = new vscode.CodeAction(`Show ${tag.name} in Properties`, vscode.CodeActionKind.Empty);
    show.command = { command: 'izzy.inspect', title: show.title };
    return [set, show];
  }
}

export class TagHover implements vscode.HoverProvider {
  constructor(private readonly componentData: ComponentData) {}

  async provideHover(doc: vscode.TextDocument, pos: vscode.Position): Promise<vscode.Hover | undefined> {
    const offset = doc.offsetAt(pos);
    const tag = componentTag(doc, offset);
    // Only over the tag's name, so hovers on attributes and values stay the Razor tools'.
    if (!tag || offset > tag.start + 1 + tag.name.length) { return undefined; }
    const desc = await describe(this.componentData, doc, tag.name);
    if (!desc) { return undefined; }
    const md = new vscode.MarkdownString(undefined, true);
    md.isTrusted = { enabledCommands: ['izzy.setOption', 'izzy.inspect', 'izzy.openItem'] };
    md.appendMarkdown(`**${desc.name}**`);
    if (desc.summary) { md.appendMarkdown(` — ${desc.summary}`); }
    const args = encodeURIComponent(JSON.stringify([doc.uri.toString(), tag.start + 1]));
    md.appendMarkdown(`\n\n[$(edit) Set an Option…](command:izzy.setOption?${args} "Choose an option and its value")   [$(list-flat) Properties](command:izzy.inspect "Show all its options")`);
    const start = doc.positionAt(tag.start + 1);
    return new vscode.Hover(md, new vscode.Range(start, start.translate(0, tag.name.length)));
  }
}

/**
 * The Quick Pick for an Accent or Color option: the Properties view's list (`choiceEntries`), with its headings as
 * separators. Default resets the option when the tag sets it; the value the tag has is marked and changes nothing.
 */
export function choicePicks(entries: ChoiceEntry[], isSet: boolean): ChoicePick[] {
  return entries.map((e, i): ChoicePick => {
    if (e.heading) { return { label: e.label, kind: vscode.QuickPickItemKind.Separator, v: '' }; }
    if (i === 0) { return isSet ? { label: `$(discard) Reset to ${e.label}`, v: '' } : { label: e.label, description: 'current', v: '', current: true }; }
    return { label: e.label, description: e.selected ? 'current' : undefined, v: e.value, current: e.selected };
  });
}
type ChoicePick = vscode.QuickPickItem & { v: string; current?: boolean };

/** Set Option…: an option from a searchable list, then its value; applied to the open buffer through `izzy set`. */
export async function setOption(izzy: Izzy, account: Account, componentData: ComponentData, iconLists: IconLists, uriArg?: vscode.Uri | string, offsetArg?: number,
  colorGroups?: (project: ProjectInfo) => Promise<Map<string, string>>) {
  const uri = typeof uriArg === 'string' ? vscode.Uri.parse(uriArg) : uriArg;
  const editor = uri ? vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === uri.toString()) ?? await vscode.window.showTextDocument(uri)
    : vscode.window.activeTextEditor;
  if (!editor) { return; }
  const doc = editor.document;
  const tag = componentTag(doc, offsetArg ?? doc.offsetAt(editor.selection.active));
  if (!tag) { void vscode.window.showInformationMessage('Put the cursor in a component’s tag, then try again.'); return; }
  const project = await pickProject({ requireIzzy: true, uri: doc.uri });
  if (!project) { return; }
  const at = doc.positionAt(tag.start + 1);
  const { file, line, col } = where(project, doc, at);

  let inspection, catalog;
  try {
    [inspection, catalog] = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `Reading ${tag.name}` },
      () => Promise.all([izzy.inspect(file, line, col, doc.getText(), project.root.fsPath), componentData.get(project)]));
  } catch (e) {
    await handleCliError(account, e);
    return;
  }
  const desc = catalog.components.find((c) => c.name === inspection.component || c.id === inspection.component);
  if (!desc) { void vscode.window.showInformationMessage(`This version of IzzyBlazor has no options for ${inspection.component}.`); return; }
  const byParam = new Map(inspection.attributes.filter((a) => a.parameter).map((a) => [a.parameter!, a]));
  const fallback = (p: SettingSchema) => (p['x-default'] === 'computed' ? 'Automatic' : p['x-default'] ?? (p.default !== undefined ? String(p.default) : ''));

  // 1. The option: the ones the tag sets first, then the rest; typing searches names and descriptions.
  type OptionPick = vscode.QuickPickItem & { name?: string; schema?: SettingSchema };
  // An Accent or Color option is settable from izzy's choices, as in the Properties view.
  const entries = Object.entries(desc.parameters.properties).filter(([, p]) => !p['x-hidden'] && (SETTABLE.includes(p['x-kind'] ?? '') || !!choicesFor(inspection, p)));
  const item = ([n, p]: [string, SettingSchema]): OptionPick => {
    const attr = byParam.get(n);
    return {
      label: settingLabel(n, p),
      description: attr ? `= ${attr.written}` : fallback(p) ? `default: ${fallback(p)}` : undefined,
      detail: p.description,
      name: n, schema: p,
    };
  };
  const set = entries.filter(([n]) => byParam.has(n)), unset = entries.filter(([n]) => !byParam.has(n));
  const picks: OptionPick[] = [
    ...(set.length ? [{ label: 'Set on this tag', kind: vscode.QuickPickItemKind.Separator }, ...set.map(item)] : []),
    ...(unset.length ? [{ label: 'Other options', kind: vscode.QuickPickItemKind.Separator }, ...unset.map(item)] : []),
  ];
  const option = await vscode.window.showQuickPick(picks, { title: `${desc.name}: set an option`, placeHolder: 'Type to find an option', matchOnDescription: true, matchOnDetail: true });
  if (!option?.name || !option.schema) { return; }
  const p = option.schema, n = option.name;
  const current = byParam.get(n);
  const label = settingLabel(n, p);

  // 2. The value, the way VS Code asks for one: a list for choices, a box for text and numbers.
  const RESET = '\u0000reset';
  let value: string | undefined;
  const choices = choicesFor(inspection, p);
  if (choices) {
    const groups = await colorGroups?.(project).catch(() => undefined);
    const items = choicePicks(choiceEntries(choices.list, choices.type, current && !current.bound ? current.value ?? current.expression ?? '' : '', fallback(p), groups), !!current);
    const pick = await vscode.window.showQuickPick(items, { title: `${desc.name}: ${label}`, placeHolder: p.description, matchOnDescription: true });
    if (!pick || pick.current) { return; } // the value it has already
    value = pick.v === '' ? RESET : pick.v;
  } else if (p['x-kind'] === 'icon') {
    // izzy's icons with their pictures. An option that needs one (IconData, not IconData?) has no Reset.
    const [list, used] = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Reading the icons…' },
      () => Promise.all([iconLists.get(project), iconsUsed(project)]).catch((e: unknown) => { void handleCliError(account, e); return []; }));
    if (!list || !used) { return; }
    const items = iconPicks(list, used, iconValue(current), current && p['x-type']?.endsWith('?') ? (fallback(p) || 'None') : undefined);
    const pick = await vscode.window.showQuickPick(items, { title: `${desc.name}: ${label}`, placeHolder: `Search ${list.icons.length.toLocaleString('en-US')} icons by name or keyword`, matchOnDescription: true });
    if (!pick || pick.current) { return; }
    value = pick.v === '' ? RESET : pick.v;
  } else if (p['x-kind'] === 'bool' || p['x-kind'] === 'enum') {
    const choices = p['x-kind'] === 'bool' ? [['true', 'On'], ['false', 'Off']] : (p.enum ?? []).map((v) => [v, v]);
    const def = fallback(p);
    const items: (vscode.QuickPickItem & { v: string })[] = choices.map(([v, l]) => ({
      label: l, v,
      description: [current?.value?.toLowerCase() === v.toLowerCase() ? 'current' : '', def.toLowerCase() === v.toLowerCase() ? 'default' : ''].filter(Boolean).join(' · ') || undefined,
    }));
    if (current) { items.push({ label: '$(discard) Reset to default', v: RESET, description: def ? `(${def})` : undefined }); }
    value = (await vscode.window.showQuickPick(items, { title: `${desc.name}: ${label}`, placeHolder: p.description }))?.v;
  } else {
    value = await vscode.window.showInputBox({
      title: `${desc.name}: ${label}`,
      prompt: `${p.description ?? ''}${fallback(p) ? ` Leave empty to use the default (${fallback(p)}).` : ' Leave empty to remove it.'}`.trim(),
      value: current?.value ?? '',
      validateInput: (v) => (p['x-kind'] === 'number' && v.trim() && Number.isNaN(Number(v)) ? 'Enter a number.' : undefined),
    });
    if (value !== undefined && value.trim() === '') { value = RESET; }
  }
  if (value === undefined) { return; }

  // 3. Apply through izzy, to the buffer, so it can be undone.
  const flag = p['x-option'] ?? kebab(n);
  const flags = value === RESET ? ['--unset', flag] : [`--${flag}`, value];
  try {
    const version = doc.version;
    const cs = await izzy.set(file, line, col, flags, doc.getText(), project.root.fsPath);
    if (!(await applyToBuffer(doc, version, cs, project))) { void vscode.window.showWarningMessage('The page changed while izzy was working. Try again.'); return; }
    for (const w of cs.warnings) { void vscode.window.showWarningMessage(w); }
    vscode.window.setStatusBarMessage(`$(check) ${desc.name}: ${label} ${value === RESET ? 'reset to default' : `set to ${value}`}`, 3000);
  } catch (e) {
    if (e instanceof CliError && e.needsPro) { void vscode.commands.executeCommand('izzy.showGate', 'pro', 'Setting options from the editor'); return; }
    await handleCliError(account, e);
  }
}
