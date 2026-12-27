// A page's address and what links to it, from izzy: the Site Map's Change Address… (`set <file> --route`, reviewed like
// any change) and the links Delete File… names (`routes <address>`).
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Route } from './audit';
import { ChangeSet, CliError, Izzy, LinkPlace } from './cli';
import { openUse } from './colors';
import { plainAddress } from './pages';
import { ProjectInfo } from './project';

/** The page's file as izzy names it, relative to the app folder. */
const fileOf = (project: ProjectInfo, uri: vscode.Uri) => path.relative(project.root.fsPath, uri.fsPath).split(path.sep).join('/');

export const addressArgs = (project: ProjectInfo, route: Route, to: string, withUnder = false) =>
  ['set', fileOf(project, route.uri), '--route', to, '--from', route.template, ...(withUnder ? ['--with-pages-under'] : []), '--project', project.csproj.fsPath];

/** izzy's refusal of an address, without its options. */
export const addressProblem = (message: string) => message.trim()
  .replace(/ Choose another --route\.$/, ' Enter another address.')
  .replace(/^--route is the page's address, such as (.+), not "(.*)"\.$/, 'Enter an address such as $1, not “$2”.')
  .replace(/--route "([^"]+)"/g, '$1');

const slashed = (a: string) => `/${a.trim().replace(/^\/+|\/+$/g, '')}`;

/**
 * Asks for the new address in an input box that stays open while izzy previews the change, so a refusal shows under what
 * was typed. Undefined when it's closed, or the address is the one the page has.
 */
export function askAddress(izzy: Izzy, project: ProjectInfo, route: Route): Promise<{ to: string; cs?: ChangeSet } | undefined> {
  const box = vscode.window.createInputBox();
  box.title = `Change the Address of ${path.basename(route.uri.path)}`;
  box.value = route.template;
  box.prompt = 'Links to the page change too. The file keeps its name.';
  box.ignoreFocusOut = true;
  return new Promise((resolve) => {
    let round = 0;
    const done = (r?: { to: string; cs?: ChangeSet }) => { round++; resolve(r); box.dispose(); };
    box.onDidChangeValue(() => { round++; box.busy = false; box.validationMessage = undefined; });
    box.onDidHide(() => done());
    box.onDidAccept(async () => {
      const to = slashed(box.value);
      if (!box.value.trim()) { box.validationMessage = 'Enter the new address, such as /orders.'; return; }
      if (to === slashed(route.template)) { done(); return; }
      const mine = ++round;
      box.busy = true;
      try {
        const cs = await izzy.dryRun(addressArgs(project, route, to), project.root.fsPath);
        if (mine === round) { done({ to, cs }); }
      } catch (e) {
        if (mine !== round) { return; }
        // Anything but a refused address (izzy isn't found, a plan it needs) is the review's to explain.
        if (!(e instanceof CliError) || e.code !== 1) { done({ to }); return; }
        box.busy = false;
        box.validationMessage = addressProblem(e.message);
      }
    });
    box.show();
  });
}

/** Whether the pages under the address move with it; undefined when the question is closed. */
export async function askUnder(route: Route, under: NonNullable<ChangeSet['under']>): Promise<boolean | undefined> {
  const n = under.length;
  const moves = under.slice(0, 4).map((u) => `${plainAddress(u.from)} → ${plainAddress(u.to)}`).join(', ') + (n > 4 ? `, and ${n - 4} more` : '');
  const at = plainAddress(route.template);
  const pick = await vscode.window.showQuickPick([
    { label: n === 1 ? 'Change It Too' : 'Change Them Too', detail: moves, move: true },
    { label: n === 1 ? 'Keep It As It Is' : 'Keep Them As They Are', detail: `${n === 1 ? 'The page stays' : 'The pages stay'} under ${at}.`, move: false },
  ], { title: n === 1 ? `Another Page’s Address Starts with ${at}` : `${n} Other Pages’ Addresses Start with ${at}`, ignoreFocusOut: true });
  return pick?.move;
}

const place = (l: LinkPlace) => `${l.path}, line ${l.line}`;

/** izzy's unsure places as notes before the review. */
export const unsureNotes = (cs: ChangeSet) => (cs.unsure ?? []).map((u) => `${place(u)}: “${u.text || '/'}” may lead to the page, but izzy won’t change it${u.reason ? ` (${u.reason})` : ''}.`);

/** Lists places in the app, and opens the one picked. */
export async function showPlaces(project: ProjectInfo, places: LinkPlace[], title: string) {
  const pick = await vscode.window.showQuickPick(places.map((l) => ({
    label: l.path, description: `line ${l.line}`, detail: `${l.text || '/'}${l.reason ? ` · izzy isn’t sure: ${l.reason}` : ''}`, l,
  })), { title, matchOnDetail: true, ignoreFocusOut: true });
  if (pick) { await openUse(project.root.fsPath, pick.l); }
}

/** What links to a page, except from its own files; undefined when izzy couldn't say. */
export async function linksTo(izzy: Izzy, project: ProjectInfo, route: Route): Promise<LinkPlace[] | undefined> {
  const own = fileOf(project, route.uri);
  try {
    const r = await izzy.json<{ pages: { path: string; links?: LinkPlace[] }[] }>(['routes', route.template, '--project', project.csproj.fsPath], { cwd: project.root.fsPath, quiet: true });
    return r.pages.filter((p) => p.path === own).flatMap((p) => p.links ?? []).filter((l) => l.path !== own && !l.path.startsWith(`${own}.`));
  } catch (e) {
    izzy.log.warn(`Delete File: izzy couldn’t list the links to ${route.template}: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  }
}
