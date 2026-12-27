// The accessibility audit in the editor. A thin front end over `izzy audit [<path>] --run --json`:
// izzy starts the app, checks each page with axe-core at each width and scheme, stops the app and prints
// the results. One page at a time is open; with a free account it also has a verdict on each finding, tasks.md
// and a comparison with the last audit (--baseline). Pro (or its preview): the whole app in one run (--site).
//
// izzy can't trace a finding to a component and line yet, so findings attach to the page's own file, on
// its @page line, found by matching the page's address against the app's routes.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ContrastResult, contrastChecks, failingChecks, failText } from './contrast';
import { copyText, COPY_FEEDBACK_JS } from './copy';
import { Account, handleCliError, hasPro, labelsPro, isSignedIn, showGate } from './account';
import { CliError, Izzy, jsonIn, Persona, PreviewInfo } from './cli';
import { pageAccess, accessText } from './pages';
import { pickAccount } from './people';
import { tabIcon } from './icons';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { pickProject, ProjectInfo } from './project';
import { PRO } from './catalog';

const PRICING = 'https://izzyblazor.com/pricing';
const EXCLUDE = '**/{bin,obj,node_modules,.git}/**';

// ---------------------------------------------------------------- The JSON izzy prints

export interface AuditVerdict { is?: string; why?: string; confidence?: number | string; entry?: string; }
export interface AuditNode { id?: string; target?: string | string[]; html?: string; summary?: string; verdict?: AuditVerdict; new?: boolean; }
export interface AuditViolation { id: string; impact?: string; help: string; description?: string; helpUrl?: string; tags?: string[]; nodes: AuditNode[]; }
export interface AuditIncomplete { id: string; help?: string; count?: number; reasons?: Record<string, number>; nodes?: AuditNode[]; }
export interface AuditPage {
  url: string; width?: number; scheme?: string; title?: string; status?: number; error?: string;
  violations?: AuditViolation[]; incomplete?: AuditIncomplete[];
  /** Where the load ended (a sign-in page, for one that needs sign-in). */
  landed?: string;
  /** The page led to a sign-in page, so it wasn't checked (`audit.sign-in-required`). */
  signInRequired?: boolean;
  /** The account izzy signed in with can't open the page, so it wasn't checked. */
  accessDenied?: boolean;
  signInCommand?: string;
}
/** How the run was signed in: `as` is null after --login (a window), a name with --login sample. */
export interface AuditSignIn { as?: string | null; at?: string; kept?: boolean; }
export interface AuditResult {
  version?: string; at?: string; widths?: number[]; schemes?: string[]; pages?: AuditPage[];
  landed?: unknown;
  signIn?: AuditSignIn;
  /** The command izzy suggests for signing in: `izzy audit /deals --run --login sample` when the app has a sample user. */
  signInCommand?: string;
  warnings?: string[];
  baseline?: { file?: string; at?: string; new?: unknown; fixed?: unknown };
  /** With --out: the folder the report files went to, and their paths. */
  written?: { folder?: string; files?: string[] };
}

// ---------------------------------------------------------------- Routes

export interface Route { template: string; uri: vscode.Uri; line: number; }

/** Every @page route (and @attribute [Route("…")]) in the project's .razor files. */
export async function findRoutes(project: ProjectInfo): Promise<Route[]> {
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.razor'), EXCLUDE, 2000);
  const routes: Route[] = [];
  for (const uri of files) {
    routes.push(...routesIn(uri, await readText(uri)));
  }
  return routes.sort((a, b) => a.template.localeCompare(b.template));
}

export function routesIn(uri: vscode.Uri, text: string): Route[] {
  const out: Route[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const m = line.match(/^\s*@page\s+"([^"]*)"/) ?? line.match(/@attribute\s*\[\s*Route\s*\(\s*"([^"]*)"/);
    if (m) { out.push({ template: m[1] || '/', uri, line: i }); }
  });
  return out;
}

async function readText(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) { return open.getText(); }
  try { return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'); } catch { return ''; }
}

interface Param { name: string; optional: boolean; catchAll: boolean; }

/** The {parameters} in a route template, such as /orders/{id:int} or /docs/{*slug}. */
function params(template: string): Param[] {
  return [...template.matchAll(/\{(\*{0,2})([A-Za-z_]\w*)[^}]*?(\?)?\}/g)].map((m) => ({ name: m[2], catchAll: !!m[1], optional: !!m[3] || !!m[1] }));
}

/** A regular expression that matches the addresses a route template answers. */
function routeRegex(template: string): RegExp {
  const segments = template.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  let pattern = '';
  for (const seg of segments) {
    const p = seg.match(/^\{(\*{0,2})[A-Za-z_]\w*[^}]*?(\?)?\}$/);
    if (p && p[1]) { pattern += '(?:/.*)?'; }
    else if (p && p[2]) { pattern += '(?:/[^/]+)?'; }
    else if (p) { pattern += '/[^/]+'; }
    else { pattern += '/' + seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  }
  return new RegExp(`^${pattern || ''}/?$`, 'i');
}

/** The route (and so the file) an address belongs to; literal routes win over ones with parameters. */
export function matchRoute(address: string, routes: Route[]): Route | undefined {
  const p = normalizePath(address);
  const fits = routes.filter((r) => routeRegex(r.template).test(p));
  return fits.sort((a, b) => params(a.template).length - params(b.template).length)[0];
}

/**
 * The address for a route, its {parameters} filled in: asked for each one ('always', the last value offered), or
 * only for a required one with no value yet ('missing'). Values are remembered per route and parameter, and the
 * Preview's Follow editor uses them too. Undefined when the person cancels.
 */
export async function fillRoute(memento: vscode.Memento, template: string, title: string, ask: 'always' | 'missing'): Promise<string | undefined> {
  let address = template;
  for (const p of params(template)) {
    const key = `izzy.audit.param:${template}:${p.name}`;
    let value = memento.get<string>(key, '');
    if (ask === 'always' || (!p.optional && !value)) {
      const typed = await vscode.window.showInputBox({
        title,
        prompt: `Type a value for {${p.name}}${p.optional ? ', or leave it empty to skip it' : ''}.`,
        value,
        validateInput: (v) => (!p.optional && !v.trim() ? `${template} needs a value for {${p.name}}.` : undefined),
      });
      if (typed === undefined) { return undefined; }
      value = typed.trim();
      await memento.update(key, value);
    }
    address = address.replace(new RegExp(`\\{\\*{0,2}${p.name}[^}]*\\}`), encodeURI(value).replace(/%2F/gi, '/'));
  }
  return normalizePath(address.replace(/\/{2,}/g, '/'));
}

function normalizePath(p: string): string {
  let out = p.split(/[?#]/)[0] || '/';
  if (!out.startsWith('/')) { out = '/' + out; }
  if (out.length > 1) { out = out.replace(/\/+$/, ''); }
  return out;
}

/** The path part of a page's address (izzy prints full URLs on a port it chose). */
export function pathOf(url: string): string {
  try { return normalizePath(new URL(url).pathname); } catch { return normalizePath(url); }
}

// ---------------------------------------------------------------- Results, grouped for showing

/** One element a rule failed on, with the widths and schemes it failed at. */
export interface Element { key: string; node: AuditNode; where: string[]; isNew: boolean; }
export interface Finding { key: string; pagePath: string; violation: AuditViolation; elements: Element[]; isNew: boolean; }
export interface ManualCheck { id: string; help: string; count: number; reasons: Record<string, number>; nodes: AuditNode[]; }
export interface PageGroup {
  path: string; url: string; title?: string; at: string;
  /** Errors per width and scheme (a status of 400 or more, or an error message). */
  failed: string[];
  /** Every width and scheme the page was checked at. */
  variants: string[];
  findings: Finding[];
  manual: ManualCheck[];
  route?: Route;
  /** Not checked: the page needs sign-in, or the signed-in account can't open it. With izzy's sentence. */
  blocked?: { why: 'signIn' | 'denied'; error?: string; landed?: string };
  /** Audited signed in: as whom (empty when izzy doesn't know, after signing in in a window). */
  signedInAs?: string;
  /** Checked as someone through izzy's preview (`audit --as`): izzy's header value and the person's short name. */
  as?: Who;
  /** Skipped as `as`: who may open the page (in words), and izzy's people who may, to check it as instead. */
  allowed?: { needs: string; people: Who[] };
  /** The folder of the report the run that checked this page wrote (report.html, report.md, results.json, tasks.md). */
  report?: string;
}
/** Someone the audit checks pages as (`--as`): izzy's header value (`role:Viewer`) and the name shown ("Viewer"). */
export interface Who { as: string; name: string }
/** A page's row: the same address checked as two people is two rows. */
export const pageKey = (g: { path: string; as?: Who }) => g.as ? `${g.path}|${g.as.as}` : g.path;
/** A person's name as the Preview's menu shows it: a policy's own name, else izzy's. */
export const whoOf = (p: Persona): Who => ({ as: p.as, name: p.source === 'policy' ? p.as.replace(/^policy:/, '') : p.name });
/** The line under a person in Check As…, as the Preview's menu words it. */
function personaLine(p: Persona): string {
  if (p.as === 'me') { return 'As you, signed out or with the sign-in izzy keeps for audits'; }
  if (p.as === 'signed-out') { return 'A visitor'; }
  if (p.source === 'derived') { return p.user ? `Acts as ${p.user}` : 'A made-up person'; }
  if (p.source === 'policy') { return [p.name !== whoOf(p).name ? p.name : '', p.roles.join(', ')].filter(Boolean).join(' · '); }
  const claims = Object.entries(p.claims ?? {}).map(([k, v]) => `claim ${k}=${v}`);
  return ([p.roles.join(', '), ...claims].filter(Boolean).join(' + ') + (p.user ? ` · ${p.user}` : '')) || 'A made-up person';
}
export interface Fixed { pagePath: string; label: string; }

const IMPACT_ORDER: Record<string, number> = { critical: 0, serious: 1, moderate: 2, minor: 3 };

function variantLabel(p: AuditPage): string {
  return [p.width ? `${p.width} px` : undefined, p.scheme].filter(Boolean).join(' ');
}

/** Ids from the baseline's `new`: a list of node ids, or of nodes with ids. Counts give no ids. */
function idSet(value: unknown): Set<string> {
  const out = new Set<string>();
  if (Array.isArray(value)) {
    for (const v of value) {
      if (typeof v === 'string') { out.add(v); }
      else if (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string') { out.add((v as { id: string }).id); }
    }
  }
  return out;
}

/** Where an element failed: "every size and scheme" when it failed at all of them. */
export function whereText(where: string[], page: PageGroup): string {
  return where.length > 1 && where.length === (page.variants ?? []).length ? 'every size and scheme' : where.join(', ');
}

function targetText(t: AuditNode['target']): string {
  return Array.isArray(t) ? t.join(' › ') : (t ?? '');
}

/**
 * The view's header, shown while it's closed too: "3 problems · Nov 27", "No problems · Nov 27" (the newest page's
 * check), or a past audit's label instead of the date. Nothing before the first check.
 */
export function auditHeader(pages: PageGroup[], past?: string): string | undefined {
  if (!pages.length) { return undefined; }
  const total = pages.reduce((n, g) => n + g.findings.length, 0);
  const times = pages.map((g) => new Date(g.at).getTime()).filter((t) => !isNaN(t));
  const when = times.length ? new Date(Math.max(...times)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  return [past ?? '', total ? plural(total, 'problem') : 'No problems', past ? '' : when].filter(Boolean).join(' · ');
}

export function groupPages(result: AuditResult, routes: Route[], at: string, as?: Who): PageGroup[] {
  const newIds = idSet(result.baseline?.new);
  const groups = new Map<string, PageGroup>();
  for (const page of result.pages ?? []) {
    const p = pathOf(page.url);
    let g = groups.get(p);
    if (!g) {
      g = { path: p, url: page.url, title: page.title, at, failed: [], variants: [], findings: [], manual: [], route: matchRoute(p, routes), as };
      groups.set(p, g);
    }
    g.title ??= page.title;
    if (result.signIn) { g.signedInAs = result.signIn.as ?? ''; }
    const where = variantLabel(page);
    if (where && !g.variants.includes(where)) { g.variants.push(where); }
    if (page.signInRequired || page.accessDenied) {
      // Not checked: the sign-in page (or the access-denied one) isn't this page, so its findings aren't either.
      if (!g.blocked || (page.accessDenied && g.blocked.why === 'signIn')) {
        g.blocked = { why: page.accessDenied ? 'denied' : 'signIn', error: page.error, landed: page.landed };
      }
    } else if (page.error || (page.status ?? 200) >= 400) {
      g.failed.push(`${where}: ${page.error ?? `the page answered ${page.status}`}`);
    }
    for (const v of page.violations ?? []) {
      let f = g.findings.find((x) => x.violation.id === v.id);
      if (!f) {
        f = { key: `${pageKey(g)}#${v.id}`, pagePath: p, violation: { ...v, nodes: [] }, elements: [], isNew: false };
        g.findings.push(f);
      }
      for (const n of v.nodes ?? []) {
        const key = n.id ?? `${targetText(n.target)}|${n.html ?? ''}`;
        let el = f.elements.find((e) => e.key === key);
        if (!el) {
          // A new finding has "new": true on its node; older izzy listed ids in baseline.new.
          el = { key, node: n, where: [], isNew: n.new === true || (!!n.id && newIds.has(n.id)) };
          f.elements.push(el);
          f.violation.nodes.push(n);
        }
        if (where && !el.where.includes(where)) { el.where.push(where); }
        if (!el.node.verdict && n.verdict) { el.node = { ...el.node, verdict: n.verdict }; }
        if (el.isNew) { f.isNew = true; }
      }
    }
    for (const m of page.incomplete ?? []) {
      let c = g.manual.find((x) => x.id === m.id);
      if (!c) { c = { id: m.id, help: m.help ?? m.id, count: 0, reasons: {}, nodes: [] }; g.manual.push(c); }
      for (const n of m.nodes ?? []) {
        const key = n.id ?? `${targetText(n.target)}|${n.html ?? ''}`;
        c.nodes ??= [];
        if (!c.nodes.some((x) => (x.id ?? `${targetText(x.target)}|${x.html ?? ''}`) === key)) { c.nodes.push(n); }
      }
      c.count = Math.max(c.count, m.count ?? 0);
      for (const [r, n] of Object.entries(m.reasons ?? {})) { c.reasons[r] = Math.max(c.reasons[r] ?? 0, n); }
    }
  }
  for (const g of groups.values()) {
    g.findings.sort((a, b) => (IMPACT_ORDER[a.violation.impact ?? ''] ?? 9) - (IMPACT_ORDER[b.violation.impact ?? ''] ?? 9) || b.elements.length - a.elements.length);
  }
  return [...groups.values()];
}

/** What the baseline says was fixed, when it lists the findings rather than counting them. */
function fixedList(result: AuditResult): Fixed[] | number | undefined {
  const f = result.baseline?.fixed;
  if (typeof f === 'number') { return f; }
  if (!Array.isArray(f)) { return undefined; }
  return f.map((x) => {
    if (typeof x === 'string') { return { pagePath: '', label: x }; }
    const o = x as Record<string, unknown>;
    const label = String(o.help ?? o.rule ?? o.id ?? 'A finding');
    const target = targetText(o.target as AuditNode['target']);
    return { pagePath: o.url ? pathOf(String(o.url)) : '', label: target ? `${label} (${target})` : label };
  });
}

// ---------------------------------------------------------------- The Accessibility view

type Node =
  | { type: 'running'; label: string }
  | { type: 'theme'; result: ContrastResult; several: boolean }
  | { type: 'page'; page: PageGroup }
  | { type: 'finding'; finding: Finding; page: PageGroup }
  | { type: 'element'; element: Element; finding: Finding; page: PageGroup }
  | { type: 'failed'; text: string }
  | { type: 'blocked'; page: PageGroup }
  | { type: 'action'; action: SignInAction; page: PageGroup }
  | { type: 'checkAs'; who: Who | undefined }
  | { type: 'asAction'; who: Who | 'everyone'; page: PageGroup }
  | { type: 'manual'; page: PageGroup }
  | { type: 'manualRule'; check: ManualCheck }
  | { type: 'manualNode'; node: AuditNode }
  | { type: 'fixedGroup'; fixed: Fixed[] }
  | { type: 'fixed'; fixed: Fixed };

/** What can be done about a page that wasn't checked: sign in in a window, as the sample user, or sign out. */
type SignInAction = 'window' | 'sample' | 'signOut';

const IMPACT_ICON: Record<string, [string, string]> = {
  critical: ['error', 'problemsErrorIcon.foreground'],
  serious: ['warning', 'problemsWarningIcon.foreground'],
  moderate: ['info', 'problemsInfoIcon.foreground'],
  minor: ['circle-small', 'descriptionForeground'],
};

function actionLabel(action: SignInAction, page?: PageGroup): string {
  return action === 'sample' ? 'Sign In as the Sample User'
    : action === 'signOut' ? 'Sign Out'
      : page?.blocked?.why === 'denied' ? 'Sign In as Someone Else…' : 'Sign In…';
}

function plural(n: number, one: string, many = one + 's') { return `${n} ${n === 1 ? one : many}`; }

function verdictWord(v?: AuditVerdict): string | undefined {
  if (!v?.is) { return undefined; }
  return v.is.replace(/[-_]/g, ' ');
}

class AuditTree implements vscode.TreeDataProvider<Node> {
  private readonly emitter = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  constructor(private readonly audit: Audit) {}
  refresh() { this.emitter.fire(undefined); }

  getChildren(node?: Node): Node[] {
    const a = this.audit;
    if (!node) {
      const out: Node[] = [];
      if (a.running) { out.push({ type: 'running', label: a.running }); }
      // Who the next check is as (the board's "Check as [Viewer ▾]"), once there's something checked or someone picked.
      const who = a.checkingAs();
      if (a.pages.length || who) { out.push({ type: 'checkAs', who }); }
      // The theme's own contrast, as the Appearance page last measured it: one row for each app whose theme fails a check.
      const themes = contrastChecks.failing();
      out.push(...themes.map((result) => ({ type: 'theme' as const, result, several: themes.length > 1 })));
      out.push(...a.pages.map((page) => ({ type: 'page' as const, page })));
      if (Array.isArray(a.fixed) && a.fixed.length) { out.push({ type: 'fixedGroup', fixed: a.fixed }); }
      return out;
    }
    switch (node.type) {
      case 'page': {
        if (node.page.blocked && node.page.as) {
          // Skipped as someone: who may open it instead, and the page checked as each role.
          const people = node.page.allowed?.people ?? [];
          return [{ type: 'blocked', page: node.page }, ...people.map((who) => ({ type: 'asAction' as const, who, page: node.page })), { type: 'asAction', who: 'everyone', page: node.page }];
        }
        if (node.page.blocked) {
          return [{ type: 'blocked', page: node.page }, ...a.signInActions(node.page).map((action) => ({ type: 'action' as const, action, page: node.page }))];
        }
        const out: Node[] = node.page.failed.map((text) => ({ type: 'failed' as const, text }));
        out.push(...node.page.findings.map((finding) => ({ type: 'finding' as const, finding, page: node.page })));
        if (node.page.manual.length) { out.push({ type: 'manual', page: node.page }); }
        return out;
      }
      case 'finding': return node.finding.elements.map((element) => ({ type: 'element' as const, element, finding: node.finding, page: node.page }));
      case 'manual': return node.page.manual.map((check) => ({ type: 'manualRule' as const, check }));
      case 'manualRule': return (node.check.nodes ?? []).map((n) => ({ type: 'manualNode' as const, node: n }));
      case 'fixedGroup': return node.fixed.map((fixed) => ({ type: 'fixed' as const, fixed }));
      default: return [];
    }
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const C = vscode.TreeItemCollapsibleState;
    switch (node.type) {
      case 'running': {
        const item = new vscode.TreeItem(node.label, C.None);
        item.iconPath = new vscode.ThemeIcon('loading~spin');
        return item;
      }
      case 'theme': {
        const r = node.result, n = failingChecks(r), f = r.fails[0];
        const item = new vscode.TreeItem(`Theme: ${f.label} has too little contrast`, C.None);
        item.id = `audit#theme#${r.csproj}`;
        item.description = [node.several ? r.name : undefined, `${f.ratio.toFixed(1)}:1 in ${f.scheme}`, n > 1 ? `${n - 1} more ${n === 2 ? 'fails' : 'fail'}` : undefined].filter(Boolean).join(' · ');
        item.iconPath = new vscode.ThemeIcon('warning', new vscode.ThemeColor('problemsWarningIcon.foreground'));
        const tip = new vscode.MarkdownString();
        tip.appendMarkdown(`**The theme’s contrast**${node.several ? ` · ${r.name}` : ''}\n\n`);
        for (const x of r.fails) { tip.appendText(`${failText(x)}\n`); }
        tip.appendMarkdown(`\nThese were measured on izzy’s sample with your theme, ${new Date(r.at).toLocaleString()}. Every page uses these colors. To fix ${r.fails.length > 1 ? 'them' : 'it'}, choose another ${f.cause} on the Appearance page’s Theme tab.`);
        item.tooltip = tip;
        item.command = { command: 'izzy.editTheme', title: 'Open Appearance', arguments: [{ tab: 'theme', csproj: r.csproj }] };
        return item;
      }
      case 'checkAs': {
        const item = new vscode.TreeItem(`Check as ${node.who?.name ?? 'Me'}`, C.None);
        item.id = 'audit#checkAs';
        item.iconPath = new vscode.ThemeIcon('person');
        item.tooltip = node.who
          ? `The next check opens pages as ${node.who.name}, through izzy’s preview. Your own account isn’t used. Click to choose someone else.`
          : 'The next check opens pages as you: signed out, or with the sign-in izzy keeps for audits. Click to check them as someone else, such as a role.';
        item.command = { command: 'izzy.audit.checkAs', title: 'Check As…' };
        return item;
      }
      case 'asAction': {
        const everyone = node.who === 'everyone';
        const label = everyone ? 'Check as Each Role' : `Check as ${(node.who as Who).name}`;
        const item = new vscode.TreeItem(label, C.None);
        item.iconPath = new vscode.ThemeIcon(everyone ? 'organization' : 'person');
        item.tooltip = everyone ? `Check ${node.page.path} once as each role, one after another.` : `Check ${node.page.path} as ${(node.who as Who).name}, who may open it.`;
        item.command = everyone
          ? { command: 'izzy.audit.checkEveryone', title: label, arguments: [node.page.path] }
          : { command: 'izzy.audit.checkPageAs', title: label, arguments: [node.page.path, (node.who as Who).as, (node.who as Who).name] };
        return item;
      }
      case 'page': {
        const p = node.page;
        const n = p.findings.length;
        const item = new vscode.TreeItem(p.as ? `${p.path} as ${p.as.name}` : p.path, p.blocked ? C.Expanded : n || p.failed.length || p.manual.length ? (this.audit.pages.length === 1 ? C.Expanded : C.Collapsed) : C.None);
        item.id = `audit#${pageKey(p)}`;
        // One short result: the page's title, who it was checked as and when are in the tooltip.
        item.description = p.blocked && p.as ? 'not allowed' : p.blocked?.why === 'signIn' ? 'needs sign-in' : p.blocked ? 'can’t open it'
          : p.failed.length ? 'didn’t load' : n ? plural(n, 'problem') : 'no problems';
        item.iconPath = p.blocked ? new vscode.ThemeIcon('lock', new vscode.ThemeColor('problemsWarningIcon.foreground'))
          : new vscode.ThemeIcon(p.failed.length ? 'warning' : n ? 'browser' : 'pass',
            p.failed.length ? new vscode.ThemeColor('problemsWarningIcon.foreground') : n ? undefined : new vscode.ThemeColor('testing.iconPassed'));
        const tip = new vscode.MarkdownString();
        tip.appendMarkdown(`**${p.path}**${p.title ? ` · ${p.title}` : ''}\n\n`);
        tip.appendMarkdown(p.route ? `File: \`${vscode.workspace.asRelativePath(p.route.uri)}\`\n\n` : 'No .razor file in this app has a route for this address.\n\n');
        tip.appendMarkdown(p.blocked ? `Tried ${new Date(p.at).toLocaleString()}, not checked` : `Checked ${new Date(p.at).toLocaleString()}`);
        if (p.as) { tip.appendMarkdown(`, as ${p.as.name} through izzy’s preview`); }
        else if (p.signedInAs !== undefined && !p.blocked) { tip.appendMarkdown(p.signedInAs ? `, signed in as ${p.signedInAs}` : ', signed in'); }
        item.tooltip = tip;
        item.contextValue = (p.route ? 'auditPage:file' : 'auditPage') + (p.report ? ':report' : '');
        return item;
      }
      case 'finding': {
        const f = node.finding, v = f.violation;
        const item = new vscode.TreeItem(v.help, C.Collapsed);
        const [icon, color] = IMPACT_ICON[v.impact ?? ''] ?? ['circle-outline', 'descriptionForeground'];
        item.iconPath = new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
        const verdicts = f.elements.map((e) => verdictWord(e.node.verdict)).filter(Boolean) as string[];
        const verdict = verdicts.length && verdicts.every((x) => x === verdicts[0]) ? verdicts[0] : verdicts.length ? 'mixed verdicts' : undefined;
        item.description = [v.impact, plural(f.elements.length, 'element'), verdict, f.isNew ? 'New' : undefined].filter(Boolean).join(' · ');
        item.tooltip = `${v.help}${v.description ? `\n\n${v.description}` : ''}\n\nRule: ${v.id}`;
        item.command = { command: 'izzy.audit.showFinding', title: 'Show Details', arguments: [f.key] };
        item.contextValue = 'auditFinding';
        return item;
      }
      case 'element': {
        const e = node.element;
        const item = new vscode.TreeItem(targetText(e.node.target) || 'element', C.None);
        item.iconPath = new vscode.ThemeIcon('symbol-tag');
        item.description = [whereText(e.where, node.page), verdictWord(e.node.verdict), e.isNew ? 'New' : undefined].filter(Boolean).join(' · ');
        const tip = new vscode.MarkdownString();
        if (e.node.html) { tip.appendCodeblock(e.node.html, 'html'); }
        if (e.node.summary) { tip.appendText(`\n${e.node.summary}`); }
        if (e.node.verdict?.why) { tip.appendMarkdown(`\n\n**Verdict:** ${verdictWord(e.node.verdict)}. `); tip.appendText(e.node.verdict.why); }
        item.tooltip = tip;
        item.command = { command: 'izzy.audit.showFinding', title: 'Show Details', arguments: [node.finding.key, e.key] };
        item.contextValue = 'auditElement';
        return item;
      }
      case 'failed': {
        const item = new vscode.TreeItem(node.text, C.None);
        item.iconPath = new vscode.ThemeIcon('warning', new vscode.ThemeColor('problemsWarningIcon.foreground'));
        item.tooltip = node.text;
        return item;
      }
      case 'blocked': {
        const b = node.page.blocked!;
        if (node.page.as) {
          const allowed = node.page.allowed;
          const item = new vscode.TreeItem(`${node.page.as.name} can’t open this page, so it wasn’t checked`, C.None);
          item.iconPath = new vscode.ThemeIcon('info');
          item.description = allowed ? `${allowed.needs} may open it` : undefined;
          item.tooltip = [allowed ? `${allowed.needs} may open ${node.page.path}.${allowed.people.length ? ' Check it as one of them, or as each role.' : ' Check it as each role.'}` : undefined,
            b.landed ? `The check ended up at ${b.landed}.` : undefined].filter(Boolean).join('\n\n') || undefined;
          return item;
        }
        const item = new vscode.TreeItem(b.why === 'signIn' ? 'This page needs sign-in, so it wasn’t checked' : 'The account can’t open this page, so it wasn’t checked', C.None);
        item.iconPath = new vscode.ThemeIcon('info');
        item.tooltip = [b.error, b.landed ? `The check ended up at ${b.landed}.` : undefined].filter(Boolean).join('\n\n') || undefined;
        return item;
      }
      case 'action': {
        const label = actionLabel(node.action, node.page);
        const item = new vscode.TreeItem(label, C.None);
        item.iconPath = new vscode.ThemeIcon(node.action === 'signOut' ? 'sign-out' : node.action === 'sample' ? 'person' : 'sign-in');
        item.tooltip = node.action === 'window' ? 'Open a window on your app and sign in there as you usually do. The window closes by itself and the page is checked. The sign-in is kept for later audits of this app.'
          : node.action === 'sample' ? 'Sign in as the app kit’s sample user, with no window, and check the page.'
            : 'Forget the sign-in kept for audits of this app.';
        item.command = node.action === 'signOut'
          ? { command: 'izzy.audit.signOut', title: label }
          : { command: 'izzy.audit.signIn', title: label, arguments: [node.page.path, node.action] };
        return item;
      }
      case 'manual': {
        const n = node.page.manual.reduce((s, c) => s + (c.count || 1), 0);
        const item = new vscode.TreeItem('Needs a person to check', C.Collapsed);
        item.iconPath = new vscode.ThemeIcon('eye');
        item.description = plural(n, 'element');
        item.tooltip = 'The checker couldn’t decide on these elements, for example contrast over an image or a gradient. They aren’t counted as problems.';
        return item;
      }
      case 'manualRule': {
        const c = node.check;
        const item = new vscode.TreeItem(c.help, c.nodes?.length ? C.Collapsed : C.None);
        item.iconPath = new vscode.ThemeIcon('circle-outline');
        item.description = c.count ? plural(c.count, 'element') : undefined;
        const reasons = Object.entries(c.reasons).map(([r, n]) => `• ${r} (${n})`).join('\n');
        item.tooltip = `${c.help}\n\nRule: ${c.id}${reasons ? `\n\n${reasons}` : ''}`;
        return item;
      }
      case 'manualNode': {
        // One element to check: its selector, and what axe couldn't decide about it.
        const n = node.node;
        const item = new vscode.TreeItem(targetText(n.target) || 'An element', C.None);
        item.iconPath = new vscode.ThemeIcon('symbol-misc');
        const first = (n.summary ?? '').split('\n').map((l) => l.trim()).filter(Boolean).find((l) => !/^(fix|check) (any|all)/i.test(l));
        item.description = first;
        const tip = new vscode.MarkdownString();
        if (n.summary) { tip.appendText(n.summary.trim()); }
        if (n.html) { tip.appendCodeblock(n.html, 'html'); }
        item.tooltip = tip;
        return item;
      }
      case 'fixedGroup': {
        const item = new vscode.TreeItem('Fixed since the last audit', C.Collapsed);
        item.iconPath = new vscode.ThemeIcon('pass', new vscode.ThemeColor('testing.iconPassed'));
        item.description = String(node.fixed.length);
        return item;
      }
      case 'fixed': {
        const item = new vscode.TreeItem(node.fixed.label, C.None);
        item.iconPath = new vscode.ThemeIcon('check');
        item.description = node.fixed.pagePath || undefined;
        return item;
      }
    }
  }
}

// ---------------------------------------------------------------- The audit

interface Saved { project: string; pages: PageGroup[]; report?: string; scopes: Record<string, string>; }

export class Audit implements vscode.Disposable {
  pages: PageGroup[] = [];
  fixed: Fixed[] | number | undefined;
  running: string | undefined;
  /** The folder of the last run's report.md / results.json / tasks.md. */
  report: vscode.Uri | undefined;
  private project: ProjectInfo | undefined;
  /** The last results.json for each scope (a path, or 'site'), for --baseline. */
  private scopes: Record<string, string> = {};
  private routes = new Map<string, Route[]>();
  private lastRun: { project: ProjectInfo; paths: string[]; site: boolean; as?: Who } | undefined;
  /** izzy's `preview --json` for the app last read: who pages can be checked as. */
  private preview: { root: string; info: PreviewInfo } | undefined;
  /** The app has a sample user izzy can sign in as (its kit names one), and a sign-in is kept for its audits. */
  private signInState = { sample: false, kept: false };
  private readonly tree = new AuditTree(this);
  private readonly view: vscode.TreeView<Node>;
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('izzy-audit');
  private readonly disposables: vscode.Disposable[] = [];
  private panel: vscode.WebviewPanel | undefined;
  /** Set while a past run is shown: its label, and the latest results to go back to. */
  private past: { label: string; latest: { pages: PageGroup[]; fixed: Fixed[] | number | undefined; report: vscode.Uri | undefined } } | undefined;

  constructor(private readonly context: vscode.ExtensionContext, private readonly izzy: Izzy, private readonly account: Account) {
    this.view = vscode.window.createTreeView('izzy.accessibility', { treeDataProvider: this.tree, showCollapseAll: false });
    this.disposables.push(this.view, this.diagnostics, contrastChecks.onDidChange(() => this.tree.refresh()));
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.razor');
    let timer: NodeJS.Timeout | undefined;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => void this.refreshRoutes(), 800); };
    this.disposables.push(watcher, watcher.onDidCreate(later), watcher.onDidDelete(later), watcher.onDidChange(later),
      vscode.workspace.onDidSaveTextDocument((d) => { if (d.uri.path.endsWith('.razor')) { later(); } }));
    this.restore();
    void this.refreshRoutes();
  }

  dispose() { this.disposables.forEach((d) => d.dispose()); this.panel?.dispose(); }
  /** The view's rows (the tests read them). */
  get treeData(): vscode.TreeDataProvider<unknown> { return this.tree as vscode.TreeDataProvider<unknown>; }

  // ---- Routes and the Check Page Accessibility context key

  private async refreshRoutes() {
    const { findProjects } = await import('./project');
    const projects = (await findProjects()).filter((p) => p.izzyVersion);
    this.routes.clear();
    for (const p of projects) { this.routes.set(p.root.fsPath, await findRoutes(p)); }
    const files = [...new Set([...this.routes.values()].flat().map((r) => r.uri.fsPath))];
    void vscode.commands.executeCommand('setContext', 'izzy.routableFiles', files);
    // Pages restored from last time may have moved.
    let moved = false;
    for (const g of this.pages) {
      const r = matchRoute(g.path, this.routesFor(this.project));
      if (r?.uri.fsPath !== g.route?.uri.fsPath || r?.line !== g.route?.line) { g.route = r; moved = true; }
    }
    if (moved) { this.publish(); }
  }

  private routesFor(project: ProjectInfo | undefined): Route[] {
    return project ? this.routes.get(project.root.fsPath) ?? [] : [];
  }

  private async routesOf(project: ProjectInfo): Promise<Route[]> {
    if (!this.routes.has(project.root.fsPath)) { this.routes.set(project.root.fsPath, await findRoutes(project)); }
    return this.routes.get(project.root.fsPath)!;
  }

  // ---- Starting an audit

  /** Run Audit from the sidebar or the Command Palette: pick a page, type a path, or the whole app. */
  async pick(projectArg?: ProjectInfo) {
    const project = projectArg ?? (await pickProject({ requireIzzy: true }));
    if (!project) { return; }
    const routes = await this.routesOf(project);
    const active = vscode.window.activeTextEditor?.document.uri;
    const recent = this.context.workspaceState.get<string[]>(`izzy.audit.recent:${project.root.fsPath}`, []);

    type Pick = vscode.QuickPickItem & { run?: () => Promise<unknown> };
    const rel = (u: vscode.Uri) => vscode.workspace.asRelativePath(u, false);
    const routeItem = (r: Route, description?: string): Pick => ({
      label: r.template, description: description ?? rel(r.uri),
      run: () => this.fromRoute(project, r),
    });
    const items: Pick[] = [];
    const here = active ? routes.filter((r) => r.uri.toString() === active.toString()) : [];
    if (here.length) { items.push({ label: 'This page', kind: vscode.QuickPickItemKind.Separator }, ...here.map((r) => routeItem(r, `${rel(r.uri)} · open in the editor`))); }
    const recentItems = recent.filter((p) => !here.some((r) => r.template === p)).slice(0, 5);
    if (recentItems.length) {
      items.push({ label: 'Recent', kind: vscode.QuickPickItemKind.Separator },
        ...recentItems.map((p) => ({ label: p, description: matchRoute(p, routes) ? rel(matchRoute(p, routes)!.uri) : undefined, run: () => this.start(project, [p], false) })));
    }
    items.push({ label: 'Pages in this app', kind: vscode.QuickPickItemKind.Separator }, ...routes.map((r) => routeItem(r)));
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator }, this.wholeAppItem(project));

    const qp = vscode.window.createQuickPick<Pick>();
    qp.title = 'Accessibility Audit';
    qp.placeholder = 'Choose a page, or type a path such as /orders/5';
    qp.matchOnDescription = true;
    qp.items = items;
    const typed = (value: string): Pick | undefined => {
      const v = value.trim();
      if (!v || routes.some((r) => r.template.toLowerCase() === v.toLowerCase()) || /\{/.test(v)) { return undefined; }
      const p = normalizePath(v);
      const r = matchRoute(p, routes);
      return { label: `$(arrow-right) Audit ${p}`, description: r ? rel(r.uri) : 'no page in this app has this route', alwaysShow: true, run: () => this.start(project, [p], false) };
    };
    qp.onDidChangeValue((v) => {
      const t = typed(v);
      qp.items = t ? [t, ...items] : items;
    });
    const choice = await new Promise<Pick | undefined>((resolve) => {
      qp.onDidAccept(() => { resolve(qp.selectedItems[0]); qp.hide(); });
      qp.onDidHide(() => resolve(undefined));
      qp.show();
    });
    qp.dispose();
    await choice?.run?.();
  }

  private wholeAppItem(project: ProjectInfo): vscode.QuickPickItem & { run: () => Promise<void> } {
    const plan = this.account.state.plan;
    return {
      label: '$(globe) Whole App',
      description: labelsPro(plan) ? PRO : undefined,
      detail: 'izzy checks every page the app links to or lists in its sitemap.',
      run: async () => {
        if (!hasPro(plan) && plan !== 'unknown') { await showGate(this.account, 'pro', { id: 'audit', name: 'Auditing the whole app', kind: 'recipe' } as never); return; }
        await this.start(project, [], true);
      },
    };
  }

  /** Check Page Accessibility: from the editor, its title bar or the Explorer. */
  async auditFile(uri?: vscode.Uri) {
    uri ??= vscode.window.activeTextEditor?.document.uri;
    if (!uri) { return this.pick(); }
    const project = await pickProject({ requireIzzy: true, uri });
    if (!project) { return; }
    const routes = routesIn(uri, await readText(uri));
    if (!routes.length) {
      void vscode.window.showInformationMessage('This component has no @page route, so it can’t be opened on its own. Check a page that uses it instead.', 'Choose a Page')
        .then((c) => c && this.pick(project));
      return;
    }
    let route = routes[0];
    if (routes.length > 1) {
      const pick = await vscode.window.showQuickPick(routes.map((r) => ({ label: r.template, route: r })), { title: 'Check Page Accessibility', placeHolder: 'This page has several routes. Which one?' });
      if (!pick) { return; }
      route = pick.route;
    }
    await this.fromRoute(project, route);
  }

  /** A Site Map row's page: the address of the row, with no question when its file has several. */
  async auditRoute(route: Route) {
    const project = await pickProject({ requireIzzy: true, uri: route.uri });
    if (project) { await this.fromRoute(project, route); }
  }

  /** Fills in a route's parameters (remembering the last values), then audits it. */
  private async fromRoute(project: ProjectInfo, route: Route) {
    const address = await fillRoute(this.context.workspaceState, route.template, `Audit ${route.template}`, 'always');
    if (address === undefined) { return; }

    const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === route.uri.toString());
    if (doc?.isDirty) {
      const c = await vscode.window.showWarningMessage(`${path.basename(route.uri.fsPath)} has unsaved changes. The audit builds and runs the saved app.`, 'Save and Audit', 'Audit Anyway');
      if (!c) { return; }
      if (c === 'Save and Audit') { await doc.save(); }
    }
    await this.start(project, [address], false);
  }

  // ---- Signing in, for pages that need it

  /** What the view offers under a page that wasn't checked. */
  signInActions(page: PageGroup): SignInAction[] {
    if (!page.blocked) { return []; }
    if (page.blocked.why === 'denied') { return this.signInState.kept ? ['window', 'signOut'] : ['window']; }
    return this.signInState.sample ? ['sample', 'window'] : ['window'];
  }

  /**
   * Whether the app's kit has a sample user (izzy's suggested command says `--login sample`, or
   * `.izzy/items.json` names the CRM kit), and whether izzy keeps a sign-in for it (`.izzy/login.json`).
   */
  private async refreshSignIn(project: ProjectInfo, result?: AuditResult) {
    const commands = [result?.signInCommand, ...(result?.pages ?? []).map((p) => p.signInCommand)].filter(Boolean) as string[];
    let sample = commands.some((c) => /--login\s+sample\b/.test(c));
    if (!sample) {
      try {
        const items = JSON.parse((await readText(vscode.Uri.joinPath(project.root, '.izzy', 'items.json'))).replace(/^﻿/, '')) as { items?: { id?: string }[] };
        sample = (items.items ?? []).some((i) => i.id === 'crm');
      } catch { /* no record of items */ }
    }
    const kept = await vscode.workspace.fs.stat(vscode.Uri.joinPath(project.root, '.izzy', 'login.json')).then(() => true, () => false);
    this.signInState = { sample, kept };
    void vscode.commands.executeCommand('setContext', 'izzy.audit.signedIn', kept);
    this.tree.refresh();
  }

  /** Sign In… / Sign In as the Sample User: audits the page again, signed in. With no page, the last run's. */
  async signIn(pagePath?: string, how: 'window' | 'sample' = 'window') {
    const project = this.project ?? (await pickProject({ requireIzzy: true }));
    if (!project) { return; }
    const paths = pagePath ? [pagePath] : this.lastRun?.paths ?? this.pages.filter((p) => p.blocked).map((p) => p.path);
    if (!paths.length) { return this.pick(project); }
    await this.start(project, paths, !pagePath && !!this.lastRun?.site, how);
  }

  /** Sign Out: izzy forgets the sign-in it keeps for this app's audits. */
  async signOut() {
    const project = this.project ?? (await pickProject({ requireIzzy: true }));
    if (!project) { return; }
    const captured = await this.izzy.capture(['audit', '--logout'], { cwd: project.root.fsPath });
    await this.refreshSignIn(project);
    if (captured.code !== 0) {
      const c = await vscode.window.showErrorMessage('izzy couldn’t sign out. The log has the details.', 'Show Log');
      if (c) { void vscode.commands.executeCommand('izzy.showOutput'); }
      return;
    }
    void vscode.window.showInformationMessage(`izzy no longer signs in to ${project.name} for audits. Later audits check pages as a visitor who isn’t signed in.`);
  }

  async rerun() {
    if (this.lastRun) { await this.start(this.lastRun.project, this.lastRun.paths, this.lastRun.site, undefined, { as: this.lastRun.as ?? null }); }
    else { await this.pick(); }
  }

  async rerunPage(node?: Node) {
    const project = this.project ?? (await pickProject({ requireIzzy: true }));
    if (project && node?.type === 'page') { await this.start(project, [node.page.path], false, undefined, { as: node.page.as ?? null }); }
  }

  // ---- Checking as someone (izzy's preview people, `audit --as`)

  /** Who the next check is as, for the app shown: undefined is you. */
  checkingAs(project = this.project): Who | undefined {
    return project ? this.context.workspaceState.get<Who>(`izzy.audit.as:${project.root.fsPath}`) : undefined;
  }

  private async setCheckingAs(project: ProjectInfo, who: Who | undefined) {
    await this.context.workspaceState.update(`izzy.audit.as:${project.root.fsPath}`, who);
    this.tree.refresh();
  }

  /** izzy's people for the app, read fresh (the accounts and .izzy/preview.json change outside the extension). */
  private async readPeople(project: ProjectInfo): Promise<PreviewInfo | undefined> {
    try {
      const info = await vscode.window.withProgress({ location: { viewId: 'izzy.accessibility' } },
        () => this.izzy.json<PreviewInfo>(['preview', '--project', project.csproj.fsPath], { cwd: project.root.fsPath }));
      this.preview = { root: project.root.fsPath, info };
      return info;
    } catch (e) {
      const c = await vscode.window.showErrorMessage('izzy couldn’t list who to check your app’s pages as. The IzzyBlazor log has the details.', 'Show Log');
      if (c) { void vscode.commands.executeCommand('izzy.showOutput'); }
      return undefined;
    }
  }

  /**
   * Whether pages can be checked as someone else: the app has sign-in and izzy's preview piece. When not, says so,
   * with the way to it (Settings › Sign-in, where the piece is added and reviewed).
   */
  private async canCheckAs(project: ProjectInfo, info: PreviewInfo): Promise<boolean> {
    if (info.warningsDetail?.some((w) => w.id === 'preview-no-login')) {
      const c = await vscode.window.showInformationMessage(`${project.name} has no sign-in, so every visitor sees the same pages. There’s no one else to check them as.`, 'Add Individual Accounts…');
      if (c) { void vscode.commands.executeCommand('izzy.configure', { id: 'auth' }); }
      return false;
    }
    if (!info.installed) {
      const c = await vscode.window.showInformationMessage(`izzy’s preview piece isn’t in ${project.name}’s Program.cs yet, so the audit can only check pages as you. Add it on the Settings page’s Sign-in tab.`, 'Add to Program.cs…');
      if (c) { void vscode.commands.executeCommand('izzy.configure', { id: 'auth', way: 'people' }); }
      return false;
    }
    return true;
  }

  /** Check As…: the view's Check as row and its title menu. Picking someone checks the last pages again as them. */
  async checkAs() {
    const project = this.project ?? (await pickProject({ requireIzzy: true }));
    if (!project) { return; }
    const info = await this.readPeople(project);
    if (!info) { return; }
    const current = this.checkingAs(project)?.as ?? 'me';
    type Pick = vscode.QuickPickItem & { who?: Who | 'everyone' | 'add' | 'account' };
    const items: Pick[] = [];
    for (const [source, title] of [['builtin', 'Built-in'], ['derived', 'Roles'], ['policy', 'Policies · someone who has it'], ['custom', 'Your own']] as const) {
      const list = info.personas.filter((p) => p.source === source);
      if (!list.length) { continue; }
      items.push({ label: title, kind: vscode.QuickPickItemKind.Separator });
      for (const p of list) {
        const who = whoOf(p);
        items.push({ label: `${p.as === current ? '$(check)' : '$(blank)'} ${who.name}`, description: personaLine(p), who });
      }
    }
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator },
      ...(info.accounts ? [{ label: '$(account) An Account…', description: 'One of your app’s accounts', who: 'account' as const }] : []),
      { label: '$(organization) Each Role', description: 'Each page once as each role, one after another', who: 'everyone' },
      { label: '$(add) Add a Person to Check As…', who: 'add' });
    const pick = await vscode.window.showQuickPick(items, { title: 'Check Accessibility As', placeHolder: 'Who should the audit open pages as?' });
    if (!pick?.who) { return; }
    if (pick.who === 'add') { void vscode.commands.executeCommand('izzy.configure', { id: 'auth', way: 'people' }); return; }
    const paths = this.lastRun?.project.root.fsPath === project.root.fsPath ? this.lastRun.paths : [...new Set(this.pages.map((g) => g.path))];
    if (pick.who === 'everyone') {
      if (!paths.length) { return this.pick(project); }
      await this.checkEveryone(paths, project);
      return;
    }
    let picked: Who;
    if (pick.who === 'account') {
      const p = await pickAccount(this.izzy, project, 'Check Accessibility As an Account', current);
      if (!p) { return; }
      picked = whoOf(p);
    } else { picked = pick.who; }
    const who = picked.as === 'me' ? undefined : picked;
    if (who && !(await this.canCheckAs(project, info))) { return; }
    await this.setCheckingAs(project, who);
    if (paths.length && !this.lastRun?.site) { await this.start(project, paths, false, undefined, { as: who ?? null }); }
  }

  /** A skipped page's Check as <someone> who may open it. */
  async checkPageAs(pagePath: string, as: string, name: string) {
    const project = this.project ?? (await pickProject({ requireIzzy: true }));
    if (project) { await this.start(project, [pagePath], false, undefined, { as: { as, name } }); }
  }

  /**
   * Check as Each Role: the pages once as each of izzy's role people, one run after another, then one message
   * for them all. From a skipped page, the view's Check As… and the Preview's person menu.
   */
  async checkEveryone(pathsArg?: string[] | string, projectArg?: ProjectInfo) {
    const project = projectArg ?? this.project ?? (await pickProject({ requireIzzy: true }));
    if (!project) { return; }
    const paths = typeof pathsArg === 'string' ? [pathsArg] : pathsArg?.length ? pathsArg : this.lastRun?.paths ?? [];
    if (!paths.length) { return this.pick(project); }
    const info = await this.readPeople(project);
    if (!info || !(await this.canCheckAs(project, info))) { return; }
    const people = info.personas.filter((p) => p.source === 'derived').map(whoOf);
    if (!people.length) {
      void vscode.window.showInformationMessage(`${project.name} has no roles yet, so there’s no one to check ${paths.join(', ')} as. Give a policy or an account a role first.`);
      return;
    }
    const done: { who: Who; groups: PageGroup[] }[] = [];
    for (const who of people) {
      const groups = await this.start(project, paths, false, undefined, { as: who, quiet: true, of: `${done.length + 1} of ${people.length}` });
      if (!groups) { break; }
      done.push({ who, groups });
    }
    if (!done.length) { return; }
    const what = paths.length === 1 ? paths[0] : plural(paths.length, 'page');
    const parts = done.map(({ who, groups }) => {
      const problems = groups.reduce((s, g) => s + g.findings.length, 0);
      return `${who.name}: ${groups.every((g) => g.blocked) ? 'not allowed' : problems ? plural(problems, 'problem') : 'no problems'}`;
    });
    const stopped = done.length < people.length ? ` The checks stopped after ${plural(done.length, 'role')}.` : '';
    const reports = done.filter(({ groups }) => groups[0]?.report).map(({ who, groups }) => ({ who, folder: groups[0].report! }));
    const c = await vscode.window.showInformationMessage(`izzy checked ${what} as ${plural(done.length, 'role')}. ${parts.join('; ')}.${stopped}`,
      ...(done.some(({ groups }) => groups.some((g) => g.findings.length)) ? ['Show Problems'] : []), ...(reports.length ? ['Open Report…'] : []));
    if (c === 'Show Problems') { void vscode.commands.executeCommand('workbench.actions.view.problems'); }
    if (c === 'Open Report…') {
      // One report per role: each run wrote its own.
      const pick = reports.length === 1 ? reports[0] : await vscode.window.showQuickPick(reports.map((r) => ({ label: r.who.name, description: vscode.workspace.asRelativePath(r.folder), ...r })), { title: 'Open the Report For' });
      if (pick) { await this.openReport(undefined, vscode.Uri.file(pick.folder)); }
    }
  }

  /** Who may open a page skipped as someone, read from its file, and izzy's people who may: to check it as them instead. */
  private async allowedFor(g: PageGroup, project: ProjectInfo): Promise<PageGroup['allowed']> {
    if (!g.route) { return undefined; }
    const access = pageAccess(g.route.uri.fsPath, await readText(g.route.uri), project.root.fsPath);
    if (access.kind === 'everyone') { return undefined; }
    const people = this.preview?.root === project.root.fsPath ? this.preview.info.personas : [];
    const derived = people.filter((p) => p.source === 'derived');
    const may = access.kind === 'policy' ? people.filter((p) => p.source === 'policy' && p.as.toLowerCase() === `policy:${access.policy}`.toLowerCase())
      : access.kind === 'roles' ? derived.filter((p) => p.roles.some((r) => access.roles.includes(r)))
        : derived.slice(0, 1);
    return { needs: accessText(access), people: may.map(whoOf).filter((w) => w.as !== g.as?.as).slice(0, 3) };
  }

  // ---- Running

  /**
   * Runs izzy's audit. `opts.as`: the person to check as (null: you; left out: the app's Check as). `quiet`: no message
   * at the end (Check as Each Role says one for all). Returns the pages checked, or undefined when nothing was.
   */
  async start(project: ProjectInfo, paths: string[], site: boolean, signIn?: 'window' | 'sample', opts: { as?: Who | null; quiet?: boolean; of?: string } = {}): Promise<PageGroup[] | undefined> {
    if (this.running) {
      void vscode.window.showInformationMessage('An audit is already running.');
      return undefined;
    }
    // Signing in is as you; else the person asked for, or the one picked in the view.
    const as = signIn ? undefined : opts.as === undefined ? this.checkingAs(project) : opts.as ?? undefined;
    if (as && this.preview?.root !== project.root.fsPath) { await this.readPeople(project); }
    // A free account's one-page audit has verdicts, tasks.md and the comparison; the whole app needs Pro.
    const extras = site ? hasPro(this.account.state.plan) : isSignedIn(this.account.state.plan);
    const scope = (site ? 'site' : paths.join(' ')) + (as ? `|${as.as}` : '');
    const what = site ? 'the whole app' : paths.join(', ');
    const asWhom = as ? ` as ${as.name}${opts.of ? ` (${opts.of})` : ''}` : '';
    // --json alone writes no files: --out names the folder for report.md, results.json and tasks.md.
    const out = path.join(project.root.fsPath, '.izzy', 'audit', new Date().toISOString().replace(/[:.]/g, '-').replace(/-\d{3}Z$/, 'Z'));
    const signInArgs = signIn === 'sample' ? ['--login', 'sample'] : signIn ? ['--login'] : [];
    const args = ['audit', ...paths, '--run', ...(site ? ['--site'] : []), ...signInArgs, ...(as ? ['--as', as.as] : []), '--project', project.csproj.fsPath, '--json', '--out', out];
    // report.html has a picture of each element.
    const baseline = this.scopes[scope] ? ['--baseline', this.scopes[scope]] : [];
    const proArgs = extras ? ['--format', 'md,json,tasks,html', ...baseline] : [];
    this.lastRun = { project, paths, site, as };
    if (this.past) { this.backToLatest(); }
    if (!site) {
      const key = `izzy.audit.recent:${project.root.fsPath}`;
      const recent = this.context.workspaceState.get<string[]>(key, []);
      void this.context.workspaceState.update(key, [...paths, ...recent.filter((p) => !paths.includes(p))].slice(0, 10));
    }
    const started = Date.now();
    this.running = signIn === 'window' ? `Signing in to audit ${what}…` : signIn ? `Auditing ${what} as the sample user…` : `Auditing ${what}${asWhom}…`;
    this.tree.refresh();
    void vscode.commands.executeCommand('izzy.accessibility.focus');

    try {
      const captured = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification, cancellable: true,
          title: signIn === 'window' ? `Auditing ${what}: sign in to your app in the window izzy opens` : signIn ? `Auditing ${what} as the sample user` : `Auditing ${what}${asWhom}`,
        },
        async (progress, token) => {
          // izzy's instructions for the sign-in window come on stderr, so they show here while it's open.
          const onLine = (line: string) => progress.report({ message: line.replace(/^\W+\s*/, '') });
          return this.izzy.capture([...args, ...proArgs], { cwd: project.root.fsPath, token, onLine });
        },
      );
      // izzy has finished: stop the spinner now, before any message that waits to be closed.
      this.running = undefined;
      this.tree.refresh();
      if (captured.cancelled) { void vscode.window.showInformationMessage('Audit stopped.'); return undefined; }

      let result: AuditResult | undefined;
      // The run's progress and any notices can surround the JSON on stdout.
      result = jsonIn(captured.stdout.replace(/^\uFEFF/, ''))?.value as AuditResult | undefined;
      if (!result?.pages) {
        const message = captured.stderr.trim().split('\n').filter(Boolean).pop() ?? `izzy exited with code ${captured.code}.`;
        if (!site && paths.some((p) => p !== '/') && /unrecognized|unexpected argument|unknown (option|argument)/i.test(captured.stderr)) {
          const c = await vscode.window.showErrorMessage('This version of izzy can check only the home page. Update izzy, or check the home page.', 'Update izzy', 'Show Log');
          if (c === 'Update izzy') { void vscode.commands.executeCommand('izzy.installCli'); }
          if (c === 'Show Log') { void vscode.commands.executeCommand('izzy.showOutput'); }
          return;
        }
        if (await this.buildFailed(captured.stderr, project)) { return undefined; }
        if (as && captured.code === 1) {
          // The app didn't say it was previewed (izzy's piece missing or misplaced), or it refused the person.
          const c = await vscode.window.showErrorMessage(`izzy couldn’t check ${what} as ${as.name}, so nothing was checked. ${message}`, 'Check as Me', 'Show Log');
          if (c === 'Check as Me') { await this.setCheckingAs(project, undefined); return this.start(project, paths, site, undefined, { as: null }); }
          if (c === 'Show Log') { void vscode.commands.executeCommand('izzy.showOutput'); }
          return undefined;
        }
        if (signIn && captured.code === 1) {
          // The sample user: no such kit, a setting missing, or the form refused. The window: closed, or 15 minutes went by.
          const c = signIn === 'sample'
            ? await vscode.window.showErrorMessage(`izzy couldn’t sign in as the sample user, so nothing was checked. ${message}`, 'Sign In…', 'Show Log')
            : await vscode.window.showWarningMessage('Sign-in didn’t finish, so nothing was checked. The window was closed, or 15 minutes went by.', 'Try Again', 'Show Log');
          if (c === 'Sign In…' || c === 'Try Again') { await this.start(project, paths, site, 'window'); }
          if (c === 'Show Log') { void vscode.commands.executeCommand('izzy.showOutput'); }
          return undefined;
        }
        if (await handleCliError(this.account, new CliError(captured.code, message, captured.stderr))) { return this.start(project, paths, site, signIn, opts); }
        return undefined;
      }

      const at = result.at ?? new Date().toISOString();
      const routes = await this.routesOf(project);
      const groups = groupPages(result, routes, at, as);
      for (const g of groups) { if (g.blocked && g.as) { g.allowed = await this.allowedFor(g, project); } }
      // A new run replaces the pages it covered, as the same person, and keeps the others (page by page adds up).
      const fresh = new Set(groups.map(pageKey));
      this.pages = [...groups, ...(this.project?.root.fsPath === project.root.fsPath ? this.pages.filter((p) => !fresh.has(pageKey(p))) : [])];
      this.project = project;
      this.fixed = fixedList(result);
      this.report = await this.reportFolder(project, result, started);
      for (const g of groups) { g.report = this.report?.fsPath; }
      if (this.report) { this.scopes[scope] = vscode.Uri.joinPath(this.report, 'results.json').fsPath; }
      await this.refreshSignIn(project, result);
      this.publish();
      this.save();
      // Don't wait on the message: it only settles when it's closed, which may be never.
      if (!opts.quiet) { void this.announce(groups, result); }
      return groups;
    } finally {
      this.running = undefined;
      this.tree.refresh();
    }
  }

  /**
   * The app didn't build, so nothing was checked. izzy passes on dotnet's errors
   * (`Home.razor(10,10): error RZ1035: …`): name the first one and offer to go to it.
   */
  private async buildFailed(stderr: string, project: ProjectInfo): Promise<boolean> {
    const errors = [...stderr.matchAll(/^\s*(.+?)\((\d+),(\d+)(?:,\d+,\d+)?\)\s*:\s*error\s+(\w+)\s*:\s*(.+?)(?:\s+\[[^\]]+\])?\s*$/gm)]
      .map((m) => ({ file: path.isAbsolute(m[1]) ? m[1] : path.join(project.root.fsPath, m[1]), line: Number(m[2]) - 1, col: Number(m[3]) - 1, code: m[4], text: m[5] }));
    const unique = errors.filter((e, i) => errors.findIndex((x) => x.file === e.file && x.line === e.line && x.code === e.code) === i);
    if (!unique.length) { return false; }
    const first = unique[0];
    const more = unique.length > 1 ? ` (and ${plural(unique.length - 1, 'more error')})` : '';
    const choice = await vscode.window.showErrorMessage(
      `The app didn’t build, so nothing was checked. ${path.basename(first.file)}, line ${first.line + 1}: ${first.text}${more}`,
      'Go to Error', 'Show Log',
    );
    if (choice === 'Go to Error') {
      const pos = new vscode.Position(Math.max(0, first.line), Math.max(0, first.col));
      await vscode.window.showTextDocument(vscode.Uri.file(first.file), { selection: new vscode.Range(pos, pos) });
    }
    if (choice === 'Show Log') { void vscode.commands.executeCommand('izzy.showOutput'); }
    return true;
  }

  /** Where izzy wrote report.md and results.json: `written.folder` (with --out), else the newest .izzy/audit folder. */
  private async reportFolder(project: ProjectInfo, result: AuditResult, since: number): Promise<vscode.Uri | undefined> {
    const candidates: string[] = [];
    if (typeof result.written?.folder === 'string') { candidates.push(result.written.folder); }
    for (const c of candidates) {
      const abs = path.isAbsolute(c) ? c : path.join(project.root.fsPath, c);
      try {
        const stat = await vscode.workspace.fs.stat(vscode.Uri.file(abs));
        return stat.type & vscode.FileType.Directory ? vscode.Uri.file(abs) : vscode.Uri.file(path.dirname(abs));
      } catch { /* try the next */ }
    }
    const root = vscode.Uri.joinPath(project.root, '.izzy', 'audit');
    try {
      const entries = (await vscode.workspace.fs.readDirectory(root)).filter(([, t]) => t & vscode.FileType.Directory);
      let best: { uri: vscode.Uri; mtime: number } | undefined;
      for (const [name] of entries) {
        const uri = vscode.Uri.joinPath(root, name);
        const s = await vscode.workspace.fs.stat(uri);
        if (s.mtime >= since - 2000 && (!best || s.mtime > best.mtime)) { best = { uri, mtime: s.mtime }; }
      }
      return best?.uri;
    } catch { return undefined; }
  }

  private async announce(groups: PageGroup[], result: AuditResult) {
    const blocked = groups.filter((g) => g.blocked);
    const as = groups[0]?.as;
    if (as && blocked.length === groups.length && blocked.length) {
      const one = blocked.length === 1 ? blocked[0].path : undefined;
      const people = blocked[0].allowed?.people ?? [];
      const c = await vscode.window.showWarningMessage(`${as.name} can’t open ${one ?? 'these pages'}, so nothing was checked.`, ...people.slice(0, 1).map((w) => `Check as ${w.name}`), 'Check as Each Role');
      if (c === 'Check as Each Role') { await this.checkEveryone(groups.map((g) => g.path)); }
      else if (c && people[0]) { await this.checkPageAs(blocked[0].path, people[0].as, people[0].name); }
      return;
    }
    if (blocked.length === groups.length && blocked.length) {
      // Nothing was checked: say why, and offer what fixes it.
      const one = blocked.length === 1 ? blocked[0].path : undefined;
      const denied = blocked.every((g) => g.blocked!.why === 'denied');
      const text = denied
        ? `The account the audit signed in with can’t open ${one ?? 'these pages'}, so nothing was checked.`
        : `${one ?? 'These pages'} ${one ? 'needs' : 'need'} sign-in, so nothing was checked.`;
      const actions = this.signInActions(blocked[0]);
      const c = await vscode.window.showWarningMessage(text, ...actions.map((a) => actionLabel(a, blocked[0])));
      const action = actions.find((a) => actionLabel(a, blocked[0]) === c);
      if (action === 'signOut') { await this.signOut(); }
      else if (action) { await this.signIn(one, action); }
      return;
    }
    const problems = groups.reduce((s, g) => s + g.findings.length, 0);
    const failed = groups.filter((g) => g.failed.length).length;
    const newCount = groups.reduce((s, g) => s + g.findings.filter((f) => f.isNew).length, 0);
    const fixedCount = Array.isArray(this.fixed) ? this.fixed.length : this.fixed;
    const checked = groups.filter((g) => !g.blocked);
    const where = checked.length === 1 ? checked[0].path : plural(checked.length, 'page');
    const signedIn = as ? ` as ${as.name}` : result.signIn ? (result.signIn.as ? `, signed in as ${result.signIn.as}` : ', signed in') : '';
    let text = `The audit found ${problems ? plural(problems, 'problem') : 'no problems'} on ${where}${signedIn}.`;
    if (result.baseline && (newCount || fixedCount)) {
      const fixed = fixedCount ?? 0;
      text += ` Since the last audit, ${newCount} ${newCount === 1 ? 'is' : 'are'} new and ${fixed} ${fixed === 1 ? 'was' : 'were'} fixed.`;
    }
    if (failed) { text += ` ${plural(failed, 'page')} didn’t load.`; }
    if (blocked.length) { text += as ? ` ${as.name} can’t open ${plural(blocked.length, 'page')}, so ${blocked.length === 1 ? 'it was' : 'they were'} skipped. The Accessibility view says who can.` : ` ${plural(blocked.length, 'page')} ${blocked.length === 1 ? 'wasn’t' : 'weren’t'} checked because of sign-in. The Accessibility view says what to do.`; }
    const actions = problems ? ['Show Problems'] : [];
    if (this.report) { actions.push('Open Report'); }
    const c = await vscode.window.showInformationMessage(text, ...actions);
    if (c === 'Show Problems') { void vscode.commands.executeCommand('workbench.actions.view.problems'); }
    if (c === 'Open Report') { await this.openReport(); }
  }

  // ---- Showing results: the tree, the Problems panel

  private publish() {
    this.tree.refresh();
    const total = this.pages.reduce((s, g) => s + g.findings.length, 0);
    this.view.description = auditHeader(this.pages, this.past?.label);
    void vscode.commands.executeCommand('setContext', 'izzy.audit.viewingPast', !!this.past);
    this.view.badge = total ? { value: total, tooltip: `${plural(total, 'accessibility problem')}` } : undefined;
    this.view.message = undefined;
    void vscode.commands.executeCommand('setContext', 'izzy.audit.hasResults', this.pages.length > 0);
    void vscode.commands.executeCommand('setContext', 'izzy.audit.hasReport', !!this.report);

    this.diagnostics.clear();
    const byFile = new Map<string, { uri: vscode.Uri; list: vscode.Diagnostic[] }>();
    for (const g of this.pages) {
      if (!g.route) { continue; }
      const entry = byFile.get(g.route.uri.toString()) ?? { uri: g.route.uri, list: [] };
      byFile.set(g.route.uri.toString(), entry);
      const range = new vscode.Range(g.route.line, 0, g.route.line, 10_000);
      for (const f of g.findings) {
        const v = f.violation;
        const where = whereText([...new Set(f.elements.flatMap((e) => e.where))], g);
        const d = new vscode.Diagnostic(range,
          `${v.help} (${plural(f.elements.length, 'element')}${where ? `, at ${where}` : ''}). The accessibility audit of ${g.path}${g.as ? ` as ${g.as.name}` : ''} found it.`,
          v.impact === 'minor' ? vscode.DiagnosticSeverity.Information : vscode.DiagnosticSeverity.Warning);
        d.source = 'IzzyBlazor audit';
        d.code = v.helpUrl ? { value: v.id, target: vscode.Uri.parse(v.helpUrl) } : v.id;
        entry.list.push(d);
      }
    }
    for (const { uri, list } of byFile.values()) { this.diagnostics.set(uri, list); }
  }

  // ---- Past audits: every run with --out has its own .izzy/audit/<time> folder

  /** The app's saved runs, newest first, read from each folder's results.json. */
  private async runs(project: ProjectInfo): Promise<{ folder: vscode.Uri; at: Date; result: AuditResult; pages: string[]; problems: number }[]> {
    const root = vscode.Uri.joinPath(project.root, '.izzy', 'audit');
    let entries: [string, vscode.FileType][] = [];
    try { entries = await vscode.workspace.fs.readDirectory(root); } catch { return []; }
    const out: { folder: vscode.Uri; at: Date; result: AuditResult; pages: string[]; problems: number }[] = [];
    for (const [name, type] of entries) {
      if (type !== vscode.FileType.Directory) { continue; }
      const folder = vscode.Uri.joinPath(root, name);
      let result: AuditResult | undefined;
      try { result = jsonIn(Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, 'results.json'))).toString('utf8').replace(/^\uFEFF/, ''))?.value as AuditResult; } catch { continue; }
      if (!result?.pages) { continue; }
      const stamp = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(name);
      const at = result.at ? new Date(result.at) : stamp ? new Date(`${stamp[1]}T${stamp[2]}:${stamp[3]}:${stamp[4]}Z`) : new Date((await vscode.workspace.fs.stat(folder)).mtime);
      const pages = [...new Set(result.pages.map((p) => { try { return new URL(p.url).pathname; } catch { return p.url; } }))];
      const problems = result.pages.reduce((n, p) => n + (p.violations?.length ?? 0), 0);
      out.push({ folder, at, result, pages, problems });
    }
    return out.sort((a, b) => b.at.getTime() - a.at.getTime());
  }

  /** Past Audits…: pick a run, then show it here, open its reports, or delete it. */
  async pastAudits() {
    const project = this.project ?? await pickProject({ requireIzzy: false });
    if (!project) { return; }
    const runs = await this.runs(project);
    if (!runs.length) {
      void vscode.window.showInformationMessage('There are no saved audits yet. With a free account, each check is saved in .izzy/audit with its report files.');
      return;
    }
    const when = (d: Date) => d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const pick = await vscode.window.showQuickPick(runs.map((r, i) => ({
      label: when(r.at),
      description: `${plural(r.problems, 'problem')}${i === 0 ? ' · latest' : ''}`,
      detail: r.pages.join(', '),
      run: r,
    })), { title: 'Past Audits', placeHolder: 'Choose an audit to show or open', matchOnDetail: true });
    if (!pick) { return; }
    const action = await vscode.window.showQuickPick([
      { label: '$(list-tree) Show in the Accessibility View', id: 'show' },
      { label: '$(file) Open Its Reports\u2026', id: 'open' },
      { label: '$(trash) Delete This Audit', id: 'delete' },
    ], { title: `Audit of ${pick.label}` });
    if (!action) { return; }
    const r = pick.run;
    if (action.id === 'show') { await this.showRun(project, r.folder, r.result, when(r.at)); }
    if (action.id === 'open') {
      const keep = this.report;
      this.report = r.folder;
      try { await this.openReport(); } finally { if (!this.past) { this.report = keep; } }
    }
    if (action.id === 'delete') {
      const ok = await vscode.window.showWarningMessage(`Delete the audit of ${pick.label}?`, { modal: true, detail: `The folder ${vscode.workspace.asRelativePath(r.folder)} goes to the trash.` }, 'Delete');
      if (!ok) { return; }
      await vscode.workspace.fs.delete(r.folder, { recursive: true, useTrash: true });
      if (this.report?.toString() === r.folder.toString()) { this.report = undefined; this.publish(); }
    }
  }

  /** Shows a past run in the view and the Problems panel, until Back to Latest or a new run. */
  private async showRun(project: ProjectInfo, folder: vscode.Uri, result: AuditResult, label: string) {
    if (!this.past) { this.past = { label, latest: { pages: this.pages, fixed: this.fixed, report: this.report } }; }
    else { this.past.label = label; }
    this.pages = groupPages(result, await this.routesOf(project), result.at ?? label);
    this.fixed = fixedList(result);
    this.report = folder;
    this.project = project;
    this.publish();
    void vscode.commands.executeCommand('izzy.accessibility.focus');
  }

  backToLatest() {
    if (!this.past) { return; }
    ({ pages: this.pages, fixed: this.fixed, report: this.report } = this.past.latest);
    this.past = undefined;
    this.publish();
  }

  /** Expand All in the view's title bar: every page open to its findings. */

  clear() {
    this.past = undefined;
    this.pages = [];
    this.fixed = undefined;
    this.report = undefined;
    this.panel?.dispose();
    this.publish();
    this.save();
  }

  /**
   * The run's report files. With no file named: a pick of the ones this run wrote, the HTML report first (it has
   * a picture of each element), and the folder itself.
   */
  /** A page row's report: the one written by the run that checked it. */
  async openPageReport(node?: Node) {
    if (node?.type !== 'page') { return this.openReport(); }
    await this.openReport(undefined, node.page.report ? vscode.Uri.file(node.page.report) : undefined);
  }

  async openReport(file?: ReportFile, folder = this.report) {
    if (!folder) {
      // Nothing written: signed out, a check writes no report files; else this check didn't write any.
      if (!isSignedIn(this.account.state.plan)) {
        const c = await vscode.window.showInformationMessage('Checks write a report (an HTML page with a picture of each problem, and a list of fixes) once you sign in with a free account. Until then the results are in this view and the Problems panel.', 'Sign In…');
        if (c) { void vscode.commands.executeCommand('izzy.signIn'); }
      } else {
        void vscode.window.showInformationMessage(this.pages.length ? 'This check didn’t write a report. Run it again to make one.' : 'No check has run yet. Check a page, and its report opens from here.');
      }
      return;
    }
    if (!file) {
      const exists = async (f: string) => vscode.workspace.fs.stat(vscode.Uri.joinPath(folder, f)).then(() => true, () => false);
      const options: (vscode.QuickPickItem & { file: ReportFile })[] = [];
      if (await exists('report.html')) { options.push({ label: '$(globe) HTML Report', description: 'in your browser', detail: 'The report shows each finding with a picture of the element on the page.', file: 'report.html' }); }
      if (await exists('report.md')) { options.push({ label: '$(markdown) Markdown Report', description: 'in VS Code', file: 'report.md' }); }
      if (await exists('results.json')) { options.push({ label: '$(json) results.json', description: 'in an editor', detail: 'This file has izzy’s full results.', file: 'results.json' }); }
      if (await exists('tasks.md')) { options.push({ label: '$(checklist) tasks.md', description: 'in an editor', detail: 'This file lists the fixes, to hand to a person or an agent.', file: 'tasks.md' }); }
      options.push({ label: `$(folder-opened) Reveal the Report Folder`, description: vscode.workspace.asRelativePath(folder), file: 'folder' });
      const pick = await vscode.window.showQuickPick(options, { title: 'Open the Audit Report' });
      if (!pick) { return; }
      file = pick.file;
    }
    if (file === 'folder') { await vscode.commands.executeCommand('revealFileInOS', folder); return; }
    const uri = vscode.Uri.joinPath(folder, file);
    try { await vscode.workspace.fs.stat(uri); } catch {
      if (file === 'tasks.md' && !isSignedIn(this.account.state.plan)) {
        await showGate(this.account, 'account', { id: 'audit', name: 'tasks.md', kind: 'recipe' } as never);
      } else {
        void vscode.window.showInformationMessage(
          file === 'tasks.md' ? 'This audit didn’t write tasks.md. Run it again to make one.'
            : file === 'report.html' ? 'This audit didn’t write an HTML report. Run it again to make one.'
              : 'The report file isn’t there any more.');
      }
      return;
    }
    if (file === 'report.html') { await vscode.env.openExternal(uri); }
    else if (file === 'report.md') { await vscode.commands.executeCommand('markdown.showPreview', uri); }
    else { await vscode.window.showTextDocument(uri); }
  }

  async openPageFile(node?: Node | PageGroup) {
    const page = node && 'type' in node ? ('page' in node ? node.page : undefined) : node;
    if (!page?.route) { return; }
    const pos = new vscode.Position(page.route.line, 0);
    await vscode.window.showTextDocument(page.route.uri, { selection: new vscode.Range(pos, pos) });
  }

  copySelector(node?: Node) {
    if (node?.type === 'element') { void copyText(targetText(node.element.node.target)); }
  }

  // ---- Keeping results between sessions

  private save() {
    const data: Saved | undefined = this.project ? { project: this.project.root.fsPath, pages: this.pages, report: this.report?.fsPath, scopes: this.scopes } : undefined;
    void this.context.workspaceState.update('izzy.audit.results', data && this.pages.length ? data : undefined);
  }

  private restore() {
    const data = this.context.workspaceState.get<Saved>('izzy.audit.results');
    if (!data?.pages?.length) { return; }
    this.pages = data.pages.map((p) => ({ ...p, route: p.route ? { ...p.route, uri: vscode.Uri.from(p.route.uri as unknown as vscode.Uri) } : undefined }));
    this.report = data.report ? vscode.Uri.file(data.report) : undefined;
    this.scopes = data.scopes ?? {};
    const root = vscode.Uri.file(data.project);
    this.project = { root, csproj: root, name: path.basename(data.project) };
    void import('./project').then(async ({ findProjects }) => {
      const real = (await findProjects()).find((p) => p.root.fsPath === data.project);
      if (real) { this.project = real; await this.refreshSignIn(real); }
    });
    this.publish();
  }

  // ---- A finding's details

  showFinding(key: string, elementKey?: string) {
    const page = this.pages.find((g) => g.findings.some((f) => f.key === key));
    const finding = page?.findings.find((f) => f.key === key);
    if (!page || !finding) { return; }
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel('izzy.auditFinding', 'Accessibility', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { ...elementsOptions(), enableFindWidget: true });
      this.panel.iconPath = tabIcon();
      this.panel.onDidDispose(() => { this.panel = undefined; });
      this.panel.webview.onDidReceiveMessage((m: { type: string; url?: string; key?: string }) => {
        if (m.type === 'open' && m.url) { void vscode.env.openExternal(vscode.Uri.parse(m.url)); }
        if (m.type === 'file' && m.key) { void this.openPageFile(this.pages.find((g) => g.path === m.key)); }
        if (m.type === 'pricing') { void vscode.env.openExternal(vscode.Uri.parse(PRICING)); }
        if (m.type === 'signin') { void vscode.commands.executeCommand('izzy.signIn'); }
        if (m.type === 'tasks') { void this.openReport('tasks.md'); }
        if (m.type === 'copy' && m.key) { void copyText(m.key); }
      });
    } else {
      this.panel.reveal(vscode.ViewColumn.Beside, true);
    }
    this.panel.title = finding.violation.help.length > 40 ? finding.violation.id : finding.violation.help;
    this.panel.webview.html = findingHtml(this.panel.webview, finding, page, elementKey, this.account.state.plan, !!this.report);
  }
}

// ---------------------------------------------------------------- The details page

function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** axe's tags as people know them: wcag111 → WCAG 1.1.1, wcag2aa → WCAG 2 AA, best-practice → Best practice. */
function tagLabel(tag: string): string | undefined {
  let m = tag.match(/^wcag(\d)(\d)(\d+)$/);
  if (m) { return `WCAG ${m[1]}.${m[2]}.${m[3]}`; }
  m = tag.match(/^wcag(\d)(\d)?(a{1,3})$/);
  if (m) { return `WCAG ${m[1]}${m[2] ? `.${m[2]}` : ''} ${m[3].toUpperCase()}`; }
  if (tag === 'best-practice') { return 'Best practice'; }
  if (tag === 'section508') { return 'Section 508'; }
  if (tag === 'EN-301-549') { return 'EN 301 549'; }
  return undefined;
}

type ReportFile = 'report.html' | 'report.md' | 'results.json' | 'tasks.md' | 'folder';

export function findingHtml(webview: vscode.Webview, f: Finding, page: PageGroup, elementKey: string | undefined, plan: string, hasReport: boolean): string {
  const v = f.violation;
  const nonce = Math.random().toString(36).slice(2);
  const tags = [...new Set((v.tags ?? []).map(tagLabel).filter(Boolean))];
  const anyVerdict = f.elements.some((e) => e.node.verdict);
  // A free account's one-page audit has verdicts, tasks.md and the comparison (izzy alpha.30).
  const signedIn = plan === 'free' || plan === 'pro' || plan === 'preview' || plan === 'ci';
  const file = page.route ? vscode.workspace.asRelativePath(page.route.uri, false) : undefined;

  const elements = f.elements.map((e) => {
    const vd = e.node.verdict;
    const conf = typeof vd?.confidence === 'number' ? `${Math.round(vd.confidence <= 1 ? vd.confidence * 100 : vd.confidence)}% sure` : vd?.confidence;
    return `<section class="el${e.key === elementKey ? ' focus' : ''}" ${e.key === elementKey ? 'id="focus"' : ''}>
      <div class="el-head"><code class="target">${esc(targetText(e.node.target))}</code>
        <vscode-icon name="copy" action-icon class="copy" data-copy="${esc(targetText(e.node.target))}" label="Copy Selector" title="Copy Selector"></vscode-icon>
        ${e.isNew ? '<vscode-badge class="new">New</vscode-badge>' : ''}</div>
      ${e.where.length ? `<div class="muted">At ${esc(whereText(e.where, page))}</div>` : ''}
      ${e.node.html ? `<pre>${esc(e.node.html)}</pre>` : ''}
      ${e.node.summary ? `<div class="summary">${esc(e.node.summary)}</div>` : ''}
      ${vd ? `<div class="verdict"><strong>Verdict: ${esc(verdictWord(vd))}</strong>${conf ? ` <span class="muted">(${esc(conf)})</span>` : ''}${vd.why ? `<div>${esc(vd.why)}</div>` : ''}</div>` : ''}
    </section>`;
  }).join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
${elementsHead(webview, nonce)}
<style>
  ${BASE_CSS}
  body { padding: 8px 20px 32px; max-width: 900px; line-height: 1.5; }
  h1 { font-size: 1.5em; font-weight: 600; margin: .4em 0 .2em; }
  .muted { color: var(--vscode-descriptionForeground); }
  .meta { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; margin: .3em 0 1em; }
  .impact { font-weight: 600; text-transform: capitalize; display: inline-flex; align-items: center; gap: 4px; }
  .impact vscode-icon { color: inherit; }
  .impact.critical { color: var(--vscode-problemsErrorIcon-foreground); }
  .impact.serious { color: var(--vscode-problemsWarningIcon-foreground); }
  .impact.moderate { color: var(--vscode-problemsInfoIcon-foreground); }
  vscode-badge.new { --vscode-badge-background: var(--vscode-statusBarItem-warningBackground); --vscode-badge-foreground: var(--vscode-statusBarItem-warningForeground); }
  h2 { font-size: 1.1em; font-weight: 600; margin: 1.6em 0 .4em; }
  .el { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); border-radius: 4px; padding: 8px 12px; margin: 8px 0; }
  .el.focus { border-color: var(--vscode-focusBorder); }
  .el-head { display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap; }
  .target { font-weight: 600; }
  pre { background: var(--vscode-textCodeBlock-background); padding: 6px 8px; border-radius: 3px; white-space: pre-wrap; word-break: break-all; margin: 6px 0; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); }
  .summary { white-space: pre-wrap; }
  .verdict { margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--vscode-panel-border, transparent); }
  .note { margin-top: 1.6em; padding: 8px 12px; border-left: 3px solid var(--vscode-textLink-foreground); background: var(--vscode-textBlockQuote-background); }
</style></head><body>
<div class="muted">Accessibility audit · ${esc(page.path)}${page.title ? ` · ${esc(page.title)}` : ''}</div>
<h1>${esc(v.help)}</h1>
<div class="meta">
  ${v.impact ? `<span class="impact ${esc(v.impact)}"><vscode-icon name="${v.impact === 'critical' ? 'error' : v.impact === 'serious' ? 'warning' : 'info'}"></vscode-icon> ${esc(v.impact)}</span>` : ''}
  <span class="muted">${esc(plural(f.elements.length, 'element'))}</span>
  ${f.isNew ? '<vscode-badge class="new">New since the last audit</vscode-badge>' : ''}
  ${tags.map((t) => `<vscode-badge>${esc(t)}</vscode-badge>`).join(' ')}
</div>
${v.description ? `<p>${esc(v.description)}</p>` : ''}
<p>
  ${v.helpUrl ? `<button class="link" data-open="${esc(v.helpUrl)}">How to fix this (${esc(v.id)})</button>` : `<span class="muted">Rule: ${esc(v.id)}</span>`}
  ${file ? ` · <button class="link" data-file="${esc(page.path)}">Open ${esc(file)}</button>` : ''}
</p>
${file ? '' : '<p class="muted">No .razor file in this app has a route for this address, so this finding isn’t in the Problems panel.</p>'}
<h2>Elements</h2>
${elements}
${signedIn && hasReport ? '<p><button class="link" data-tasks="1">Open tasks.md</button> <span class="muted">for handing these fixes to a person or an agent.</span></p>' : ''}
${!signedIn && !anyVerdict ? '<div class="note">Sign in with a free account to get a verdict on each finding (whether it’s a real problem, and why), tasks.md and a comparison with your last audit. <button class="link" data-signin="1">Sign In</button></div>' : ''}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button, vscode-icon[data-copy]'); if (!b) return;
    if (b.dataset.open) vscode.postMessage({ type: 'open', url: b.dataset.open });
    if (b.dataset.file) vscode.postMessage({ type: 'file', key: b.dataset.file });
    if (b.dataset.pricing) vscode.postMessage({ type: 'pricing' });
    if (b.dataset.signin) vscode.postMessage({ type: 'signin' });
    if (b.dataset.tasks) vscode.postMessage({ type: 'tasks' });
    if (b.dataset.copy !== undefined) { vscode.postMessage({ type: 'copy', key: b.dataset.copy }); izzyCopied(b); }
  });
  ${COPY_FEEDBACK_JS}
  document.getElementById('focus')?.scrollIntoView({ block: 'center' });
</script>
</body></html>`;
}
