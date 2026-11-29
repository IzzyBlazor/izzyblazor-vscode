// The settings form, drawn from `izzy describe --json` (a JSON Schema). Short forms are native
// Quick Pick steps; items with many settings open the panel form in formPanel.ts.
import * as vscode from 'vscode';
import { ItemDescription, SettingSchema, settingLabel } from './cli';
import { hasPro, Plan } from './account';
import { testHooks } from './testHooks';

export type Values = Record<string, string | boolean | number>;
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
  const r = await input(ctx, name, schema);
  if (r === BACK || r === CANCEL) { return r; }
  if (r !== '') { ctx.values[name] = schema.type === 'integer' ? Number(r) : r; }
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
    if (v === '') { return undefined; } // empty = the default
    if (schema.type === 'integer' && !/^-?\d+$/.test(v)) { return 'Enter a whole number.'; }
    if (schema.pattern && !new RegExp(schema.pattern).test(v)) { return `This doesn’t match the required format (${schema.pattern}).`; }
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
