// What the installed izzy can do: `izzy capabilities --json` (contract 2, alpha.31). Features are turned on
// by id, not by version. An izzy without the command is contract 1 and has none of the contract-2 features.
import type { Izzy } from './cli';

export interface CapabilityCommand {
  name: string;
  usage: string;
  plan: 'free' | 'account' | 'pro' | 'item';
  options: string[];
  settings: boolean;
  proChoices?: Record<string, string[]>;
  note?: string | null;
}

export interface Capabilities {
  version: string;
  contract: number;
  plans: string[];
  changesetOptions: string[];
  commands: CapabilityCommand[];
  features: { id: string; contract: number; summary: string }[];
}

let current: { version: string; contract: number; features: Set<string>; commands: CapabilityCommand[] } = { version: '', contract: 1, features: new Set(), commands: [] };

/** Reads the capabilities once per izzy version; an izzy that doesn't have the command is contract 1. */
export async function loadCapabilities(izzy: Izzy, version: string | undefined, cache?: { get<T>(k: string): T | undefined; update(k: string, v: unknown): Thenable<void> }) {
  if (!version) { current = { version: '', contract: 1, features: new Set(), commands: [] }; return current; }
  if (current.version === version) { return current; }
  const key = `izzy.capabilities:${version}`;
  let caps = cache?.get<Capabilities>(key);
  if (!caps) {
    try {
      caps = await izzy.json<Capabilities>(['capabilities'], { probe: true });
      void cache?.update(key, caps);
    } catch {
      caps = undefined;
    }
  }
  current = {
    version,
    contract: caps?.contract ?? 1,
    features: new Set((caps?.features ?? []).map((f) => f.id)),
    commands: caps?.commands ?? [],
  };
  izzy.log.info(`izzy ${version}: contract ${current.contract}${current.features.size ? `, features ${[...current.features].join(', ')}` : ''}`);
  return current;
}

/** Whether the installed izzy has this feature (`changeset.expect`, `theme.sample`, ...). */
export function has(feature: string): boolean { return current.features.has(feature); }

/** Whether the installed izzy has this command (`upgrade --plan`, `add token`). */
export function hasCommand(name: string): boolean { return current.commands.some((c) => c.name === name); }

export function contract(): number { return current.contract; }

// Features this extension uses.
export const F = {
  expect: 'changeset.expect',
  themeVars: 'theme.vars',
  themeSample: 'theme.sample',
  tokens: 'describe.tokens',
  tokenEdit: 'token.edit',
  check: 'check',
  pictures: 'describe.pictures',
  code: 'describe.code',
  keywords: 'item.keywords',
  modesNote: 'describe.modes-note',
  crudDefaults: 'describe.crud-defaults',
  choices: 'inspect.choices',
  signIn: 'audit.sign-in',
  signInRequired: 'audit.sign-in-required',
  upgradePlan: 'upgrade.plan',
  razorOptions: 'add.razor-options',
  lists: 'describe.lists',
  paths: 'describe.paths',
} as const;
