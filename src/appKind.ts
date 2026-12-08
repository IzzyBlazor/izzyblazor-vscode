// What kind of .NET app a project is, as izzy init found it (`init --help --json`'s `app`, hand-off 59), in the words
// Get Started's line ("OldCrm is a Razor Pages app without IzzyBlazor") and the Set Up page's facts use. No vscode here.

import { InitApp } from './cli';

export interface AppFacts {
  /** "Razor Pages", "MVC", "Blazor Web App"… */
  kind: string;
  /** net10.0, or "" when the project file doesn't set it. */
  framework: string;
  /** "Bootstrap 5.3.3, linked in Pages/Shared/_Layout.cshtml", or nothing when the app links none. */
  styles?: string;
  /** Keep Bootstrap applies: izzy's `--keep-css` acts only on a Blazor app's Components/App.razor. */
  bootstrap: boolean;
  /** The app has sign-in: izzy's Preview as a role applies. */
  login: boolean;
  /** izzy init's refusal, when it can't set this app up. */
  reason?: string;
}

const KINDS: Record<string, string> = {
  'blazor-web-app': 'Blazor Web App', 'razor-pages': 'Razor Pages', mvc: 'MVC', 'aspnet-core': 'ASP.NET Core',
  'blazor-wasm': 'Blazor WebAssembly', 'blazor-server': 'Blazor Server', other: '.NET',
};

export function appFacts(app: InitApp | null | undefined): AppFacts {
  if (!app) { return { kind: '.NET', framework: '', bootstrap: false, login: false }; }
  const s = (app.styles ?? [])[0];
  return {
    kind: KINDS[app.kind] ?? '.NET',
    framework: app.framework ?? '',
    styles: s ? `${s.name}${s.version ? ` ${s.version}` : ''}, linked in ${s.file}` : undefined,
    bootstrap: (app.styles ?? []).some((x) => /bootstrap/i.test(x.name) && x.file === 'Components/App.razor'),
    login: !!app.login,
    ...(app.reason ? { reason: app.reason } : {}),
  };
}

/** "a Razor Pages app", "an MVC app", "a Blazor Web App", "a .NET project". */
export function kindPhrase(kind: string): string {
  const noun = kind === '.NET' ? '.NET project' : kind === 'Blazor Web App' ? kind : `${kind} app`;
  return `${/^[AEIOU]|^MVC/i.test(noun) ? 'an' : 'a'} ${noun}`;
}
