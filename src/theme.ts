// The Theme page: the app's look in one place. It edits the <IzzyTheme> tag in App.razor's <head> (brand
// color, grays, preset, radius, density, fonts, color scheme), shows the running app in light and dark side
// by side, and checks the contrast of the colors the app really ends up with, in both schemes.
//
// Edits go straight into App.razor (undoable, saved by default so hot reload picks them up). While a color
// is being picked, the change is shown on the page first: in the sample, the <head> `izzy theme vars` gives
// (exactly what IzzyTheme will write); in the app, data-ib-* attributes the preview relay's page script puts
// on <html>.
import { readAppColors } from './appColorFiles';
import { lastChangeLabel, undoLastChange } from './review';
import { COLOR_GROUPS, COLORS_CSS, COLORS_HTML, COLORS_JS } from './colorsTab';
import type { Token } from './tokenText';
import { F, has } from './capabilities';
import { execFile } from 'node:child_process';
import * as http from 'node:http';
import * as https from 'node:https';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Account, isSignedIn } from './account';
import { Izzy, SettingSchema } from './cli';
import { ComponentData } from './components';
import { BASE_CSS, elementsHead, elementsOptions } from './elements';
import { tabIcon } from './icons';
import { LiveTheme, Preview } from './preview';
import { pickProject, ProjectInfo } from './project';
import { SampleServer, startSampleServer } from './themeSample';
import { ALL_SUGGESTIONS, AppFonts, FONT_FIELDS, FONT_JS, FontField, findAppFonts, fontStatus, googleHref, parseStack, splitStack, suggestionsFor } from './themeFonts';
import { addTagEdit, findThemeTag, resetAllEdit, setAttrEdit, TextEdit, ThemeTag, unsetAttrEdit } from './themeTag';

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

/**
 * One short line under a setting, in the page's own words. izzy's description is IzzyTheme's API documentation
 * (BrandPalette, ThemeScope): it's the label's tooltip instead. Settings without a line need none.
 */
const HINTS: Record<string, string> = {
  Brand: 'Buttons, links and selection.',
  Gray: 'The page, surfaces, borders and muted text.',
};
/** What each preset is, from the library's own docs for ThemePreset. TODO(cli): enum descriptions in describe's schema. */
const PRESET_HINTS: Record<string, string> = {
  Standard: '36px controls, medium radius, light shadows. Blue on Neutral.',
  Compact: 'For dense data and admin: 32px controls, small radius, borders only. Indigo on Slate.',
  Soft: 'For consumer apps: 40px controls, roomy, large radius. Teal on Neutral.',
  Editorial: 'For reading and docs: Newsreader headings, large radius. Ink on Stone.',
};
/** Radius choices drawn with their corner. */
const CORNERS: Record<string, string> = { None: '0', Sm: '2px', Md: '4px', Lg: '7px', Full: '999px' };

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
 * `izzy theme vars` options for the tag's values: each setting as --kebab-name, an enum's value in kebab case
 * (OkabeIto: okabe-ito), a heading weight as a number. Razor expressions (@...) and settings izzy's IzzyTheme
 * doesn't have are left out.
 */
export function themeVarsArgs(values: Record<string, string>, schemas: Record<string, SettingSchema>, known: Set<string>): string[] {
  const kebab = (x: string) => x.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const args: string[] = [];
  for (const [name, raw] of Object.entries(values)) {
    if (!known.has(name) || !raw || raw.trim().startsWith('@')) { continue; }
    let v = shownValue(raw, schemas[name]).trim();
    if (!v) { continue; }
    if (name === 'HeadingWeight' && !/^\d+$/.test(v)) { const n = WEIGHTS[v.toLowerCase().replace(/[^a-z]/g, '')]; if (!n) { continue; } v = n; }
    else if (schemas[name]?.['x-kind'] === 'enum') { v = kebab(v); }
    args.push(`--${kebab(name)}`, v);
  }
  return args;
}

/**
 * Windows' display scaling (AppliedDPI / 96), so the page can tell it from VS Code's zoom: both raise a webview's
 * devicePixelRatio, and only the zoom is undone (a browser shows the app at the display scaling too). Elsewhere
 * undefined: the page then takes the zoom from the window.zoomLevel setting.
 */
let scale: Promise<number | undefined> | undefined;
function displayScale(): Promise<number | undefined> {
  scale ??= process.platform !== 'win32' ? Promise.resolve(undefined) : new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Control Panel\\Desktop\\WindowMetrics', '/v', 'AppliedDPI'], { timeout: 3000, windowsHide: true }, (err, out) => {
      const m = /AppliedDPI\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(out ?? '');
      resolve(!err && m ? parseInt(m[1], 16) / 96 : undefined);
    });
  });
  return scale;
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

/** What the Colors tab reads: the library's CSS variables and color names (`describe tokens`, through TokenHelp). */
export interface ColorSource {
  libraryTokens(project: ProjectInfo): Promise<Token[]>;
  libraryColors(project: ProjectInfo): Promise<Set<string>>;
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
  /** What the views show: izzy's sample (default) or the app. */
  private view: 'sample' | 'app' = 'sample';
  /**
   * izzy's sample, served at 127.0.0.1; `key` is the app and library version it was made for, `page` its address
   * (a new one for each page izzy makes, so the frames load it). No `page` yet: izzy is still making it.
   */
  private sample: { server: SampleServer; url: string; key?: string; page?: string } | undefined;
  private pages = 0;
  private sampleMissing = false;
  /** IzzyTheme's settings as izzy's component list names them: the ones `theme vars` takes. */
  private known = new Set<string>([...PARAMS.map((p) => p.name), 'ChartPalette', 'Scrollbars']);
  /** The theme's <head> for the sample: the latest values asked for, and whether izzy is working on some now. */
  private headNext: Record<string, string> | undefined;
  private headBusy = false;
  /** Each <head> izzy made, by its arguments: going back to a value, or one asked for on hover, shows at once. */
  private heads = new Map<string, string>();
  /** A value the pointer rests on (a switch or a dot), asked of izzy ahead of the click. */
  private prefetchNext: Record<string, string> | undefined;
  private prefetching = false;
  private headKey: string | undefined;
  /** The theme's <head> being worked out for the values last shown. */
  private headDone: Promise<void> = Promise.resolve();
  private colorsTimer: NodeJS.Timeout | undefined;
  private colorWatcher: vscode.FileSystemWatcher | undefined;

  constructor(private readonly context: vscode.ExtensionContext, private readonly izzy: Pick<Izzy, 'log' | 'json'>, private readonly account: Account,
    private readonly data: ComponentData, private readonly preview: Preview, private readonly colorSource?: ColorSource) {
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
    clearTimeout(this.colorsTimer);
    this.colorWatcher?.dispose();
    this.sample?.server.close();
    this.panel?.dispose();
    this.subs.forEach((d) => d.dispose());
  }

  /**
   * The Appearance page: Theme, Colors and Icons tabs. `tab` opens it on one; `add` starts a new color there
   * (New Color…).
   */
  async open(tab?: 'theme' | 'colors' | 'icons', add = false, projectArg?: ProjectInfo) {
    const project = projectArg ?? await pickProject({ requireIzzy: true, uri: vscode.window.activeTextEditor?.document.uri });
    if (!project) { return; }
    const uri = await findAppPage(project);
    if (!uri) {
      void vscode.window.showWarningMessage(`${project.name} has no App.razor with a <head>, where the app's theme (<IzzyTheme>) goes.`);
      return;
    }
    if (this.project?.root.fsPath !== project.root.fsPath) { this.started = false; this.heads.clear(); }
    this.project = project;
    this.uri = uri;
    this.schemas = { ...FALLBACK };
    this.appFonts = await findAppFonts(uri, project.root);
    try {
      const catalog = await this.data.get(project);
      const desc = catalog.components.find((c) => c.name === 'IzzyTheme' || c.id === 'izzy-theme' || c.id === 'IzzyTheme');
      if (desc) { this.known = new Set(Object.keys(desc.parameters.properties)); }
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
      this.panel = vscode.window.createWebviewPanel('izzy.theme', 'Appearance', vscode.ViewColumn.Active,
        { ...elementsOptions(), retainContextWhenHidden: true });
      this.panel.iconPath = tabIcon();
      this.panel.onDidDispose(() => {
        this.panel = undefined;
        this.colorWatcher?.dispose();
        this.colorWatcher = undefined;
        this.started = false;
        this.lastSrc = undefined;
        this.preview.applyTheme(undefined);
      });
      this.panel.webview.onDidReceiveMessage((m) => void this.onMessage(m));
      this.panel.webview.html = this.html(this.panel.webview);
    }
    this.panel.title = `Appearance: ${project.name}`;
    this.watchColors(project);
    void this.sendColors();
    if (tab) { this.pendingTab = { tab, add }; void this.panel.webview.postMessage({ type: 'tab', tab, add }); }
    // The page shows "Preparing the sample" until izzy has made it (about a second), then the sample.
    void this.sendSrc(true);
    await this.prepareSample();
    await this.refresh();
    // The theme's own <head> first, so the sample opens in the app's theme rather than the default one.
    await this.headDone;
    await this.sendSrc(true);
  }

  /**
   * izzy's sample (`izzy theme sample`), made once for the app and its library version: its markup doesn't change
   * with the theme, only the <head> does (updateHead).
   */
  private async prepareSample() {
    if (!this.project) { return; }
    const project = this.project;
    try {
      if (!this.sample) {
        const server = await startSampleServer();
        this.sample = { server, url: (await vscode.env.asExternalUri(vscode.Uri.parse(server.url))).toString(true) };
      }
      const key = `${project.csproj.fsPath}|${project.izzyVersion ?? ''}`;
      if (this.sample.key === key) { return; }
      // Another app or library version: the heads izzy made for the last one don't apply.
      this.heads.clear();
      const r = await this.izzy.json<{ html: string; assets: string; version?: string; source?: string }>(
        ['theme', 'sample', '--base', `${this.sample.url}assets/`, '--project', project.csproj.fsPath], { cwd: project.root.fsPath });
      this.sample.server.setPage(r.html, r.assets);
      this.sample.key = key;
      this.sample.page = `${this.sample.url}?page=${++this.pages}`;
      this.headKey = undefined;
      this.sampleMissing = false;
      this.izzy.log.info(`Theme: izzy's sample for IzzyBlazor ${r.version ?? '?'} (${r.source === 'tool' ? 'izzy\u2019s own copy of the library' : 'the app\u2019s package'}), stylesheets from ${r.assets}.`);
    } catch (e) {
      this.sampleMissing = true;
      this.view = 'app';
      this.izzy.log.info(`Theme: izzy couldn't make the sample (${e instanceof Error ? e.message : String(e)}); showing the app instead.`);
    }
  }

  /**
   * The theme's <head> for the sample, from `izzy theme vars`: the same meta tags and style IzzyTheme writes, so a
   * hex brand or gray shows exactly as the app will draw it. Only the latest values are asked for: values that
   * come in while izzy works (a color being dragged) replace each other.
   */
  private async updateHead(values: Record<string, string>) {
    if (!this.project || !this.sample?.key) { return; }
    this.headNext = values;
    if (this.headBusy) { return; }
    this.headBusy = true;
    try {
      while (this.headNext && this.project) {
        const args = themeVarsArgs(this.headNext, this.schemas, this.known);
        this.headNext = undefined;
        const key = args.join('\0');
        if (key === this.headKey) { continue; }
        try {
          const head = this.heads.get(key) ?? await this.themeVars(args);
          this.headKey = key;
          this.sample?.server.setHead(head);
          void this.panel?.webview.postMessage({ type: 'head', head });
        } catch (e) {
          // A value izzy refuses (a hex being typed): the sample keeps the last theme it could show.
          this.izzy.log.info(`Theme: izzy theme vars ${args.join(' ')}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    } finally {
      this.headBusy = false;
      // The page's "Updating…" ends here, whether the head changed or not.
      void this.panel?.webview.postMessage({ type: 'headDone' });
    }
  }

  /** `izzy theme vars` for these arguments, kept for next time (the last 200). */
  private async themeVars(args: string[]): Promise<string> {
    const key = args.join('\0');
    const kept = this.heads.get(key);
    if (kept !== undefined) { return kept; }
    const r = await this.izzy.json<{ head: string }>(['theme', 'vars', ...args, '--project', this.project!.csproj.fsPath], { cwd: this.project!.root.fsPath, quiet: true });
    if (this.heads.size >= 200) { this.heads.delete(this.heads.keys().next().value!); }
    this.heads.set(key, r.head);
    return r.head;
  }

  /** The <head> for the theme with one value changed, made while the pointer rests on that choice. */
  private async prefetch(name: string, value: string | undefined) {
    if (!this.project || !this.sample?.key || this.view !== 'sample') { return; }
    const read = await this.values();
    if (!read) { return; }
    const values = { ...read.values };
    if (value === undefined) { delete values[name]; } else { values[name] = writtenValue(value, this.schemas[name]); }
    this.prefetchNext = values;
    if (this.prefetching) { return; }
    this.prefetching = true;
    try {
      while (this.prefetchNext && this.project) {
        const args = themeVarsArgs(this.prefetchNext, this.schemas, this.known);
        this.prefetchNext = undefined;
        await this.themeVars(args).catch(() => undefined);
      }
    } finally {
      this.prefetching = false;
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
    this.headDone = this.updateHead(values);
    void this.panel.webview.postMessage({
      links: this.fontLinks(values), fonts: this.fontLists(),
      type: 'controls', html: this.controlsHtml(read.tag, read.values, isSignedIn(this.account.state.plan)), live,
      canReset: !!read.tag?.attrs.some((a) => !a.expression),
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
    void this.panel.webview.postMessage({ type: 'scale', os: await displayScale(), level: vscode.workspace.getConfiguration('window').get<number>('zoomLevel', 0) });
    if (this.view === 'sample' && !this.sampleMissing) {
      // Until izzy's page is in, a frame would load an empty one and keep it: say it's coming instead.
      const page = this.sample?.page;
      const state = page ? { type: 'src', src: page, view: 'sample', canSample: true } : { type: 'src', src: null, preparing: true, view: 'sample', canSample: true };
      if (!force && page && page === this.lastSrc) { return; }
      this.lastSrc = page;
      void this.panel.webview.postMessage(state);
      return;
    }
    const src = await this.preview.pageUrl();
    const sameProject = !this.preview.project || !this.project || this.preview.project.root.fsPath === this.project.root.fsPath;
    const auto = vscode.workspace.getConfiguration('izzyblazor').get<boolean>('theme.startApp', true);
    const state = { type: 'src', src: sameProject ? src ?? null : null, starting: this.preview.starting || this.checking || (auto && !this.started && !this.preview.project),
      other: !sameProject, stopped: this.started && !this.preview.project, external: this.preview.external, view: 'app', canSample: !this.sampleMissing, sampleMissing: this.sampleMissing };
    if (!force && state.src === this.lastSrc && !state.starting) { return; }
    this.lastSrc = state.src ?? undefined;
    void this.panel.webview.postMessage(state);
  }

  private pendingTab: { tab: string; add: boolean } | undefined;

  /** The Colors tab's list: the app's own colors (read from its files) and the library's, by group. */
  private async sendColors() {
    const project = this.project;
    if (!project || !this.panel) { return; }
    const tokens = await this.colorSource?.libraryTokens(project).catch(() => []) ?? [];
    const library = await this.colorSource?.libraryColors(project).catch(() => new Set<string>()) ?? new Set<string>();
    const own = await readAppColors(project, library);
    const groups = COLOR_GROUPS.map((name) => ({
      name,
      colors: tokens.filter((t) => t.public && t.type === 'color' && t.group === name).map((t) => ({ name: t.name, description: t.description })),
    })).filter((g) => g.colors.length);
    void this.panel.webview.postMessage({ type: 'colors', own, groups, library: [...library], canEdit: has(F.tokenEdit) });
  }

  /** theme.css and the app's C# change (izzy wrote a color, or the person did): read the colors again. */
  private watchColors(project: ProjectInfo) {
    this.colorWatcher?.dispose();
    this.colorWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(project.root, '**/{*.css,*.cs}'));
    const later = (u: vscode.Uri) => {
      if (/[\\/](bin|obj|node_modules)[\\/]|[\\/]wwwroot[\\/]lib[\\/]/i.test(u.fsPath)) { return; }
      clearTimeout(this.colorsTimer);
      this.colorsTimer = setTimeout(() => void this.sendColors(), 300);
    };
    this.colorWatcher.onDidChange(later); this.colorWatcher.onDidCreate(later); this.colorWatcher.onDidDelete(later);
  }

  /** The last change the Colors tab made, which its Undo takes back while it's still the last change. */
  private colorUndo: string | undefined;

  /**
   * The Colors tab's actions, each written by izzy at once (`direct`): the page shows what happened, with Undo.
   * Undo Last Change takes them back too.
   */
  private async onColor(m: { type: string; name?: string; to?: string; value?: string; line?: number; light?: string; dark?: string; isNew?: boolean }) {
    const project = this.project!;
    if (m.type === 'color.open' && m.value) {
      const at = new vscode.Position(Math.max(0, (m.line ?? 1) - 1), 0);
      await vscode.window.showTextDocument(vscode.Uri.file(path.isAbsolute(m.value) ? m.value : path.join(project.root.fsPath, m.value)), { selection: new vscode.Range(at, at), viewColumn: vscode.ViewColumn.Beside });
      return;
    }
    const done = (what: string, outcome: { result?: string; warnings?: string[]; error?: string } | undefined, label?: string) => {
      const ok = outcome?.result === 'applied';
      this.colorUndo = ok ? label : this.colorUndo;
      void this.panel?.webview.postMessage({ type: 'colorDone', what, name: m.name, to: m.to, ok, error: outcome?.error, warnings: outcome?.warnings ?? [], undo: ok && lastChangeLabel() === label });
    };
    if (m.type === 'color.undo') {
      // Only while the tab's change is still the last one: otherwise Undo Last Change says what it would take back.
      if (this.colorUndo && lastChangeLabel() === this.colorUndo) { await undoLastChange(false); }
      else { await undoLastChange(true); }
      this.colorUndo = undefined;
      await this.sendColors();
      void this.panel?.webview.postMessage({ type: 'colorDone', what: 'undone', ok: true, warnings: [] });
      return;
    }
    if (!m.name) { return; }
    if (m.type === 'color.save' && m.light) {
      const out = await vscode.commands.executeCommand<{ result?: string; warnings?: string[]; error?: string }>('izzy.newColor',
        { color: { name: m.name, light: m.light, dark: m.dark }, project, direct: true });
      done(m.isNew ? 'added' : 'changed', out, `the color ${m.name}`);
    } else if (m.type === 'color.rename' && m.to) {
      const out = await vscode.commands.executeCommand<{ result?: string; warnings?: string[]; error?: string }>('izzy.renameColor', { name: m.name, to: m.to, project, direct: true });
      done('renamed', out, `the rename of ${m.name} to ${m.to}`);
    } else if (m.type === 'color.remove') {
      const out = await vscode.commands.executeCommand<{ result?: string; warnings?: string[]; error?: string }>('izzy.removeColor', { name: m.name, project, direct: true });
      if (out?.result || out?.error) { done('removed', out, `the removal of ${m.name}`); }
      else { void this.panel?.webview.postMessage({ type: 'colorDone', what: 'cancelled', ok: false, warnings: [] }); }
    }
    await this.sendColors();
  }


  private async onMessage(m: { type: string; name?: string; to?: string; value?: string; probes?: Record<string, number[]>; line?: number; light?: string; dark?: string; isNew?: boolean }) {
    if (m.type === 'ready') {
      // The page is listening now: anything sent before this was lost, the sample's <head> too.
      this.lastSrc = undefined;
      this.headKey = undefined;
      await this.sendColors();
      if (this.pendingTab) { void this.panel?.webview.postMessage({ type: 'tab', ...this.pendingTab }); }
      await this.refresh();
      await this.sendSrc(true);
      if (this.view === 'app') { void this.ensureApp(); }
      return;
    }
    if (m.type === 'view' && (m.value === 'sample' || m.value === 'app')) {
      this.view = m.value === 'sample' && !this.sampleMissing ? 'sample' : 'app';
      this.lastSrc = undefined;
      await this.sendSrc(true);
      if (this.view === 'app') { void this.ensureApp(); }
      return;
    }
    if (m.type === 'output') { this.preview.showOutput(); return; }
    if (m.type === 'prefetch' && m.name) { void this.prefetch(m.name, m.value || undefined); return; }
    if (m.type === 'tabShown') { this.pendingTab = undefined; return; }
    if (m.type.startsWith('color.') && this.project) { await this.onColor(m); return; }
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
      void this.updateHead(all);
      void this.panel?.webview.postMessage({ type: 'live', live, links: this.fontLinks(all) });
      this.preview.applyTheme(live);
      return;
    }
    if (m.type === 'add') { await this.addTag(); return; }
    if (m.type === 'resetAll') { await this.resetAll(); return; }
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
      clearTimeout(this.refreshTimer);
      await this.refresh();
    }
  }

  /** Reset All: every setting off the tag in one change, with Undo (the tag as it was). Settings in C# stay. */
  private async resetAll() {
    if (!isSignedIn(this.account.state.plan)) { void vscode.commands.executeCommand('izzy.showGate', 'account', 'Editing the theme'); return; }
    const doc = await this.doc();
    if (!doc) { return; }
    const text = doc.getText();
    const tag = findThemeTag(text);
    const reset = tag && resetAllEdit(text, tag);
    if (!tag || !reset) { await this.refresh(); return; }
    const before = text.slice(tag.start, tag.end);
    if (!(await this.apply(doc, reset.edit, 'Reset the theme'))) { return; }
    this.picking = undefined;
    this.izzy.log.info(`Theme: reset ${reset.removed.join(', ')} in ${vscode.workspace.asRelativePath(doc.uri, false)}.`);
    this.scheduleSave(doc);
    clearTimeout(this.refreshTimer);
    await this.refresh();
    const kept = reset.kept.length ? ` ${reset.kept.join(', ')} ${reset.kept.length === 1 ? 'is' : 'are'} set in code, so ${reset.kept.length === 1 ? 'it stays' : 'they stay'}.` : '';
    const choice = await vscode.window.showInformationMessage(`The theme is back to its defaults.${kept}`, 'Undo');
    if (choice !== 'Undo') { return; }
    // Put the tag back as it was, if it's still as the reset left it.
    const now = doc.getText();
    const tagNow = findThemeTag(now);
    if (!tagNow || now.slice(tagNow.start, tagNow.end) !== reset.edit.text) {
      void vscode.window.showInformationMessage('The theme changed since the reset, so it wasn\u2019t put back. Ctrl+Z in App.razor still can.');
      return;
    }
    if (await this.apply(doc, { start: tagNow.start, end: tagNow.end, text: before }, 'Put the theme back')) {
      this.scheduleSave(doc);
      await this.refresh();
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
      const def = fallbackOf(p);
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
        // Dots, named on hover (Radix's ThemePanel): the picked one's name shows beside the label.
        const swatches = names.map((n) => {
          const on = shown.toLowerCase() === n;
          return `<button class="sw${on ? ' on' : ''}" data-name="${name}" data-value="${n}" aria-pressed="${on}" title="${esc(n)}" aria-label="${esc(n)}"${dis}><span class="dot" data-probe="${name === 'Brand' ? 'data-ib-brand' : 'data-ib-gray'}:${n}" style="background:${SWATCH_GUESS[`${name === 'Brand' ? 'data-ib-brand' : 'data-ib-gray'}:${n}`] ?? ''}"></span></button>`;
        }).join('');
        control = `<div class="swatches" role="group" aria-label="${esc(label)}">
  <button class="sw${!set ? ' on' : ''}" data-reset="${name}" aria-pressed="${!set}" title="The preset's ${name === 'Brand' ? 'brand color' : 'grays'}${def ? ` (${esc(def)})` : ''}" aria-label="Default"${dis}><span class="dot def"></span></button>${swatches}
</div>
<div class="custom">
  <input type="color" class="picker" data-name="${name}" value="${esc(hex.length === 7 ? hex : name === 'Brand' ? '#2563eb' : '#f4f4f5')}" aria-label="Pick a custom ${name === 'Brand' ? 'brand color' : 'gray'}"${dis}>
  <vscode-textfield class="hex" data-name="${name}" data-hex placeholder="${name === 'Brand' ? '#0a7d5a' : '#f4efe6'}" value="${esc(hex)}" aria-label="Custom ${name === 'Brand' ? 'brand color' : 'gray'} (hex)"${dis}></vscode-textfield>
</div>`;
      } else if ((FONT_FIELDS as string[]).includes(name)) {
        control = this.fontControl(name as FontField, shown, label, p, dis, esc);
      } else if (name === 'HeadingWeight' && p['x-kind'] !== 'enum') {
        const cur = shown ? (/^\d+$/.test(shown) ? shown : WEIGHTS[shown.toLowerCase()] ?? shown) : '';
        const known = HEADING_WEIGHTS.some(([v]) => v === cur);
        const opts = [`<vscode-option value=""${!set ? ' selected' : ''}>Default${def ? ` (${esc(def)})` : ''}</vscode-option>`,
          ...HEADING_WEIGHTS.map(([v, n]) => `<vscode-option value="${v}"${cur === v ? ' selected' : ''}>${v} ${n}</vscode-option>`),
          ...(cur && !known ? [`<vscode-option value="${esc(cur)}" selected>${esc(cur)}</vscode-option>`] : [])].join('');
        control = `<vscode-single-select data-name="${name}" aria-label="${esc(label)}"${dis}>${opts}</vscode-single-select>`;
      } else if (p['x-kind'] === 'enum' && p.enum?.length && p.enum.length <= 5) {
        // A few choices: a switch showing them all. Unset, the default's is marked lighter, and Reset is hidden.
        const choices = p.enum.filter((o) => o !== 'Inverse' || shown === o);
        const segs = choices.map((o) => {
          const on = set && shown === o, isDef = !set && def === o;
          const corner = name === 'Radius' && CORNERS[o] ? `<span class="corner" style="border-radius:${CORNERS[o]}" aria-hidden="true"></span>` : '';
          return `<button type="button" class="seg${isDef ? ' def' : ''}" data-set="${esc(name)}" data-value="${esc(o)}" aria-pressed="${on}" title="${esc(isDef ? `${o} (the default)` : o)}"${dis}>${corner}${esc(o)}</button>`;
        }).join('');
        control = `<span class="segs" role="group" aria-label="${esc(label)}">${segs}</span>`;
      } else if (p['x-kind'] === 'enum' && p.enum?.length) {
        const opts = [`<vscode-option value=""${!set ? ' selected' : ''}>Default${def ? ` (${esc(def)})` : ''}</vscode-option>`,
          ...p.enum.map((o) => `<vscode-option value="${esc(o)}"${shown === o ? ' selected' : ''}>${esc(o)}</vscode-option>`)].join('');
        control = `<vscode-single-select data-name="${name}" aria-label="${esc(label)}"${dis}>${opts}</vscode-single-select>`;
      } else {
        control = `<vscode-textfield data-name="${name}" value="${esc(shown)}" placeholder="${esc(def || 'Default')}" aria-label="${esc(label)}"${dis}></vscode-textfield>`;
      }
      const picker = (FONT_FIELDS as string[]).includes(name) && !expression;
      const hint = name === 'Preset' ? PRESET_HINTS[shown || def] : HINTS[name];
      const desc = picker || !hint ? '' : `<div class="desc">${esc(hint)}</div>`;
      // The picked color's name beside the label (the dots are named only on hover).
      const now = (name === 'Brand' || name === 'Gray') && !expression ? `<span class="now">${esc(shown || (def ? `Default (${def})` : 'Default'))}</span>` : '';
      parts.push(`<div class="row${set ? ' set' : ''}"><div class="lab"><span title="${esc(p.description ?? '')}">${esc(label)}</span>${now}${reset}</div>${control}${desc}</div>`);
    }
    return parts.join('\n');
  }

  /** A font field: a font (typed or picked) and a fallback style, or the raw font list when it's some other shape. */
  private fontControl(name: FontField, shown: string, label: string, p: SettingSchema, dis: string, esc: (s: unknown) => string): string {
    const parsed = parseStack(shown, name);
    const font = parsed?.font ?? splitStack(shown)[0] ?? '';
    const fb = parsed?.fallback ?? (name === 'MonoFont' ? 'mono' : 'sans');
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
  <div class="fbrow"><span class="muted" title="What shows wherever the font isn\u2019t available">Fallback</span><span class="views" role="group" aria-label="${esc(label)} fallback">${fbs}</span><button type="button" class="link" data-fontmode="text">Edit as text</button></div>
  ${note}
</div>`;
    const text = `<div class="fonttext"${parsed ? ' hidden' : ''}>
  <vscode-textfield data-name="${name}" value="${esc(shown)}" placeholder="${esc(def || 'Default')}" aria-label="${esc(label)} (CSS font list)"${dis}></vscode-textfield>
  <div class="desc">A CSS font list. <button type="button" class="link" data-fontmode="pick">Use the font picker</button></div>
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
  .page { display: grid; grid-template-columns: minmax(320px, 400px) 1fr; height: calc(100vh - var(--tabs-top, 36px)); }
  /* The Appearance page's tabs: Theme fills the height under them; Colors and Icons scroll as pages. */
  #tabs { display: block; }
  vscode-tab-panel { padding: 0; }
  .icons { padding: 12px 20px 32px; max-width: 760px; line-height: 1.5; }
  .icons h1 { font-size: 1.25em; font-weight: 600; margin: 4px 0 8px; }
  .icons dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 12px 0; }
  .icons dt { font-weight: 600; } .icons dd { margin: 0; }
  ${COLORS_CSS}
  .side { padding: 12px 16px 24px; border-right: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); overflow-y: auto; }
  .look { padding: 12px 16px 24px; min-width: 0; overflow-y: auto; }
  /* Narrow: one column, the sample first, scrolling as one page. */
  @media (max-width: 760px) { .page { grid-template-columns: 1fr; height: auto; } .side, .look { overflow: visible; } .look { order: -1; } .side { border-right: 0; } }
  header { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
  header h1 { font-size: 1.25em; font-weight: 600; margin: 0; }
  h2 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); margin: 18px 0 6px; }
  h3 { font-size: 1em; font-weight: 600; margin: 18px 0 6px; }
  .row { margin: 0 0 12px; }
  .row.set .lab > span:first-child::after { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--vscode-textLink-foreground); margin-left: 6px; vertical-align: middle; }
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
  .swatches { display: flex; flex-wrap: wrap; gap: 6px; }
  .sw { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border-radius: 50%; border: 1px solid transparent;
        background: transparent; color: var(--vscode-foreground); font: inherit; cursor: pointer; }
  .sw .dot { width: 20px; height: 20px; }
  .lab .now { color: var(--vscode-descriptionForeground); font-weight: normal; }
  #resetAll { margin-left: auto; }
  /* A switch of a few choices (Preset, Color scheme, Radius, Density): VS Code's segmented look. */
  .segs { display: flex; border: 1px solid var(--vscode-widget-border, #8886); border-radius: 4px; overflow: hidden; }
  .seg { flex: 1 1 0; min-width: 0; display: inline-flex; align-items: center; justify-content: center; gap: 5px; font: inherit; background: transparent;
         color: var(--vscode-foreground); border: 0; border-left: 1px solid var(--vscode-widget-border, #8884); padding: 4px 6px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .seg:first-child { border-left: 0; }
  .seg:hover { background: var(--vscode-list-hoverBackground); }
  .seg[aria-pressed="true"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .seg.def { box-shadow: inset 0 -2px 0 var(--vscode-focusBorder); }
  .seg:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .seg[disabled] { opacity: .5; cursor: default; }
  .corner { width: 10px; height: 10px; border: 1.5px solid currentColor; border-right: 0; border-bottom: 0; flex: none; }
  /* One scheme at a time, at a realistic width, centered in the column. */
  .updating { display: inline-flex; align-items: center; gap: 6px; color: var(--vscode-descriptionForeground); font-size: .92em; }
  .updating vscode-progress-ring { width: 14px; height: 14px; }
  .shots.single, #contrast, .look > header, .look > .lookNote, #nosrc { max-width: 1200px; margin-left: auto; margin-right: auto; }
  #contrast summary { cursor: pointer; padding: 6px 0; }
  #contrast summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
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
  /* Before the page paints, its scheme's background rather than VS Code's showing through. */
  .frame iframe[data-scheme=light] { background: #fafafa; } .frame iframe[data-scheme=dark] { background: #0b0b0d; }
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
<vscode-tabs id="tabs" selected-index="0">
<vscode-tab-header slot="header">Theme</vscode-tab-header>
<vscode-tab-header slot="header">Colors</vscode-tab-header>
<vscode-tab-header slot="header">Icons</vscode-tab-header>
<vscode-tab-panel>
<div class="page">
  <section class="side" aria-label="Theme settings">
    <header><h1>Theme</h1><button class="link file" data-msg="openFile" title="Open the file the theme is in"></button><button class="link" id="resetAll" data-msg="resetAll" title="Take every setting off the IzzyTheme tag, so the defaults apply" hidden>Reset All</button></header>
    <div id="controls"></div>
    <div class="foot"><button class="link" data-msg="docs">Theming docs</button><button class="link" data-msg="feedback">Feedback</button></div>
  </section>
  <section class="look" aria-label="Your app">
    <header><h1 id="lookTitle">Sample</h1><span id="updating" class="updating" hidden><vscode-progress-ring></vscode-progress-ring>Updating…</span><span class="tools"><span class="views" role="group" aria-label="Show"><button type="button" class="view" data-view="sample" aria-pressed="true">Sample</button><button type="button" class="view" data-view="app" aria-pressed="false">Your app</button></span><span class="views" role="group" aria-label="Color scheme"><button type="button" class="view scheme" data-scheme="light" aria-pressed="false">Light</button><button type="button" class="view scheme" data-scheme="dark" aria-pressed="false">Dark</button></span></span></header>
    <p id="lookNote" class="muted lookNote"></p>
    <div id="nosrc" class="msg" hidden></div>
    <div id="shots" class="shots" hidden>
      <div class="shot"><div class="cap"><vscode-icon name="color-mode"></vscode-icon>Light</div><div class="frame"><iframe data-scheme="light" title="Your app in light mode" tabindex="-1"></iframe></div></div>
      <div class="shot"><div class="cap"><vscode-icon name="color-mode"></vscode-icon>Dark</div><div class="frame"><iframe data-scheme="dark" title="Your app in dark mode" tabindex="-1"></iframe></div></div>
    </div>
    <div id="contrast" class="muted">Contrast is checked on the theme's real colors, in light and dark, once they show above.</div>
  </section>
</div>
</vscode-tab-panel>
<vscode-tab-panel>${COLORS_HTML}</vscode-tab-panel>
<vscode-tab-panel>
<section class="icons" aria-label="Icons">
  <h1>Icons</h1>
  <p>The icons your pages and IzzyBlazor's components draw come from one icon set.</p>
  <dl><dt>Icon set</dt><dd>Lucide: 1,890 icons, ISC License. The only set IzzyBlazor has today. Browse them at <a href="https://lucide.dev/icons">lucide.dev/icons</a>.</dd>
  <dt>Using one</dt><dd>Write its name in an icon option, such as <code>StartIcon="Lucide.Pencil"</code>, or <code>&lt;Icon Name="Lucide.House" /&gt;</code>.</dd></dl>
  <p class="muted">Coming: choosing another set here when IzzyBlazor has more than one, and picking icons from a list with pictures in the Properties view.</p>
</section>
</vscode-tab-panel>
</vscode-tabs>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const PAIRS = ${JSON.stringify(PAIRS)};
  const PROBES = ${JSON.stringify(PROBES)};
  const controls = document.getElementById('controls'), shots = document.getElementById('shots'), nosrc = document.getElementById('nosrc');
  const frames = { light: document.querySelector('iframe[data-scheme=light]'), dark: document.querySelector('iframe[data-scheme=dark]') };
  let live = { attrs: {}, vars: {} }, head = null, links = [], fonts = {}, fontModes = {}, view = 'sample', probes = {}, results = {}, values = {}, lastProbes = '';

  ${CONTRAST_JS}
  ${COLORS_JS}

  // ---- Frames: the running app's page, forced light and dark, shown at 1024 wide and scaled to fit ----
  // Light, Dark or Both. One scheme fills the column at up to full size; Both shows them side by side.
  // The scheme shown: the one the person picked (kept), else a default that follows the tag and the room there is.
  const lookEl = document.querySelector('.look');
  let chosen = (() => { try { const c = (vscode.getState() || {}).chosenScheme || ''; return c === 'both' ? '' : c; } catch { return ''; } })();
  let scheme = '';
  const showScheme = (s) => {
    scheme = s;
    document.querySelectorAll('.scheme').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scheme === s)));
    shots.classList.toggle('single', s !== 'both');
    for (const [k, f] of Object.entries(frames)) f.closest('.shot').classList.toggle('away', s !== 'both' && k !== s);
    fit();
  };
  const pickScheme = (s) => {
    chosen = s;
    try { vscode.setState(Object.assign({}, vscode.getState() || {}, { chosenScheme: s })); } catch {}
    showScheme(s);
  };
  // The default: the tag's own scheme when it sets one (that's what people see), else VS Code's. One at a time:
  // side by side, each was too narrow to judge (Israel, Nov 29).
  const autoScheme = () => {
    const cs = String(values.ColorScheme || '').toLowerCase();
    if (cs === 'light' || cs === 'dark') return cs;
    return document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light') ? 'light' : 'dark';
  };
  const autoPick = () => { if (chosen) return; const s = autoScheme(); if (s !== scheme) showScheme(s); };
  new ResizeObserver(() => autoPick()).observe(lookEl);
  // Room for the Contrast heading and its table (an estimate until the table is drawn); warnings can scroll.
  const contrastRoom = () => { const c = document.getElementById('contrast'); return (c ? c.offsetHeight : 40) + 24; };
  // VS Code's zoom (Ctrl+=), which the frames would otherwise get too: devicePixelRatio over the display scaling
  // (from the extension on Windows), else the window.zoomLevel setting. Snapped to VS Code's steps (1.2^n), and
  // left alone when it doesn't fit one, so an odd display scaling isn't mistaken for zoom.
  let displayScale = null, zoomSetting = 0;
  const zoom = () => {
    const z = displayScale ? devicePixelRatio / displayScale : Math.pow(1.2, zoomSetting);
    const n = Math.round(Math.log(z) / Math.log(1.2)), step = Math.pow(1.2, n);
    return Math.abs(z - step) / step < 0.02 ? step : 1;
  };
  // How wide a frame is laid out, in the page's own pixels: the app at 1024 (its desktop layout, scaled down to
  // fit); izzy's sample at the column's width, since it lays itself out from 768 up. Either is shown at the size a
  // browser would show it, not zoomed with VS Code.
  const layoutWidth = (w) => (view === 'sample' ? Math.max(w * zoom(), 768) : 1024);
  const fit = () => {
    for (const [k, f] of Object.entries(frames)) {
      const box = f.parentElement, w = box.clientWidth;
      if (!w) continue;
      if (scheme === 'both' || box.closest('.away')) {
        const lw = layoutWidth(w), s = Math.min(1 / zoom(), w / lw);
        f.style.transform = 'scale(' + s + ')';
        f.style.width = lw + 'px'; f.style.height = '768px';
        box.style.height = Math.round(640 * s) + 'px';
      } else {
        // At full size when the column is wide enough, scaled down below that; as tall as the column allows
        // while leaving the contrast table on screen under it.
        const s = Math.min(1 / zoom(), w / layoutWidth(w));
        const top = box.getBoundingClientRect().top - lookEl.getBoundingClientRect().top + lookEl.scrollTop;
        const h = Math.max(280, Math.min(lookEl.clientHeight - top - contrastRoom(), 760));
        f.style.transform = 'scale(' + s + ')';
        f.style.width = (w / s) + 'px'; f.style.height = (h / s) + 'px';
        box.style.height = Math.round(h) + 'px';
      }
    }
  };
  window.addEventListener('resize', fit);
  // VS Code's zoom changes devicePixelRatio: fit again.
  const watchZoom = () => matchMedia('(resolution: ' + devicePixelRatio + 'dppx)').addEventListener('change', () => { autoPick(); fit(); watchZoom(); }, { once: true });
  watchZoom();
  new ResizeObserver(fit).observe(shots);
  // The sample takes the theme's <head> from izzy (exactly what IzzyTheme writes, hex colors too), once it's come;
  // the app takes data-ib-* attributes and variables until hot reload brings its own. Either way the view's
  // scheme is an attribute, which beats the theme's own.
  const themeFor = (scheme) => view === 'sample' && head !== null
    ? { attrs: { 'data-ib-color-scheme': scheme }, head, links }
    : { attrs: Object.assign({}, live.attrs, { 'data-ib-color-scheme': scheme }), vars: live.vars, links: view === 'sample' ? links : [] };
  // The frame's name carries its scheme and theme through reloads (the relay's page script applies it first).
  const name = (scheme) => { frames[scheme].name = 'izzy-theme:' + JSON.stringify(themeFor(scheme)); };
  const send = (scheme) => {
    const f = frames[scheme];
    name(scheme);
    if (!f.getAttribute('src') || !f.contentWindow) return;
    const theme = themeFor(scheme);
    f.contentWindow.postMessage({ izzy: 'theme', keep: true, scheme, theme, measure: { pairs: PAIRS, probes: scheme === 'light' ? PROBES : [], colors: libTokens } }, '*');
  };
  for (const f of Object.values(frames)) f.addEventListener('load', () => setTimeout(() => send(f.dataset.scheme), 150));
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.izzy === 'measured' && (e.source === frames.light.contentWindow || e.source === frames.dark.contentWindow)) {
      if (d.error) { console.warn(d.error); return; }
      results[d.scheme] = d.pairs;
      if (d.colors && Object.keys(d.colors).length) { libColors[d.scheme] = d.colors; renderLibrary(); }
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
  let contrastOpen = false;
  document.addEventListener('toggle', (e) => { if (e.target.id === 'contrastDetails') { contrastOpen = e.target.open; fit(); } }, true);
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
    const checks = PAIRS.length;
    const line = fails.length
      ? '<span class="fail">\u2717</span> Contrast: ' + new Set(fails.map((x) => x.p.id)).size + ' of ' + checks + ' checks fall short of WCAG AA'
      : '<span class="pass">\u2713</span> Contrast: all ' + checks + ' checks pass WCAG AA in light and dark';
    box.innerHTML = '<details id="contrastDetails"' + (contrastOpen ? ' open' : '') + '><summary>' + line + '</summary><table><thead><tr><th>Check</th><th>Light</th><th>Dark</th></tr></thead><tbody>' + rows + '</tbody></table></details>' + tips;
    fit();
  };

  // ---- Controls ----
  // From a change until the sample has the new theme: "Updating…" by the title (izzy makes the theme's <head>).
  let updatingTimer;
  const updating = (on) => {
    const el = document.getElementById('updating');
    clearTimeout(updatingTimer);
    el.hidden = !on;
    if (on) updatingTimer = setTimeout(() => { el.hidden = true; }, 10000);
  };
  const post = (type, name, value) => { if (type === 'set' || type === 'unset' || type === 'live') updating(true); vscode.postMessage({ type, name, value }); };
  // The pointer resting on a choice: ask izzy for its theme now, so the click shows at once.
  let hovered = '';
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest && e.target.closest('.seg[data-set], .sw[data-value], .sw[data-reset]');
    const key = t ? (t.dataset.set || t.dataset.name || t.dataset.reset) + '=' + (t.dataset.value || '') : '';
    if (!t || t.disabled || key === hovered) return;
    hovered = key;
    vscode.postMessage({ type: 'prefetch', name: t.dataset.set || t.dataset.name || t.dataset.reset, value: t.dataset.value || '' });
  });
  // The choice shows as picked at once; the column is drawn again when the change is in.
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.seg[data-set], .sw[data-value], .sw[data-reset]');
    if (!t || t.disabled) return;
    const group = t.parentElement;
    for (const b of group.querySelectorAll('[aria-pressed]')) { b.setAttribute('aria-pressed', 'false'); b.classList.remove('on'); }
    t.setAttribute('aria-pressed', 'true'); if (t.classList.contains('sw')) t.classList.add('on');
  }, true);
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
      document.getElementById('resetAll').hidden = !data.canReset;
      values = data.values || {};
      for (const [k, c] of Object.entries(data.swatches || {})) if (!probes[k]) probes[k] = c;
      paintProbes();
      if (key) {
        const again = [...controls.querySelectorAll('[data-name], [data-reset], [data-font], [data-fb]')].find((el) => ((el.dataset.name || el.dataset.font || el.dataset.fb || '') + '|' + (el.dataset.value || el.dataset.reset || '') + '|' + el.tagName) === key);
        if (again) { restoring = true; again.focus(); restoring = false; }
      }
      live = data.live; links = data.links || []; fonts = data.fonts || {}; send('light'); send('dark');
      // Your app takes the theme from the column's values (no head from izzy): it's in now.
      if (view !== 'sample') updating(false);
      // A font field switched to text (or back) stays that way while the page is open.
      for (const [f, mode] of Object.entries(fontModes)) setFontMode(f, mode);
      autoPick();
      renderContrast(); note();
    }
    if (data.type === 'live') { live = data.live; links = data.links || links; send('light'); send('dark'); }
    if (data.type === 'head') { head = data.head; send('light'); send('dark'); }
    if (data.type === 'headDone' && view === 'sample') updating(false);
    if (data.type === 'scale') { displayScale = data.os || null; zoomSetting = data.level || 0; autoPick(); fit(); }
    // Hot reload applied a change (the Preview reloads too): load the pages again.
    if (data.type === 'reload') { for (const f of Object.values(frames)) { const src = f.getAttribute('src'); if (src) { name(f.dataset.scheme); f.setAttribute('src', src); } } }
    if (data.type === 'src') {
      view = data.view || 'app';
      document.querySelectorAll('.view[data-view]').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.view === view)); });
      const sb = document.querySelector('.view[data-view=sample]');
      sb.disabled = !data.canSample;
      sb.title = data.canSample ? 'A page made to show the theme, ready at once' : 'izzy couldn\u2019t make the sample. The IzzyBlazor log has the details.';
      document.getElementById('lookTitle').textContent = view === 'sample' ? 'Sample' : 'Your app';
      note();
      if (data.src) {
        nosrc.hidden = true; shots.hidden = false;
        // The sample is served in the frame's scheme (and the theme), so it opens without a flash of another.
        const srcFor = (f) => (view === 'sample' ? data.src + '&scheme=' + f.dataset.scheme : data.src);
        for (const f of Object.values(frames)) if (f.getAttribute('src') !== srcFor(f)) { name(f.dataset.scheme); f.setAttribute('src', srcFor(f)); }
        fit();
      } else {
        shots.hidden = true; nosrc.hidden = false;
        for (const f of Object.values(frames)) f.removeAttribute('src');
        results = {};
        nosrc.innerHTML = data.preparing ? '<vscode-progress-ring></vscode-progress-ring><div>Preparing the sample\u2026</div>'
          : data.starting ? '<vscode-progress-ring></vscode-progress-ring><div>Building your app to show the theme on it\\u2026<br><span class=\\'muted\\'>The first build can take a little while.</span></div>'
          : data.stopped ? 'Your app stopped, so the theme can\\u2019t be shown on it.<br><vscode-button data-msg="start" icon="refresh">Start It Again</vscode-button> <vscode-button secondary data-msg="output" icon="output">Show Output</vscode-button>'
          : data.other ? 'Another app is running. Show this one to see the theme on it.<br><vscode-button data-msg="start">Show This App</vscode-button>'
          : 'Your app shows here, in light and dark, as you change the theme.<br><vscode-button data-msg="start">Show My App</vscode-button>';
      }
    }
  });
  // Under the title: what the sample is.
  const note = () => {
    const el = document.getElementById('lookNote');
    el.textContent = view === 'sample' ? 'IzzyBlazor\u2019s components in your theme. Your app shows your own pages.' : '';
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.view');
    if (!b || b.disabled || b.getAttribute('aria-pressed') === 'true') return;
    if (b.dataset.scheme) { pickScheme(b.dataset.scheme); return; }
    vscode.postMessage({ type: 'view', value: b.dataset.view });
  });
  if (chosen) showScheme(chosen);
  // The tab shown is kept; the Theme tab's columns fill the height under the tab bar, and its frames fit again.
  const tabs = document.getElementById('tabs');
  const placeTabs = () => {
    const p = document.querySelector('vscode-tab-panel:not([hidden])');
    const top = p ? Math.round(p.getBoundingClientRect().top) : 0;
    if (top > 0) document.documentElement.style.setProperty('--tabs-top', top + 'px');
  };
  try { const t = (vscode.getState() || {}).tab; if (typeof t === 'number') tabs.selectedIndex = t; } catch {}
  tabs.addEventListener('vsc-tabs-select', (e) => {
    const i = e.detail && typeof e.detail.selectedIndex === 'number' ? e.detail.selectedIndex : tabs.selectedIndex;
    try { vscode.setState(Object.assign({}, vscode.getState() || {}, { tab: i })); } catch {}
    vscode.postMessage({ type: 'tabShown' });
    setTimeout(() => { placeTabs(); fit(); }, 0);
  });
  window.addEventListener('resize', placeTabs);
  setTimeout(placeTabs, 100);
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
