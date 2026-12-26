// izzy's icons (`izzy list icons --json`) for everything that shows them: the Appearance page's Icons tab, the picker
// on the pages (media/icons) and Set an Option…'s Quick Pick. Read once per app and library version, and kept.
import * as vscode from 'vscode';
import type { Inspection, Izzy } from './cli';
import { iconsUsed } from './components';
import type { ProjectInfo } from './project';

export interface IconEntry { name: string; write: string; set: string; keywords: string[]; viewBox: string; body: string }
/** `izzy list icons --json`: the sets, and every icon with its keywords and SVG. */
export interface IconList {
  sets: { id: string; name: string; license: string; count: number; current: boolean | null }[];
  icons: IconEntry[];
}
/** What a page is sent. */
export type IconsMessage = { type: 'icons'; sets: IconList['sets']; icons: IconEntry[]; used: Record<string, number>; error?: string };

export class IconLists {
  private readonly lists = new Map<string, Promise<IconList>>();
  constructor(private readonly izzy: Izzy) {}

  get(project: ProjectInfo): Promise<IconList> {
    const key = `${project.root.fsPath}|${project.izzyVersion ?? ''}`;
    let list = this.lists.get(key);
    if (!list) {
      list = this.izzy.json<IconList>(['list', 'icons', '--json', '--project', project.csproj.fsPath], { cwd: project.root.fsPath });
      list.catch(() => this.lists.delete(key));
      this.lists.set(key, list);
    }
    return list;
  }

  /** The list with how often the app names each icon, or why there's none. */
  async message(project: ProjectInfo): Promise<IconsMessage> {
    try {
      const [l, used] = await Promise.all([this.get(project), iconsUsed(project)]);
      return { type: 'icons', sets: l.sets, icons: l.icons, used };
    } catch (e) {
      this.izzy.log.error(`Icons: izzy list icons failed: ${e instanceof Error ? e.message : String(e)}`);
      return { type: 'icons', sets: [], icons: [], used: {}, error: 'izzy couldn’t list the icons. The IzzyBlazor log has the details.' };
    }
  }
}

/** The icon an attribute names (izzy reads `Lucide.Pencil` as C#); undefined for other C#, such as a field. */
export function iconValue(a: Inspection['attributes'][number] | undefined): string | undefined {
  if (!a || a.bound) { return undefined; }
  const v = (a.value ?? a.expression ?? '').trim();
  return /^(Lucide|Brands)\.[A-Z]\w*$/.test(v) ? v : undefined;
}

export type IconPick = vscode.QuickPickItem & { v: string; current?: boolean };
/**
 * Set an Option…'s icons with their pictures: the ones the app uses first, then each set; `reset` (the option is set) adds a
 * Reset. Keywords are in the description, so typing finds an icon by them too.
 */
export function iconPicks(list: IconList, used: Record<string, number>, value: string | undefined, reset: string | undefined): IconPick[] {
  const pic = (i: IconEntry, color: string) => vscode.Uri.parse(`data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="${i.viewBox}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${i.body}</svg>`).toString('base64')}`);
  const pick = (i: IconEntry): IconPick => ({
    label: i.name, v: i.write, current: i.write === value, iconPath: { light: pic(i, '#424242'), dark: pic(i, '#c5c5c5') },
    description: [i.write === value ? 'current' : '', i.keywords.join(', ')].filter(Boolean).join(' · '),
  });
  const head = (label: string): IconPick => ({ label, kind: vscode.QuickPickItemKind.Separator, v: '' });
  const mine = list.icons.filter((i) => used[i.write]).sort((a, b) => used[b.write] - used[a.write] || a.name.localeCompare(b.name));
  return [
    ...(reset === undefined ? [] : [{ label: `$(discard) Reset to ${reset} (default)`, v: '' }]),
    ...(mine.length ? [head('Used in your app'), ...mine.map(pick)] : []),
    ...list.sets.flatMap((s) => { const rest = list.icons.filter((i) => i.set === s.id && !used[i.write]); return rest.length ? [head(s.name), ...rest.map(pick)] : []; }),
  ];
}
