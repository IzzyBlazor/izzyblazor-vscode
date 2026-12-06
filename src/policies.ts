// The Settings page's Policies tab: the app's policies, who gets in, and every place each is used, all from izzy
// (`auth --json`'s `policies` with their `uses`, alpha.34).
import type { ItemDescription } from './cli';
import { appRoles, AuthState, policyRule, PolicyUse } from './configure';
import { plainAddress } from './pages';
import { ProjectInfo } from './project';

/** A place a policy is used: a page behind it (its address) or a part, with the line as written. */
export interface PolicyPlace { path: string; line: number; text?: string; address?: string }

/** What the page shows, sent to it whole each time. */
export interface PoliciesView {
  app: string;
  file?: string;
  signIn: boolean;
  roles: string[];
  /** izzy's `policy add --help --json`: the settings New Policy and editing a policy show (the CRM kit's has no Authenticated or Claim). */
  desc?: ItemDescription;
  policies: {
    name: string; summary?: string; rule: string; roles: string[]; claims: string[]; authenticated: boolean; path?: string; line?: number;
    /** A Roles page's permission: read-only here. */
    permission: boolean;
    pages: PolicyPlace[];
    parts: PolicyPlace[];
  }[];
}

export function policiesViewOf(project: ProjectInfo, a: AuthState, desc?: ItemDescription): PoliciesView {
  const place = (u: PolicyUse): PolicyPlace =>
    ({ path: u.path, line: u.line, text: u.text?.trim(), ...(u.route ? { address: plainAddress(u.route) } : {}) });
  return {
    app: project.name,
    file: a.policiesFile?.path,
    signIn: a.providers.length > 0,
    roles: appRoles(a),
    desc,
    policies: (a.policies ?? []).map((p) => ({
      name: p.name, summary: p.summary ?? undefined, rule: policyRule(p), roles: p.roles, claims: p.claims, authenticated: p.authenticated,
      path: p.path, line: p.line, permission: !!p.permission,
      pages: (p.uses ?? []).filter((u) => u.kind === 'page').map(place).sort((x, y) => (x.address ?? '').localeCompare(y.address ?? '')),
      parts: (p.uses ?? []).filter((u) => u.kind !== 'page').map(place),
    })),
  };
}
