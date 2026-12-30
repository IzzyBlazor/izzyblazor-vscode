// The only place the extension talks to izzy. Every feature calls the CLI and reads its JSON;
// the extension never predicts edits itself (plan: "the CLI is the only source of changes").
import type { WarningDetail } from './configure';
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

// ---- The contract as built (contract 25, izzy 0.1.0-alpha.51) ----

export type Tier = 'free' | 'account' | 'pro'; // free = open, no account
export type Kind = 'starter' | 'kit' | 'page' | 'layout' | 'block' | 'section' | 'recipe' | 'component';

/** Light and dark versions of a picture, as full izzyblazor.com addresses: `light`/`dark` the 1× files,
 *  `light2x`/`dark2x` the 2×, `width`/`height` the size to show it at in CSS pixels (contract 5, hand-off 54, 57). */
export interface Picture { light: string; dark: string; light2x?: string; dark2x?: string; width?: number; height?: number; }

/** `add component`'s place: a line, or a column of it. */
export const componentAt = (file: string, line: number, col?: number) => ['--at', `${file}:${line}${col ? `:${col}` : ''}`];

export interface ListItem {
  id: string;
  name: string;
  kind: Kind;
  category: string;
  tier: Tier;
  summary: string;
  /** The item's page on the docs site, or null. */
  docs?: string | null;
  /** Its card picture, or null. */
  picture?: Picture | null;
  /** Setting name → the choices of that setting that need Pro. */
  proChoices?: Record<string, string[]>;
  /** Other words people search for it by (alpha.31). */
  keywords?: string[];
}

export interface SettingSchema {
  /** `array`: a list of text entries (`items.type` is `string`), passed as the option once per entry. */
  type: 'string' | 'boolean' | 'integer' | 'number' | 'array';
  /**
   * A list's entries. `x-format: parameter`: each is a component parameter, `Name` or `Name:Type`, and the form asks
   * for the name and the type apart, offering `x-suggestions` as types, then the app's models (`addAppTypes`).
   */
  items?: { type: 'string'; 'x-format'?: 'parameter'; 'x-suggestions'?: string[];
    /** The extension's own, not izzy's: the app's model classes, offered after the suggestions under their own heading. */
    'x-app-types'?: string[] };
  /** The label people read. Every setting has one since alpha.25. */
  title?: string;
  enum?: string[];
  default?: string | boolean | number;
  /**
   * A path on disk (`folder`, `file`): the form gives it Browse. `password`, `connection-string`: a secret, typed in
   * a hidden field and never shown in the command (see `secretArgs`).
   */
  'x-format'?: 'folder' | 'file' | 'password' | 'connection-string';
  /** Never read back: izzy keeps it (user secrets) and says only whether one is set (`x-has-value`). */
  writeOnly?: boolean;
  'x-secret'?: boolean;
  'x-has-value'?: boolean;
  /** The option that reads this secret from stdin (`client-secret-stdin`); `password-stdin` when not given. */
  'x-stdin'?: string;
  /** Always the value izzy gives (passkeys): not asked. */
  readOnly?: boolean;
  /** Shown only while the setting with `x-option: provider` is one of these (database: sqlite, sqlserver, postgres). */
  'x-providers'?: string[];
  /** Shown only while the setting with `x-option: auth` is one of these (SQL Server: sql, entra-service-principal). */
  'x-auth'?: string[];
  /** What people read for each `enum` value, in the same order (`sqlserver` → SQL Server). */
  'x-enum-titles'?: string[];
  /** The extension's own: what's set now, for a secret field izzy doesn't fill (a connection string without its password). */
  /** The extension's own: what to say when a value doesn't match `pattern`. */
  'x-pattern-message'?: string;
  'x-current'?: string;
  /** For development only: the form says so. */
  'x-dev-only'?: boolean;
  /** A path from the app's project folder (izzy refuses `..` and absolute ones); `false`: anywhere. */
  'x-relative'?: boolean;
  /** The command can't do without it: the schema's `required`, put on the setting itself (`markRequired`). */
  'x-required'?: boolean;
  /** Needed while the setting with `x-option: provider` is one of these (email: smtp; database: its kinds). */
  'x-required-for'?: string[];
  /** A picture for each value of the `enum` (a block's Layout). */
  'x-pictures'?: Record<string, Picture>;
  description?: string;
  pattern?: string;
  'x-option'?: string;
  /** Given as a word, not an option (`policy add <Name>`). */
  'x-positional'?: boolean;
  'x-priority'?: 'important';
  'x-hidden'?: boolean;
  // Components only:
  /** What kind of field it takes. `other` can't be set from a form. */
  'x-kind'?: 'bool' | 'enum' | 'string' | 'number' | 'icon' | 'other';
  /** The C# type. */
  'x-type'?: string;
  /** How an enum value is written in markup. */
  'x-write'?: string;
  /** The shared base an option comes from (Layout, Styling, ...). */
  'x-group'?: string;
  /** The default where it isn't a plain value. */
  'x-default'?: string;
}

export interface Screen extends Picture {
  caption: string;
  alt: string;
  phone: boolean;
  thumbnail: string;
  thumbnailDark: string;
}

export interface ItemDescription extends ListItem {
  components?: string[];
  modes?: Record<string, string>;
  /** A note on its render modes (alpha.31), or null. */
  modesNote?: string | null;
  accessibility?: string[];
  /** A starter's or kit's screens, in order; empty for a block. */
  screens?: Screen[];
  parameters: { type: 'object'; properties: Record<string, SettingSchema>; required?: string[] };
  // Components only:
  bindable?: unknown[];
  slots?: unknown[];
  events?: unknown[];
  parts?: unknown[];
  examples?: { name: string; title?: string }[];
  // `add crud --help --json` only (hand-off 22, alpha.32):
  models?: CrudModel[];
}

/** A model `add crud` can take, from the same checks it runs; `modes` empty when it can't take it at all. */
export interface CrudModel {
  /** The full name when two classes share a simple one. */
  name: string;
  /** Relative to the app's folder. */
  path: string;
  line: number;
  modes: string[];
  /** Why a mode is left out, or why there's none; null when every mode fits. */
  note: string | null;
  /** The addresses its pages would take that another page has, each with the modes that make it (hand-off 58); [] when none. */
  routeTaken?: { route: string; file: string; modes: string[] }[];
}

/** `izzy init --help --json`'s `app` (hand-off 59): what izzy found, by the same checks init makes. */
export interface InitApp {
  kind: 'blazor-web-app' | 'razor-pages' | 'mvc' | 'aspnet-core' | 'blazor-wasm' | 'blazor-server' | 'other';
  framework: string | null;
  styles: { name: string; version: string | null; file: string }[];
  login: boolean;
  /** init's refusal sentence; null when it can set the app up. */
  reason: string | null;
}

/** `izzy show component --all --json`: every component and part, for the app's version. */
export interface ComponentCatalog {
  version: string;
  /** "package": the app's own IzzyBlazor.Core; "tool": this izzy's copy. */
  source: 'package' | 'tool';
  projectVersion?: string | null;
  components: ItemDescription[];
}

/** `izzy inspect <file>:<line>:<col> --json`. Offsets are character positions in the page's text. */
export interface Inspection {
  component: string;
  docs?: string | null;
  path: string;
  start: number;
  end: number;
  selfClosing: boolean;
  originalHash: string;
  attributes: {
    name: string;
    /** The component option it sets, or null when it isn't one. */
    parameter: string | null;
    bound: boolean;
    written: string;
    /** What a form holds; null for an expression. */
    value: string | null;
    expression: string | null;
    start: number;
    end: number;
    valueStart: number;
    valueLength: number;
  }[];
  /** For each token type the tag's options use (`Accent`, `Color`): the library's values, then the app's own. */
  choices?: Record<string, TokenChoice[]>;
}

/** A value an Accent or Color option can take (`inspect --json`'s `choices`, hand-off item 12). */
export interface TokenChoice {
  name: string;
  /** What goes in the attribute: `Accent.Promo`. */
  write: string;
  summary: string | null;
  /** The app's own, defined in its C#. */
  own: boolean;
  /** The app's token, when written as `Accent.Token("promo")`. */
  token: string | null;
  /** Where the app defines it, relative to the app folder; line is 1-based. */
  path: string | null;
  line: number | null;
}

export interface ChangeSet {
  written: boolean;
  creates: { path: string; text?: string; base64?: string }[];
  inserts: { path: string; offset: number; length: number; text: string; originalHash: string }[];
  packages: { id: string; version: string }[];
  /** Files izzy deletes (auth remove), relative to the app folder. */
  deletes: string[];
  conflicts: string[];
  warnings: string[];
  /** The warnings with izzy's id and fix for each (`package-older`, `footer-replaced`). */
  warningsDetail?: WarningDetail[];
  settings: Record<string, unknown>;
  /** Contract 2: SHA-256 of what it writes; pass back as --expect when applying. */
  hash?: string;
  /** Contract 2: settings izzy picked itself (a new app's ports); pass back as --<name> <value> when applying. */
  generated?: Record<string, string>;
  /** A secret izzy puts in the project's user secrets (a password, a client secret): its key, never its value. */
  secrets?: { key: string; action?: string } | null;
  /** `set <file> --route`: places that may lead to the page, which izzy leaves alone, and the pages under its address. */
  unsure?: LinkPlace[];
  under?: { path: string; from: string; to: string; moved: boolean }[];
}

/** A place in the app that links to a page, or may (`reason` says why izzy isn't sure). `line` and `column` are 1-based. */
export interface LinkPlace { path: string; line: number; column: number; text: string; reason: string | null; sure?: boolean }

/** Each required setting marked as such, so a page that has only the settings knows. */
export function markRequired(d: ItemDescription): ItemDescription {
  for (const n of d.parameters?.required ?? []) { const s = d.parameters.properties[n]; if (s) { s['x-required'] = true; } }
  return d;
}

/**
 * A changeset with every list present. izzy leaves out the ones that don't apply (a new app has no `inserts`),
 * and the extension reads them all.
 */
export function changeset(raw: Partial<ChangeSet> | null | undefined): ChangeSet {
  const r = raw ?? {};
  return {
    written: !!r.written,
    creates: r.creates ?? [],
    inserts: r.inserts ?? [],
    packages: r.packages ?? [],
    deletes: (r.deletes ?? []).map((d) => (typeof d === 'string' ? d : (d as { path: string }).path)).filter(Boolean),
    conflicts: r.conflicts ?? [],
    warnings: r.warnings ?? [],
    warningsDetail: r.warningsDetail ?? [],
    settings: r.settings ?? {},
    hash: r.hash,
    generated: r.generated ?? {},
    secrets: r.secrets ?? null,
    unsure: r.unsure,
    under: r.under,
  };
}

/** The command that writes what a preview showed: without --dry-run, with izzy's own picks and the preview's hash. */
export function applyArgs(previewArgs: string[], cs: ChangeSet): string[] {
  const args = previewArgs.filter((a) => a !== '--dry-run' && a !== '--json');
  for (const [k, v] of Object.entries(cs.generated ?? {})) { args.push(`--${k}`, String(v)); }
  if (cs.hash) { args.push('--expect', cs.hash); }
  return args;
}

/** Someone the Preview can show the app as (`izzy preview --json`'s `personas`). `as` is the header's value. */
export interface Persona {
  name: string; as: string; roles: string[]; claims: Record<string, string>; user: string | null;
  /** `account`: one of the app's accounts (`user:<email>`), made by the extension (people.ts): izzy doesn't list them. */
  source: 'builtin' | 'derived' | 'policy' | 'custom' | 'account';
}

/** `izzy preview --json`: whether the app has izzy's preview piece, its headers and token file, and who it can be. */
export interface PreviewInfo {
  project: { name: string; folder: string; server: string };
  /** The app can be shown as any of its accounts (`user:<email>`): Individual accounts, and the package at alpha.42 or later. */
  accounts?: boolean;
  installed: boolean; header: string; tokenHeader: string; tokenEnv: string; tokenFile: string;
  personas: Persona[]; warnings: string[]; warningsDetail?: { id: string | null; message: string }[];
}

export const EXIT_STALE = 6;

/** The command a person would type for an item, for Copy Command. */
export function itemCommand(item: Pick<ListItem, 'id' | 'kind'>): string[] {
  if (item.kind === 'starter' || item.kind === 'kit') { return ['new', item.kind, item.id]; }
  if (item.kind === 'component') { return ['add', 'component', item.id, '--at', '<file>:<line>:<col>']; }
  if (item.id === 'crud') { return ['add', 'crud', '<Model>']; }
  if (item.id === 'razor' || item.id === 'page') { return ['add', item.id, '--name', '<Name>']; }
  return ['add', ...itemWords(item)];
}

/** The installed izzy's version, set when the extension checks it. */
let installed: string | undefined;
export function setInstalledVersion(v: string | undefined) { installed = v; }
/** Whether izzy is installed and new enough for this extension (MIN_CLI). */
export function cliReady(): boolean { return !!installed && !isOlder(installed, MIN_CLI); }

/** Items izzy names on their own (`izzy add page`, not `izzy add page page`). */
const ALONE = new Set(['crud', 'init', 'page', 'razor']);

/** The command words for an item: `block hero`, `starter docs`; `crud`, `init`, `page` and `razor` are named alone. */
export function itemWords(item: Pick<ListItem, 'id' | 'kind'>): string[] {
  if (ALONE.has(item.id)) { return [item.id]; }
  return [item.kind === 'section' ? 'block' : item.kind, item.id];
}

/** 7: `color remove` refused because the app still uses the color (contract 3); `--json` says where on stdout. */
/**
 * The command that describes an item (contract 4): its schema is the command's own `--help --json` for the items
 * izzy names alone (`add crud <Model>` takes the model as a word), `show <kind> <id>` for the catalog's.
 */
export function describeWords(item: Pick<ListItem, 'id' | 'kind'>, model?: string): string[] {
  if (item.id === 'init') { return ['init', '--help']; }
  if (ALONE.has(item.id)) { return ['add', item.id, ...(model ? [model] : []), '--help']; }
  return ['show', ...itemWords(item)];
}

export const enum Exit { Ok = 0, Error = 1, Conflicts = 2, NeedsPro = 3, NeedsAccount = 4, InUse = 7 }

export class CliError extends Error {
  constructor(public readonly code: number, message: string, public readonly stderr: string, public readonly stdout = '') {
    super(message);
  }
  get needsPro() { return this.code === Exit.NeedsPro; }
  get needsAccount() { return this.code === Exit.NeedsAccount; }
  /** What izzy says about a change it wouldn't make, when it says so as JSON (`footer-exists`). */
  get details(): WarningDetail[] { return (jsonIn(this.stdout)?.value as Partial<ChangeSet> | undefined)?.warningsDetail ?? []; }
}

/** The oldest izzy this extension works with: the latest release (contract 25). */
export const MIN_CLI = '0.1.0-alpha.51';

// ---- Running it ----

/**
 * The environment izzy runs in. VS Code started from the Dock (or Start menu) doesn't get the PATH a
 * shell profile sets, so izzy can't find `dotnet` for its restore and build steps. Use the login
 * shell's PATH, plus the usual .NET locations.
 */
let resolvedEnv: NodeJS.ProcessEnv | undefined;
export async function resolveEnv(): Promise<NodeJS.ProcessEnv> {
  if (resolvedEnv) { return resolvedEnv; }
  const sep = process.platform === 'win32' ? ';' : ':';
  const parts = (process.env.PATH ?? '').split(sep).filter(Boolean);
  if (process.platform !== 'win32') {
    const shell = process.env.SHELL || '/bin/zsh';
    const loginPath = await new Promise<string>((resolve) => {
      execFile(shell, ['-ilc', 'printf "__IZZY_PATH__%s" "$PATH"'], { timeout: 5000 }, (_e, out) =>
        resolve(String(out ?? '').split('__IZZY_PATH__').pop() ?? ''));
    });
    parts.push(...loginPath.split(':').filter(Boolean));
  }
  const home = os.homedir();
  const dotnetRoot = process.env.DOTNET_ROOT;
  const extra = process.platform === 'win32'
    ? [path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'dotnet'), path.join(home, '.dotnet', 'tools')]
    : ['/usr/local/share/dotnet', '/opt/homebrew/bin', '/usr/local/bin', '/usr/share/dotnet', '/usr/lib/dotnet', path.join(home, '.dotnet'), path.join(home, '.dotnet', 'tools')];
  const all = [...(dotnetRoot ? [dotnetRoot] : []), ...parts, ...extra.filter((d) => existsSync(d))];
  resolvedEnv = { ...process.env, PATH: [...new Set(all)].join(sep) };
  return resolvedEnv;
}

export interface Captured { code: number; stdout: string; stderr: string; cancelled: boolean; }

/** The installed izzy's version, or undefined before the extension has checked it. */
export function installedVersion(): string | undefined { return installed; }

export interface RunOptions {
  cwd?: string;
  token?: vscode.CancellationToken;
  /** Written to izzy's standard input (with --stdin). */
  input?: string;
  /** Don't log the command (inspect runs on every click). */
  quiet?: boolean;
  /** A probe that may fail on older izzy versions: log neither the command nor its error output. */
  probe?: boolean;
}

/** How to start izzy in a folder: the app's local tool (`dotnet izzy`) when its manifest pins one, else the global tool. */
export interface Invocation { command: string; prefix: string[]; local: boolean; manifestDir?: string; }

/** The nearest .config/dotnet-tools.json (or dotnet-tools.json) at or above `dir` that lists IzzyBlazor.Cli. */
export function findToolManifest(dir: string | undefined): string | undefined {
  for (let d = dir; d; ) {
    for (const f of [path.join(d, '.config', 'dotnet-tools.json'), path.join(d, 'dotnet-tools.json')]) {
      try {
        const tools = JSON.parse(readFileSync(f, 'utf8')).tools ?? {};
        if (Object.keys(tools).some((k) => k.toLowerCase() === 'izzyblazor.cli')) { return d; }
      } catch { /* none here */ }
    }
    const parent = path.dirname(d);
    if (parent === d) { break; }
    d = parent;
  }
  return undefined;
}

export class Izzy {
  constructor(readonly log: vscode.LogOutputChannel) {}

  /** The IzzyBlazor app's folder, once one is found: its tool manifest decides which izzy answers. */
  private appDir: string | undefined;
  /** Sets the app folder; returns whether it changed. */
  setAppDir(dir: string | undefined): boolean {
    const changed = dir !== this.appDir;
    this.appDir = dir;
    return changed;
  }

  /**
   * The folder to start izzy from when a call names none: the IzzyBlazor app's, else the first workspace
   * folder. A parent folder of the app has no tool manifest, so it would get the global izzy, not the app's.
   */
  defaultCwd(): string | undefined {
    return this.appDir ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  /**
   * The app's own izzy when it has a tool manifest (no PATH needed, and the version matches the app);
   * otherwise the global tool. The izzyblazor.cliPath setting, when set, always wins.
   */
  invocation(cwd?: string): Invocation {
    const configured = vscode.workspace.getConfiguration('izzyblazor').get<string>('cliPath');
    if (configured && configured !== 'izzy') { return { command: configured, prefix: [], local: false }; }
    const manifestDir = findToolManifest(cwd ?? this.defaultCwd());
    if (manifestDir) { return { command: 'dotnet', prefix: ['izzy'], local: true, manifestDir }; }
    return { command: this.path, prefix: [], local: false };
  }

  /**
   * The izzy to run. A setting wins; otherwise the .NET global tools folder, which `dotnet tool install -g`
   * uses but doesn't add to PATH (and VS Code started from the Dock or Start menu may not see a PATH
   * the shell profile sets); otherwise plain `izzy` on PATH.
   */
  get path(): string {
    const configured = vscode.workspace.getConfiguration('izzyblazor').get<string>('cliPath');
    if (configured && configured !== 'izzy') { return configured; }
    const toolsDir = path.join(process.env.DOTNET_CLI_HOME || os.homedir(), '.dotnet', 'tools');
    const candidate = path.join(toolsDir, process.platform === 'win32' ? 'izzy.exe' : 'izzy');
    return existsSync(candidate) ? candidate : 'izzy';
  }

  /** Runs izzy and returns stdout. Rejects with CliError on a non-zero exit. */
  async run(args: string[], opts: RunOptions = {}): Promise<string> {
    const cwd = opts.cwd ?? this.defaultCwd();
    const inv = this.invocation(cwd);
    // A secret on the command line (a connection string) isn't logged; stdin is the open file or a password.
    const logged = args.map((a, i) => (/^--(connection-string|password)$/.test(args[i - 1] ?? '') ? '<hidden>' : a));
    if (!opts.quiet && !opts.probe) { this.log.info(`${inv.local ? 'dotnet izzy' : 'izzy'} ${logged.join(' ')}${opts.input !== undefined ? (args.some((a) => /^--[a-z-]+-stdin$/.test(a)) ? ' < (the secret)' : ' < (the open file)') : ''}`); }
    try {
      return await this.exec(inv, args, { ...opts, cwd });
    } catch (e) {
      // A local tool that hasn't been restored yet: restore it once, then try again.
      if (inv.local && e instanceof CliError && /dotnet tool restore|could not be found|is not installed/i.test(e.stderr + e.message)) {
        this.log.info(`dotnet tool restore (in ${inv.manifestDir})`);
        await this.exec({ command: 'dotnet', prefix: ['tool'], local: true }, ['restore'], { cwd: inv.manifestDir });
        return this.exec(inv, args, { ...opts, cwd });
      }
      throw e;
    }
  }

  private async exec(inv: Invocation, args: string[], opts: RunOptions): Promise<string> {
    const env = await resolveEnv();
    return new Promise((resolve, reject) => {
      const child = execFile(inv.command, [...inv.prefix, ...args], { cwd: opts.cwd, env, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (stderr && !opts.probe) { this.log.warn(stderr.trim()); }
        if (!err) { return resolve(stdout); }
        const code = typeof (err as NodeJS.ErrnoException).code === 'number' ? Number((err as any).code) : -1;
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return reject(new CliError(-1, inv.local ? 'dotnet isn\u2019t installed or isn\u2019t on your PATH.' : 'izzy isn\u2019t installed or isn\u2019t on your PATH.', ''));
        }
        // Errors are plain sentences on stderr today (see Gaps: structured errors).
        const message = stderr.trim().split('\n').filter(Boolean).pop() ?? `izzy exited with code ${code}.`;
        reject(new CliError(code, message, stderr, stdout));
      });
      if (opts.input !== undefined) { child.stdin?.end(opts.input); }
      opts.token?.onCancellationRequested(() => child.kill());
    });
  }

  async json<T>(args: string[], opts: RunOptions = {}): Promise<T> {
    const out = await this.run([...args, '--json'], opts);
    // Windows consoles can start the output with a byte order mark, and a tool can print a notice around the
    // JSON: parse the JSON itself, and log anything else.
    const clean = out.replace(/^\uFEFF/, '');
    try { return JSON.parse(clean) as T; } catch { /* look for the JSON inside */ }
    const found = jsonIn(clean);
    if (found) {
      const extra = (clean.slice(0, found.start) + clean.slice(found.end)).trim();
      if (extra) { this.log.info(`izzy ${args[0]} ${args[1] ?? ''} printed more than JSON; ignored: ${extra.slice(0, 300)}`); }
      return found.value as T;
    }
    {
      // Say what came back, so an answer the extension can't read is visible in the log, not swallowed.
      const shown = out.trim() ? out.trim().slice(0, 400) : '(nothing)';
      this.log.warn(`izzy ${args[0]} ${args[1] ?? ''} answered with something that isn't JSON: ${shown}`);
      throw new Error(out.trim() ? `izzy answered with something the extension couldn't read: ${shown.slice(0, 160)}` : 'izzy finished without answering.');
    }
  }

  /**
   * izzy's answers about the app that a form opens with (a command's settings, the models `add crud` takes,
   * the app's email and database), kept until the app's files or izzy change (`forget`). Each izzy run takes
   * 0.3 to 2 s, so a form that waited for it opened that much after the click. Each caller gets its own copy.
   */
  private answers = new Map<string, { args: string[]; cwd?: string; answer: Promise<unknown> }>();
  /** Set by the extension: runs after `forget`, to ask again ahead of the next click. */
  onForget?: (asked: { args: string[]; cwd?: string }[]) => void;

  async kept<T>(args: string[], cwd?: string): Promise<T> {
    cwd ??= this.defaultCwd();
    const key = JSON.stringify([cwd, args]);
    let entry = this.answers.get(key);
    if (!entry) {
      entry = { args, cwd, answer: this.json<T>(args, { cwd }) };
      this.answers.set(key, entry);
      entry.answer.catch(() => { if (this.answers.get(key) === entry) { this.answers.delete(key); } });
    }
    return structuredClone(await entry.answer) as T;
  }

  /** The app's files or izzy changed: ask again next time (and ahead, through onForget). */
  forget() {
    if (!this.answers.size) { return; }
    const asked = [...this.answers.values()].map(({ args, cwd }) => ({ args, cwd }));
    this.answers.clear();
    this.onForget?.(asked);
  }

  /** Everything in the catalog, components included. */
  list() {
    return this.json<ListItem[]>(['list']);
  }

  /**
   * An item's description and settings: `show <kind> <id>` for the catalog's, and the command's own schema
   * (`add page --help --json`, `add crud <Model> --help --json`, `init --help --json`) for those izzy names alone.
   */
  describe(item: Pick<ListItem, 'id' | 'kind'>, cwd?: string, extra: string[] = []) {
    return this.kept<ItemDescription>([...describeWords(item), ...extra], cwd);
  }

  /** Every component and part, read from the app's own IzzyBlazor.Core when cwd is inside a restored app. */
  components(cwd?: string) {
    return this.json<ComponentCatalog>(['show', 'component', '--all'], { cwd });
  }

  /** The component at a position in a .razor page; `text` is the editor's buffer, saved or not. */
  async inspect(file: string, line: number, col: number, text: string, cwd: string, token?: vscode.CancellationToken) {
    const r = await this.json<Inspection>(['inspect', `${file}:${line}:${col}`, '--stdin'], { cwd, input: text, token, quiet: true });
    // izzy gives a true/false option's value as a JSON boolean (and a number as a number): the extension
    // works with text, as the form controls do.
    for (const a of r.attributes ?? []) {
      const v = a.value as unknown;
      if (typeof v === 'boolean' || typeof v === 'number') { a.value = String(v); }
    }
    return r;
  }

  /** One option changed (or `--unset`), as a changeset against `text`. */
  async set(file: string, line: number, col: number, flags: string[], text: string, cwd: string) {
    return changeset(await this.json<ChangeSet>(['set', `${file}:${line}:${col}`, ...flags, '--stdin', '--dry-run'], { cwd, input: text }));
  }

  /** A component's tag at a position, as a changeset against `text`; with no column, on its own line above `line`. */
  async addComponent(name: string, file: string, line: number, col: number | undefined, text: string, cwd: string, token?: vscode.CancellationToken) {
    return changeset(await this.json<ChangeSet>(['add', 'component', name, ...componentAt(file, line, col), '--stdin', '--dry-run'], { cwd, input: text, token }));
  }

  /** A dry run of add / add crud / new / init: the changes as data, nothing written. `input`: a secret izzy reads from stdin. */
  async dryRun(args: string[], cwd?: string, token?: vscode.CancellationToken, input?: string) {
    return changeset(await this.json<ChangeSet>([...args, '--dry-run'], { cwd, token, input }));
  }

  /**
   * A dry run of `add crud`, or of one of its pages, over pages that may be there already (izzy starts from what they
   * were made with). izzy refuses files that exist with other content (exit 2) but says what it would write:
   * those come back in `conflicts`, for the page to say and `replacing` to write over.
   */
  async dryRunOver(args: string[], cwd?: string, token?: vscode.CancellationToken) {
    try { return await this.dryRun(args, cwd, token); } catch (e) {
      const cs = e instanceof CliError && e.code === Exit.Conflicts ? jsonIn(e.stdout)?.value as ChangeSet | undefined : undefined;
      if (!cs?.conflicts?.length) { throw e; }
      return changeset(cs);
    }
  }

  async version(): Promise<string | undefined> {
    try { return parseVersion(await this.run(['--version'])); } catch { return undefined; }
  }

  /** Long-running or interactive commands (login, new with a build) go to a terminal the person can see. */
  inTerminal(name: string, args: string[], cwd?: string): vscode.Terminal {
    const inv = this.invocation(cwd);
    const terminal = vscode.window.createTerminal({ name, cwd, shellPath: inv.command, shellArgs: [...inv.prefix, ...args] });
    terminal.show();
    return terminal;
  }

  /**
   * Runs izzy, passing each progress line (stderr) to `onLine` as it arrives, and returns the exit code
   * with all of stdout. For long runs that end in JSON (audit). Cancelling sends Ctrl+C first, so izzy
   * can stop the app it started.
   */
  async capture(args: string[], opts: { cwd?: string; token?: vscode.CancellationToken; onLine?: (line: string) => void } = {}): Promise<Captured> {
    const cwd = opts.cwd ?? this.defaultCwd();
    const inv = this.invocation(cwd);
    this.log.info(`${inv.local ? 'dotnet izzy' : 'izzy'} ${args.join(' ')}`);
    let result = await this.captureOnce(inv, args, cwd, opts);
    if (inv.local && result.code !== 0 && !result.cancelled && /dotnet tool restore|could not be found|is not installed/i.test(result.stderr)) {
      this.log.info(`dotnet tool restore (in ${inv.manifestDir})`);
      await this.exec({ command: 'dotnet', prefix: ['tool'], local: true }, ['restore'], { cwd: inv.manifestDir });
      result = await this.captureOnce(inv, args, cwd, opts);
    }
    return result;
  }

  private async captureOnce(inv: Invocation, args: string[], cwd: string | undefined, opts: { token?: vscode.CancellationToken; onLine?: (line: string) => void }): Promise<Captured> {
    const env = await resolveEnv();
    return new Promise((resolve) => {
      let stdout = '', stderr = '', partial = '', cancelled = false;
      const child = spawn(inv.command, [...inv.prefix, ...args], { cwd, env });
      child.stdout.on('data', (d) => { stdout += String(d); });
      child.stderr.on('data', (d) => {
        const text = partial + String(d);
        stderr += String(d);
        const lines = text.split(/\r?\n/);
        partial = lines.pop() ?? '';
        for (const line of lines.map((l) => l.trim()).filter(Boolean)) { this.log.info(line); opts.onLine?.(line); }
      });
      child.on('close', (code) => {
        if (partial.trim()) { this.log.info(partial.trim()); opts.onLine?.(partial.trim()); }
        resolve({ code: code ?? -1, stdout, stderr, cancelled });
      });
      child.on('error', (e: NodeJS.ErrnoException) => {
        resolve({ code: -1, stdout, stderr: e.code === 'ENOENT' ? (inv.local ? 'dotnet isn’t installed or isn’t on your PATH.' : 'izzy isn’t installed or isn’t on your PATH.') : String(e), cancelled });
      });
      opts.token?.onCancellationRequested(() => {
        cancelled = true;
        child.kill('SIGINT');
        setTimeout(() => { if (child.exitCode === null) { child.kill(); } }, 5000);
      });
    });
  }

  /** Runs and streams output to the log, for commands whose result is files on disk (new, init, agent). */
  async stream(args: string[], cwd: string | undefined, token?: vscode.CancellationToken): Promise<number> {
    const inv = this.invocation(cwd);
    this.log.info(`${inv.local ? 'dotnet izzy' : 'izzy'} ${args.join(' ')}`);
    const env = await resolveEnv();
    return new Promise((resolve) => {
      const child = spawn(inv.command, [...inv.prefix, ...args], { cwd, env });
      child.stdout.on('data', (d) => this.log.info(String(d).trimEnd()));
      child.stderr.on('data', (d) => this.log.warn(String(d).trimEnd()));
      child.on('close', (code) => resolve(code ?? -1));
      child.on('error', () => resolve(-1));
      token?.onCancellationRequested(() => child.kill());
    });
  }
}

// ---- Settings: labels and flags ----

/** Words spelled a fixed way, whatever their case in the setting's name. */
const WORDS: Record<string, string> = {
  mcp: 'MCP', https: 'HTTPS', http: 'HTTP', tld: 'TLD', url: 'URL', urls: 'URLs', api: 'API', id: 'ID', ids: 'IDs',
  db: 'DB', localdb: 'LocalDB', sql: 'SQL', ef: 'EF', css: 'CSS', js: 'JS', html: 'HTML', ui: 'UI', ssr: 'SSR',
  pwa: 'PWA', ai: 'AI', json: 'JSON', csv: 'CSV', rtl: 'RTL', aspnet: 'ASP.NET', net: '.NET', 'net10.0': '.NET 10',
};
/** Whole names that read better rewritten than split. */
const LABELS: Record<string, string> = {
  UseProgramMain: 'Use Program.Main',
  LocalhostTld: 'Use a .dev.localhost address',
  UseLocalDB: 'Use SQL Server LocalDB',
  Mcp: 'Connect AI assistants (MCP)',
  NoRestore: 'Skip package restore',
  NoHttps: 'Turn off HTTPS',
  AllInteractive: 'Make every page interactive',
  Auth: 'Authentication',
  Framework: 'Target framework',
};

/** The label for a setting: its schema title, else its name in sentence case ("ExcludeLaunchSettings" → "Exclude launch settings"). */
export function settingLabel(name: string, schema?: SettingSchema): string {
  if (schema?.title) { return schema.title; }
  if (LABELS[name]) { return LABELS[name]; }
  const words = name
    .replace(/LocalDB/g, ' LocalDB ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_-]+/).filter(Boolean);
  return words
    .map((w, i) => WORDS[w.toLowerCase()] ?? (i === 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join(' ');
}

// ---- Settings → flags ----

export function kebab(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase();
}

export function settingFlags(desc: ItemDescription, values: Record<string, unknown>): string[] {
  const args: string[] = [];
  for (const [name, schema] of Object.entries(desc.parameters.properties)) {
    if (!(name in values) || isSecret(schema)) { continue; } // secrets: secretArgs
    const value = values[name];
    const flag = `--${schema['x-option'] ?? kebab(name)}`;
    // A list: the option once per entry (`--parameter Title:string --parameter Count:int`).
    if (Array.isArray(value)) { for (const v of value) { if (String(v).trim()) { args.push(flag, String(v).trim()); } } continue; }
    if (value === schema.default) { continue; } // keep the command short; the CLI fills defaults
    args.push(flag, String(value));
  }
  return args;
}

/** A secret setting: typed in a hidden field, never shown in a command. */
export function isSecret(s: SettingSchema): boolean {
  return !!s.writeOnly || !!s['x-secret'] || s['x-format'] === 'password' || s['x-format'] === 'connection-string';
}

/**
 * The secret settings among `values`, kept off the command line: a password goes to izzy on stdin
 * (`--password-stdin`, or the setting's `x-stdin`: `--client-secret-stdin`); another secret (a whole connection
 * string) stays an option, and `hide` lists its value so a shown command says <hidden>.
 */
export function secretArgs(desc: Pick<ItemDescription, 'parameters'>, values: Record<string, unknown>): { args: string[]; input?: string; hide: string[] } {
  const args: string[] = [];
  const hide: string[] = [];
  let input: string | undefined;
  let stdin = 'password-stdin';
  for (const [name, s] of Object.entries(desc.parameters.properties)) {
    const v = values[name];
    if (!isSecret(s) || typeof v !== 'string' || !v) { continue; }
    if (s['x-format'] === 'connection-string') { args.push(`--${s['x-option'] ?? kebab(name)}`, v); hide.push(v); continue; }
    input = v;
    stdin = s['x-stdin'] ?? stdin;
  }
  if (input !== undefined) { args.push(`--${stdin}`); }
  return { args, input, hide };
}

/** The command a front end would run, shown in forms so people can copy it into a terminal or a script. */
/**
 * A C# parameter type as a Razor author thinks of it: `Expression<Func<TItem, object?>>` and
 * `Func<TItem, object?>` read `item => value`, `Func<TItem, string>` reads `item => string`. Other types stay
 * as they are; the full type goes in a tooltip.
 */
export function friendlyType(type: string): string {
  let t = type.trim().replace(/\bSystem\.Linq\.Expressions\./g, '').replace(/\bSystem\./g, '');
  const unwrap = (s: string, name: string) => (s.startsWith(`${name}<`) && s.endsWith('>') ? s.slice(name.length + 1, -1) : undefined);
  t = unwrap(t, 'Expression') ?? t;
  const inner = unwrap(t, 'Func');
  if (inner === undefined) { return type.trim(); }
  // The type arguments, split at top-level commas: the parameters, then the result.
  const args: string[] = [];
  let depth = 0, cur = '';
  for (const c of inner) {
    if (c === '<' || c === '(') { depth++; } else if (c === '>' || c === ')') { depth--; }
    if (c === ',' && depth === 0) { args.push(cur.trim()); cur = ''; } else { cur += c; }
  }
  args.push(cur.trim());
  const result = args.pop()!;
  const params = args.map((a) => (/^T[A-Z]\w*$/.test(a) ? a[1].toLowerCase() + a.slice(2) : a));
  const out = /^object\??$/.test(result) ? 'value' : result;
  return `${params.length === 1 ? params[0] : `(${params.join(', ')})`} => ${out}`;
}

/** The shell a copied command will be pasted into: VS Code's default terminal shell. */
export type Shell = 'posix' | 'powershell' | 'cmd';
export function currentShell(): Shell {
  const shell = (vscode.env.shell || '').toLowerCase();
  const base = shell.split(/[\\/]/).pop() ?? '';
  if (/^(pwsh|powershell)(\.exe)?$/.test(base)) { return 'powershell'; }
  if (/^cmd(\.exe)?$/.test(base)) { return 'cmd'; }
  if (!base) { return process.platform === 'win32' ? 'powershell' : 'posix'; }
  return 'posix';
}

/** One argument, quoted for the shell when it needs quoting: 'single' in bash, zsh and PowerShell, "double" in cmd. */
export function shellQuote(a: string, shell: Shell = currentShell()): string {
  if (a !== '' && /^[\w@%+=:,./\\<>-]+$/.test(a)) { return a; }
  if (shell === 'cmd') { return `"${a.replace(/"/g, '""')}"`; }
  if (shell === 'powershell') { return `'${a.replace(/'/g, "''")}'`; }
  return `'${a.replace(/'/g, `'\\''`)}'`;
}

/** What ends a line that continues on the next: \ in bash and zsh, ` in PowerShell, ^ in cmd. */
export function lineContinuation(shell: Shell = currentShell()): string {
  return shell === 'powershell' ? '`' : shell === 'cmd' ? '^' : '\\';
}

/** How izzy is started in a folder: `izzy`, or `dotnet izzy` where the app pins its own (a local tool). */
let prefixFor: (cwd?: string) => string[] = () => ['izzy'];
export function setCommandPrefix(fn: (cwd?: string) => string[]) { prefixFor = fn; }
export function izzyWords(cwd?: string): string[] { return prefixFor(cwd); }

/** The command on one line, ready to paste into the person's terminal. */
export function commandLine(args: string[], cwd?: string): string {
  const shell = currentShell();
  return [...izzyWords(cwd), ...args.map((a) => shellQuote(a, shell))].join(' ');
}

/** Compares izzy versions such as 0.1.0-alpha.24. Enough for "is it older than MIN_CLI". */
/** The version number in whatever `izzy --version` prints ("izzy 0.1.0-alpha.25+3f2a", "0.1.0-alpha.26"). */
export function parseVersion(text: string): string | undefined {
  return text.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?/)?.[0];
}

export function isOlder(version: string, than: string): boolean {
  const parse = (v: string) => {
    const [core, pre = ''] = (parseVersion(v) ?? '0.0.0').split('-');
    const nums = core.split('.').map(Number);
    const preNum = Number(pre.split('.').pop()) || (pre ? 0 : Infinity);
    return [...nums, preNum];
  };
  const a = parse(version), b = parse(than);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) { return (a[i] ?? 0) < (b[i] ?? 0); }
  }
  return false;
}

/** The first complete JSON object or array in some text, with where it starts and ends. */
export function jsonIn(text: string): { value: unknown; start: number; end: number } | undefined {
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== '{' && text[start] !== '[') { continue; }
    let depth = 0, inString = false, escaped = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (escaped) { escaped = false; } else if (c === '\\') { escaped = true; } else if (c === '"') { inString = false; }
        continue;
      }
      if (c === '"') { inString = true; }
      else if (c === '{' || c === '[') { depth++; }
      else if (c === '}' || c === ']') {
        depth--;
        if (depth === 0) {
          try { return { value: JSON.parse(text.slice(start, i + 1)), start, end: i + 1 }; } catch { break; }
        }
      }
    }
  }
  return undefined;
}
