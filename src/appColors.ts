// The app's own colors, for the Appearance page's Colors tab: izzy's `color --json` (the CSS variables in
// wwwroot/theme.css and the Accent and Color members in the app's C#), and which dark colors are izzy's own (Auto).
// No vscode here, so it can be checked on its own.
import type { ChangeSet, Izzy } from './cli';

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
  /** The dark color is the one izzy makes from the light one. Left out until izzy has said (`AutoDarks`). */
  auto?: boolean;
}

type Runner = Pick<Izzy, 'json'>;

/** The app's colors, in theme.css's order. */
export async function readAppColors(izzy: Runner, csproj: string, cwd: string): Promise<AppColor[]> {
  return (await izzy.json<{ tokens: AppColor[] }>(['color', '--project', csproj], { cwd, quiet: true })).tokens;
}

/**
 * The dark color izzy makes from a light one, asked once per light color: `color add` on a name the app doesn't have,
 * previewed and never written. TODO(cli): hand-off 75 (`darkFrom` in `color --json`) replaces this.
 */
export class AutoDarks {
  private readonly darks = new Map<string, string>();

  /** Each color with `auto` where izzy's answer for its light color is known. */
  mark(colors: AppColor[]): AppColor[] {
    return colors.map((c) => {
      const dark = this.darks.get(c.light?.toLowerCase());
      return dark === undefined ? c : { ...c, auto: dark === c.dark?.toLowerCase() };
    });
  }

  /** Asks izzy about the light colors not known yet, three at a time; true when there were any. */
  async learn(izzy: Runner, colors: AppColor[], csproj: string, cwd: string): Promise<boolean> {
    const left = [...new Set(colors.map((c) => c.light?.toLowerCase()).filter((l) => l && !this.darks.has(l)))];
    if (!left.length) { return false; }
    let name = 'auto-check';
    while (colors.some((c) => c.name === name)) { name += '-x'; }
    const next = async () => {
      for (let light = left.shift(); light; light = left.shift()) {
        // Without an answer, the light color itself: what izzy makes when it already shows in dark mode.
        let dark = light;
        try {
          const cs = await izzy.json<ChangeSet>(['color', 'add', name, '--light', light, '--dry-run', '--project', csproj], { cwd, quiet: true, probe: true });
          dark = darkIn(cs.inserts?.map((i) => i.text).join('\n') ?? '', name) ?? darkIn(cs.creates?.map((f) => f.text ?? '').join('\n') ?? '', name) ?? light;
        } catch { /* a color izzy can't work from, such as rgb(…) */ }
        this.darks.set(light, dark);
      }
    };
    await Promise.all([next(), next(), next()]);
    return true;
  }
}

/** The dark color of `--ib-color-<name>: light-dark(<light>, <dark>)` in what izzy would write. */
export const darkIn = (css: string, name: string): string | undefined =>
  new RegExp(`--ib-color-${name}:\\s*light-dark\\([^,]+,\\s*(#[0-9a-f]{3,8})\\s*\\)`, 'i').exec(css)?.[1].toLowerCase();
