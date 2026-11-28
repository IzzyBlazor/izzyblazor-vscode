# IzzyBlazor IDE: Theme, Versions and Upgrades Plan

Nov 27, 2026 · @Israel

## Summary

The next stretch of the VS Code extension adds theme editing, a `theme.css` with editor help for `--ib-*` variables, and a safer way to update an app. Theme editing, the stylesheet and brand kits are free with an account; the full upgrade review is Pro.

Two changes in how the extension works sit under all of it:

- **izzy says what it supports.** The extension stops checking version numbers and asks izzy for its commands, options and plan needs.
- **izzy works out update plans.** The extension shows and applies them, so Visual Studio, Rider and agents get the same behavior.

The library's side: keep IzzyBlazor backwards compatible within a major version and keep its requirements low, so most updates are just a package bump.

## Who it's for

Builders come first, since nobody uses IzzyBlazor in production yet. Maintainer features come toward 1.0, when there are apps to maintain.

| Customer             | Who                                                 | What they want                                   | Features here that serve them                                                              |
| -------------------- | --------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Builders             | Solo developers and studios making apps for clients | Speed; each app looking like the client's brand  | Theme page, live preview, custom tokens, `theme.css` help and brand kits (free)            |
| Maintainers          | Enterprise teams keeping a large app current        | Updates that don't break; knowing the cost first | Capabilities check, rename quick fix (free); upgrade review, CI check, report export (Pro) |
| Internal-tools teams | Developers building admin and line-of-business apps | A consistent look with little design effort      | Theme page, presets and a shared company brand kit (free)                                  |

## Features and behaviors

### 1. Theme page (free with an account)

Project › Edit Theme opens one page beside the code. It edits the `<IzzyTheme>` tag in `App.razor` directly, which is quicker than a CLI call per change while a color is picked. Undo works and the file stays the source of truth.

- **Brand:** the built-in colors as swatches, plus a hex picker.
- **Gray:** the built-in sets, plus a picker.
- **Preset, Radius and Density.**
- **Fonts:** body, heading and mono, and heading weight.
- **Color scheme:** Auto, Light or Dark.
- **Live feedback:**
  - A theme sample page, made to show off a theme (shell, type, color, actions, forms, data, navigation, feedback), in light and dark side by side. izzy renders it for the app's IzzyBlazor version, so it shows at once with no app running, even for apps that open on a sign-in page.
  - A switch to your own running app, and changes shown in the Preview while a color is picked. Until izzy can render the sample, the app view is the only one (built in 0.13).
- **Contrast check:** a warning when a color falls below WCAG AA in either scheme, with the nearest color that passes.

### 2. Custom stylesheet for `--ib-*` variables (free)

- **One file:** `wwwroot/theme.css`, created and linked after IzzyBlazor's CSS the first time it's needed. The library's cascade layers mean its rules win without `!important`.
- **Editor help** in CSS files and `Style="…"` attributes:
  - Completion with defaults, hover docs, and color swatches with a picker, including `light-dark()`.
  - Warnings for unknown variables, with "did you mean"; renamed variables, with a fix; overrides of internal `.ib-*` classes; and brand colors set directly, which skip the contrast derivation.
- **Variables section** on the theme page: searchable and grouped. Each variable shows its current value from the preview and whether `theme.css` sets it. A change writes to `theme.css`; Reset removes the line.

### 3. Brand kits (free)

- Save a theme's `IzzyTheme` settings and `theme.css` values under a name, and apply them to any app in one click.
- A kit is a small file (for example `acme.izzykit.json`), so a team shares it through its repo. A Preset is the library's starting point; a kit is one client's or one company's finished look.
- Later, possibly Pro: offering kit updates to every app that uses it, kits that follow an organization's account, and generating a kit from a logo or a website's colors.

### 4. Capabilities instead of version checks

- The extension asks izzy once per version what it supports, and turns features on or off from that answer.
- A feature this izzy lacks still shows, marked "Needs izzy x, Update", so people learn it exists.
- If izzy's contract is newer than the extension understands, the extension asks to be updated.
- Before 1.0, each release raises the minimum izzy to the newest and deletes the old fallbacks.

### 5. Update IzzyBlazor review

One page, from a plan izzy works out:

1. **Will change:** izzy, every IzzyBlazor package in every project (or `Directory.Packages.props`), and what the new version requires, such as the target framework or minimum Microsoft packages, each with its reason.
2. **Needs you:** things that break because of those changes, each with where it was found. Examples: `global.json`, a Dockerfile base image, the .NET version in CI, a library that doesn't support the new framework.
3. **Couldn't check:** the hosting runtime, unreachable private feeds and so on, stated plainly.
4. **Code changes:** renamed APIs found in the app.
5. **Apply:** suggest a commit first, then edit the files, restore, build, and show what's left in the Problems panel.

Other out-of-date packages aren't touched; they're listed only when they conflict.

What's free: the plan, and a quick fix for each rename. What's Pro: applying all renames, merging updates into generated items, exporting the review, and running it in CI.

### 6. Rename quick fix (free, early)

Renamed APIs show as warnings with a one-click fix, from the renames index. It matters most before 1.0, while renames are frequent.

### 7. Custom tokens (free)

New Token… does in one step what the [Tokens docs](https://izzyblazor.com/docs/theming/tokens) describe as three: the color variable, its `on-` partner, and the C# extension members. Then the token works like a built-in one.

- **The form:** a name (`promo`), the light color, and the dark color. The dark color defaults to one derived like `Brand`'s and can be changed.
- **The `on-` partner** is worked out in light and dark with contrast checked against WCAG AA. It can be overridden, with a warning if it fails.
- **Types:** `Accent`, `Color` or both (default both).
- **What it writes:** the two variables as `light-dark()` pairs in `theme.css`, and the members in one file, such as `Theme/AppTokens.cs`, one class per type. Later tokens add to the same classes.
- **Afterwards:**
  - In Razor, C# IntelliSense lists `Accent.Promo` and `Color.Promo` through the extension members.
  - Properties lists custom tokens, with swatches, in the `Accent` and `Color` dropdowns.
  - In CSS, `var(--ib-color-promo)` gets completion, a swatch and hover text.
  - The theme page has a "Your tokens" group with edit, rename and delete. Rename and delete update the CSS, the members and the uses in code.
  - Brand kits carry custom tokens.
- **Warnings:** `Token("promo")` with no `--ib-color-promo` defined (a silent failure today), a color without its `on-` partner, and an `on-` partner that fails contrast.
- **Scope:** colors first, since the docs cover colors. Other kinds, such as lengths, if the library's types take `Token(...)`.

## Library policies that keep updates simple

If these hold, most updates are a package bump plus renames, and the review matters mainly for planned .NET moves and generated items.

- **Compatible within a major version.** Minor versions add features and fix bugs. Renames and removals happen only in major versions, with the old name kept for a release and failing loudly.
- **Low requirements.** Target the current long-term .NET release (.NET 10 now). Move to a newer .NET only in a planned, announced release. Depend on as few packages as possible, at the lowest versions that work.
- **Requirements published.** Each version's requirements go in the release notes and the package, so izzy reads them rather than guessing.
- **Labeled release notes.** Visual changes, behavior changes from bug fixes, and fixes to generated items (security or accessibility) each get their own line.
- **A clear public surface.** Tokens and listed component variables are public; `.ib-*` class names and markup are internal. The extension's warnings keep people on the public side.

## Build order

Theme basics come first because they need nothing new from izzy and serve builders, the first customers.

&#91;embedded content: build order · 4 phases\]

The CLI items for phases 2 and 4 can go to the CLI agent now, so they're ready when the extension gets there.

## What the extension does vs what izzy provides

Phase 1 needs nothing new from izzy. Each later phase waits on one izzy item; the extension can start each with a stopgap.

| Feature                   | The extension does                                                                                                                    | Needed from izzy                                                                                                                                                              | Stopgap until then                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Theme page                | The page, swatches and pickers, contrast math, the sample, editing the tag in `App.razor`                                             | Nothing new                                                                                                                                                                   | —                                                                           |
| Live theme preview        | Applies changes through the preview relay before saving                                                                               | Confirmation that `data-ib-brand` and `data-ib-gray` with a hex derive colors in CSS alone                                                                                    | Reload the preview on each change                                           |
| `theme.css` and Variables | Creates and links the file; completion, hover, swatches, warnings; reads current values from the preview                              | `izzy describe tokens --json`: name, group, type, light and dark defaults, description, public or internal, old name                                                          | The token table from the styling docs, shipped with the extension           |
| Brand kits                | Saves, lists and applies kits                                                                                                         | Nothing: kits are files                                                                                                                                                       | —                                                                           |
| Theme sample page         | Shows the sample in light and dark, re-rendered on each change; scrolls to the section a setting affects; a switch to the running app | izzy theme sample --html with the theme's settings: the app version's CSS, the derived palettes and the sample markup in one page (or izzy theme vars --json for a fast path) | The running app, as in 0.13                                                 |
| Custom tokens             | The New Token form, contrast for the on- partner, writing theme.css and AppTokens.cs, rename and delete, warnings                     | izzy add token \<name> --light --dark \[--on\] --json, writing both files; custom Accent and Color members listed as options in izzy inspect; which types take Token(...)     | The extension writes the files itself and reads AppTokens.cs for Properties |
| Capabilities              | Turns features on and off; "Needs izzy x" labels; asks to be updated                                                                  | `izzy capabilities --json`: commands, options, contract version, plan per feature                                                                                             | Today's version checks, with the minimum raised to alpha.30                 |
| Rename quick fix          | Warnings and one-click fixes in `.razor`, `.cs` and CSS                                                                               | `izzy check --json` driven by the renames index                                                                                                                               | —                                                                           |
| Update review             | Renders the plan, applies it, restores and builds, Problems panel                                                                     | `izzy upgrade --plan --json`: packages across projects, requirements with reasons, "needs you" findings, "couldn't check"; then the codemods and the merge (Pro)              | Today's single-package update                                               |
