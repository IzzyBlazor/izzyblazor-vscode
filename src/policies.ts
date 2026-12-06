// The Configure page's Policies tab: the app's policies with the pages behind each and the parts checked in code.
// izzy lists the policies (`auth --json`); where each is used is the extension's reading until it lists uses too
// (hand-off 45).
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ItemDescription } from './cli';
import { appRoles, AuthState, policyRule, policyUses } from './configure';
import { pageTitle, plainAddress } from './pages';
import { ProjectInfo } from './project';

/** What the page shows, sent to it whole each time. */
export interface PoliciesView {
  app: string;
  file?: string;
  signIn: boolean;
  roles: string[];
  /** izzy's `policy add --help --json`: New Policy's settings (the CRM kit's has no Authenticated or Claim). */
  desc?: ItemDescription;
  policies: {
    name: string; summary?: string; rule: string; roles: string[]; claims: string[]; authenticated: boolean; path?: string; line?: number;
    pages: { title: string; address?: string; path: string; line: number }[];
    parts: { path: string; line: number }[];
  }[];
}

export async function policiesViewOf(project: ProjectInfo, a: AuthState, desc?: ItemDescription): Promise<PoliciesView> {
  const policies = a.policies ?? [];
  const found = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.{razor,cs}'), '**/{bin,obj,node_modules}/**', 5000);
  const files = await Promise.all(found.map(async (u) => ({
    path: path.relative(project.root.fsPath, u.fsPath).split(path.sep).join('/'),
    text: Buffer.from(await vscode.workspace.fs.readFile(u)).toString('utf8'),
  })));
  const own = a.policiesFile?.path;
  const uses = policyUses(files.filter((f) => f.path !== own), policies.map((p) => p.name), (p, t) => pageTitle(p, t));
  return {
    app: project.name,
    file: own,
    signIn: a.providers.length > 0,
    roles: appRoles(a),
    desc,
    policies: policies.map((p) => ({
      name: p.name, summary: p.summary ?? undefined, rule: policyRule(p), roles: p.roles, claims: p.claims, authenticated: p.authenticated,
      path: p.path, line: p.line,
      pages: (uses.get(p.name)?.pages ?? []).map((u) => ({ title: u.page!.title, address: u.page!.address && plainAddress(u.page!.address), path: u.path, line: u.line })),
      parts: uses.get(p.name)?.parts ?? [],
    })),
  };
}
