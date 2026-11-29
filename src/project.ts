// Project facts. TODO(cli): `izzy project --json` (whether a folder is an IzzyBlazor app, its version,
// render mode and generated items). Until then: find .csproj files and look for the IzzyBlazor package.
import * as path from 'node:path';
import * as vscode from 'vscode';

export interface ProjectInfo {
  csproj: vscode.Uri;
  root: vscode.Uri;
  name: string;
  izzyVersion?: string;
}

const EXCLUDE = '**/{bin,obj,node_modules,.git}/**';

export async function findProjects(): Promise<ProjectInfo[]> {
  const files = await vscode.workspace.findFiles('**/*.csproj', EXCLUDE, 50);
  const out: ProjectInfo[] = [];
  for (const csproj of files) {
    const text = Buffer.from(await vscode.workspace.fs.readFile(csproj)).toString('utf8');
    const izzyVersion = await izzyReference(csproj, text);
    out.push({
      csproj,
      root: vscode.Uri.joinPath(csproj, '..'),
      name: csproj.path.split('/').pop()!.replace(/\.csproj$/, ''),
      izzyVersion,
    });
  }
  return out;
}

/**
 * Whether a project uses IzzyBlazor, and which version when that can be read. Accepts a PackageReference
 * with attributes in any order or a <Version> child, central package management (Directory.Packages.props),
 * and a ProjectReference to IzzyBlazor's source (returned as "source").
 */
async function izzyReference(csproj: vscode.Uri, text: string): Promise<string | undefined> {
  const pkg = text.match(/<PackageReference\b[^>]*\bInclude\s*=\s*"IzzyBlazor(?:\.Core)?"[^>]*?(\/>|>[\s\S]*?<\/PackageReference>)/i);
  if (pkg) {
    const version = pkg[0].match(/\bVersion\s*=\s*"([^"]+)"/i)?.[1] ?? pkg[0].match(/<Version>([^<]+)<\/Version>/i)?.[1];
    if (version) { return version; }
    // Central package management: look for Directory.Packages.props up the tree.
    for (let dir = vscode.Uri.joinPath(csproj, '..'); ; ) {
      const props = vscode.Uri.joinPath(dir, 'Directory.Packages.props');
      try {
        const t = Buffer.from(await vscode.workspace.fs.readFile(props)).toString('utf8');
        const v = t.match(/<PackageVersion\b[^>]*\bInclude\s*=\s*"IzzyBlazor"[^>]*\bVersion\s*=\s*"([^"]+)"/i)?.[1]
          ?? t.match(/<PackageVersion\b[^>]*\bVersion\s*=\s*"([^"]+)"[^>]*\bInclude\s*=\s*"IzzyBlazor"/i)?.[1];
        return v ?? 'unknown';
      } catch { /* not here */ }
      const parent = vscode.Uri.joinPath(dir, '..');
      if (parent.path === dir.path) { return 'unknown'; }
      dir = parent;
    }
  }
  if (/<ProjectReference\b[^>]*Include\s*=\s*"[^"]*IzzyBlazor(?:\.Core)?\.csproj"/i.test(text)) { return 'source'; }
  return undefined;
}

let recent: { at: number; projects: Promise<ProjectInfo[]> } | undefined;
/** findProjects, reused for 30 seconds: the Properties view asks on every click. */
function cachedProjects(): Promise<ProjectInfo[]> {
  if (!recent || Date.now() - recent.at > 30_000) { recent = { at: Date.now(), projects: findProjects() }; }
  return recent.projects;
}

/**
 * The project a command applies to: the one holding the file, the only one, or a pick.
 * `quiet` never asks or shows a message (for the Properties view): the holder or nothing.
 */
export async function pickProject(opts: { requireIzzy: boolean; uri?: vscode.Uri; quiet?: boolean }): Promise<ProjectInfo | undefined> {
  const all = opts.quiet ? await cachedProjects() : await findProjects();
  const candidates = opts.requireIzzy ? all.filter((p) => p.izzyVersion) : all;
  const target = opts.uri ?? vscode.window.activeTextEditor?.document.uri;
  if (target) {
    const holder = candidates
      .filter((p) => target.fsPath.startsWith(p.root.fsPath))
      .sort((a, b) => b.root.fsPath.length - a.root.fsPath.length)[0];
    if (holder) { return holder; }
  }
  if (opts.quiet) { return target ? undefined : candidates.length === 1 ? candidates[0] : undefined; }
  if (candidates.length === 1) { return candidates[0]; }
  if (!candidates.length) {
    if (opts.requireIzzy && all.length) {
      const choice = await vscode.window.showInformationMessage(
        'No app in this folder uses IzzyBlazor yet.', 'Set Up IzzyBlazor',
      );
      if (choice) { void vscode.commands.executeCommand('izzy.init'); }
    } else {
      void vscode.window.showInformationMessage('No .NET project found in this folder.');
    }
    return undefined;
  }
  const pick = await vscode.window.showQuickPick(
    candidates.map((p) => ({ label: p.name, description: vscode.workspace.asRelativePath(p.csproj), detail: p.izzyVersion ? `IzzyBlazor ${p.izzyVersion}` : undefined, p })),
    { title: 'Which app?' },
  );
  return pick?.p;
}

/**
 * Model classes for "Add a page for a model". TODO(cli): `izzy models --json` (models and their
 * properties). Until then: ask the C# language service for classes via workspace symbols.
 */
/**
 * The app's model classes: classes and records with an Id (or <Name>Id) property, read from its .cs files.
 * Read directly rather than through the C# extension's symbols, which often return nothing for an empty search.
 */
/**
 * Whether the app has a navigation menu a new page's link can go in: an AppShell, NavMenu or NavItem in a layout
 * or in NavMenu.razor, where the app's main menu lives. Other menus (the account pages' ManageNavMenu) don't
 * count. Decides whether New Page adds the link by default. TODO(cli): hand-off 26, izzy's per-app default.
 */
export async function hasNavigation(project: ProjectInfo): Promise<boolean> {
  const files = (await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.razor'), EXCLUDE, 500))
    .filter((f) => /(Layout|^NavMenu)\.razor$/.test(path.basename(f.fsPath)));
  for (const f of files) {
    const text = Buffer.from(await vscode.workspace.fs.readFile(f)).toString('utf8');
    if (/<(AppShell|NavMenu|NavItem)\b/.test(text)) { return true; }
  }
  return false;
}

export async function findModelClasses(project: ProjectInfo): Promise<{ name: string; uri: vscode.Uri }[]> {
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(project.root, '**/*.cs'), '**/{bin,obj,node_modules,Migrations}/**', 2000);
  const found: { name: string; uri: vscode.Uri }[] = [];
  for (const uri of files) {
    let text: string;
    try { text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'); } catch { continue; }
    found.push(...modelsIn(text).map((name) => ({ name, uri })));
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** A type's body without the bodies of types declared inside it. */
function withoutNestedTypes(body: string): string {
  const nested = /\b(?:class|record|struct|interface)\s+\w+[^{;]*\{/g;
  let out = body;
  for (let m = nested.exec(out); m; m = nested.exec(out)) {
    let depth = 0, i = m.index + m[0].length - 1;
    for (; i < out.length; i++) { if (out[i] === '{') { depth++; } else if (out[i] === '}' && --depth === 0) { break; } }
    out = out.slice(0, m.index) + out.slice(i + 1);
    nested.lastIndex = m.index;
  }
  return out;
}

/** Class and record names in C# source that have an Id or <Name>Id property (or record parameter). */
export function modelsIn(text: string): string[] {
  const names: string[] = [];
  const decl = /\b(?:class|record(?:\s+class)?)\s+([A-Z]\w*)(?:\s*<[^>]*>)?\s*(\(([^)]*)\))?/g;
  for (let m = decl.exec(text); m; m = decl.exec(text)) {
    const name = m[1];
    if (/(Component|Page|Layout|Program|Startup|DbContext|Context|Store|Service|Controller|Migration|Extensions|Options|Settings)$/.test(name)) { continue; }
    const idName = `(?:Id|${name}Id|ID)`;
    // A positional record: record Customer(int Id, string Name)
    if (m[3] !== undefined && new RegExp(`\\b${idName}\\b`).test(m[3])) { names.push(name); continue; }
    // A body: find the class's braces and look for an Id property directly inside.
    const open = text.indexOf('{', m.index + m[0].length);
    if (open < 0) { continue; }
    let depth = 0, end = open;
    for (; end < text.length; end++) { if (text[end] === '{') { depth++; } else if (text[end] === '}' && --depth === 0) { break; } }
    const body = withoutNestedTypes(text.slice(open + 1, end));
    if (new RegExp(`\\b(?:public|internal)\\s+[\\w<>?,\\s]+\\s${idName}\\s*\\{\\s*get`).test(body)) { names.push(name); }
  }
  return names;
}

/** Is the cursor inside an @code block? Markup can't go there. A brace count is enough to warn. */
export function inCodeBlock(doc: vscode.TextDocument, pos: vscode.Position): boolean {
  const before = doc.getText(new vscode.Range(new vscode.Position(0, 0), pos));
  const start = before.search(/@(code|functions)\s*\{[^]*$/);
  if (start < 0) { return false; }
  let depth = 0;
  for (const ch of before.slice(start)) {
    if (ch === '{') { depth++; }
    if (ch === '}') { depth--; }
  }
  return depth > 0;
}
