// Project › Configure: what the app is set up with, from izzy's own state commands (`izzy email --json`,
// `izzy database --json`), each row opening a form from the settings izzy gives with its state, then the change
// reviewed like any other. No vscode here: the sidebar and extension.ts do the showing.
import type { ItemDescription, SettingSchema } from './cli';

export type ConfigId = 'email' | 'database';
export const CONFIG_IDS: ConfigId[] = ['email', 'database'];

interface Schema { type: 'object'; properties: Record<string, SettingSchema>; required?: string[] }

/** `<email|database> check --json`'s `check`, also on stdout when it exits 1. */
export interface ConfigCheck {
  ok: boolean;
  error?: { kind: string; message: string } | null;
  serverVersion?: string;
  database?: string;
  migrations?: { applied: string[]; pending: string[]; notInApp: string[] };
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
  check?: ConfigCheck;
}

/** `izzy database --json`. `provider` null: the app has no database. */
export interface DatabaseState {
  provider: string | null;
  context: { name: string; path: string; line: number } | null;
  package: { id: string; version: string } | null;
  connection: { name: string; value: string; source: string; fields: Record<string, unknown> } | null;
  migrations: { folder: string; ids: string[]; provider: string } | null;
  settings: Schema;
  warnings: string[];
  check?: ConfigCheck;
}

export type ConfigState = EmailState | DatabaseState;

const PROVIDERS: Record<string, string> = { sqlite: 'SQLite', sqlserver: 'SQL Server', postgres: 'PostgreSQL', smtp: 'SMTP' };
const providerName = (p: string) => PROVIDERS[p] ?? p;
const value = (s: Schema, name: string) => { const v = s.properties[name]?.default; return v === undefined || v === null || v === '' ? undefined : String(v); };

/** A row's label, its short state (the description) and what a tooltip says. */
export function summary(id: ConfigId, state: ConfigState): { label: string; description: string; tooltip: string[] } {
  if (id === 'email') {
    const e = state as EmailState;
    if (!e.provider) {
      return { label: 'Email', description: 'Not set up', tooltip: ['The app sends no email.', 'Set it up to send through an SMTP server, with Identity’s emails (confirming an address, resetting a password) when the app has accounts.'] };
    }
    const host = value(e.settings, 'Host');
    return {
      label: 'Email',
      description: host ?? 'Written to the log',
      tooltip: [
        host ? `Sends through ${host}${value(e.settings, 'Port') ? `:${value(e.settings, 'Port')}` : ''}${value(e.settings, 'From') ? `, from ${value(e.settings, 'From')}` : ''}.`
          : 'No server set: in Development each email is written to the log, and elsewhere sending fails.',
        e.identity.throughEmailSender ? 'Identity’s emails go through it.' : '',
        host && value(e.settings, 'UserName') ? (e.password.set ? 'Its password is in user secrets on this machine.' : 'No password set on this machine.') : '',
        ...e.warnings,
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
      `${providerName(d.provider)}${d.context ? `, through ${d.context.name}` : ''}${d.connection ? ` (connection ${d.connection.name}, from ${d.connection.source})` : ''}.`,
      d.migrations ? `${d.migrations.ids.length} ${d.migrations.ids.length === 1 ? 'migration' : 'migrations'} in ${d.migrations.folder}.` : '',
      ...d.warnings,
    ].filter(Boolean),
  };
}

/**
 * The form for a row: `email add smtp` / `database add` when it isn't set up, else `email set` / `database set`,
 * whose settings start at the app's values so only what changes is sent. A set password shows as set.
 */
export function formFor(id: ConfigId, state: ConfigState): { desc: ItemDescription; words: string[]; title: string; subtitle: string; label: string } {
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
      title: set ? 'Email' : 'Set Up Email',
      subtitle: set ? 'The SMTP server the app sends through. A password goes to user secrets on this machine, never into appsettings.json.'
        : 'Sends the app’s email through an SMTP server, with Identity’s emails when the app has accounts. Without a server, Development writes each email to the log.',
      label: set ? 'email settings' : 'email',
    };
  }
  return {
    desc, words: set ? ['database', 'set'] : ['database', 'add'],
    title: set ? 'Database' : 'Set Up a Database',
    subtitle: set ? 'Where the app keeps its data. Another provider changes Program.cs, the package and the starter’s migrations; the data isn’t moved. A password goes to user secrets on this machine.'
      : 'Gives the app a database with Entity Framework Core: a context, its registration in Program.cs, the provider’s package and the connection string.',
    label: set ? 'database settings' : 'database',
  };
}

/** What a check found, as one sentence and whether it passed. */
export function checkText(id: ConfigId, c: ConfigCheck | undefined, refusal?: string): { ok: boolean; text: string } {
  if (!c) { return { ok: false, text: refusal ?? `izzy couldn’t check the ${id}.` }; }
  if (!c.ok) { return { ok: false, text: `${id === 'email' ? 'The SMTP server' : 'The database'} didn’t answer: ${c.error?.message ?? 'no reason given'}` }; }
  if (id === 'email') { return { ok: true, text: 'The SMTP server answered and the sign-in worked. Nothing was sent.' }; }
  const pending = c.migrations?.pending ?? [];
  return {
    ok: pending.length === 0,
    text: `The database answered${c.serverVersion ? ` (version ${c.serverVersion})` : ''}. ${pending.length
      ? `${pending.length} ${pending.length === 1 ? 'migration isn’t' : 'migrations aren’t'} applied yet: ${pending.join(', ')}.`
      : 'Every migration is applied.'}`,
  };
}
