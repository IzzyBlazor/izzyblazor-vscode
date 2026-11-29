// The app's own colors from its files, for the Appearance page's Colors tab: wwwroot/theme.css, where izzy add token
// writes them, and the Accent and Color members in its C#. Reading only. TODO(cli): hand-off 31 replaces this.
import * as path from 'path';
import * as vscode from 'vscode';
import { AppColor, colorsInCss, membersInCs } from './appColors';
import type { ProjectInfo } from './project';

const decoder = new TextDecoder();
const read = async (uri: vscode.Uri) => decoder.decode(await vscode.workspace.fs.readFile(uri));

export async function readAppColors(project: ProjectInfo, library: Set<string>): Promise<AppColor[]> {
  const css = await read(vscode.Uri.joinPath(project.root, 'wwwroot', 'theme.css')).catch(() => '');
  const colors = colorsInCss(css, library).map((c) => ({ ...c, members: [] as AppColor['members'] }));
  if (!colors.length) { return []; }
  const byName = new Map(colors.map((c) => [c.name, c]));
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.cs'), '{**/bin/**,**/obj/**,**/node_modules/**}');
  for (const f of files) {
    const text = await read(f).catch(() => '');
    if (!text.includes('Token')) { continue; }
    const rel = path.relative(project.root.fsPath, f.fsPath).split(path.sep).join('/');
    for (const m of membersInCs(text)) { byName.get(m.name)?.members.push({ write: `${m.type}.${m.member}`, path: rel, line: m.line }); }
  }
  for (const c of colors) { c.members.sort((a, b) => a.write.localeCompare(b.write)); }
  return colors;
}
