// Project › Configure: what the app is set up with, from izzy's own state commands (`izzy email --json`,
// `izzy database --json`, `izzy auth --json`, `izzy app --json`), each row opening a form from the settings izzy gives with its state,
// then the change reviewed like any other. Policies come from `auth --json` too. No vscode here: the sidebar and
// extension.ts do the showing.
import type { ItemDescription, SettingSchema } from './cli';

export type ConfigId = 'email' | 'database' | 'auth' | 'app';
/** What the app is first (it needs nothing else), then in the order each builds on the one before: accounts live in the database, email is an add-on. */
export const CONFIG_IDS: ConfigId[] = ['app', 'database', 'auth', 'email'];
export const CONFIG_NAMES: Record<ConfigId, string> = { email: 'Email', database: 'Database', auth: 'Sign-in', app: 'App' };

interface Schema { type: 'object'; properties: Record<string, SettingSchema>; required?: string[] }

/** One of izzy's warnings with what it knows about it (`warningsDetail`, beside `warnings` in the same order). */
export interface WarningDetail {
  /** Stable across releases (`forwarded-headers`, `page-titles`); null for a sentence izzy doesn't classify yet. */
  id: string | null;
  message: string;
  /** The file it's about (a layout that has a footer already). */
  path?: string;
  /** `suggestion`: something only the person can add (a description), so nothing is wrong. */
  level?: 'warning' | 'suggestion';
  /** An izzy command that fixes it, without --project, to preview with --dry-run --json. */
  fix?: { args: string[]; label: string };
  docs?: string;
}

/** `<email|database> check --json`'s `check`, also on stdout when it exits 1. */
export interface ConfigCheck {
  ok: boolean;
  /** `migratesOnStart` (a `database-missing` error): the app makes its database itself the first time it runs. */
  error?: { kind: string; message: string; field?: string; migratesOnStart?: boolean } | null;
  serverVersion?: string;
  database?: string;
  migrations?: { applied: string[]; pending: string[]; notInApp: string[];
    /** The models have changes no migration has; null when izzy couldn't compare them (not restored, doesn't build). */
    modelChanges?: boolean | null; modelChangesNote?: string | null };
}

/** `izzy email --json`. `provider` null: the app sends no email. Its settings' defaults are the app's values. */
export interface EmailState {
  provider: string | null;
  sender: string | null;
  identity: { sender: string | null; throughEmailSender: boolean };
  /** Development writes each message to the log (no server set). */
  logsOnly: boolean;
  password: { set: boolean; key: string; inSettings: boolean };
  settings: Schema;
  warnings: string[];
  warningsDetail?: WarningDetail[];
  check?: ConfigCheck;
}

/** `izzy database --json`. `provider` null: the app has no database. */
export interface DatabaseState {
  provider: string | null;
  context: { name: string; path: string; line: number } | null;
  package: { id: string; version: string } | null;
  connection: { name: string; value: string; source: string; fields: Record<string, unknown> } | null;
  migrations: { folder: string; ids: string[]; provider: string;
    /** Only the starter's: izzy puts the new provider's in their place by itself. */
    fromStarter?: boolean } | null;
  settings: Schema;
  warnings: string[];
  warningsDetail?: WarningDetail[];
  check?: ConfigCheck;
}

/** One of `auth --json`'s `policies`: who may open a page behind it. */
export interface Policy {
  name: string;
  summary?: string | null;
  roles: string[];
  authenticated: boolean;
  /** `department=Sales`, or a type alone. */
  claims: string[];
  /** izzy's rule in words ("roles Admin or Manager"). */
  rule?: string;
  /** A Roles page's permission: changed on that page, in the running app, not here. */
  permission?: boolean;
  /** From the app's project folder. */
  path?: string;
  line?: number;
  /** Every place the app names it. */
  uses?: PolicyUse[];
}

/** A way to sign in the app has (`auth --json`'s `providers`). */
export interface AuthProvider {
  id: string;
  title: string;
  kind: string;
  settings: Record<string, unknown>;
  secret: { set?: boolean; key?: string } | null;
  redirectUris: string[];
  registerAt: string | null;
}

/** A way to sign in as `auth add` takes it: `Providers`' entries, each with its settings object (`x-provider`). */
interface ProviderSchema { title?: string; type: 'object'; 'x-provider': string; properties: Record<string, SettingSchema>; required?: string[];
  'x-redirect-uris'?: string[]; 'x-register-at'?: string }

/** `izzy auth --json`. No providers: the app has no sign-in. Its `settings` are `auth add`'s, one object per way. */
/** `izzy user --json`: the app's accounts (Individual accounts) and the roles they can be given. */
export interface UserList {
  users: { id: string; email: string; confirmed: boolean; roles: string[] }[];
  roles: { name: string; source?: string; path?: string }[];
}

/** `izzy user set|add … --json`: what changed. `add` makes the account confirmed and, in Development, gives a link to choose its password. */
export interface UserChange {
  user: { id: string; email: string };
  emailConfirmedBefore: boolean;
  emailConfirmed: boolean;
  rolesGiven: string[];
  rolesHad: string[];
  /** `--remove-role`'s: taken away, and asked to take away but not had (a note, not a failure). */
  rolesRemoved?: string[];
  rolesNotHad?: string[];
  /** `user add`: the app's own columns izzy filled ("Created": an ISO date). */
  filled?: Record<string, unknown>;
  created?: boolean;
  logsInByEmail?: boolean;
  passwordLink?: string | null;
}

export interface AuthState {
  provider?: undefined;
  providers: AuthProvider[];
  individual: { registration: boolean; passwords: boolean; confirmEmail: boolean; twoFactor: boolean; passkeys: boolean } | null;
  devUrl?: string | null;
  policies: Policy[] | null;
  policiesFile: { path: string } | null;
  settings: { properties: Record<string, SettingSchema | ProviderSchema> };
  /** The roles `user set --role` takes: Security/Roles.cs's, the CRM kit's, else the ones the policies ask for. */
  roles?: { name: string; source: string; path?: string | null }[];
  warnings: string[];
  warningsDetail?: WarningDetail[];
}

/** One of `izzy app --json`'s `icons`: a site icon linked in App.razor's head, read from its file. */
export interface AppIcon { path: string; href: string; rel: string; type?: string; sizes?: string; exists: boolean }

/** `izzy app --json`: what the app is (`app set`'s settings, defaults the app's values), its icons and what's missing. */
export interface AppState {
  provider?: undefined;
  project: { name: string; folder: string };
  settings: Schema;
  icons: AppIcon[];
  warnings: string[];
  warningsDetail?: WarningDetail[];
}

export type ConfigState = EmailState | DatabaseState | AuthState | AppState;

/** izzy's warnings that need a look, without its suggestions. */
export const warningsIn = (state: ConfigState): string[] =>
  (state.warnings ?? []).filter((w) => state.warningsDetail?.find((d) => d.message === w)?.level !== 'suggestion');

/** Whether a row's thing is set up: a provider (email, database) or a way to sign in. An app always is. */
export function isSetUp(state: ConfigState): boolean {
  return 'providers' in state ? state.providers.length > 0 : 'icons' in state ? true : !!state.provider;
}

/**
 * The Settings page's areas, in its tabs' order: the app first (it needs nothing else), then each building on the one
 * before. Appearance is its own page (Project › Appearance): its Theme, Colors and Icons tabs would be tabs in tabs here.
 */
export type SettingsAreaId = 'app' | 'database' | 'auth' | 'policies' | 'email';
export const SETTINGS_AREAS: SettingsAreaId[] = ['app', 'database', 'auth', 'policies', 'email'];
/** One of the Settings page's tabs: its name, what the app has ("SQLite · Data/app.db"), izzy's warnings, whether it's set up. */
export interface SettingsArea { id: SettingsAreaId; label: string; state: string; warnings: number; notSetUp: boolean; count?: number }

/** The tabs from izzy's state of each (missing: izzy couldn't say, or hasn't yet). */
export function settingsAreas(s: Partial<Record<ConfigId, ConfigState | null | undefined>>): SettingsArea[] {
  return SETTINGS_AREAS.map((id): SettingsArea => {
    if (id === 'policies') {
      const a = s.auth as AuthState | null | undefined;
      const n = a?.policies?.length ?? 0;
      return { id, label: 'Policies', warnings: 0, notSetUp: false, ...(a?.providers.length && n ? { count: n } : {}),
        state: !a ? '' : !a.providers.length ? 'Needs sign-in' : n ? `${n} ${n === 1 ? 'policy' : 'policies'}` : 'None' };
    }
    const state = s[id];
    if (!state) { return { id, label: CONFIG_NAMES[id], state: '', warnings: 0, notSetUp: false }; }
    return { id, label: CONFIG_NAMES[id], state: summary(id, state).description, warnings: warningsIn(state).length, notSetUp: !isSetUp(state) };
  });
}

/** The area the Settings page opens on: the first that needs a look (a warning, or not set up), else the one viewed last. */
export function openingArea(areas: SettingsArea[], last?: SettingsAreaId): SettingsAreaId {
  return areas.find((a) => a.warnings || a.notSetUp)?.id ?? (last && SETTINGS_AREAS.includes(last) ? last : 'app');
}

/** Each area's icon on its tab (the board's codicons). */
const AREA_ICONS: Record<SettingsAreaId, string> = { app: 'project', database: 'database', auth: 'account', policies: 'shield', email: 'mail' };

/**
 * The Settings page's tab strip, drawn into the page's first HTML so it's there from the first paint, then again by
 * configure.js from its own data. A tab carries only short state: a warning icon in place of its own when izzy has a
 * warning, and the count of policies. The longer state is its tooltip and the area's status line.
 */
export function settingsTabsHtml(areas: SettingsArea[], current: SettingsAreaId): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return areas.map((a) => {
    const on = a.id === current;
    const tip = [a.state, a.warnings ? `${a.warnings} ${a.warnings === 1 ? 'warning' : 'warnings'}` : ''].filter(Boolean).join(' · ');
    const ic = a.warnings ? '<span class="codicon codicon-warning warn" aria-hidden="true"></span>' : `<span class="codicon codicon-${AREA_ICONS[a.id]}" aria-hidden="true"></span>`;
    const count = a.count !== undefined ? `<span class="count">${a.count}</span>` : '';
    return `<button role="tab" class="stab" id="tab-${a.id}" data-area="${a.id}" aria-selected="${on}" tabindex="${on ? 0 : -1}"${tip ? ` title="${esc(tip)}"` : ''}>${ic}<span>${esc(a.label)}</span>${count}</button>`;
  }).join('');
}

/** The Settings row's description: what needs a look, "Email not set up · 1 warning"; empty when nothing does. */
export function settingsNote(areas: SettingsArea[]): string {
  const missing = areas.filter((a) => a.notSetUp).map((a) => a.label);
  const warnings = areas.reduce((n, a) => n + a.warnings, 0);
  return [missing.length ? `${joinAll(missing)} not set up` : '', warnings ? `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : ''].filter(Boolean).join(' · ');
}
const joinAll = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

const PROVIDERS: Record<string, string> = { sqlite: 'SQLite', sqlserver: 'SQL Server', postgres: 'PostgreSQL', smtp: 'SMTP' };
/** A provider as people name it: sqlite → SQLite. */
export const providerName = (p: string) => PROVIDERS[p] ?? p;
const value = (s: Schema, name: string) => { const v = s.properties[name]?.default; return v === undefined || v === null || v === '' ? undefined : String(v); };

/** A row's label, its short state (the description) and what a tooltip says. */
export function summary(id: ConfigId, state: ConfigState): { label: string; description: string; tooltip: string[] } {
  if (id === 'auth') { return authSummary(state as AuthState); }
  if (id === 'app') {
    const a = state as AppState;
    const name = value(a.settings, 'Name');
    const description = value(a.settings, 'Description');
    return {
      label: 'App',
      description: name ?? 'No name',
      tooltip: [
        name ? `${name}${value(a.settings, 'ShortName') ? ` (${value(a.settings, 'ShortName')} on a home screen)` : ''}.` : 'The app has no name: page titles don’t end with one.',
        description ?? '',
        a.icons.length ? `The app has ${a.icons.length} ${a.icons.length === 1 ? 'site icon' : 'site icons'}: ${a.icons.map((i) => i.path).join(', ')}.` : 'The app has no site icon.',
        ...warningsIn(a),
      ].filter(Boolean),
    };
  }
  if (id === 'email') {
    const e = state as EmailState;
    if (!e.provider) {
      return { label: 'Email', description: 'Not set up', tooltip: ['The app sends no email.', 'Set it up to send through an SMTP server, along with the account emails (confirming an address, resetting a password) when the app has accounts.'] };
    }
    const host = value(e.settings, 'Host');
    return {
      label: 'Email',
      description: host ?? 'Written to the log',
      tooltip: [
        host ? `Email is sent through ${host}${value(e.settings, 'Port') ? `:${value(e.settings, 'Port')}` : ''}${value(e.settings, 'From') ? `, from ${value(e.settings, 'From')}` : ''}.`
          : 'No server is set: in Development each email is written to the log, and elsewhere sending fails.',
        e.identity.throughEmailSender ? 'Account emails go through it too.' : '',
        host && value(e.settings, 'UserName') ? (e.password.set ? 'The password is kept in user secrets on this machine.' : 'No password is set on this machine.') : '',
        ...warningsIn(e),
      ].filter(Boolean),
    };
  }
  const d = state as DatabaseState;
  if (!d.provider) {
    return { label: 'Database', description: 'Not set up', tooltip: ['The app has no database.', 'Set one up: SQLite (a file beside the app), SQL Server or PostgreSQL, with Entity Framework Core.'] };
  }
  const f = d.connection?.fields ?? {};
  const where = d.provider === 'sqlite' ? (f.File ? String(f.File) : undefined)
    : [f.Host, f.Name].filter(Boolean).map(String).join(' · ') || undefined;
  return {
    label: 'Database',
    description: [providerName(d.provider), where].filter(Boolean).join(' · '),
    tooltip: [
      `The app uses ${providerName(d.provider)}${d.context ? `, through ${d.context.name}` : ''}${d.connection ? ` (connection ${d.connection.name}, from ${d.connection.source})` : ''}.`,
      d.migrations ? `The app has ${d.migrations.ids.length} ${d.migrations.ids.length === 1 ? 'migration' : 'migrations'} in ${d.migrations.folder}.` : '',
      ...warningsIn(d),
    ].filter(Boolean),
  };
}

/**
 * The form for a row: `email add smtp` / `database add` when it isn't set up, else `email set` / `database set`,
 * whose settings start at the app's values so only what changes is sent. A set password shows as set.
 */
export function formFor(id: 'email' | 'database', state: EmailState | DatabaseState): ConfigForm {
  const set = !!state.provider;
  const props: Record<string, SettingSchema> = {};
  for (const [k, s] of Object.entries(state.settings.properties)) {
    props[k] = { ...s };
    if (id === 'email' && k === 'Password') { props[k]['x-has-value'] = (state as EmailState).password.set; }
    if (id === 'database' && k === 'Password') { props[k]['x-has-value'] = !!(state as DatabaseState).connection?.fields?.HasPassword; }
    // The connection string as the app has it (izzy gives it without a password), so the field shows what's there.
    if (id === 'database' && s['x-format'] === 'connection-string' && (state as DatabaseState).connection?.value) { props[k]['x-current'] = (state as DatabaseState).connection!.value; }
  }
  const desc = {
    id, name: id === 'email' ? 'Email' : 'Database', kind: 'recipe', tier: 'free', tags: [], summary: '',
    parameters: { type: 'object', properties: props },
  } as unknown as ItemDescription;
  if (id === 'email') {
    return {
      desc, words: set ? ['email', 'set'] : ['email', 'add', 'smtp'],
      label: set ? 'email settings' : 'email',
    };
  }
  return {
    desc, words: set ? ['database', 'set'] : ['database', 'add'],
    label: set ? 'database settings' : 'database',
  };
}

export interface ConfigForm { desc: ItemDescription; words: string[]; label: string }

// ---------------------------------------------------------------- Sign-in

const providerSchemas = (state: AuthState): ProviderSchema[] =>
  Object.values(state.settings.properties).filter((s): s is ProviderSchema => !!(s as ProviderSchema)['x-provider']);

/** "Individual accounts · Google" or "Not set up", and what each way needs (its redirect URI, its secret). */
function authSummary(a: AuthState): { label: string; description: string; tooltip: string[] } {
  if (!a.providers.length) {
    return { label: 'Sign-in', description: 'Not set up', tooltip: ['Nobody signs in to the app.', 'Set it up with accounts kept in the app’s database (and Google, Microsoft or GitHub logins on top), Microsoft Entra ID, or another OpenID Connect provider.', ...warningsIn(a)] };
  }
  const i = a.individual;
  return {
    label: 'Sign-in',
    description: a.providers.map((p) => p.title).join(' · '),
    tooltip: [
      i ? `Accounts: ${[i.registration ? 'people register' : 'no Register page', i.passwords ? '' : 'no passwords', i.confirmEmail ? 'email confirmed before sign-in' : '', i.twoFactor ? 'two-factor linked' : '', i.passkeys ? 'passkeys' : ''].filter(Boolean).join(', ')}.` : '',
      ...a.providers.filter((p) => p.redirectUris.length).map((p) => `${p.title}: redirect URI ${p.redirectUris.join(' and ')}${p.secret && !p.secret.set ? '. No client secret on this machine' : ''}.`),
      ...warningsIn(a),
    ].filter(Boolean),
  };
}

/** One way to sign in, for the Quick Pick that comes before its form. */
export interface ProviderChoice { id: string; title: string; has: boolean;
  /** Why it can't be added now (izzy would refuse), shown with it: never hidden. */
  blocked?: string }

/** The ways `auth add` takes, in izzy's order, each said to be set up or why it can't be added yet. */
export function providerChoices(a: AuthState): ProviderChoice[] {
  const list = a.settings.properties.Providers as SettingSchema & { items?: { enum?: string[]; 'x-enum-titles'?: string[] }; 'x-requires'?: Record<string, string>; 'x-exclusive'?: string[][] };
  const ids = list?.items?.enum ?? providerSchemas(a).map((s) => s['x-provider']);
  const titles = list?.items?.['x-enum-titles'] ?? [];
  const title = (id: string) => titles[ids.indexOf(id)] ?? providerSchemas(a).find((s) => s['x-provider'] === id)?.title ?? id;
  const have = new Set(a.providers.map((p) => p.id));
  return ids.map((id, n) => {
    const need = list?.['x-requires']?.[id];
    const rivals = (list?.['x-exclusive'] ?? []).filter((g) => g.includes(id)).flat().filter((o) => o !== id && have.has(o));
    const blocked = have.has(id) ? undefined
      : need && !have.has(need) ? `Needs ${title(need)} first: it’s a login on top of them.`
      : rivals.length ? `Replaces ${rivals.map(title).join(' and ')}, which the app has: izzy won’t add it.` : undefined;
    return { id, title: titles[n] ?? title(id), has: have.has(id), blocked };
  });
}

/**
 * `auth add <provider>`'s form: the way's own settings, starting at the app's values when it's set up (so only
 * what changes is sent). Settings izzy always has on (`readOnly`) are left out, and so are ones chosen when the
 * way was added (`x-fixed`) once it has been.
 */
export function authForm(a: AuthState, id: string): ConfigForm {
  const schema = providerSchemas(a).find((s) => s['x-provider'] === id);
  const have = a.providers.find((p) => p.id === id);
  const title = providerChoices(a).find((c) => c.id === id)?.title ?? schema?.title ?? id;
  const now: Record<string, unknown> = {};
  if (id === 'individual' && a.individual) { for (const [k, v] of Object.entries(a.individual)) { now[k.toLowerCase()] = v; } }
  for (const [k, v] of Object.entries(have?.settings ?? {})) { now[k.toLowerCase()] = v; }
  const props: Record<string, SettingSchema> = {};
  for (const [k, s] of Object.entries(schema?.properties ?? {})) {
    if (s.readOnly) { continue; }
    if (have && (s as { 'x-fixed'?: boolean })['x-fixed']) { continue; }
    const p: SettingSchema = { ...s };
    // How izzy reads it from a terminal isn't the form's business: the form sends it that way itself.
    if (p.description) { p.description = p.description.replace(/;\s*--[a-z-]+-stdin reads it/, ''); }
    const v = now[k.toLowerCase()];
    if (v !== undefined && v !== null && v !== '' && !isSecretLike(s)) { p.default = v as string | boolean | number; }
    if (isSecretLike(s)) { p['x-has-value'] = !!have?.secret?.set; }
    if (schema?.required?.includes(k)) { p['x-required'] = true; }
    p['x-priority'] = 'important'; // a few settings each: all shown
    props[k] = p;
  }
  return {
    desc: { id: `auth-${id}`, name: title, kind: 'recipe', tier: 'free', tags: [], summary: '', parameters: { type: 'object', properties: props } } as unknown as ItemDescription,
    words: ['auth', 'add', id],
    label: `${title} sign-in`,
  };
}

/** One way of signing in, for the Configure page's Sign-in tab: where it fits, whether the app has it, its settings. */
export interface SignInWay {
  id: string; title: string;
  /** accounts: Individual accounts; login: on top of accounts (x-requires); instead: replaces them (x-exclusive). */
  group: 'accounts' | 'login' | 'instead';
  has: boolean;
  /** Why izzy won't add it now. */
  blocked?: string;
  /** The app has it, but this machine has no client secret for it. */
  noSecret?: boolean;
  /** This machine keeps a client secret for it (user secrets), which removing it leaves there. */
  secret?: boolean;
  /** The ways the app has that this one replaces (x-exclusive): Switch removes them first. */
  replaces?: string[];
  /** Logins set up on top of this one (x-requires): izzy removes it only after them. */
  onTop?: string[];
  /** Its settings as `auth add` takes them, defaults the app's values (`authForm`). */
  props: Record<string, SettingSchema>;
  /** Settings shown but not changeable: always on (readOnly), or chosen when it was added (x-fixed). */
  locked: { name: string; title: string; on: boolean; why: 'always' | 'fixed' }[];
  redirectUris: string[];
  /** The address to register at, and what to make there. */
  registerAt?: { url?: string; text: string };
}

/** Every way `auth add` takes, for the Sign-in tab: grouped by how it fits, never hidden. */
export function signInView(a: AuthState): { ways: SignInWay[]; roles: string[] } {
  const list = a.settings.properties.Providers as SettingSchema & { 'x-requires'?: Record<string, string>; 'x-exclusive'?: string[][] };
  const requires = list?.['x-requires'] ?? {};
  const ways = providerChoices(a).map((c): SignInWay => {
    const schema = providerSchemas(a).find((s) => s['x-provider'] === c.id);
    const have = a.providers.find((p) => p.id === c.id);
    const form = authForm(a, c.id);
    const now: Record<string, unknown> = {};
    if (c.id === 'individual' && a.individual) { for (const [k, v] of Object.entries(a.individual)) { now[k.toLowerCase()] = v; } }
    const locked = Object.entries(schema?.properties ?? {})
      .filter(([, s]) => s.readOnly || (have && (s as { 'x-fixed'?: boolean })['x-fixed']))
      .map(([k, s]) => ({ name: k, title: s.title ?? k, on: Boolean(now[k.toLowerCase()] ?? s.default), why: (s.readOnly ? 'always' : 'fixed') as 'always' | 'fixed' }));
    const where = schema?.['x-register-at'];
    const url = where ? /https:\/\/[^\s,)]+/.exec(where)?.[0] : undefined;
    return {
      id: c.id, title: c.title, has: c.has, blocked: c.blocked,
      group: c.id === 'individual' ? 'accounts' : requires[c.id] ? 'login' : 'instead',
      noSecret: !!(have?.secret && !have.secret.set),
      secret: !!have?.secret?.set,
      replaces: have ? [] : (list?.['x-exclusive'] ?? []).filter((g) => g.includes(c.id)).flat().filter((o) => o !== c.id && a.providers.some((p) => p.id === o)),
      onTop: have ? Object.entries(requires).filter(([on, need]) => need === c.id && a.providers.some((p) => p.id === on)).map(([on]) => on) : [],
      props: form.desc.parameters.properties as Record<string, SettingSchema>,
      locked,
      redirectUris: schema?.['x-redirect-uris'] ?? have?.redirectUris ?? [],
      registerAt: where ? { url, text: url ? where.replace(url, '').replace(/^[\s,]+/, '') : where } : undefined,
    };
  });
  return { ways, roles: appRoles(a) };
}

const isSecretLike = (s: SettingSchema) => !!s.writeOnly || !!s['x-secret'] || s['x-format'] === 'password';

// ---------------------------------------------------------------- Policies

/** Who a policy lets in, in words: "Admin, Manager or Viewer", "anyone signed in", "department = Sales". */
export function policyRule(p: Policy): string {
  const parts: string[] = [];
  if (p.roles.length) { parts.push(p.roles.length < 2 ? p.roles.join('') : `${p.roles.slice(0, -1).join(', ')} or ${p.roles[p.roles.length - 1]}`); }
  for (const c of p.claims) { parts.push(c.includes('=') ? c.replace('=', ' = ') : `a ${c} claim`); }
  if (p.authenticated) { parts.push('anyone signed in'); }
  return parts.join('; ') || 'anyone';
}

/** The app's roles as izzy lists them: what `user set --role` and `policy add --role` take. */
export function appRoles(a: AuthState): string[] {
  return (a.roles ?? []).map((r) => r.name);
}

/**
 * A place the app names a policy, as izzy lists it (`auth --json`'s `uses`): a routed page's `[Authorize]` line (`kind`
 * page, with its `route`), or a part: a nav link, an `AuthorizeView`, code. `text` is the line as written.
 */
export interface PolicyUse { path: string; line: number; column?: number; kind: 'page' | 'part' | string; route: string | null; text?: string }

/**
 * `app set`'s arguments for what changed on the App tab: each setting's option, the site icons as the whole new list
 * (izzy links them in place of the old ones), none at all as `--icon ""`, which takes them out.
 */
export function appArgs(state: AppState, values: Record<string, unknown>): string[] {
  const out: string[] = ['app', 'set'];
  for (const [name, s] of Object.entries(state.settings.properties)) {
    if (!(name in values)) { continue; }
    const flag = `--${s['x-option'] ?? name.toLowerCase()}`;
    const v = values[name];
    if (Array.isArray(v)) {
      const list = v.map((x) => String(x).trim()).filter(Boolean);
      if (!list.length) { out.push(flag, ''); } else { for (const x of list) { out.push(flag, x); } }
      continue;
    }
    out.push(flag, typeof v === 'boolean' ? String(v) : String(v ?? ''));
  }
  return out;
}

/**
 * `policy add <Name> …` from izzy's own schema (`policy add --help --json`): the name as its word, then each setting
 * the app's schema has (the CRM kit's has no Authenticated or Claim), lists with no empty entries, a false or empty one
 * left out.
 */
export function policyArgs(desc: ItemDescription, v: Record<string, unknown>): string[] {
  const out = ['policy', 'add', String(v.Name ?? '').trim()];
  for (const [name, s] of Object.entries(desc.parameters.properties)) {
    if (s['x-positional'] || !(name in v)) { continue; }
    const flag = `--${s['x-option'] || name.toLowerCase()}`;
    const x = v[name];
    if (Array.isArray(x)) { for (const e of x) { if (String(e).trim()) { out.push(flag, String(e).trim()); } } continue; }
    if (x === true || x === 'true') { out.push(flag); continue; } // --authenticated alone
    if (typeof x === 'string' && x.trim()) { out.push(flag, x.trim()); }
  }
  return out;
}

/** A person of your own to preview as (Settings › Sign-in › People to preview as): `preview persona add`'s values. */
export interface PersonaValues { name: string; roles?: string[]; claims?: { type: string; value: string }[]; user?: string }

/**
 * izzy's arguments for a person of your own: `preview persona add <name> --role … --claim Type=Value … --user <email>`
 * (a claim with no type is left out), or `preview persona remove <name>`.
 */
export function personaArgs(op: 'add' | 'remove', v: PersonaValues): string[] {
  const name = v.name.trim();
  if (op === 'remove') { return ['preview', 'persona', 'remove', name]; }
  const claims = (v.claims ?? []).filter((c) => c.type.trim()).flatMap((c) => ['--claim', `${c.type.trim()}=${c.value.trim()}`]);
  const user = v.user?.trim();
  return ['preview', 'persona', 'add', name, ...(v.roles ?? []).flatMap((r) => ['--role', r]), ...claims, ...(user ? ['--user', user] : [])];
}

/** What the Policies tab does to a policy. */
export type PolicyOp = 'add' | 'set' | 'rename' | 'remove';

/**
 * izzy's arguments for a change on the Policies tab. `set` sends the whole rule when any of it changed (izzy: Role,
 * Authenticated and Claim given together are the new rule) and the description only when it changed; the flags are
 * the app's schema's (`policy add --help --json`, the same settings `policy set` takes). `rename` takes `To`.
 */
export function policyChangeArgs(desc: ItemDescription | undefined, op: PolicyOp, v: Record<string, unknown>): string[] {
  const name = String(v.Name ?? '').trim();
  if (op === 'add') { return desc ? policyArgs(desc, v) : ['policy', 'add', name]; }
  if (op === 'rename') { return ['policy', 'rename', name, '--to', String(v.To ?? '').trim()]; }
  if (op === 'remove') { return ['policy', 'remove', name]; }
  const props = desc?.parameters.properties ?? {};
  const flag = (n: string, f: string) => `--${props[n]?.['x-option'] || f}`;
  const out = ['policy', 'set', name];
  const list = (x: unknown) => (Array.isArray(x) ? x : []).map((e) => String(e).trim()).filter(Boolean);
  if ('Role' in v || 'Authenticated' in v || 'Claim' in v) {
    for (const r of list(v.Role)) { out.push(flag('Role', 'role'), r); }
    if (props.Authenticated) { out.push(flag('Authenticated', 'authenticated'), String(v.Authenticated === true)); }
    if (props.Claim) { for (const c of list(v.Claim)) { out.push(flag('Claim', 'claim'), c); } }
  }
  if ('Description' in v) { out.push(flag('Description', 'description'), String(v.Description ?? '').trim()); }
  return out;
}

/** A column of a table, as `database tables --json` gives it. */
export interface DbColumn {
  name: string; type: string; property: string; clrType: string; nullable: boolean; key: boolean;
  default: string | null; computed: string | null;
  /** How the database makes its value: `on-add`, `on-add-or-update`. */
  generated: string | null;
}
export interface DbTable {
  schema: string | null; name: string; kind: 'table' | 'view' | string; class: string | null; comment: string | null;
  key: string[]; columns: DbColumn[];
  foreignKeys: { name: string; columns: string[]; principal: { schema: string | null; table: string; columns: string[] }; onDelete: string }[];
  joinTable: boolean;
  /** The context whose migrations make it, when the app's do. */
  migrations: string | null;
  pullable: boolean;
  /** Why it can't be pulled. */
  notPulled: string | null;
  notes: string[];
  /** The context it was pulled into, when it was. */
  pulled: string | null;
}
/** `database tables --json`. */
export interface DbTables {
  provider: string; connection: string; ok: boolean; database?: string; defaultSchema: string | null;
  tables: DbTable[]; warnings: string[];
  error?: { message?: string } | string;
}
/** A table as `--table` and `--remove` name it: with its schema when it has one. */
export const tableKey = (t: { schema: string | null; name: string }) => (t.schema ? `${t.schema}.${t.name}` : t.name);

/** What the Tables section asks izzy for: the tables picked, the pulled ones unpicked, the store of a first pull. */
export interface PullChoice { tables: string[]; remove: string[]; store?: 'ef' | 'dapper' }

/**
 * `database pull`'s arguments. A first pull names its tables (and `--store dapper` when asked); after that izzy keeps
 * the tables pulled before and their store, so only the new ones (`--table`) and the ones taken out (`--remove`) are
 * named, and none at all brings them up to date.
 */
export function pullArgs(tables: DbTables, choice: PullChoice): string[] {
  const pulled = new Set(tables.tables.filter((t) => t.pulled).map(tableKey));
  const out = ['database', 'pull'];
  for (const t of choice.tables) { if (!pulled.has(t)) { out.push('--table', t); } }
  for (const t of choice.remove) { if (pulled.has(t)) { out.push('--remove', t); } }
  if (!pulled.size && choice.store === 'dapper') { out.push('--store', 'dapper'); }
  return out;
}

/** A pull's `behind`: what a model's CRUD pages are behind, one sentence each. */
export function behindText(behind: { model: string; added?: string[]; removed?: string[] }[] | undefined): string[] {
  const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const out: string[] = [];
  for (const b of behind ?? []) {
    if (b.added?.length) { out.push(`${b.model}’s CRUD pages don’t show ${and(b.added)}, new in the database.`); }
    if (b.removed?.length) { out.push(`${b.model}’s CRUD pages use ${and(b.removed)}, which the database no longer has. They won’t build until ${b.removed.length === 1 ? 'it’s' : 'they’re'} taken out of them.`); }
  }
  return out;
}

/**
 * `--new-migrations` when the app changes to another provider and has migrations of its own: izzy refuses the switch
 * without it, since they can't make the new database's tables. The review shows what it deletes and makes.
 */
export function newMigrationsArgs(d: DatabaseState, v: Record<string, unknown>): string[] {
  const m = d.migrations;
  return d.provider && v.Provider && v.Provider !== d.provider && m?.ids.length && !m.fromStarter && m.provider !== v.Provider ? ['--new-migrations'] : [];
}

/** What a check found, as one sentence and whether it passed. */
export function checkText(id: ConfigId, c: ConfigCheck | undefined, refusal?: string): { ok: boolean; text: string } {
  if (!c) { return { ok: false, text: refusal ?? `izzy couldn’t check the ${id}.` }; }
  if (!c.ok) { return { ok: false, text: `${id === 'email' ? 'The SMTP server' : 'The database'} didn’t answer: ${c.error?.message ?? 'no reason given'}` }; }
  if (id === 'email') { return { ok: true, text: 'The SMTP server answered and the sign-in worked. Nothing was sent.' }; }
  const pending = c.migrations?.pending ?? [];
  return {
    ok: pending.length === 0 && !c.migrations?.modelChanges,
    text: `The database answered${c.serverVersion ? ` (version ${c.serverVersion})` : ''}. ${pending.length
      ? `${pending.length} ${pending.length === 1 ? 'migration isn’t' : 'migrations aren’t'} applied yet: ${pending.join(', ')}.`
      : 'Every migration is applied.'}${c.migrations?.modelChanges ? ` ${c.migrations.modelChangesNote ?? ''}` : ''}`,
  };
}
