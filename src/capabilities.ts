// What the installed izzy can do: `izzy capabilities --json` (contract 3, alpha.32). Features are turned on
// by id, not by version.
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

/** Whether the installed izzy has this command (`upgrade --plan`, `color add`). */
export function hasCommand(name: string): boolean { return current.commands.some((c) => c.name === name); }

export function contract(): number { return current.contract; }

// Features this extension uses, by id, for features newer than the minimum izzy (MIN_CLI). Every feature up to
// alpha.51 (contract 25) is in the minimum, so none is checked today.
export const F = {} as const;
