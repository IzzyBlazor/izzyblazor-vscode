// The app's own colors, for the Appearance page's Colors tab: izzy's `color --json` (the CSS variables in
// wwwroot/theme.css and the Accent and Color members in the app's C#).
// No vscode here, so it can be checked on its own.
import type { Izzy } from './cli';

export interface SchemeColors { light: string; dark: string; }

/** One of `izzy color --json`'s tokens. */
export interface AppColor {
  /** As izzy takes it: `promo`. */
  name: string;
  variable: string;
  light: string;
  dark: string;
  /** The text on it (`--ib-color-on-<name>`); null when the app doesn't set one. */
  on: SchemeColors | null;
  /** What pages write: `Accent.Promo`, `Color.Promo`, from the app's C#. */
  members: { write: string; path: string; line: number }[];
  /** How many places in the app use it. */
  uses: number;
  /** `light`: the dark color is the one izzy makes from the light one (Auto). Null when izzy can't read the library's colors. */
  darkFrom: 'light' | 'given' | null;
}

type Runner = Pick<Izzy, 'json'>;

/** The app's colors, in theme.css's order. */
export async function readAppColors(izzy: Runner, csproj: string, cwd: string): Promise<AppColor[]> {
  return (await izzy.json<{ tokens: AppColor[] }>(['color', '--project', csproj], { cwd, quiet: true })).tokens;
}
