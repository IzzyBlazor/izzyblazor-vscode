// The Theme page: the app's look in one place. It edits the <IzzyTheme> tag in App.razor's <head> (brand
// color, grays, preset, radius, density, fonts, color scheme), shows the running app in light and dark side
// by side, and checks the contrast of the colors the app really ends up with, in both schemes.
//
// Edits go straight into App.razor (undoable, saved by default so hot reload picks them up). While a color
// is being picked, the change is shown on the page first, through data-ib-* attributes the preview relay's
// page script puts on <html>.
import * as http from 'node:http';
import * as https from 'node:https';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Account, isSignedIn } from './account';
import { SettingSchema } from './cli';
import { ComponentData } from './components';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { tabIcon } from './icons';
import { LiveTheme, Preview } from './preview';
import { pickProject, ProjectInfo } from './project';
import { findLibraryCss, SampleServer, startSampleServer } from './themeSample';
import { ALL_SUGGESTIONS, AppFonts, FONT_FIELDS, FONT_JS, FontField, findAppFonts, fontStatus, googleHref, parseStack, splitStack, suggestionsFor } from './themeFonts';
import { addTagEdit, findThemeTag, setAttrEdit, TextEdit, ThemeTag, unsetAttrEdit } from './themeTag';

/** The theme's parameters, in the order the page shows them, with the group each sits in. */
const PARAMS: { name: string; group: string }[] = [
  { name: 'Preset', group: 'Starting point' },
  { name: 'Brand', group: 'Color' },
  { name: 'Gray', group: 'Color' },
  { name: 'ColorScheme', group: 'Color' },
  { name: 'Radius', group: 'Shape and spacing' },
  { name: 'Density', group: 'Shape and spacing' },
  { name: 'BodyFont', group: 'Type' },
  { name: 'HeadingFont', group: 'Type' },
  { name: 'MonoFont', group: 'Type' },
  { name: 'HeadingWeight', group: 'Type' },
];

/** IzzyTheme's settings as documented: the base that izzy's own description is laid over, and the fallback when it can't be read. */
const FALLBACK: Record<string, SettingSchema> = {
  Preset: { type: 'string', title: 'Preset', 'x-kind': 'enum', 'x-type': 'ThemePreset', enum: ['Standard', 'Compact', 'Soft', 'Editorial'], default: 'Standard',
    description: 'A starting set of defaults (density, shape, type and colors) that the settings below override.' },
  Brand: { type: 'string', title: 'Brand', 'x-kind': 'string', description: 'The brand color: a built-in name or a hex color. Buttons, links and selection are painted with it; the text on it is worked out for contrast.' },
  Gray: { type: 'string', title: 'Gray', 'x-kind': 'string', description: 'The grays: a built-in set or a hex color, from which the page, surfaces, borders and muted text are derived.' },
  ColorScheme: { type: 'string', title: 'Color scheme', 'x-kind': 'enum', 'x-type': 'ColorScheme', enum: ['Auto', 'Light', 'Dark'], default: 'Auto',
    description: 'Light or dark. Auto follows the device.' },
  Radius: { type: 'string', title: 'Radius', 'x-kind': 'enum', 'x-type': 'ThemeRadius', enum: ['None', 'Sm', 'Md', 'Lg', 'Full'],
    description: 'Corner rounding. Full makes buttons, fields, badges and tags pills.' },
  Density: { type: 'string', title: 'Density', 'x-kind': 'enum', 'x-type': 'ThemeDensity', enum: ['Compact', 'Standard'],
    description: 'How much room controls and layouts take.' },
  BodyFont: { type: 'string', title: 'Body font', 'x-kind': 'string', description: 'A CSS font list for body text, such as Inter, sans-serif.' },
  HeadingFont: { type: 'string', title: 'Heading font', 'x-kind': 'string', description: 'A CSS font list for headings.' },
  MonoFont: { type: 'string', title: 'Mono font', 'x-kind': 'string', description: 'A CSS font list for code.' },
  HeadingWeight: { type: 'string', title: 'Heading weight', 'x-kind': 'string', description: 'The weight of headings, such as 600.' },
};

const BRANDS = ['blue', 'ink', 'indigo', 'violet', 'teal', 'green', 'rose'];
const GRAYS = ['neutral', 'slate', 'stone'];
/** Swatch colors until the running app's own are measured (close to the built-in ones, light scheme). */
const SWATCH_GUESS: Record<string, string> = {
  'data-ib-brand:blue': '#2563eb', 'data-ib-brand:ink': '#18181b', 'data-ib-brand:indigo': '#4f46e5', 'data-ib-brand:violet': '#7c3aed',
  'data-ib-brand:teal': '#0d9488', 'data-ib-brand:green': '#16a34a', 'data-ib-brand:rose': '#e11d48',
  'data-ib-gray:neutral': '#d4d4d4', 'data-ib-gray:slate': '#cbd5e1', 'data-ib-gray:stone': '#d6d3d1',
};

/** Color pairs whose contrast is checked: text (or a ring) on a background, the minimum, and the setting behind it. */
const PAIRS = [
  { id: 'onPrimary', fg: '--ib-color-on-primary', bg: '--ib-color-primary', min: 4.5, label: 'Text on brand buttons', cause: 'Brand' },
  { id: 'primaryText', fg: '--ib-color-primary-text', bg: '--ib-color-surface', min: 4.5, label: 'Brand text on cards', cause: 'Brand' },
  { id: 'primaryPage', fg: '--ib-color-primary-text', bg: '--ib-color-background', min: 4.5, label: 'Brand text on the page', cause: 'Brand' },
  { id: 'body', fg: '--ib-color-on-surface', bg: '--ib-color-surface', min: 4.5, label: 'Body text', cause: 'Gray' },
  { id: 'muted', fg: '--ib-color-muted', bg: '--ib-color-surface', min: 4.5, label: 'Muted text', cause: 'Gray' },
  { id: 'subtle', fg: '--ib-color-subtle', bg: '--ib-color-surface', min: 4.5, label: 'Subtle text', cause: 'Gray' },
  { id: 'focus', fg: '--ib-color-focus', bg: '--ib-color-background', min: 3, label: 'Focus ring', cause: 'Brand' },
];

/** The swatches' real colors, read from the running app (light scheme). */
const PROBES = [
  // The colors as they are now, to tell a built-in name without a rule of its own (it shows the current color).
  { attr: 'data-izzy-now', value: 'Brand', token: '--ib-color-primary' },
  { attr: 'data-izzy-now', value: 'Gray', token: '--ib-color-fill-strong' },
  ...BRANDS.map((value) => ({ attr: 'data-ib-brand', value, token: '--ib-color-primary' })),
  ...GRAYS.map((value) => ({ attr: 'data-ib-gray', value, token: '--ib-color-fill-strong' })),
];

/** Every suggested web font, so the list can show each in its own font. */
const ALL_GOOGLE = ALL_SUGGESTIONS.flatMap((f) => (f.google ? [f.google] : []));
const HEADING_WEIGHTS: [string, string][] = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold']];
const WEIGHTS: Record<string, string> = { thin: '100', extralight: '200', light: '300', normal: '400', regular: '400', medium: '500', semibold: '600', bold: '700', extrabold: '800', black: '900' };

/** "ThemePreset.Compact" → "Compact"; strings stay as they are. */
export function shownValue(written: string, schema: SettingSchema | undefined): string {
  if (schema?.['x-kind'] === 'enum') { return written.replace(/^.*\./, ''); }
  return written;
}

/** How a value is written in the tag: enums with their type ("ThemeRadius.Full"), the rest as they are. */
export function writtenValue(value: string, schema: SettingSchema | undefined): string {
  if (schema?.['x-kind'] !== 'enum') { return value; }
  const w = schema['x-write'];
  if (w && /\{(?:value|0)\}/.test(w)) { return w.replace(/\{(?:value|0)\}/, value); }
  const type = (schema['x-type'] ?? '').replace(/\?$/, '').replace(/^.*\./, '');
  return type ? `${type}.${value}` : value;
}

/** The attributes and variables that show a theme on <html> before App.razor is saved. */
export function liveTheme(values: Record<string, string>, schemas: Record<string, SettingSchema>): LiveTheme {
  const attrs: Record<string, string> = {};
  const vars: Record<string, string> = {};
  const v = (name: string) => {
    const raw = values[name];
    return raw === undefined || raw === '' || raw.startsWith('@') ? undefined : shownValue(raw, schemas[name]);
  };
  const lower = (s: string | undefined) => s?.toLowerCase();
  const put = (k: string, s: string | undefined) => { if (s) { attrs[k] = s; } };
  put('data-ib-preset', lower(v('Preset')));
  put('data-ib-brand', v('Brand'));
  put('data-ib-gray', v('Gray'));
  put('data-ib-radius', lower(v('Radius')));
  put('data-ib-density', lower(v('Density')));
  put('data-ib-color-scheme', lower(v('ColorScheme')));
  if (v('BodyFont')) { vars['--ib-font-body'] = v('BodyFont')!; }
  if (v('HeadingFont')) { vars['--ib-font-heading'] = v('HeadingFont')!; }
  if (v('MonoFont')) { vars['--ib-font-mono'] = v('MonoFont')!; }
  const w = v('HeadingWeight');
  if (w) { vars['--ib-weight-heading'] = /^\d+$/.test(w) ? w : WEIGHTS[w.toLowerCase()] ?? w; }
  return { attrs, vars };
}

/** The app's addresses from Properties/launchSettings.json, https first. */
async function launchUrls(project: ProjectInfo): Promise<string[]> {
  try {
    const raw = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(project.root, 'Properties', 'launchSettings.json'))).toString('utf8');
    const json = JSON.parse(raw.replace(/^\uFEFF/, '').replace(/^\s*\/\/.*$/gm, '')) as { profiles?: Record<string, { applicationUrl?: string }> };
    const urls = Object.values(json.profiles ?? {}).flatMap((p) => (p.applicationUrl ?? '').split(';')).map((u) => u.trim()).filter(Boolean);
    return [...new Set(urls)].sort((a, b) => Number(b.startsWith('https')) - Number(a.startsWith('https')));
  } catch { return []; }
}

/** Whether something answers at the address (any HTTP response counts), within a moment. */
function answers(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.get({ host: u.hostname === 'localhost' ? '127.0.0.1' : u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: '/', rejectUnauthorized: false, timeout: 800,
        headers: { host: u.host } }, (res) => { res.resume(); resolve(true); });
      req.on('timeout', () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
    } catch { resolve(false); }
  });
}

/**
 * In the extension's sample, a custom (hex) brand or gray can't be derived as the library does (that's C#, until
 * izzy renders the sample): set the main colors from it directly, with the text on the brand picked for contrast.
 */
export function sampleApprox(values: Record<string, string>): Record<string, string> {
  const vars: Record<string, string> = {};
  const hex = (v: string | undefined) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  const brand = hex(values.Brand);
  if (brand) {
    const rgb = [1, 3, 5].map((i) => parseInt(brand.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    vars['--ib-color-primary'] = brand;
    vars['--ib-color-on-primary'] = (1.05) / (lum + 0.05) >= (lum + 0.05) / 0.05 ? '#ffffff' : '#000000';
    vars['--ib-color-primary-text'] = `light-dark(color-mix(in oklab, ${brand} 80%, black), color-mix(in oklab, ${brand} 70%, white))`;
    vars['--ib-color-primary-soft'] = `color-mix(in oklab, ${brand} 16%, transparent)`;
  }
  const gray = hex(values.Gray);
  if (gray) { vars['--ib-color-background'] = `light-dark(${gray}, color-mix(in oklab, ${gray} 8%, #0b0b0c))`; }
  return vars;
}

/** The page with the app's <head>: App.razor normally; else the first .razor page with a <head>. */
async function findAppPage(project: ProjectInfo): Promise<vscode.Uri | undefined> {
  const skip = '{**/bin/**,**/obj/**,**/node_modules/**}';
  const named = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/App.razor'), skip, 10);
  const others = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.razor'), skip, 400);
  for (const uri of [...named, ...others.filter((o) => !named.some((n) => n.fsPath === o.fsPath))]) {
    const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    if (/<head[\s>]/i.test(text)) { return uri; }
  }
  return undefined;
}

export class ThemeEditor implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private project: ProjectInfo | undefined;
  private uri: vscode.Uri | undefined;
  private schemas: Record<string, SettingSchema> = FALLBACK;
  /** A value being picked (not yet written), shown on the page. */
  private picking: { name: string; value: string } | undefined;
  private appFonts: AppFonts = { families: [], googleHrefs: [] };
  private readonly subs: vscode.Disposable[] = [];
  private refreshTimer: NodeJS.Timeout | undefined;
  private saveTimer: NodeJS.Timeout | undefined;
  private lastSrc: string | undefined;
  /** What the views show: the extension's sample (default, when the library's stylesheet is found) or the app. */
  private view: 'sample' | 'app' = 'sample';
  private sample: { dir: string; server: SampleServer; url: string } | undefined;
  private sampleMissing = false;

  constructor(private readonly context: vscode.ExtensionContext, private readonly izzy: { log: vscode.LogOutputChannel }, private readonly account: Account,
    private readonly data: ComponentData, private readonly preview: Preview) {
    this.subs.push(
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (this.uri && e.document.uri.toString() === this.uri.toString()) { this.scheduleRefresh(); }
      }),
      account.onDidChange(() => this.refresh()),
      preview.onDidChangeState(() => void this.sendSrc()),
      preview.onDidReload(() => { if (this.view === 'app') { void this.panel?.webview.postMessage({ type: 'reload' }); } }),
    );
  }

  dispose() {
    this.sample?.server.close();
    this.panel?.dispose();
    this.subs.forEach((d) => d.dispose());
  }

  async open() {
    const project = await pickProject({ requireIzzy: true, uri: vscode.window.activeTextEditor?.document.uri });
    if (!project) { return; }
    const uri = await findAppPage(project);
    if (!uri) {
      void vscode.window.showWarningMessage(`${project.name} has no App.razor with a <head>, where the app's theme (<IzzyTheme>) goes.`);
      return;
    }
    if (this.project?.root.fsPath !== project.root.fsPath) { this.started = false; }
    this.project = project;
    this.uri = uri;
    this.schemas = { ...FALLBACK };
    this.appFonts = await findAppFonts(uri, project.root);
    try {
      const catalog = await this.data.get(project);
      const desc = catalog.components.find((c) => c.name === 'IzzyTheme' || c.id === 'izzy-theme' || c.id === 'IzzyTheme');
      for (const { name } of PARAMS) {
        const s = desc?.parameters.properties[name];
        if (s) { this.schemas[name] = { ...FALLBACK[name], ...s }; }
      }
    } catch (e) {
      this.izzy.log.info(`Theme: izzy's component list wasn't available (${e instanceof Error ? e.message : String(e)}); using the documented settings.`);
    }
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
    } else {
      this.panel = vscode.window.createWebviewPanel('izzy.theme', 'Theme', vscode.ViewColumn.Active,
        { ...elementsOptions(), retainContextWhenHidden: true });
      this.panel.iconPath = tabIcon();
      this.panel.onDidDispose(() => {
        this.panel = undefined;
        this.started = false;
        this.lastSrc = undefined;
        this.preview.applyTheme(undefined);
      });
      this.panel.webview.onDidReceiveMessage((m) => void this.onMessage(m));
      this.panel.webview.html = this.html(this.panel.webview);
    }
    this.panel.title = `Theme: ${project.name}`;
    await this.prepareSample();
    await this.refresh();
    await this.sendSrc();
  }

  /** The sample, served from the library's stylesheet in the app's restored package. */
  private async prepareSample() {
    if (!this.project) { return; }
    const css = await findLibraryCss(this.project);
    this.sampleMissing = !css;
    if (!css) {
      this.izzy.log.info(`Theme: IzzyBlazor ${this.project.izzyVersion}'s stylesheet isn't in the NuGet cache (restore the app); showing the app instead of the sample.`);
      this.view = 'app';
      return;
    }
    if (this.sample?.dir !== css.dir) {
      this.sample?.server.close();
      const server = await startSampleServer(css);
      const url = (await vscode.env.asExternalUri(vscode.Uri.parse(server.url))).toString(true);
      this.sample = { dir: css.dir, server, url };
      this.izzy.log.info(`Theme: sample served from ${path.join(css.dir, css.file)}.`);
    }
  }

  private async doc(): Promise<vscode.TextDocument | undefined> {
    return this.uri ? vscode.workspace.openTextDocument(this.uri) : undefined;
  }

  private scheduleRefresh() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => void this.refresh(), 150);
  }

  /** The tag's values as written now. */
  private async values(): Promise<{ tag: ThemeTag | undefined; values: Record<string, string>; text: string } | undefined> {
    const doc = await this.doc();
    if (!doc) { return undefined; }
    const text = doc.getText();
    const tag = findThemeTag(text);
    const values: Record<string, string> = {};
    for (const a of tag?.attrs ?? []) { values[a.name] = a.value; }
    return { tag, values, text };
  }

  private async refresh() {
    if (!this.panel || !this.uri || !this.project) { return; }
    const read = await this.values();
    if (!read) { return; }
    const values = { ...read.values };
    if (this.picking) { values[this.picking.name] = this.picking.value; }
    const live = liveTheme(values, this.schemas);
    const shown = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, shownValue(v, this.schemas[k])]));
    void this.panel.webview.postMessage({
      approx: sampleApprox(shown), links: this.fontLinks(values), fonts: this.fontLists(),
      type: 'controls', html: this.controlsHtml(read.tag, read.values, isSignedIn(this.account.state.plan)), live,
      values: Object.fromEntries(Object.entries(read.values).map(([k, v]) => [k, shownValue(v, this.schemas[k])])),
      file: vscode.workspace.asRelativePath(this.uri, false),
      swatches: this.context.globalState.get('izzy.theme.swatches', {}),
    });
    this.preview.applyTheme(live);
  }

  /** Whether the page started the app this time it was opened (so a stop afterwards reads as one). */
  private started = false;
  private checking = false;

  /**
   * The page shows the app without being asked: an app already running (F5, a terminal) is shown as it is;
   * otherwise it's started in the background, unless izzyblazor.theme.startApp is off.
   */
  private async ensureApp() {
    if (!this.project || this.checking || this.started || this.view !== 'app') { return; }
    const running = this.preview.project;
    if (running) { return; }
    this.checking = true;
    try {
      for (const url of await launchUrls(this.project)) {
        if (await answers(url)) { this.preview.attach(this.project, url); return; }
      }
      if (vscode.workspace.getConfiguration('izzyblazor').get<boolean>('theme.startApp', true)) {
        this.started = true;
        this.izzy.log.info(`Theme: starting ${this.project.name} to show the theme on it.`);
        await this.preview.start(this.uri);
      }
    } finally {
      this.checking = false;
      await this.sendSrc(true);
    }
  }

  private async sendSrc(force = false) {
    if (!this.panel) { return; }
    if (this.view === 'sample' && this.sample) {
      const state = { type: 'src', src: this.sample.url, view: 'sample', canSample: true };
      if (!force && state.src === this.lastSrc) { return; }
      this.lastSrc = state.src;
      void this.panel.webview.postMessage(state);
      return;
    }
    const src = await this.preview.pageUrl();
    const sameProject = !this.preview.project || !this.project || this.preview.project.root.fsPath === this.project.root.fsPath;
    const auto = vscode.workspace.getConfiguration('izzyblazor').get<boolean>('theme.startApp', true);
    const state = { type: 'src', src: sameProject ? src ?? null : null, starting: this.preview.starting || this.checking || (auto && !this.started && !this.preview.project),
      other: !sameProject, stopped: this.started && !this.preview.project, external: this.preview.external, view: 'app', canSample: !!this.sample, sampleMissing: this.sampleMissing };
    if (!force && state.src === this.lastSrc && !state.starting) { return; }
    this.lastSrc = state.src ?? undefined;
    void this.panel.webview.postMessage(state);
  }

  private async onMessage(m: { type: string; name?: string; value?: string; probes?: Record<string, number[]> }) {
    if (m.type === 'ready') {
      // The page is listening now: anything sent before this was lost.
      this.lastSrc = undefined;
      await this.refresh();
      await this.sendSrc(true);
      if (this.view === 'app') { void this.ensureApp(); }
      return;
    }
    if (m.type === 'view' && (m.value === 'sample' || m.value === 'app')) {
      this.view = m.value === 'sample' && this.sample ? 'sample' : 'app';
      this.lastSrc = undefined;
      await this.sendSrc(true);
      if (this.view === 'app') { void this.ensureApp(); }
      return;
    }
    if (m.type === 'output') { this.preview.showOutput(); return; }
    if (m.type === 'probes' && m.probes) {
      // The built-in colors as the app draws them, kept so the swatches show them at once next time.
      void this.context.globalState.update('izzy.theme.swatches', { ...this.context.globalState.get('izzy.theme.swatches', {}), ...m.probes });
      return;
    }
    if (m.type === 'signin') { void vscode.commands.executeCommand('izzy.signIn'); return; }
    if (m.type === 'start') { this.started = true; void this.preview.start(this.uri).then(() => this.sendSrc(true)); return; }
    if (m.type === 'openFile' && this.uri) { void vscode.window.showTextDocument(this.uri, { viewColumn: vscode.ViewColumn.Beside }); return; }
    if (m.type === 'docs') { void vscode.env.openExternal(vscode.Uri.parse('https://izzyblazor.com/docs/theming/tokens')); return; }
    if (m.type === 'feedback') { void vscode.commands.executeCommand('izzy.feedback', 'Theme page'); return; }
    if (m.type === 'live' && m.name && typeof m.value === 'string') {
      // A color being picked: shown on the page, written once the picker closes.
      this.picking = { name: m.name, value: m.value };
      const read = await this.values();
      if (!read) { return; }
      const all = { ...read.values, [m.name]: m.value };
      const live = liveTheme(all, this.schemas);
      const approx = sampleApprox(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, shownValue(v, this.schemas[k])])));
      void this.panel?.webview.postMessage({ type: 'live', live, approx, links: this.fontLinks(all) });
      this.preview.applyTheme(live);
      return;
    }
    if (m.type === 'add') { await this.addTag(); return; }
    if (m.type === 'fontlink' && m.value) { await this.addFontLink(m.value); return; }
    if ((m.type === 'set' || m.type === 'unset') && m.name) {
      this.picking = undefined;
      if (!isSignedIn(this.account.state.plan)) {
        void vscode.commands.executeCommand('izzy.showGate', 'account', 'Editing the theme');
        await this.refresh();
        return;
      }
      const value = (m.value ?? '').trim();
      if (m.type === 'set' && !value) { await this.change(m.name, undefined); return; }
      await this.change(m.name, m.type === 'set' ? writtenValue(value, this.schemas[m.name]) : undefined);
    }
  }

  private async apply(doc: vscode.TextDocument, edit: TextEdit, label: string): Promise<boolean> {
    const we = new vscode.WorkspaceEdit();
    we.replace(doc.uri, new vscode.Range(doc.positionAt(edit.start), doc.positionAt(edit.end)), edit.text,
      { label, needsConfirmation: false });
    const ok = await vscode.workspace.applyEdit(we);
    if (!ok) { void vscode.window.showWarningMessage(`Couldn't change ${vscode.workspace.asRelativePath(doc.uri, false)}.`); }
    return ok;
  }

  private scheduleSave(doc: vscode.TextDocument) {
    if (!vscode.workspace.getConfiguration('izzyblazor').get<boolean>('theme.saveAfterChange', true)) { return; }
    clearTimeout(this.saveTimer);
    // A moment's wait, so several quick changes save (and hot reload) once.
    this.saveTimer = setTimeout(() => { if (!doc.isClosed && doc.isDirty) { void doc.save(); } }, 400);
  }

  /** Set (or with undefined, remove) one setting on the tag. */
  private async change(name: string, written: string | undefined) {
    const doc = await this.doc();
    if (!doc) { return; }
    const text = doc.getText();
    const tag = findThemeTag(text);
    if (!tag) {
      if (written === undefined) { return; }
      // No tag yet: add it with this setting.
      const add = addTagEdit(text);
      if (!add) { return; }
      add.text = add.text.replace('<IzzyTheme />', `<IzzyTheme ${name}="${written.replace(/"/g, '&quot;')}" />`);
      if (await this.apply(doc, add, 'Add the app’s theme')) { this.scheduleSave(doc); }
      return;
    }
    const edit = written === undefined ? unsetAttrEdit(text, tag, name) : setAttrEdit(text, tag, name, written);
    if (!edit) { await this.refresh(); return; }
    const label = written === undefined ? `Reset the theme's ${name}` : `Set the theme's ${name}`;
    if (await this.apply(doc, edit, label)) {
      this.izzy.log.info(`Theme: ${written === undefined ? `removed ${name}` : `${name}="${written}"`} in ${vscode.workspace.asRelativePath(doc.uri, false)}.`);
      this.scheduleSave(doc);
    }
  }

  private async addTag() {
    if (!isSignedIn(this.account.state.plan)) { void vscode.commands.executeCommand('izzy.showGate', 'account', 'Editing the theme'); return; }
    const doc = await this.doc();
    if (!doc) { return; }
    const edit = addTagEdit(doc.getText());
    if (!edit) { void vscode.window.showWarningMessage(`${vscode.workspace.asRelativePath(doc.uri, false)} has no <head>.`); return; }
    if (await this.apply(doc, edit, 'Add the app’s theme')) { this.scheduleSave(doc); }
  }

  // ---- The page ----

  private controlsHtml(tag: ThemeTag | undefined, values: Record<string, string>, signedIn: boolean): string {
    const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const dis = signedIn ? '' : ' disabled';
    const parts: string[] = [];
    if (!signedIn) {
      parts.push(`<div class="note"><vscode-icon name="account"></vscode-icon><div>Editing the theme needs a free IzzyBlazor account. <button class="link" data-msg="signin">Sign In</button></div></div>`);
    }
    if (!tag) {
      parts.push(`<div class="note"><vscode-icon name="info"></vscode-icon><div>This app has no <code>&lt;IzzyTheme&gt;</code> in its <code>&lt;head&gt;</code>, so it uses the default theme. Change any setting below to add one, or <button class="link" data-msg="add"${dis}>add it now</button>.</div></div>`);
    }
    const fallbackOf = (p: SettingSchema) => p['x-default'] ?? (p.default !== undefined ? String(p.default) : '');
    let group = '';
    for (const { name, group: g } of PARAMS) {
      const p = this.schemas[name];
      if (!p) { continue; }
      if (g !== group) { parts.push(`<h2>${esc(g)}</h2>`); group = g; }
      const raw = values[name];
      const set = raw !== undefined;
      const expression = set && raw.startsWith('@');
      const shown = set && !expression ? shownValue(raw, p) : '';
      const label = p.title ?? name;
      const reset = set && !expression
        ? `<vscode-icon name="discard" action-icon class="reset" data-reset="${esc(name)}" label="Reset ${esc(label)}" title="Reset to the default (remove ${esc(name)} from the tag)"></vscode-icon>` : '';
      let control: string;
      if (expression) {
        control = `<div class="expr">Set in code: <code>${esc(raw)}</code>. <button class="link" data-msg="openFile">Edit in ${esc(this.uri ? vscode.workspace.asRelativePath(this.uri, false) : 'App.razor')}</button></div>`;
      } else if (name === 'Brand' || name === 'Gray') {
        const names = name === 'Brand' ? BRANDS : GRAYS;
        const hex = /^#[0-9a-f]{3,8}$/i.test(shown) ? shown : '';
        const swatches = names.map((n) => {
          const on = shown.toLowerCase() === n;
          return `<button class="sw${on ? ' on' : ''}" data-name="${name}" data-value="${n}" aria-pressed="${on}" title="${esc(n)}"${dis}><span class="dot" data-probe="${name === 'Brand' ? 'data-ib-brand' : 'data-ib-gray'}:${n}" style="background:${SWATCH_GUESS[`${name === 'Brand' ? 'data-ib-brand' : 'data-ib-gray'}:${n}`] ?? ''}"></span><span>${esc(n)}</span></button>`;
        }).join('');
        const def = fallbackOf(p);
        control = `<div class="swatches" role="group" aria-label="${esc(label)}">
  <button class="sw${!set ? ' on' : ''}" data-reset="${name}" aria-pressed="${!set}" title="The preset's ${name === 'Brand' ? 'brand color' : 'grays'}"${dis}><span class="dot def"></span><span>Default${def ? ` (${esc(def)})` : ''}</span></button>${swatches}
</div>
<div class="custom">
  <input type="color" class="picker" data-name="${name}" value="${esc(hex.length === 7 ? hex : name === 'Brand' ? '#2563eb' : '#f4f4f5')}" aria-label="Pick a custom ${name === 'Brand' ? 'brand color' : 'gray'}"${dis}>
  <vscode-textfield class="hex" data-name="${name}" data-hex placeholder="${name === 'Brand' ? '#0a7d5a' : '#f4efe6'}" value="${esc(hex)}" aria-label="Custom ${name === 'Brand' ? 'brand color' : 'gray'} (hex)"${dis}></vscode-textfield>
</div>`;
      } else if ((FONT_FIELDS as string[]).includes(name)) {
        control = this.fontControl(name as FontField, shown, label, p, dis, esc);
      } else if (name === 'HeadingWeight' && p['x-kind'] !== 'enum') {
        const def = fallbackOf(p);
        const cur = shown ? (/^\d+$/.test(shown) ? shown : WEIGHTS[shown.toLowerCase()] ?? shown) : '';
        const known = HEADING_WEIGHTS.some(([v]) => v === cur);
        const opts = [`<vscode-option value=""${!set ? ' selected' : ''}>Default${def ? ` (${esc(def)})` : ''}</vscode-option>`,
          ...HEADING_WEIGHTS.map(([v, n]) => `<vscode-option value="${v}"${cur === v ? ' selected' : ''}>${v} ${n}</vscode-option>`),
          ...(cur && !known ? [`<vscode-option value="${esc(cur)}" selected>${esc(cur)}</vscode-option>`] : [])].join('');
        control = `<vscode-single-select data-name="${name}" aria-label="${esc(label)}"${dis}>${opts}</vscode-single-select>`;
      } else if (p['x-kind'] === 'enum' && p.enum?.length) {
        const def = fallbackOf(p);
        const opts = [`<vscode-option value=""${!set ? ' selected' : ''}>Default${def ? ` (${esc(def)})` : ''}</vscode-option>`,
          ...p.enum.map((o) => `<vscode-option value="${esc(o)}"${shown === o ? ' selected' : ''}>${esc(o)}</vscode-option>`)].join('');
        control = `<vscode-single-select data-name="${name}" aria-label="${esc(label)}"${dis}>${opts}</vscode-single-select>`;
      } else {
        const def = fallbackOf(p);
        control = `<vscode-textfield data-name="${name}" value="${esc(shown)}" placeholder="${esc(def || 'Default')}" aria-label="${esc(label)}"${dis}></vscode-textfield>`;
      }
      const picker = (FONT_FIELDS as string[]).includes(name) && !expression;
      const about = name === 'HeadingWeight' && p['x-kind'] !== 'enum' ? 'How bold headings are.' : p.description;
      const desc = picker ? '' : about ? `<div class="desc">${esc(about)}</div>` : '';
      parts.push(`<div class="row${set ? ' set' : ''}"><div class="lab"><span>${esc(label)}</span>${reset}</div>${control}${desc}</div>`);
    }
    return parts.join('\n');
  }

  /** A font field: a font (typed or picked) and a fallback style, or the raw font list when it's some other shape. */
  private fontControl(name: FontField, shown: string, label: string, p: SettingSchema, dis: string, esc: (s: unknown) => string): string {
    const parsed = parseStack(shown, name);
    const font = parsed?.font ?? splitStack(shown)[0] ?? '';
    const fb = parsed?.fallback ?? (name === 'MonoFont' ? 'mono' : 'sans');
    const what = name === 'BodyFont' ? 'body text' : name === 'HeadingFont' ? 'headings' : 'code';
    const def = p['x-default'] ?? (p.default !== undefined ? String(p.default) : '');
    const fbs = (['sans', 'serif', 'mono'] as const).map((f) => `<button type="button" class="view" data-fb="${f}" aria-pressed="${f === fb}"${font ? '' : ' disabled'}${dis}>${f === 'sans' ? 'Sans' : f === 'serif' ? 'Serif' : 'Mono'}</button>`).join('');
    let note = '';
    if (font) {
      const st = fontStatus(font, this.appFonts);
      const fbName = fb === 'mono' ? 'monospace' : fb === 'serif' ? 'serif' : 'sans-serif';
      if (!st.ok && st.suggestion?.google) {
        note = `<div class="note tip"><vscode-icon name="warning"></vscode-icon><div>Your app doesn\u2019t load ${esc(font)} yet, so most people would see the ${fbName} fallback. The sample loads it for you. <button class="link" data-fontlink="${esc(googleHref([st.suggestion.google]))}"${dis}>Add it to ${esc(this.uri ? vscode.workspace.asRelativePath(this.uri, false).replace(/^.*\//, '') : 'App.razor')}</button></div></div>`;
      } else if (!st.ok) {
        note = `<div class="desc">Your app doesn\u2019t load ${esc(font)}. That\u2019s fine if your users\u2019 devices have it; otherwise they see the ${fbName} fallback.</div>`;
      } else if (st.suggestion?.where === 'windows' || st.suggestion?.where === 'mac') {
        note = `<div class="desc">Built into ${st.suggestion.where === 'mac' ? 'Macs and iPhones' : 'Windows'}; elsewhere the ${fbName} fallback shows.</div>`;
      }
    }
    const pick = `<div class="fontpick"${parsed ? '' : ' hidden'}>
  <div class="combo"><input class="fin" data-font="${name}" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="lb-${name}" aria-label="${esc(label)}" spellcheck="false" autocomplete="off" value="${esc(font)}" placeholder="${esc(def ? `Default (${def})` : 'Default')}"${dis}>
  <span class="codicon codicon-chevron-down caret" aria-hidden="true"></span>
  <ul class="lb" id="lb-${name}" role="listbox" aria-label="${esc(label)} suggestions" hidden></ul></div>
  <div class="fbrow"><span class="muted">Fallback</span><span class="views" role="group" aria-label="${esc(label)} fallback">${fbs}</span><button type="button" class="link" data-fontmode="text">Edit as text</button></div>
  ${note}<div class="desc">The font for ${what}. The fallback shows wherever it isn\u2019t available.</div>
</div>`;
    const text = `<div class="fonttext"${parsed ? ' hidden' : ''}>
  <vscode-textfield data-name="${name}" value="${esc(shown)}" placeholder="${esc(def || 'Default')}" aria-label="${esc(label)} (CSS font list)"${dis}></vscode-textfield>
  <div class="desc">${esc(p.description ?? 'A CSS font list.')} <button type="button" class="link" data-fontmode="pick">Use the font picker</button>${parsed ? '' : ' (it replaces this list once you pick a font)'}</div>
</div>`;
    return `<div class="fontfield" data-field="${name}">${pick}${text}</div>`;
  }

  /** The Google Fonts stylesheets the sample loads: the app's own, and any web font picked that it doesn't load yet. */
  private fontLinks(values: Record<string, string>): string[] {
    const params: string[] = [];
    for (const f of FONT_FIELDS) {
      const raw = values[f];
      if (!raw || raw.startsWith('@')) { continue; }
      const font = splitStack(raw)[0];
      const st = font ? fontStatus(font, this.appFonts) : undefined;
      if (st && !st.ok && st.suggestion?.google) { params.push(st.suggestion.google); }
    }
    const extra = googleHref(params);
    return [...this.appFonts.googleHrefs, ...(extra ? [extra] : [])];
  }

  /** The suggestions for each font field, the app's own fonts first. */
  private fontLists() {
    const app = this.appFonts.families.map((family) => ({ family, where: 'app', fb: '' }));
    return Object.fromEntries(FONT_FIELDS.map((f) => [f, [...app, ...suggestionsFor(f)
      .filter((s) => !app.some((a) => a.family.toLowerCase() === s.family.toLowerCase()))
      .map((s) => ({ family: s.family, label: s.label, where: s.where, fb: s.fallback }))]]));
  }

  /** Put a font's stylesheet link in App.razor's <head>. */
  private async addFontLink(href: string) {
    if (!isSignedIn(this.account.state.plan)) { void vscode.commands.executeCommand('izzy.showGate', 'account', 'Editing the theme'); return; }
    const doc = await this.doc();
    if (!doc) { return; }
    const edit = addTagEdit(doc.getText(), `<link rel="stylesheet" href="${href.replace(/&/g, '&amp;')}" />`);
    if (!edit) { return; }
    if (await this.apply(doc, edit, 'Load a font')) {
      this.scheduleSave(doc);
      // The file may not be saved yet, so note the font here rather than reading it back.
      const families = [...href.matchAll(/family=([^:&]+)/g)].map((m) => decodeURIComponent(m[1]).replace(/\+/g, ' '));
      this.appFonts = { families: [...this.appFonts.families, ...families], googleHrefs: [...this.appFonts.googleHrefs, href] };
      await this.refresh();
    }
  }

  private html(webview: vscode.Webview): string {
    const nonce = Math.random().toString(36).slice(2);
    return `<!DOCTYPE html><html><head><meta charset="utf-8">
${elementsHead(webview, nonce, { frame: 'http: https:', style: 'https://fonts.googleapis.com', font: 'https://fonts.gstatic.com' })}
<link rel="stylesheet" href="${googleHref(ALL_GOOGLE)}">
<style>
  ${BASE_CSS}
  body { margin: 0; padding: 0; }
  /* Two columns that scroll on their own, so the sample stays in view while you go down the settings. */
  html, body { height: 100%; }
  .page { display: grid; grid-template-columns: minmax(280px, 360px) 1fr; height: 100vh; }
  .side { padding: 12px 16px 24px; border-right: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); overflow-y: auto; }
  .look { padding: 12px 16px 24px; min-width: 0; overflow-y: auto; }
  /* Narrow: one column, the sample first, scrolling as one page. */
  @media (max-width: 760px) { .page { grid-template-columns: 1fr; height: auto; } .side, .look { overflow: visible; } .look { order: -1; } .side { border-right: 0; } }
  header { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
  header h1 { font-size: 1.25em; font-weight: 600; margin: 0; }
  h2 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); margin: 18px 0 6px; }
  h3 { font-size: 1em; font-weight: 600; margin: 18px 0 6px; }
  .row { margin: 0 0 12px; }
  .row.set .lab span::after { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--vscode-textLink-foreground); margin-left: 6px; vertical-align: middle; }
  .lab { display: flex; align-items: center; gap: 4px; margin-bottom: 4px; font-weight: 600; min-height: 22px; }
  .reset { margin-left: auto; }
  .desc { color: var(--vscode-descriptionForeground); font-size: .92em; margin-top: 4px; line-height: 1.4; }
  vscode-single-select, vscode-textfield { width: 100%; }
  /* Font picker: a text box with suggestions, each shown in its own font. */
  .combo { position: relative; }
  .fin { box-sizing: border-box; width: 100%; height: 26px; padding: 3px 26px 3px 6px; font: inherit; color: var(--vscode-input-foreground);
         background: var(--vscode-input-background); border: 1px solid var(--vscode-settings-textInputBorder, var(--vscode-input-border, transparent)); border-radius: 2px; }
  .fin:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .fin::placeholder { color: var(--vscode-input-placeholderForeground); }
  .caret { position: absolute; right: 6px; top: 5px; pointer-events: none; color: var(--vscode-foreground); }
  .lb { position: absolute; z-index: 10; left: 0; right: 0; top: 100%; margin: 2px 0 0; padding: 4px 0; list-style: none; max-height: 280px; overflow-y: auto;
        background: var(--vscode-dropdown-background, var(--vscode-input-background)); border: 1px solid var(--vscode-focusBorder); border-radius: 2px; box-shadow: 0 4px 12px var(--vscode-widget-shadow, rgba(0,0,0,.3)); }
  .lb .grp { padding: 4px 8px 2px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); }
  .lb [role=option] { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 3px 8px; cursor: pointer; }
  .lb [role=option] .fname { font-size: 1.15em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lb [role=option] .where { font-size: .85em; color: var(--vscode-descriptionForeground); white-space: nowrap; }
  .lb [role=option].active, .lb [role=option]:hover { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
  .lb [role=option].active .where { color: inherit; }
  .fbrow { display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
  .fbrow .link { margin-left: auto; }
  .view:disabled { opacity: .5; cursor: default; }
  .swatches { display: flex; flex-wrap: wrap; gap: 4px; }
  .sw { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px 3px 4px; border-radius: 12px; border: 1px solid var(--vscode-widget-border, #8884);
        background: transparent; color: var(--vscode-foreground); font: inherit; cursor: pointer; }
  .sw:hover { background: var(--vscode-list-hoverBackground); }
  .sw.on { border-color: var(--vscode-focusBorder); box-shadow: inset 0 0 0 1px var(--vscode-focusBorder); }
  .sw:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .sw[disabled] { opacity: .6; cursor: default; }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: var(--vscode-descriptionForeground); box-shadow: inset 0 0 0 1px #0003; flex: none; }
  .dot.def { background: conic-gradient(#888 0 25%, transparent 0 50%, #888 0 75%, transparent 0) 0 0 / 7px 7px; }
  .custom { display: flex; gap: 6px; align-items: center; margin-top: 6px; }
  .custom .hex { flex: 1; }
  input[type=color] { width: 32px; height: 26px; padding: 0 2px; border: 1px solid var(--vscode-widget-border, #8884); background: transparent; border-radius: 2px; cursor: pointer; }
  .note { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; margin: 8px 0; border-radius: 4px;
          background: var(--vscode-textBlockQuote-background, #8881); line-height: 1.45; }
  .expr { line-height: 1.5; }
  .shots { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .shots.single { grid-template-columns: 1fr; }
  @media (max-width: 1100px) { .shots { grid-template-columns: 1fr; } }
  .shot { min-width: 0; }
  .shots.single .cap { display: none; }
  /* The scheme not shown stays loaded out of sight, so contrast is still checked in both. */
  .shot.away { position: absolute; left: -20000px; top: 0; width: 640px; }
  .look { position: relative; }
  .tools { display: flex; gap: 8px; align-items: center; margin-left: auto; flex-wrap: wrap; }
  .shot .cap { display: flex; align-items: center; gap: 6px; color: var(--vscode-descriptionForeground); margin-bottom: 4px; }
  .frame { position: relative; overflow: hidden; border: 1px solid var(--vscode-widget-border, #8884); border-radius: 4px; background: #fff; }
  .frame iframe { position: absolute; top: 0; left: 0; border: 0; width: 1024px; height: 768px; transform-origin: top left; display: block; }
  .msg { padding: 28px 16px; text-align: center; color: var(--vscode-descriptionForeground); border: 1px dashed var(--vscode-widget-border, #8886); border-radius: 4px; line-height: 1.6; }
  .msg vscode-button { margin-top: 8px; }
  .msg vscode-progress-ring { display: block; margin: 0 auto 10px; }
  .views { display: inline-flex; border: 1px solid var(--vscode-widget-border, #8886); border-radius: 4px; overflow: hidden; }
  .view { font: inherit; background: transparent; color: var(--vscode-foreground); border: 0; padding: 3px 10px; cursor: pointer; }
  .view[aria-pressed="true"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .view:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .view[disabled] { opacity: .5; cursor: default; }
  .lookNote { margin: 0 0 8px; } .lookNote:empty { display: none; }
  .look header { align-items: center; }
  table { border-collapse: collapse; width: 100%; max-width: 720px; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--vscode-widget-border, #8883); vertical-align: top; }
  th { font-weight: 600; color: var(--vscode-descriptionForeground); }
  td.r { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .pass { color: var(--vscode-testing-iconPassed, #3a3); }
  .fail { color: var(--vscode-testing-iconFailed, #d33); }
  .pair { display: inline-flex; vertical-align: middle; margin-right: 4px; }
  .pair i { width: 10px; height: 14px; display: inline-block; box-shadow: inset 0 0 0 1px #0003; }
  .tip { margin-top: 8px; }
  .foot { margin-top: 18px; display: flex; gap: 14px; flex-wrap: wrap; }
</style></head><body>
<div class="page">
  <section class="side" aria-label="Theme settings">
    <header><h1>Theme</h1><button class="link file" data-msg="openFile" title="Open the file the theme is in"></button></header>
    <div id="controls"></div>
    <div class="foot"><button class="link" data-msg="docs">Theming docs</button><button class="link" data-msg="feedback">Feedback</button></div>
  </section>
  <section class="look" aria-label="Your app">
    <header><h1 id="lookTitle">Sample</h1><span class="tools"><span class="views" role="group" aria-label="Show"><button type="button" class="view" data-view="sample" aria-pressed="true">Sample</button><button type="button" class="view" data-view="app" aria-pressed="false">Your app</button></span><span class="views" role="group" aria-label="Color scheme"><button type="button" class="view scheme" data-scheme="light" aria-pressed="false">Light</button><button type="button" class="view scheme" data-scheme="dark" aria-pressed="false">Dark</button><button type="button" class="view scheme" data-scheme="both" aria-pressed="false">Both</button></span></span></header>
    <p id="lookNote" class="muted lookNote"></p>
    <div id="nosrc" class="msg" hidden></div>
    <div id="shots" class="shots" hidden>
      <div class="shot"><div class="cap"><vscode-icon name="color-mode"></vscode-icon>Light</div><div class="frame"><iframe data-scheme="light" title="Your app in light mode" tabindex="-1"></iframe></div></div>
      <div class="shot"><div class="cap"><vscode-icon name="color-mode"></vscode-icon>Dark</div><div class="frame"><iframe data-scheme="dark" title="Your app in dark mode" tabindex="-1"></iframe></div></div>
    </div>
    <h3>Contrast</h3>
    <div id="contrast" class="muted">Contrast is checked on the theme's real colors, in light and dark, once they show above.</div>
  </section>
</div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const PAIRS = ${JSON.stringify(PAIRS)};
  const PROBES = ${JSON.stringify(PROBES)};
  const controls = document.getElementById('controls'), shots = document.getElementById('shots'), nosrc = document.getElementById('nosrc');
  const frames = { light: document.querySelector('iframe[data-scheme=light]'), dark: document.querySelector('iframe[data-scheme=dark]') };
  let live = { attrs: {}, vars: {} }, approx = {}, links = [], fonts = {}, fontModes = {}, view = 'sample', probes = {}, results = {}, values = {}, lastProbes = '';

  ${CONTRAST_JS}

  // ---- Frames: the running app's page, forced light and dark, shown at 1024 wide and scaled to fit ----
  // Light, Dark or Both. One scheme fills the column at up to full size; Both shows them side by side.
  const lookEl = document.querySelector('.look');
  const saved = (() => { try { return (vscode.getState() || {}).scheme; } catch { return undefined; } })();
  let scheme = saved || '';
  const pickScheme = (s) => {
    scheme = s;
    try { vscode.setState(Object.assign({}, vscode.getState() || {}, { scheme: s })); } catch {}
    document.querySelectorAll('.scheme').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scheme === s)));
    shots.classList.toggle('single', s !== 'both');
    for (const [k, f] of Object.entries(frames)) f.closest('.shot').classList.toggle('away', s !== 'both' && k !== s);
    fit();
  };
  // Room for the Contrast heading and its table (an estimate until the table is drawn); warnings can scroll.
  const contrastRoom = () => {
    const h3 = document.querySelector('.look > h3'), table = document.querySelector('#contrast table');
    const head = h3 ? h3.offsetHeight + 28 : 48;
    return head + (table ? table.offsetHeight : 32 + PAIRS.length * 28) + 16;
  };
  const fit = () => {
    for (const [k, f] of Object.entries(frames)) {
      const box = f.parentElement, w = box.clientWidth;
      if (!w) continue;
      if (scheme === 'both' || box.closest('.away')) {
        const s = w / 1024;
        f.style.transform = 'scale(' + s + ')';
        f.style.width = '1024px'; f.style.height = '768px';
        box.style.height = Math.round(640 * s) + 'px';
      } else {
        // At full size up to 1024 wide, scaled down below that; as tall as the column allows
        // while leaving the contrast table on screen under it.
        const s = Math.min(1, w / 1024);
        const top = box.getBoundingClientRect().top - lookEl.getBoundingClientRect().top + lookEl.scrollTop;
        const h = Math.max(280, Math.min(lookEl.clientHeight - top - contrastRoom(), 760));
        f.style.transform = 'scale(' + s + ')';
        f.style.width = (w / s) + 'px'; f.style.height = (h / s) + 'px';
        box.style.height = Math.round(h) + 'px';
      }
    }
  };
  window.addEventListener('resize', fit);
  new ResizeObserver(fit).observe(shots);
  // In the sample, a custom color is set directly (approx); the app works it out itself.
  const themeFor = (scheme) => ({ attrs: Object.assign({}, live.attrs, { 'data-ib-color-scheme': scheme }), vars: view === 'sample' ? Object.assign({}, live.vars, approx) : live.vars, links: view === 'sample' ? links : [] });
  // The frame's name carries its scheme and theme through reloads (the relay's page script applies it first).
  const name = (scheme) => { frames[scheme].name = 'izzy-theme:' + JSON.stringify(themeFor(scheme)); };
  const send = (scheme) => {
    const f = frames[scheme];
    name(scheme);
    if (!f.getAttribute('src') || !f.contentWindow) return;
    const theme = themeFor(scheme);
    f.contentWindow.postMessage({ izzy: 'theme', keep: true, scheme, theme, measure: { pairs: PAIRS, probes: scheme === 'light' ? PROBES : [] } }, '*');
  };
  for (const f of Object.values(frames)) f.addEventListener('load', () => setTimeout(() => send(f.dataset.scheme), 150));
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.izzy === 'measured' && (e.source === frames.light.contentWindow || e.source === frames.dark.contentWindow)) {
      if (d.error) { console.warn(d.error); return; }
      results[d.scheme] = d.pairs;
      const found = {};
      const now = {};
      for (const p of d.probes || []) if (p.attr === 'data-izzy-now' && p.color) now[p.value] = p.color.join();
      for (const p of d.probes || []) {
        if (!p.color || p.attr === 'data-izzy-now') continue;
        // Same as the current color and not the current choice: the name just inherited it. Keep the guess.
        const setting = p.attr === 'data-ib-brand' ? 'Brand' : 'Gray';
        const current = (values[setting] || (setting === 'Brand' ? 'blue' : 'neutral')).toLowerCase();
        if (now[setting] === p.color.join() && current !== p.value) continue;
        found[p.attr + ':' + p.value] = probes[p.attr + ':' + p.value] = p.color;
      }
      if (Object.keys(found).length && JSON.stringify(found) !== lastProbes) { lastProbes = JSON.stringify(found); vscode.postMessage({ type: 'probes', probes: found }); }
      paintProbes();
      renderContrast();
    }
  });
  // Blazor pages re-render after load (and hot reload reloads them): measure again now and then.
  setInterval(() => { send('light'); send('dark'); }, 4000);

  const paintProbes = () => {
    document.querySelectorAll('[data-probe]').forEach((d) => { const c = probes[d.dataset.probe]; if (c) d.style.background = 'rgb(' + c.join(',') + ')'; });
  };

  // ---- Contrast table ----
  const fmt = (r) => r.toFixed(r < 10 ? 1 : 0) + ':1';
  const sw = (c) => '<i style="background:rgb(' + c.join(',') + ')"></i>';
  const renderContrast = () => {
    const box = document.getElementById('contrast');
    if (!results.light && !results.dark) return;
    let fails = [], rows = '';
    for (const p of PAIRS) {
      const cells = ['light', 'dark'].map((s) => {
        const m = (results[s] || []).find((x) => x.id === p.id);
        if (!m) return '<td class="r muted">\\u2014</td>';
        const r = ratio(m.fg, m.bg), ok = r >= p.min - 0.005;
        if (!ok) fails.push({ p, scheme: s, m, r });
        return '<td class="r"><span class="pair">' + sw(m.fg) + sw(m.bg) + '</span><span class="' + (ok ? 'pass' : 'fail') + '">' + fmt(r) + (ok ? ' \\u2713' : ' \\u2717') + '</span></td>';
      });
      if (cells.every((c) => c.includes('\\u2014'))) continue;
      rows += '<tr><td>' + p.label + ' <span class="muted">(' + p.min + ':1)</span></td>' + cells.join('') + '</tr>';
    }
    // One note per check, naming the schemes it fails in.
    let tips = '';
    for (const p of PAIRS) {
      const mine = fails.filter((f) => f.p === p);
      if (!mine.length) continue;
      const where = mine.map((f) => fmt(f.r) + ' in ' + f.scheme).join(' and ');
      let tip = '<div class="note tip"><vscode-icon name="warning"></vscode-icon><div>' + p.label + ': ' + where + ', under WCAG AA\u2019s ' + p.min + ':1. ';
      const light = mine.find((f) => f.scheme === 'light');
      const better = p.id === 'onPrimary' && light && /^#[0-9a-f]{6}$/i.test(values.Brand || '') ? nearestPassing(light.m.bg, light.m.fg, p.min) : null;
      if (better) tip += 'The nearest brand color that passes in light mode is <code>' + better + '</code>. <button class="link" data-set="Brand" data-value="' + better + '">Use ' + better + '</button>';
      else if (p.cause === 'Brand') tip += 'Try another brand color, or one of the built-in ones.';
      else tip += 'Try another gray, or check colors your own CSS sets.';
      tips += tip + '</div></div>';
    }
    box.className = '';
    box.innerHTML = '<table><thead><tr><th>Check</th><th>Light</th><th>Dark</th></tr></thead><tbody>' + rows + '</tbody></table>' + tips +
      (fails.length ? '' : '<p class="muted">Every check passes WCAG AA in both schemes.</p>');
    fit();
  };

  // ---- Controls ----
  const post = (type, name, value) => vscode.postMessage({ type, name, value });
  const valueOf = (el) => String(el.value ?? '').trim();
  document.addEventListener('change', (e) => {
    const el = e.target.closest && e.target.closest('[data-name]');
    if (!el || el.classList.contains('sw')) return;
    if (el.hasAttribute('data-hex')) {
      const v = valueOf(el).replace(/^#?/, '#');
      if (v === '#') { post('unset', el.dataset.name); return; }
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) { el.setAttribute('invalid', ''); return; }
      el.removeAttribute('invalid');
      post('set', el.dataset.name, v.toLowerCase());
      return;
    }
    if (el.type === 'color') { post('set', el.dataset.name, el.value.toLowerCase()); return; }
    const v = valueOf(el);
    post(v ? 'set' : 'unset', el.dataset.name, v);
  }, true);
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el && el.type === 'color' && el.dataset.name) post('live', el.dataset.name, el.value.toLowerCase());
  }, true);
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-msg], [data-reset], .sw[data-value], [data-set]');
    if (!t || t.disabled || t.hasAttribute('disabled')) return;
    if (t.dataset.msg) { vscode.postMessage({ type: t.dataset.msg }); return; }
    if (t.dataset.reset) { post('unset', t.dataset.reset); return; }
    if (t.dataset.set) { post('set', t.dataset.set, t.dataset.value); return; }
    if (t.dataset.value) post('set', t.dataset.name, t.dataset.value);
  });
  document.addEventListener('keydown', (e) => {
    const t = e.target.closest && e.target.closest('vscode-icon[data-reset]');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); }
  });

  // ---- Font picker ----
  ${FONT_JS}
  const WHERE = { app: 'Your app loads it', device: 'Every device', windows: 'Windows', mac: 'Mac', web: 'Web font' };
  const GROUPS = [['app', 'Your app\u2019s fonts'], ['device', 'Built in'], ['web', 'Web fonts']];
  const fieldOf = (el) => el.closest('.fontfield');
  const fbOf = (field) => (field.querySelector('[data-fb][aria-pressed=true]') || {}).dataset?.fb || (field.dataset.field === 'MonoFont' ? 'mono' : 'sans');
  const setFontMode = (name, mode) => {
    const f = controls.querySelector('.fontfield[data-field=' + name + ']');
    if (!f) return;
    f.querySelector('.fontpick').hidden = mode === 'text';
    f.querySelector('.fonttext').hidden = mode !== 'text';
  };
  let activeFont = -1, restoring = false;
  const optionsFor = (input) => {
    const q = input.value.trim().toLowerCase();
    const list = fonts[input.dataset.font] || [];
    // Filter only once the text differs from the current font, so opening the list shows everything.
    const typed = input.dataset.typed === '1' && q;
    return list.filter((o) => !typed || o.family.toLowerCase().includes(q) || String(o.label || '').toLowerCase().includes(q));
  };
  const openList = (input) => {
    const lb = input.parentElement.querySelector('.lb');
    const opts = optionsFor(input);
    let html = '', i = 0;
    for (const [g, title] of GROUPS) {
      const mine = opts.filter((o) => (g === 'device' ? o.where === 'device' || o.where === 'windows' || o.where === 'mac' : o.where === g));
      if (!mine.length) continue;
      html += '<li class="grp" role="presentation">' + title + '</li>';
      for (const o of mine) {
        const fam = o.family.replace(/["<>&]/g, '');
        html += '<li role="option" id="' + input.dataset.font + '-o' + i + '" data-i="' + (i++) + '" data-family="' + fam + '" data-fb="' + (o.fb || '') + '" aria-selected="false">' +
          '<span class="fname" style="font-family: &quot;' + fam.replace(/'/g, '') + '&quot;, var(--vscode-font-family)">' + (o.label || fam) + '</span><span class="where">' + WHERE[o.where] + '</span></li>';
      }
    }
    if (!html) { closeList(input); return; }
    lb.innerHTML = html; lb.hidden = false; input.setAttribute('aria-expanded', 'true');
    activeFont = -1; input.removeAttribute('aria-activedescendant');
  };
  const closeList = (input) => {
    const lb = input.parentElement.querySelector('.lb');
    lb.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); activeFont = -1;
  };
  const moveActive = (input, d) => {
    const items = [...input.parentElement.querySelectorAll('[role=option]')];
    if (!items.length) return;
    activeFont = (activeFont + d + items.length) % items.length;
    items.forEach((it, i) => { it.classList.toggle('active', i === activeFont); it.setAttribute('aria-selected', String(i === activeFont)); });
    input.setAttribute('aria-activedescendant', items[activeFont].id);
    items[activeFont].scrollIntoView({ block: 'nearest' });
  };
  const commitFont = (input, family, fb) => {
    const field = fieldOf(input);
    if (fb) field.querySelectorAll('[data-fb]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.fb === fb)));
    input.value = family; input.dataset.typed = '';
    const stack = composeStack(family, fbOf(field));
    if (input.defaultValue === family && !fb) return;
    input.defaultValue = family;
    post(stack ? 'set' : 'unset', input.dataset.font, stack);
  };
  document.addEventListener('focusin', (e) => { if (!restoring && e.target.classList?.contains('fin')) openList(e.target); });
  document.addEventListener('focusout', (e) => {
    const input = e.target.classList?.contains('fin') ? e.target : null;
    if (!input) return;
    // Clicking an option takes focus away first; let that click land.
    setTimeout(() => { if (document.activeElement !== input) { closeList(input); if (input.value.trim() !== input.defaultValue) commitFont(input, input.value.trim()); } }, 150);
  });
  document.addEventListener('input', (e) => { if (e.target.classList?.contains('fin')) { e.target.dataset.typed = '1'; openList(e.target); } });
  document.addEventListener('keydown', (e) => {
    const input = e.target.classList?.contains('fin') ? e.target : null;
    if (!input) return;
    const open = input.getAttribute('aria-expanded') === 'true';
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(input); moveActive(input, 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!open) openList(input); moveActive(input, -1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const it = activeFont >= 0 ? input.parentElement.querySelectorAll('[role=option]')[activeFont] : null;
      closeList(input);
      if (it) commitFont(input, it.dataset.family, it.dataset.fb); else commitFont(input, input.value.trim());
    } else if (e.key === 'Escape' && open) { e.preventDefault(); closeList(input); input.value = input.defaultValue; input.dataset.typed = ''; }
  });
  document.addEventListener('mousedown', (e) => {
    const it = e.target.closest && e.target.closest('.lb [role=option]');
    if (!it) return;
    e.preventDefault();
    const input = it.closest('.combo').querySelector('.fin');
    closeList(input); commitFont(input, it.dataset.family, it.dataset.fb);
  });
  document.addEventListener('click', (e) => {
    const fb = e.target.closest && e.target.closest('[data-fb]');
    if (fb && !fb.disabled) {
      const field = fieldOf(fb), input = field.querySelector('.fin');
      field.querySelectorAll('[data-fb]').forEach((b) => b.setAttribute('aria-pressed', String(b === fb)));
      const stack = composeStack(input.value, fb.dataset.fb);
      if (stack) post('set', input.dataset.font, stack);
      return;
    }
    const mode = e.target.closest && e.target.closest('[data-fontmode]');
    if (mode) { const f = fieldOf(mode).dataset.field; fontModes[f] = mode.dataset.fontmode; setFontMode(f, mode.dataset.fontmode); return; }
    const link = e.target.closest && e.target.closest('[data-fontlink]');
    if (link && !link.disabled) vscode.postMessage({ type: 'fontlink', value: link.dataset.fontlink });
  });

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'controls') {
      // Keep focus on the control that had it.
      const active = document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-name], [data-reset], [data-font], [data-fb]');
      const key = active ? (active.dataset.name || active.dataset.font || active.dataset.fb || '') + '|' + (active.dataset.value || active.dataset.reset || '') + '|' + active.tagName : '';
      controls.innerHTML = data.html;
      document.querySelector('header .file').textContent = data.file;
      values = data.values || {};
      for (const [k, c] of Object.entries(data.swatches || {})) if (!probes[k]) probes[k] = c;
      paintProbes();
      if (key) {
        const again = [...controls.querySelectorAll('[data-name], [data-reset], [data-font], [data-fb]')].find((el) => ((el.dataset.name || el.dataset.font || el.dataset.fb || '') + '|' + (el.dataset.value || el.dataset.reset || '') + '|' + el.tagName) === key);
        if (again) { restoring = true; again.focus(); restoring = false; }
      }
      live = data.live; approx = data.approx || {}; links = data.links || []; fonts = data.fonts || {}; send('light'); send('dark');
      // A font field switched to text (or back) stays that way while the page is open.
      for (const [f, mode] of Object.entries(fontModes)) setFontMode(f, mode);
      if (!scheme) {
        const cs = String(values.ColorScheme || '').toLowerCase();
        pickScheme(cs === 'light' || cs === 'dark' ? cs : document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light') ? 'light' : 'dark');
      }
      renderContrast(); note();
    }
    if (data.type === 'live') { live = data.live; approx = data.approx || {}; links = data.links || links; send('light'); send('dark'); note(); }
    // Hot reload applied a change (the Preview reloads too): load the pages again.
    if (data.type === 'reload') { for (const f of Object.values(frames)) { const src = f.getAttribute('src'); if (src) { name(f.dataset.scheme); f.setAttribute('src', src); } } }
    if (data.type === 'src') {
      view = data.view || 'app';
      document.querySelectorAll('.view[data-view]').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.view === view)); });
      const sb = document.querySelector('.view[data-view=sample]');
      sb.disabled = !data.canSample;
      sb.title = data.canSample ? 'A page made to show the theme, ready at once' : 'The sample needs the app\u2019s IzzyBlazor package restored (dotnet restore)';
      document.getElementById('lookTitle').textContent = view === 'sample' ? 'Sample' : 'Your app';
      note();
      if (data.src) {
        nosrc.hidden = true; shots.hidden = false;
        for (const f of Object.values(frames)) if (f.getAttribute('src') !== data.src) { name(f.dataset.scheme); f.setAttribute('src', data.src); }
        fit();
      } else {
        shots.hidden = true; nosrc.hidden = false;
        for (const f of Object.values(frames)) f.removeAttribute('src');
        results = {};
        nosrc.innerHTML = data.starting ? '<vscode-progress-ring></vscode-progress-ring><div>Building your app to show the theme on it\\u2026<br><span class=\\'muted\\'>The first build can take a little while.</span></div>'
          : data.stopped ? 'Your app stopped, so the theme can\\u2019t be shown on it.<br><vscode-button data-msg="start" icon="refresh">Start It Again</vscode-button> <vscode-button secondary data-msg="output" icon="output">Show Output</vscode-button>'
          : data.other ? 'Another app is running. Show this one to see the theme on it.<br><vscode-button data-msg="start">Show This App</vscode-button>'
          : 'Your app shows here, in light and dark, as you change the theme.<br><vscode-button data-msg="start">Show My App</vscode-button>';
      }
    }
  });
  // Under the title: what the views are, and when a custom color is approximate.
  const note = () => {
    const el = document.getElementById('lookNote');
    if (view !== 'sample') { el.textContent = ''; return; }
    el.textContent = Object.keys(approx).length
      ? 'A custom color is approximated in the sample. Your app shows it as the library works it out.'
      : 'Styled with your IzzyBlazor version\u2019s own colors, fonts and radius. Your app shows the real components.';
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.view');
    if (!b || b.disabled || b.getAttribute('aria-pressed') === 'true') return;
    if (b.dataset.scheme) { pickScheme(b.dataset.scheme); return; }
    vscode.postMessage({ type: 'view', value: b.dataset.view });
  });
  if (scheme) pickScheme(scheme);
  // Everything sent before this point was lost: ask for it now.
  vscode.postMessage({ type: 'ready' });
</script></body></html>`;
  }
}

/**
 * Contrast math for the page (WCAG 2 relative luminance and contrast ratio), and the nearest color to a
 * brand fill whose black or white text passes. Plain JavaScript, so the page and the tests share it.
 */
export const CONTRAST_JS = String.raw`
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const toHsl = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  };
  const fromHsl = ([h, s, l]) => {
    if (!s) { const v = Math.round(l * 255); return [v, v, v]; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
  };
  const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
  // Same hue and saturation, lightness moved the least, until the text on it (as the app draws it) reaches min.
  const nearestPassing = (rgb, text, min) => {
    const [h, s, l] = toHsl(rgb);
    const ok = (c) => ratio(c, text) >= min + 0.05;
    for (let d = 0.005; d <= 0.6; d += 0.005) {
      for (const L of [l - d, l + d]) {
        if (L < 0 || L > 1) continue;
        const c = fromHsl([h, s, L]);
        if (ok(c)) return hex(c);
      }
    }
    return null;
  };
`;
