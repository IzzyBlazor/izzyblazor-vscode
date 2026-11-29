// The settings form, drawn from `izzy describe --json` (a JSON Schema). Short forms are native
// Quick Pick steps; items with many settings open the panel form in formPanel.ts.
import * as vscode from 'vscode';
import { ItemDescription, SettingSchema, settingLabel } from './cli';
import { hasPro, Plan } from './account';
import { testHooks } from './testHooks';

export type Values = Record<string, string | boolean | number | string[]>;
const BACK = Symbol('back');
const CANCEL = Symbol('cancel');
const SKIP = Symbol('skip');
type StepResult = void | typeof BACK | typeof CANCEL | typeof SKIP;

export interface FormOptions {
  title: string;
  plan: Plan;
  /** Steps a command puts before the item's settings, such as a project name and folder for New App. */
  before?: Step[];
  /** Values already known (for example a model name picked from the explorer). */
  initial?: Values;
}

export type Step = (ctx: StepContext) => Promise<StepResult>;
export interface StepContext { values: Values; step: number; total: number; title: string; }

/** The types a component parameter is offered, before the app's own (its type parameters, its models). */
export const PARAMETER_TYPES = ['string', 'int', 'bool', 'decimal', 'double', 'DateTime', 'DateOnly', 'Guid', 'List<string>', 'EventCallback', 'RenderFragment'];
const PARAM_NAME = '[A-Z][A-Za-z0-9_]*';

/**
 * Stopgap for hand-off item 27: izzy's list of component parameters (`--parameter`) says only "a list of text".
 * Marks it as izzy is asked to, so the form asks for each one's name and type apart, with types to choose from.
 */
export function markParameterLists(props: Record<string, SettingSchema>, models: string[]) {
  for (const s of Object.values(props)) {
    const marked = s.items?.['x-format'] === 'parameter';
    if (s.type !== 'array' || !(marked || s['x-option'] === 'parameter')) { continue; }
    // The app's models join izzy's types either way, as a group of their own.
    const common = s.items?.['x-suggestions'] ?? PARAMETER_TYPES;
    s.items = { type: 'string', 'x-format': 'parameter', 'x-suggestions': common, 'x-app-types': models.filter((m) => !common.includes(m)) };
    if (!marked) { s.description = 'A [Parameter] property for each. Its type is string unless you choose another.'; }
  }
}

/** The types a parameter is offered, in groups with a heading each: the type parameters, the usual types, the app's models. */
export function parameterTypeGroups(items: SettingSchema['items'], typeParams: string[] = []): { heading: string; types: string[] }[] {
  return [
    { heading: 'Type parameters', types: typeParams.flatMap((t) => [t, `List<${t}>`, `IEnumerable<${t}>`, `EventCallback<${t}>`]) },
    { heading: 'Common types', types: items?.['x-suggestions'] ?? PARAMETER_TYPES },
    { heading: 'Your app\u2019s models', types: items?.['x-app-types'] ?? [] },
  ].filter((g) => g.types.length);
}

/** A parameter entry as its two parts: "Items:List<TItem>" is Items and List<TItem>; a name alone is a string. */
export function splitParameter(entry: string): { name: string; type: string } {
  const i = entry.indexOf(':');
  return i < 0 ? { name: entry.trim(), type: 'string' } : { name: entry.slice(0, i).trim(), type: entry.slice(i + 1).trim() || 'string' };
}
/** The entry izzy takes: the name alone for a string. */
export const joinParameter = (name: string, type: string) => (type.trim() && type.trim() !== 'string' ? `${name.trim()}:${type.trim()}` : name.trim());

/** Visible settings, important ones first, in schema order otherwise. */
export function visibleSettings(desc: ItemDescription): [string, SettingSchema][] {
  const all = Object.entries(desc.parameters.properties).filter(([, s]) => !s['x-hidden']);
  return [...all.filter(([, s]) => s['x-priority'] === 'important'), ...all.filter(([, s]) => s['x-priority'] !== 'important')];
}

export function useQuickPick(desc: ItemDescription): boolean {
  const style = vscode.workspace.getConfiguration('izzyblazor').get<string>('formStyle', 'auto');
  if (style !== 'auto') { return style === 'quickPick'; }
  return visibleSettings(desc).length <= 4;
}

/**
 * Collects settings with Quick Pick steps. Returns undefined when cancelled.
 * Important settings get a step each; the rest sit behind a "More settings" choice so the
 * common path is two or three steps.
 */
export async function collectWithQuickPick(desc: ItemDescription, opts: FormOptions): Promise<Values | undefined> {
  if (testHooks.form) { return testHooks.form({ kind: 'quickPick', desc, initial: opts.initial }); }
  const values: Values = { ...(opts.initial ?? {}) };
  const settings = visibleSettings(desc).filter(([name]) => !(name in values));
  const important = settings.filter(([, s]) => s['x-priority'] === 'important');
  const more = settings.filter(([, s]) => s['x-priority'] !== 'important');

  const steps: Step[] = [...(opts.before ?? [])];
  for (const [name, schema] of important) { steps.push((ctx) => askSetting(ctx, desc, name, schema, opts.plan)); }

  let showMore = false;
  if (more.length) {
    steps.push(async (ctx) => {
      const r = await pick(ctx, [
        { label: 'Use the defaults for the rest', id: 'no' },
        { label: `Change more settings (${more.length})`, id: 'yes', detail: more.map(([n, sch]) => settingLabel(n, sch)).join(', ') },
      ], 'More settings');
      if (r === BACK || r === CANCEL) { return r; }
      showMore = r.id === 'yes';
    });
    for (const [name, schema] of more) {
      steps.push((ctx) => (showMore ? askSetting(ctx, desc, name, schema, opts.plan) : Promise.resolve(SKIP)));
    }
  }

  let i = 0, dir = 1;
  while (i < steps.length) {
    const total = showMore ? steps.length : steps.length - more.length;
    const r = await steps[i]({ values, step: Math.min(i + 1, total), total, title: opts.title });
    if (r === CANCEL) { return undefined; }
    if (r === SKIP) { i = Math.max(0, i + dir); continue; }
    if (r === BACK) { dir = -1; i = Math.max(0, i - 1); continue; }
    dir = 1;
    i++;
  }
  return values;
}

async function askSetting(ctx: StepContext, desc: ItemDescription, name: string, schema: SettingSchema, plan: Plan): Promise<StepResult> {
  const fallback = schema.default;
  if (schema.enum) {
    const pro = new Set(desc.proChoices?.[name] ?? []);
    const r = await pick(ctx, schema.enum.map((v) => ({
      label: v,
      id: v,
      description: [v === fallback ? 'Default' : '', pro.has(v) ? (!hasPro(plan) ? 'Pro' : plan === 'preview' ? 'Pro preview' : '') : ''].filter(Boolean).join(' · ') || undefined,
      picked: v === (ctx.values[name] ?? fallback),
    })), settingLabel(name, schema), schema.description);
    if (r === BACK || r === CANCEL) { return r; }
    if (pro.has(r.id) && !hasPro(plan)) {
      // Gate on the choice, not the item: show it, explain it, keep the form open.
      await vscode.commands.executeCommand('izzy.showGate', 'pro', `${settingLabel(name, schema)}: ${r.id}`);
      return askSetting(ctx, desc, name, schema, plan);
    }
    ctx.values[name] = r.id;
    return;
  }
  if (schema.type === 'boolean') {
    const r = await pick(ctx, [
      { label: 'Yes', id: 'true', description: fallback === true ? 'Default' : undefined },
      { label: 'No', id: 'false', description: fallback === false ? 'Default' : undefined },
    ], settingLabel(name, schema), schema.description);
    if (r === BACK || r === CANCEL) { return r; }
    ctx.values[name] = r.id === 'true';
    return;
  }
  if (schema.type === 'array') {
    // A component's type parameters, already answered, join the types its parameters are offered.
    const tp = Object.entries(desc.parameters.properties).find(([, s]) => s['x-option'] === 'typeparam')?.[0];
    const typeParams = tp ? String(ctx.values[tp] ?? '').split(',').map((t) => t.trim()).filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) : [];
    return askList(ctx, name, schema, typeParams);
  }
  const r = await input(ctx, name, schema);
  if (r === BACK || r === CANCEL) { return r; }
  if (r !== '') { ctx.values[name] = schema.type === 'integer' ? Number(r) : r; }
}

/** A list setting: the entries so far, Add… for another, an entry picked to remove it, Continue when done. */
async function askList(ctx: StepContext, name: string, schema: SettingSchema, typeParams: string[]): Promise<StepResult> {
  const label = settingLabel(name, schema);
  const one = label.replace(/s$/, '');
  const params = schema.items?.['x-format'] === 'parameter';
  const entries = Array.isArray(ctx.values[name]) ? [...(ctx.values[name] as string[])] : [];
  for (;;) {
    const r = await pick(ctx, [
      { label: entries.length ? 'Continue' : `Continue Without ${label}`, id: 'done', description: entries.length ? `${entries.length} ${entries.length === 1 ? one.toLowerCase() : label.toLowerCase()}` : undefined },
      { label: `$(add) Add ${one}\u2026`, id: 'add' },
      ...entries.map((e, i) => {
        const p = splitParameter(e);
        return { label: params ? p.name : e, id: `remove:${i}`, description: params ? `${p.type} \u00b7 Pick to remove` : 'Pick to remove' };
      }),
    ], label, schema.description);
    if (r === BACK || r === CANCEL) { return r; }
    if (r.id === 'done') { ctx.values[name] = entries; return; }
    if (r.id === 'add') {
      const v = await (params ? askParameter(ctx, name, one, schema, typeParams) : input(ctx, name, { ...schema, type: 'string' }, (x) => (x.trim() ? undefined : `Type the ${one.toLowerCase()}, or press Escape.`)));
      if (v === CANCEL) { return CANCEL; }
      if (v !== BACK) { entries.push(v.trim()); }
      continue;
    }
    entries.splice(Number(r.id.slice(7)), 1);
  }
}

/** A component parameter: its name, then its type from the suggestions or typed. */
async function askParameter(ctx: StepContext, name: string, one: string, schema: SettingSchema, typeParams: string[]): Promise<string | typeof BACK | typeof CANCEL> {
  const n = await input(ctx, name, { type: 'string', title: `${one} name`, description: 'Such as Title or Items.' },
    (x) => (new RegExp(`^${PARAM_NAME}$`).test(x.trim()) ? undefined : 'Use a name like Title: letters and digits, starting with a capital letter.'));
  if (n === BACK || n === CANCEL) { return n; }
  const t = await pick(ctx, [
    ...parameterTypeGroups(schema.items, typeParams).flatMap((g) => [
      { label: g.heading, id: '', kind: vscode.QuickPickItemKind.Separator },
      ...g.types.map((x) => ({ label: x, id: x, picked: x === 'string' })),
    ]),
    { label: '', id: '', kind: vscode.QuickPickItemKind.Separator },
    { label: 'Another Type\u2026', id: '' },
  ], `${n.trim()}: type`);
  if (t === BACK || t === CANCEL) { return t; }
  let type = t.id;
  if (!type) {
    const typed = await input(ctx, name, { type: 'string', title: `${n.trim()}: type`, description: 'A C# type, such as Dictionary<string, int>.' }, (x) => (x.trim() ? undefined : 'Type a C# type, or press Escape.'));
    if (typed === BACK || typed === CANCEL) { return typed; }
    type = typed;
  }
  return joinParameter(n, type);
}

/** A plain text step for command-specific questions (project name, route, ...). */
export function textStep(name: string, prompt: string, validate?: (v: string) => string | undefined, value?: string): Step {
  return async (ctx) => {
    const r = await input(ctx, name, { type: 'string', description: prompt }, validate, value);
    if (r === BACK || r === CANCEL) { return r; }
    ctx.values[name] = r;
  };
}

/** A choice step for command-specific questions. */
export function choiceStep(name: string, prompt: string, choices: (vscode.QuickPickItem & { id: string })[]): Step {
  return async (ctx) => {
    const r = await pick(ctx, choices, name, prompt);
    if (r === BACK || r === CANCEL) { return r; }
    ctx.values[name] = r.id;
  };
}

function pick<T extends vscode.QuickPickItem & { id: string }>(ctx: StepContext, items: T[], name: string, help?: string): Promise<T | typeof BACK | typeof CANCEL> {
  const qp = vscode.window.createQuickPick<T>();
  qp.title = ctx.title;
  qp.step = ctx.step;
  qp.totalSteps = ctx.total;
  qp.placeholder = help ? `${name}: ${help}` : name; // the catalog's description, word for word
  qp.items = items;
  qp.activeItems = items.filter((i) => i.picked);
  qp.buttons = ctx.step > 1 ? [vscode.QuickInputButtons.Back] : [];
  qp.ignoreFocusOut = true;
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: T | typeof BACK | typeof CANCEL) => { if (!settled) { settled = true; resolve(v); qp.hide(); } };
    qp.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(BACK));
    qp.onDidAccept(() => qp.selectedItems[0] && done(qp.selectedItems[0]));
    qp.onDidHide(() => { done(CANCEL); qp.dispose(); });
    qp.show();
  });
}

function input(ctx: StepContext, name: string, schema: SettingSchema, validate?: (v: string) => string | undefined, value?: string): Promise<string | typeof BACK | typeof CANCEL> {
  const box = vscode.window.createInputBox();
  box.title = ctx.title;
  box.step = ctx.step;
  box.totalSteps = ctx.total;
  const label = settingLabel(name, schema);
  box.prompt = schema.description ? `${label}: ${schema.description}` : label;
  const fallback = schema.default !== undefined ? String(schema.default) : '';
  box.placeholder = fallback ? `${fallback} (default)` : undefined;
  box.value = value ?? (ctx.values[name] !== undefined ? String(ctx.values[name]) : '');
  box.buttons = ctx.step > 1 ? [vscode.QuickInputButtons.Back] : [];
  box.ignoreFocusOut = true;
  const check = (v: string): string | undefined => {
    if (validate) { return validate(v); }
    if (v === '') { return schema['x-required'] ? `${label} is required.` : undefined; } // empty = the default
    if (schema.type === 'integer' && !/^-?\d+$/.test(v)) { return 'Enter a whole number.'; }
    if (schema.pattern && !new RegExp(`^(?:${schema.pattern})$`).test(v)) { return `This doesn’t match the required format (${schema.pattern}).`; }
    return undefined;
  };
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: string | typeof BACK | typeof CANCEL) => { if (!settled) { settled = true; resolve(v); box.hide(); } };
    box.onDidChangeValue((v) => { box.validationMessage = check(v); });
    box.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(BACK));
    box.onDidAccept(() => { const err = check(box.value); if (err) { box.validationMessage = err; } else { done(box.value); } });
    box.onDidHide(() => { done(CANCEL); box.dispose(); });
    box.show();
  });
}
