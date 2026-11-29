# IzzyBlazor for VS Code

The VS Code extension for IzzyBlazor, an SSR-compatible component library for .NET Blazor (https://izzyblazor.com). It is a **thin front end over the `izzy` CLI** (.NET tool `IzzyBlazor.Cli`). Owner: Israel.

## Rules

- **Never edit the CLI.** The CLI is another agent's repo. When the extension needs something from izzy, write it up in `docs/handoff.md` as a numbered item: what's needed, the exact JSON shape or flag, why, and the stopgap the extension uses until then. Israel passes it to the CLI agent. The CLI agent's answers come back as a doc (latest: `docs/cli-answers-2026-11-28.md`).
- **izzy is the only source of changes.** The extension never predicts or generates edits to the app. Every change comes from an izzy changeset (`--dry-run --json`). Exceptions, which are direct text edits: the Theme page's `<IzzyTheme>` attributes (`themeTag.ts`), the font `<link>` it adds, Wrap/Unwrap/Extract and Set, which apply a `--stdin` changeset to the open buffer, and the renamed-name quick fixes, which write `izzy check`'s `to` over the use (`check.ts`).
- **izzy 0.1.0-alpha.31 is the minimum** (`MIN_CLI`, `cliReady()`); there's no support for older, unreleased alphas. Features izzy adds after alpha.31 are turned on by capability, not version (`src/capabilities.ts`, `has(F.x)`). `isOlder` is only for the minimum, the app's package against izzy, and the VS Code version.
- **Gates are shown and explained, never hidden.** Free / account / Pro items are all listed, labeled, and prompt when used.
- **Not released yet, so green field:** no compatibility with older extension versions or their saved state is needed. The first release will be 0.1.0.
- **Dev builds:** after each change set, bump `version` in package.json to the next `0.1.0-alpha.N`, update the CHANGELOG (it describes the unreleased first release, so edit its descriptions rather than adding fix notes), run `npx @vscode/vsce package --allow-missing-repository --skip-license`, then install it with `code --install-extension izzyblazor-<version>.vsix --force` and delete the old .vsix. Israel reloads the window to try it. Commit messages say what changed, with no `0.1.0-alpha.N:` prefix (the version is noise there). The Marketplace rejects pre-release versions like `-alpha.N`, so a release is published as `0.1.0` (with `--pre-release` for a preview).
- Ask before starting expensive or ambiguous work. Don't start the open items under "Not started, needs a yes" without Israel's go-ahead.

## Writing for the UI (labels, messages, docs, CHANGELOG)

- Plain words and short sentences. Say what happened and what to do next ("izzy couldn't create the app. The log has the details.").
- Name things as the person sees them: "Pages for a Model", not "crud"; "Your app", not "the running ASP.NET process".
- No internal jargon in the UI (changeset, contract, capability, dry run). "Review Changes", "Apply", "Discard".
- Buttons are verbs in Title Case ("Create App", "Add to App", "Choose a Modelâ€¦"); an ellipsis when a further step follows.
- Copy actions use the shared copy icon (`src/copy.ts`), everywhere.
- Every path field gets a Browse button, never hand-typed paths only (`formPanel.ts`, `pathKind`, `x-format`).
- Shown commands suit the person's shell (`cli.ts`: `currentShell`, `shellQuote`, `lineContinuation`, `commandLine`).
- Webviews use VS Code Elements and VS Code theme variables only, so light, dark and high contrast all work.

## Source map (`src/`)

| File | What it does |
| --- | --- |
| `cli.ts` | The only place that runs izzy. Contract types (`ListItem`, `ItemDescription`, `SettingSchema`, `ChangeSet`, `Inspection`), exit codes, `applyArgs` (contract 2 apply), shell-aware command lines, version parsing |
| `capabilities.ts` | `izzy capabilities --json`, read once per izzy version (cached in globalState); `has(feature)`, `F` ids |
| `extension.ts` | Activation, commands, the add/new/crud/page/component flows (`dryRunAndReview`, `createApp`, `addCrud`) |
| `review.ts` | Review and apply: diffs with Apply/Discard, izzy writes with `--expect`, exit 6 = preview again; Undo from a snapshot, and Undo Last Change (Project view, Command Palette) until the next change |
| `form.ts`, `formPanel.ts` | Settings forms from `describe --json` (JSON Schema): Quick Pick for short ones, an editor-tab panel for long ones, with a live dry-run summary, Browse buttons, placeholders, "Left out" notes |
| `catalog.ts`, `itemPage.ts` | Catalog view, Search Catalog, the item page (pictures, screens, settings, the izzy command with copy) |
| `components.ts`, `dragDrop.ts`, `inspector.ts` (with the Accent/Color lists, `choiceEntries`), `setOption.ts`, `refactor.ts`, `markup.ts` | Inserting components, drag and drop, the Properties view (`inspect`/`set`), Set Optionâ€¦, Wrap/Unwrap/Extract, Razor markup helpers |
| `preview.ts`, `framing.ts` | Live preview of the running app (`dotnet watch`) through a local relay (`framing.ts` strips frame-blocking headers and injects `PAGE_SCRIPT` at `/__izzy/preview.js`, which also applies theme changes and measures contrast) |
| `theme.ts`, `themeTag.ts`, `themeFonts.ts`, `themeSample.ts` | The Theme page: edits `<IzzyTheme>` in App.razor, izzy's sample (`izzy theme sample`, served at 127.0.0.1, its `<head>` from `izzy theme vars`) or the running app, Light/Dark/Both, contrast table, font picker with fallback style, heading weight list |
| `upgrade.ts` | Update IzzyBlazor… (Pro): the page from `izzy upgrade --plan --json`, then `update --to <to> --no-build` and `upgrade --apply`, each reviewed (`dryRunAndReview`), the build only after the last |
| `check.ts` | Renamed and removed IzzyBlazor names (`izzy check --json`): warnings on each use, run on start and a second after saving, quick fix and Change All |
| `tokens.ts`, `tokenText.ts` | The library's CSS variables (`izzy describe tokens --json`) in .css/.scss/.less/.razor: completion for `--ib-*`, hover (description, light/dark, swatches), warnings on unknown and internal names with a Change to fix. `tokenText.ts` has no vscode (finding names, the hover's Markdown, close names) |
| `audit.ts` | Accessibility audit (`izzy audit --json`), Accessibility view, Problems, reports |
| `doctor.ts` | Check Setup |
| `sidebar.ts`, `generatedPage.ts` | Get Started, Project (Preview, Edit Theme, Add, Check, Maintain with Generated from `.izzy/items.json`), Help views; each generated item's page |
| `account.ts`, `feedback.ts` | Account status, sign-in, gates; Send Feedback |
| `project.ts` | Finding IzzyBlazor projects, versions, model classes |
| `copy.ts`, `elements.ts`, `icons.ts` | Shared copy behavior, VS Code Elements head/CSP, icons |
| `testHooks.ts` | The one hook the tests need in the code: answering a settings form (`form.ts`, `formPanel.ts`). Unset outside the tests |
| `test/` | `npm test`: `runTest.ts` (copies the app, launches VS Code), `suite/helpers.ts` (answers to messages, what was shown, izzy's calls, resetting the app), `suite/*.test.ts` |

## How it was tested so far, and what wasn't

Mostly built in a sandbox without VS Code or a real izzy, tested with Node harnesses (the compiled `out/*.js` with a stubbed `vscode` module, webviews driven by Playwright) and unit checks of pure functions (`themeTag.ts`, `themeFonts.ts`, `warningLines`).

**Since Nov 28, with Israel's setup** (Windows, izzy 0.1.0-alpha.31 global and in SuperCRM's tool manifest, `D:\Development\Dev\SuperCRM`, not under git): in VS Code (alpha.15), Israel checked: the app's own izzy answering from a parent folder; Pages for a Model following the model (and keeping choices he changed); Apply with `--expect`; Undo and Undo Last Change with its confirmation; closing the diffs as Discard; Apply refused when a file changed since the preview (exit 6); Check Setup's F5 row; New Page with the nav link on by default; the Properties view's layout and description pane.

**Automated, inside VS Code (`npm test`, alpha.16):** the behavior checks from that list rerun without Israel, against the real izzy on a fresh copy of SuperCRM: the app's own izzy from the parent folder (contract 2, `changeset.expect`); Discard writes nothing; closing the diffs is Discard; Apply runs izzy with `--expect`; Undo puts everything back and removes the folders the change made; Keep My Edits and Put Back Anyway; Undo Last Change after the message was dismissed (asks first, then "no change to undo"); exit 6 (nothing written, changes shown again); Pages for a Model (UserRow gets Memory and Note Ef, izzy's own store left out of the command, a changed store sent, then Apply and Undo); New Page with `--nav` by default in an app with an AppShell; New Component with parameters, child content and scoped CSS (alpha.17); the Theme page's izzy calls: the sample's sections and `themeVarsArgs` against `theme vars` (alpha.21); the audit of `/` signed out (needs sign-in, both buttons), then as the sample user, then Sign Out (alpha.26, about 30 s of the run: it builds and starts the app twice); renamed names: a stylesheet with a renamed and a removed CSS variable, Check for Changed IzzyBlazor Names, the quick fix, and izzy looking again on save (alpha.27); Update IzzyBlazor: the app moved back to alpha.1, the plan, the update and izzy's renames each applied with `--expect`, the removed name left for the person, and Discard on the update writing nothing (alpha.28); Maintain › Generated from SuperCRM's items.json, each item's page, an entry with no file or no catalog item, and none (alpha.33); CSS variables: warnings on a typo and an internal name (not the app's own or a renamed one), the hover, completion, the fix (alpha.36); the app's own colors in `inspect`'s choices as the Properties view lists them (alpha.37). About 70 s. Visual checks (spacing, flicker, wording) and the webviews themselves stay with Israel.

**Seen in VS Code since (alpha.17 to 24):** New Component's parameter rows and type combobox with its groups; the Theme page's sample from izzy (opens in the theme with no flash, not zoomed with VS Code, doesn't scroll on its own).

**Not yet seen in VS Code:** live hot reload; the rest of the Theme page (contrast on the new sample, color dragging, Your app); the audit; the shell pickers; New App; drag and drop; Wrap/Unwrap/Extract; most other views. I can't drive VS Code's UI from here: Israel runs the checks and pastes the IzzyBlazor log. SuperCRM isn't under git, so after a check that writes, clean it up (see `docs/test-2026-11-28.md`).

## Where things stand (0.1.0-alpha.38, Nov 28)

0.1.0-alpha.N replaced 0.19.0. Since then: bugs 1 to 4 from `docs/test-2026-11-28.md` fixed; Undo Last Change; Check Setup's F5 row; audit sign-in (stage 4); Maintain â€º Generated removed until stage 5; and alpha.31 made the minimum, with the contract-1 code (the extension writing files through Refactor Preview, version checks, the step-by-step Pages for a Model) deleted.

izzy 0.1.0-alpha.31 (contract 2) answered hand-off items 1 to 5 and 7 to 20. See `docs/cli-answers-2026-11-28.md`. Items 21 to 30 are open with the CLI agent. Stages 1 to 4 are built; 5 and 6 are planned:

1. **Done:** capabilities; izzy writes on Apply (`--expect`, `generated`, exit 6); New App keeps preview ports; Pages for a Model defaults from `describe crud --model`; keywords in search; `modesNote`; component pictures (max 360 px); linked-records note counts as "Left out".
2. **Done (alpha.17): forms (item 20).** New Page and New Component come from `describe page` / `describe razor` (`newFile` in `extension.ts`; the form's overlay changes only what's shown, flags come from izzy's schema). List settings (`type: array`): text rows with Add/Remove in the panel, Add…/pick to remove in Quick Pick, one flag per entry (`settingFlags`). Component parameters (alpha.18, `items.x-format: parameter`; stopgap `markParameterLists` until item 27): a name field and a type combobox (`combobox creatable filter="contains"`) in groups (`parameterTypeGroups`: Type parameters, Common types from `x-suggestions`, Your app's models from the extension's own `x-app-types`); Elements has no separators, so each heading is a disabled entry (alpha.19), and Quick Pick uses real separators. Type parameter sits right before Parameters, at the top (`typeParamsFirst`, alpha.20). Browse only for `x-format`, relative unless `x-relative: false`. New App keeps its own Name and Location and leaves out izzy's (`x-option: name|output`). izzy picks a page's route and folder unless the person sets them.
3. **Done (alpha.21): Theme page sample (items 9, 16).** `izzy theme sample --base <server>/assets/` once per app and library version, served by the extension's 127.0.0.1 server (`themeSample.ts`: the page with the page script at the end of its `<head>`, `assets` at `/assets/`), not webview URIs, so the frames keep the page script (theme, contrast, reloads through `window.name`). On each change `izzy theme vars` (`themeVarsArgs`; latest values only, `updateHead`) gives the `<head>`, which the page script swaps in (`meta[name^=ib-]`, `style[data-ib-theme-style]`); the view's scheme stays a `data-ib-color-scheme` attribute, which beats the meta tag. The sample is laid out at the column's width (768 at least), not scaled from 1024 like the app; it doesn't scroll on its own when a setting changes (Israel: it would take away what he's looking at). Light/Dark/Both: the person's pick is kept (`chosenScheme` in the webview state); until then the default is the tag's scheme when it sets Light or Dark, else Both when the two fit side by side at 768 each (zoom undone), else VS Code's theme, following the width (`autoScheme`, alpha.25). The extension's own sample and its hex approximation are gone. Your app still gets attributes and variables until hot reload.
4. **Done (alpha.26): audit sign-in (item 1).** A page with `signInRequired` or `accessDenied` is `blocked` (`groupPages`), not a failure and never "no problems found": a lock in the view with izzy's sentence and actions under it (`signInActions`): Sign In… (`--sign-in`; izzy's window instructions come on stderr into the progress notification), Sign In as the Sample User (`--sign-in sample`, offered when `signInCommand` says `sample` or `.izzy/items.json` names `crm`; exit 1 offers Sign In…), Sign Out (`audit --sign-out`, offered on access denied and in the view's … menu while `.izzy/sign-in.json` exists, context `izzy.audit.signedIn`). A run that checked nothing asks with those buttons; a signed-in run says "Signed in as …" (`signIn.as`).
5. **Check and upgrade (items 14, 15).** **Done (alpha.27): `izzy check`** (`check.ts`): each use a Deprecated-tagged warning, placed by `line`/`column` checked against `name` (else `offset`; CRLF safe, `useSpan`); "Change to X" writes `to` over it, and a component's closing tag too (`closingTag`, unless izzy lists that tag itself); a use whose text was edited is dropped until izzy looks again on save; notes-only uses have no fix; Check for Changed IzzyBlazor Names is in the Command Palette only (alpha.31: no Maintain row, since it runs on start and save; the Maintain group's description counts the uses). **Done (alpha.28): Maintain › Update IzzyBlazor…** (`upgrade.ts`, Pro, labeled "Pro" until then, the gate before izzy runs): the plan's page (Needs you: unmet `requires` and `needsYou`; Names to change: `uses`, renamed ones by izzy; What moves: `packages`; What the new version needs; Not checked; every `changes` by release in `<details>`). Paths are the solution folder's, found from the app's folder up (`resolvePlace`). Update to … runs `izzy.upgrade.update` (the tests run it too): `update --to <to> --no-build` reviewed without the build offer (`ReviewOptions.build: false`) when renames follow, then `izzy.refresh`, then `upgrade --apply` reviewed (its preview is `upgrade --apply --dry-run --json`; izzy refuses it before the update, since it starts from `.izzy/upgrade.json`), then `izzy check` and the plan again. Undo Last Change then takes back the renames only. Update the App to izzy's Version (and Check Setup's fix) is now `izzy update --to <izzy's version>` reviewed, not `dotnet add package`. **Done (alpha.32): Maintain › Generated** (`sidebar.ts`, `readItems`, `generatedRow`): one row per `.izzy/items.json` entry, named from the catalog (or the entry's `Name`, then the catalog name) and what it is (no version: it's on the page), settings in the tooltip without ports, GUIDs, empty values or make-time flags (`HIDDEN`); the hover shows the same; click opens the item's page (alpha.33, `generatedPage.ts`, one reused tab): under the name one line of what it is, its version and its file (no catalog summary: it describes making one), then Open File (stopgap `mainFile`: the one `<Name>.razor`; a kit's or starter's is the project file), Show in Catalog (not for kits and starters, whose catalog page makes a new app), Documentation, and the settings table (lists one entry per line, parameters as `Age (int)`, `Name (string)`: `entryText`, also in the hover). **Next:** Update and Make Again on that page, waiting for hand-off item 30 (files per entry, a key, how to tell an item is newer, `update item … --dry-run --json`, making an entry again). Then stage 6.
6. **Tokens (items 10 to 12, all answered in alpha.31; capabilities `describe.tokens`, `token.edit`, `inspect.choices`).** Nothing built yet (the old AppTokens.cs stopgap is gone). Agreed order (Nov 28), each with its own test and build:
   1. **Done (alpha.36): CSS variable help** from `izzy describe tokens --json` (answer 10, `tokens.ts`): in .css/.scss/.less and anywhere in .razor (apps use `var(--ib-…)` in component attributes too, not only `<style>`), outside comments. Completion when the word is a prefix of `--ib-` (the library's public ones in its order with the group, then the app's own as "Your app"); a hover (description, light/dark or value with the raw value when it reads another variable, a data-URI SVG swatch for colors, "When not set", components, replaces, where the app sets it, docs link); warnings: `unknown-variable` ("Did you mean" with one close name; a Change to fix per close name) and `internal-variable`. Not warned: public names, `renamed` ones (`izzy check`'s), and names the app sets itself (`--ib-x:` in any of its files outside `wwwroot/lib`, so `izzy add token`'s colors count). The list is read once per app and library version, again on `izzy.refresh`. Warnings only for open files. Seen working in VS Code (swatches included).
   2. **Done (alpha.37): the app's own colors in Properties** from `inspect --json`'s `choices` (answer 12, `choiceEntries`, `choicesFor` in `inspector.ts`): an option whose `x-type` (without `?`) has choices is a dropdown (it's `x-kind: other`, read-only before): Default (`x-default` without `Accent.`), then under disabled headings IzzyBlazor's and Your app's (headings only when the app has its own); no `summary` under the list (Israel: Elements' option description changes on every hover, which is noise); a value the list lacks (`Accent.Of(…)`) is kept as written. Picking sends `write` (`--accent Accent.Promo`; a bare `Promo` would be written as is and not compile). izzy reads `Accent="Accent.Danger"` as an expression (`value: null`): one that is a choice counts as the value (`listed`), so it shows picked and can be reset. A `go-to-file` icon beside the name opens the app's own's definition beside the page. Set Option… doesn't list them yet. Test: the real `inspect` with a Promo in `Theme/AppTokens.cs` (needs `F.choices`); the webview itself is Israel's to look at.
   3. **New Color…, Rename, Remove** through `izzy add|rename|remove token` (answer 11), reviewed like other changes. Open question: where the list lives. Suggested: a Your colors section on the Theme page, but izzy has no command listing the app's tokens (only `inspect` per tag), so first a hand-off item asking for one; meanwhile New Color… in Project › Add and the existing ones through Properties.

**Done (alpha.16): automated tests inside VS Code**, see "Tests" below. **Next:** stage 6, part 3 (stage 5 is done except Update and Make Again on generated items, waiting for item 30). Add a test for each flow a stage changes.

**Not started, needs a yes:** brand kits (save/apply a theme as `*.izzykit.json`; free); a disabled Insert button on component pages when there's no target.

## Tests

```
npm test                              # compiles, then runs every suite
IZZY_TEST_GREP="Undo" npm test        # only the tests whose names match (PowerShell: $env:IZZY_TEST_GREP="Undo"; npm test)
IZZY_TEST_KEEP=1 npm test             # keep the temp folder to look at what was left
IZZY_TEST_SOURCE=<path> npm test      # another copy of SuperCRM (default D:\Development\Dev\SuperCRM)
```

- `runTest.ts` copies SuperCRM (without bin and obj) to a temp folder twice, the app and a pristine copy, and opens the app's **parent** folder in a VS Code that `@vscode/test-electron` downloads to `.vscode-test/` (the first run takes a while). Workspace settings there turn off the build after Apply. The temp folder is deleted afterwards. It works while VS Code is open.
- The tests run the extension's commands (`izzy.addItem`, `izzy.addCrud`, `izzy.newPage`, `izzy.undoLastChange`) and check the app on disk against the pristine copy (`differences()`); `reset()` puts it back after each test.
- Messages are answered by replacing `vscode.window.showInformationMessage` and the others: files under `out/` get the same `vscode` object as the extension. `answer([/pattern/, 'Button'], ...)` picks a button by the message's text; a function can do something first (edit a file, close the diffs). Unmatched messages are dismissed. Quick Picks and input boxes are recorded and cancelled.
- Forms are answered through `testHooks.form`, which gets the panel's options: a test can call `defaults`, `placeholders` and `args` as the form would, then return the values to submit.
- `activate` returns `{ izzy }` only when `IZZY_TEST` is set; the helpers record izzy's arguments (`izzyRuns`, from `run` and `capture`).
- The Hero block is an account item: the tests need izzy signed in on this machine.
- `out/test/**` is left out of the .vsix.

## Gotchas learned

- Webview messages sent before the page loads are lost: every webview posts `ready` first.
- A frame keeps whatever it loaded until its `src` changes. Send the Theme page's sample address only once izzy's page is in (`sample.page`, a new `?page=` each time), and show "Preparing the sample…" before that.
- Setting a frame's `name` from outside doesn't reach its first load either, so the sample is served already themed: the server swaps the latest `theme vars` head into the page and puts `?scheme=` on `<html>` as `data-ib-color-scheme` (`themedPage`). No flash of the system's dark scheme.
- VS Code's zoom (Ctrl+=, often not in settings with `window.zoomPerWindow`) raises a webview's `devicePixelRatio` (zoom 2: 1 → 1.44) and leaves `screen.width` alone. The Theme page undoes it in its frames: zoom = devicePixelRatio / Windows' display scaling (`AppliedDPI`/96, `displayScale`), else 1.2^`window.zoomLevel`, snapped to 1.2^n.
- `requestAnimationFrame` doesn't run in off-screen iframes; use `setTimeout`.
- The theme survives preview reloads through `window.name` set inside the frame (setting the iframe's `name` attribute doesn't propagate), plus a MutationObserver that keeps forced attributes.
- Attribute values in App.razor use single quotes inside (`'Source Sans 3'`), since `"` would end the attribute.
- izzy's JSON can be preceded by notices or a BOM: `Izzy.json()` finds the JSON inside.
- izzy's settings are relative to the app folder unless `x-relative: false`.
- Elements' `combobox creatable` adds typed text only when its "Add …" entry is chosen: Enter with nothing highlighted empties it, and Tab drops it. `formPanel.ts` keeps the typed text on Enter and Tab (it reads `.combobox-input` and `li.active` in the shadow root, so check after updating Elements).
- izzy writes `--json` in the console's code page when it has a console (a terminal): the sample's JSON then doesn't parse (item 29). From VS Code's extension host it's UTF-8. To run izzy's JSON from a terminal script, spawn it `detached` (no console: the ANSI code page, which keeps the JSON valid) — but `dotnet izzy` writes nothing detached, so use the global `izzy.exe`.
- VS Code's own CSS completion offers the `--*` names used in the file, internal ones included: a test of the extension's completion filters to its items (their docs link to CSS variables).
- Webviews can be driven outside VS Code: render `html()` from `out/` with a stubbed `vscode`, serve it and `media/vendor` from a routed http origin (module scripts don't load from `file://`), and drive it with Playwright.

## Docs here

- `docs/handoff.md`: the hand-off to the CLI agent (items 1 to 30 and their stopgaps). Add new items at the end.
- `docs/cli-answers-2026-11-28.md`: the CLI agent's answers for alpha.31. **Export it** from https://claude.ai/artifact/REagvvEMnMjKiAUpEa9K4M (its Copy as Markdown button) if it isn't here yet.
- `docs/test-2026-11-28.md`: the first run against real alpha.31: what broke (bugs 1 to 4 fixed in alpha.1, 5 decided in alpha.9), what worked, what's still untested.
- `docs/theme-plan.md`: the theme, versions and upgrades plan (customers, phases, CLI vs extension). Export from https://claude.ai/artifact/WULS4WYPrtWi68DqDHTSxr (Export â€º Markdown) if it isn't here yet.
- `README.md` (the Marketplace page) and `CHANGELOG.md` are user-facing; keep them current with each build.

## Commands

```
npm install
npm run compile        # or: npm run watch
npx @vscode/vsce package --allow-missing-repository --skip-license
```

F5 in VS Code compiles and opens an Extension Development Host (`.vscode/launch.json`) with no folder; open the app to test in it. The extension runs izzy from the app's tool manifest (`dotnet izzy`) when there is one, else `izzy` on PATH, else `izzyblazor.cliPath`.
