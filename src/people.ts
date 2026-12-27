// Showing or checking the app as one of its own accounts (izzy's `user:<email>`): the Preview's person menu and the
// audit's Check As. izzy's `preview --json` only says it can (`accounts`), since an app can have thousands: they're
// read from `izzy user --json` when asked for, and picked from a Quick Pick, whose own search covers them all.
import * as vscode from 'vscode';
import { Izzy, Persona } from './cli';
import { UserList } from './configure';
import { ProjectInfo } from './project';

/** izzy's header value for an account. */
export const ACCOUNT = 'user:';

/** An account as someone to preview as: not in izzy's list, so made from its email. */
export const accountPersona = (email: string, roles: string[] = []): Persona => ({ name: email, as: ACCOUNT + email, roles, claims: {}, user: email, source: 'account' });

/** The app's accounts to pick from; undefined when dismissed, or when there are none or izzy can't read them (said, with the way on). */
export async function pickAccount(izzy: Izzy, project: ProjectInfo, title: string, current?: string): Promise<Persona | undefined> {
  const stop = new vscode.CancellationTokenSource();
  let problem: { message: string; action: string; go: { id: string; way?: string } } | undefined;
  type Pick = vscode.QuickPickItem & { email: string; roles: string[] };
  const read = async (): Promise<Pick[]> => {
    try {
      // Never kept: the accounts are in the database, which changes outside the app's files.
      const { users } = await izzy.json<UserList>(['user', '--json', '--project', project.csproj.fsPath], { cwd: project.root.fsPath });
      if (users.length) {
        return users.map((u) => ({ email: u.email, roles: u.roles, label: `${ACCOUNT + u.email === current ? '$(check)' : '$(blank)'} ${u.email}`,
          description: [u.roles.join(', '), u.confirmed ? '' : 'Not confirmed'].filter(Boolean).join(' · ') }));
      }
      problem = { message: `Nobody has an account in ${project.name} yet. Add the first one on the Settings page’s Sign-in tab.`, action: 'Add a Person…', go: { id: 'auth', way: 'individual' } };
    } catch (e) {
      izzy.log.warn(`izzy couldn’t read the accounts: ${e instanceof Error ? e.message : String(e)}`);
      problem = { message: `izzy couldn’t read ${project.name}’s accounts. Check the database on the Settings page.`, action: 'Open the Database Tab', go: { id: 'database' } };
    }
    stop.cancel();
    return [];
  };
  const pick = await vscode.window.showQuickPick(read(), { title, placeHolder: 'Find an account by email or role', matchOnDescription: true, ignoreFocusOut: true }, stop.token);
  stop.dispose();
  if (problem) {
    const { message, action, go } = problem;
    if (await vscode.window.showInformationMessage(message, action)) { void vscode.commands.executeCommand('izzy.configure', go); }
    return undefined;
  }
  return pick && accountPersona(pick.email, pick.roles);
}
