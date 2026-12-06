// What kind of .NET app a project is, read from its files, for Get Started's line ("OldCrm is a Razor Pages app
// without IzzyBlazor") and the Set Up page's facts. No vscode here.
// TODO(cli): hand-off 59, izzy init's preview saying what it found (kind, framework, styles); this reading is the stopgap.

export type AppKind = 'Razor Pages' | 'MVC' | 'Blazor Web App' | 'Blazor WebAssembly' | 'Web API' | '.NET';

export interface AppFacts {
  kind: AppKind;
  /** net10.0, or several joined with ", ". */
  framework: string;
  /** "Bootstrap 5, linked in Pages/Shared/_Layout.cshtml", or nothing when the app links no Bootstrap. */
  styles?: string;
  /** The app's layout links Bootstrap: Keep Bootstrap starts on. */
  bootstrap: boolean;
  /** The app has sign-in (Identity or authentication): izzy's Preview as a role applies. */
  login: boolean;
}

/** The files read: the project file, Program.cs (or Startup.cs), and the layout that links the styles, by path. */
export interface AppFiles { csproj: string; program: string; layouts: { path: string; text: string }[] }

/** The layouts to look in for Bootstrap, by kind: where each template links its styles. */
export const LAYOUTS = ['Pages/Shared/_Layout.cshtml', 'Views/Shared/_Layout.cshtml', 'Components/App.razor', 'wwwroot/index.html'];

export function appFacts(f: AppFiles): AppFacts {
  const p = f.program;
  const sdk = /<Project\s+Sdk\s*=\s*"([^"]+)"/i.exec(f.csproj)?.[1] ?? '';
  const kind: AppKind = /\bAddRazorComponents\s*\(/.test(p) ? 'Blazor Web App'
    : /BlazorWebAssembly/i.test(sdk) ? 'Blazor WebAssembly'
    : /\bAddControllersWithViews\s*\(|\bAddMvc\s*\(/.test(p) ? 'MVC'
    : /\bAddRazorPages\s*\(/.test(p) ? 'Razor Pages'
    : /\bAddControllers\s*\(|\bMap(Get|Post|Put|Delete)\s*\(/.test(p) ? 'Web API'
    : '.NET';
  const framework = /<TargetFrameworks?>([^<]+)<\/TargetFrameworks?>/i.exec(f.csproj)?.[1].split(';').map((x) => x.trim()).filter(Boolean).join(', ') ?? '';
  let styles: string | undefined;
  for (const l of f.layouts) {
    const link = /<link\b[^>]*href\s*=\s*"[^"]*bootstrap[^"]*"/i.exec(l.text)?.[0];
    if (!link) { continue; }
    const v = /bootstrap@?(\d)/i.exec(link)?.[1] ?? (/lib\/bootstrap\//i.test(link) ? '5' : '');
    styles = `Bootstrap${v ? ` ${v}` : ''}, linked in ${l.path}`;
    break;
  }
  const login = /\bAdd(Default)?Identity\b|\bAddAuthentication\s*\(|\bAddMicrosoftIdentityWebApp\b/.test(p);
  return { kind, framework, styles, bootstrap: !!styles, login };
}

/** "a Razor Pages app", "an MVC app", "a .NET app". */
export function kindPhrase(kind: AppKind): string {
  const noun = kind === '.NET' ? '.NET app' : kind === 'Web API' ? 'web API' : kind.startsWith('Blazor') ? kind : `${kind} app`;
  return `${/^[AEIOU]|^MVC/i.test(noun) ? 'an' : 'a'} ${noun}`;
}
