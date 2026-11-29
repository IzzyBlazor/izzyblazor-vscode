# IzzyBlazor for VS Code

The VS Code extension for IzzyBlazor, an SSR-compatible component library for .NET Blazor (https://izzyblazor.com). It is a **thin front end over the `izzy` CLI** (.NET tool `IzzyBlazor.Cli`). Owner: Israel.

## Rules

- **Never edit the CLI.** The CLI is another agent's repo. When the extension needs something from izzy, write it up in `docs/handoff.md` as a numbered item: what's needed, the exact JSON shape or flag, why, and the stopgap the extension uses until then. Israel passes it to the CLI agent. The CLI agent's answers come back as a doc (latest: `docs/cli-answers-2026-11-28.md`).
- **izzy is the only source of changes.** The extension never predicts or generates edits to the app. Every change comes from an izzy changeset (`--dry-run --json`). Exceptions, which are direct text edits: the Theme page's `<IzzyTheme>` attributes (`themeTag.ts`), the font `<link>` it adds, and Wrap/Unwrap/Extract and Set, which apply a `--stdin` changeset to the open buffer.
- **izzy 0.1.0-alpha.31 is the minimum** (`MIN_CLI`, `cliReady()`); there's no support for older, unreleased alphas. Features izzy adds after alpha.31 are turned on by capability, not version (`src/capabilities.ts`, `has(F.x)`). `isOlder` is only for the minimum, the app's package against izzy, and the VS Code version.
- **Gates are shown and explained, never hidden.** Free / account / Pro items are all listed, labeled, and prompt when used.
- **Not released yet, so green field:** no compatibility with older extension versions or their saved state is needed. The first release will be 0.1.0.
- **Dev builds:** after each change set, bump `version` in package.json to the next `0.1.0-alpha.N`, update the CHANGELOG (it describes the unreleased first release, so edit its descriptions rather than adding fix notes), run `npx @vscode/vsce package --allow-missing-repository --skip-license`, then install it with `code --install-extension izzyblazor-<version>.vsix --force` and delete the old .vsix. Israel reloads the window to try it. The Marketplace rejects pre-release versions like `-alpha.N`, so a release is published as `0.1.0` (with `--pre-release` for a preview).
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
| `components.ts`, `dragDrop.ts`, `inspector.ts`, `setOption.ts`, `refactor.ts`, `markup.ts` | Inserting components, drag and drop, the Properties view (`inspect`/`set`), Set Optionâ€¦, Wrap/Unwrap/Extract, Razor markup helpers |
| `preview.ts`, `framing.ts` | Live preview of the running app (`dotnet watch`) through a local relay (`framing.ts` strips frame-blocking headers and injects `PAGE_SCRIPT` at `/__izzy/preview.js`, which also applies theme changes and measures contrast) |
| `theme.ts`, `themeTag.ts`, `themeFonts.ts`, `themeSample.ts` | The Theme page: edits `<IzzyTheme>` in App.razor, a sample page (own one, served at 127.0.0.1 with the library CSS from the NuGet cache) or the running app, Light/Dark/Both, contrast table, font picker with fallback style, heading weight list |
| `audit.ts` | Accessibility audit (`izzy audit --json`), Accessibility view, Problems, reports |
| `doctor.ts` | Check Setup |
| `sidebar.ts` | Get Started, Project (Preview, Edit Theme, Add, Check, Maintain), Help views |
| `account.ts`, `feedback.ts` | Account status, sign-in, gates; Send Feedback |
| `project.ts` | Finding IzzyBlazor projects, versions, model classes |
| `copy.ts`, `elements.ts`, `icons.ts` | Shared copy behavior, VS Code Elements head/CSP, icons |
| `testHooks.ts` | The one hook the tests need in the code: answering a settings form (`form.ts`, `formPanel.ts`). Unset outside the tests |
| `test/` | `npm test`: `runTest.ts` (copies the app, launches VS Code), `suite/helpers.ts` (answers to messages, what was shown, izzy's calls, resetting the app), `suite/*.test.ts` |

## How it was tested so far, and what wasn't

Mostly built in a sandbox without VS Code or a real izzy, tested with Node harnesses (the compiled `out/*.js` with a stubbed `vscode` module, webviews driven by Playwright) and unit checks of pure functions (`themeTag.ts`, `themeFonts.ts`, `warningLines`).

**Since Nov 28, with Israel's setup** (Windows, izzy 0.1.0-alpha.31 global and in SuperCRM's tool manifest, `D:\Development\Dev\SuperCRM`, not under git): in VS Code (alpha.15), Israel checked: the app's own izzy answering from a parent folder; Pages for a Model following the model (and keeping choices he changed); Apply with `--expect`; Undo and Undo Last Change with its confirmation; closing the diffs as Discard; Apply refused when a file changed since the preview (exit 6); Check Setup's F5 row; New Page with the nav link on by default; the Properties view's layout and description pane.

**Automated, inside VS Code (`npm test`, alpha.16):** the behavior checks from that list rerun without Israel, against the real izzy on a fresh copy of SuperCRM: the app's own izzy from the parent folder (contract 2, `changeset.expect`); Discard writes nothing; closing the diffs is Discard; Apply runs izzy with `--expect`; Undo puts everything back and removes the folders the change made; Keep My Edits and Put Back Anyway; Undo Last Change after the message was dismissed (asks first, then "no change to undo"); exit 6 (nothing written, changes shown again); Pages for a Model (UserRow gets Memory and Note Ef, izzy's own store left out of the command, a changed store sent, then Apply and Undo); New Page with `--nav` by default in an app with an AppShell. About 25 s. Visual checks (spacing, flicker, wording) and the webviews themselves stay with Israel.

**Not yet seen in VS Code:** live hot reload; the Theme page; the audit; the shell pickers; New App; drag and drop; Wrap/Unwrap/Extract; most other views. I can't drive VS Code's UI from here: Israel runs the checks and pastes the IzzyBlazor log. SuperCRM isn't under git, so after a check that writes, clean it up (see `docs/test-2026-11-28.md`).

## Where things stand (0.1.0-alpha.16, Nov 28)

0.1.0-alpha.N replaced 0.19.0. Since then: bugs 1 to 4 from `docs/test-2026-11-28.md` fixed; Undo Last Change; Check Setup's F5 row; Maintain â€º Generated removed until stage 5; and alpha.31 made the minimum, with the contract-1 code (the extension writing files through Refactor Preview, version checks, the step-by-step Pages for a Model) deleted.

izzy 0.1.0-alpha.31 (contract 2) answered hand-off items 1 to 5 and 7 to 20. See `docs/cli-answers-2026-11-28.md`. Items 21 to 26 are open with the CLI agent. Stage 1 is built; stages 2 to 6 are planned:

1. **Done:** capabilities; izzy writes on Apply (`--expect`, `generated`, exit 6); New App keeps preview ports; Pages for a Model defaults from `describe crud --model`; keywords in search; `modesNote`; component pictures (max 360 px); linked-records note counts as "Left out".
2. **Forms and item pages (item 20):** New Component form gets `--parameter` (a list field: text rows with Add/Remove, one flag per entry; settings arrays in changesets), `--child-content`, `--typeparam`, `--code-behind`, `--css`; `describe razor`/`describe page` schemas. Browse driven by `x-format` / `x-relative` (drop the guess by name in `pathKind`). New App's Name/Location from the starter schema (`x-option: name|output`), or skip those two if keeping the extension's own fields.
3. **Theme page (items 9, 16):** use `izzy theme sample --base <webview uri>/ --json` (add `assets` to `localResourceRoots`) and swap `izzy theme vars --json` `head` into it on change (meta `ib-*` tags + `style[data-ib-theme-style]`), so hex brand and gray show exactly as the app will. Scroll to `data-izzy-section` for the setting being changed. Then delete `themeSample.ts` (no older izzy to fall back for). The relay already applies theme changes to Your app.
4. **Audit sign-in (item 1):** show "This page needs sign-in" (`signInRequired`) and "The account can't open this page" (`accessDenied`); actions Sign Inâ€¦ (`--sign-in`, show stderr while the window is open), Sign in as the sample user (`--sign-in sample`, when `.izzy/items.json` names `crm`; fall back on exit 1), Sign Out (`--sign-out`); show `signIn.as`; use `signInCommand`.
5. **Check and upgrade (items 14, 15):** `izzy check --json` uses as diagnostics with quick fixes (replace `length` at `offset` with `to`; rename a component's closing tag too; notes-only uses have no fix). Maintain â€º Update: `izzy upgrade --plan --json` (Pro) page: packages, requires, needsYou (global.json, docker, ci, package, restore, sdk), unchecked, changes/uses; then `update --to` and `upgrade --apply`. Bring back Maintain â€º Generated (the list of `.izzy/items.json`, removed in alpha.3; it's in git's first commit, `sidebar.ts`) with catalog names, no internal settings (ports, GUIDs), and Update on each item that has a newer version.
6. **Tokens (items 10 to 12):** the Variables section and `theme.css` editor help from `describe tokens --json`; New Token / rename / remove through `izzy add|rename|remove token` changesets (drop the AppTokens.cs stopgap); the app's own colors in Properties from `inspect`'s `choices`.

**Done (alpha.16): automated tests inside VS Code**, see "Tests" below. **Next:** stage 2. Add a test for each flow a stage changes.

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
- `activate` returns `{ izzy }` only when `IZZY_TEST` is set; the helpers record izzy's arguments (`izzyRuns`).
- The Hero block is an account item: the tests need izzy signed in on this machine.
- `out/test/**` is left out of the .vsix.

## Gotchas learned

- Webview messages sent before the page loads are lost: every webview posts `ready` first.
- `requestAnimationFrame` doesn't run in off-screen iframes; use `setTimeout`.
- The theme survives preview reloads through `window.name` set inside the frame (setting the iframe's `name` attribute doesn't propagate), plus a MutationObserver that keeps forced attributes.
- Attribute values in App.razor use single quotes inside (`'Source Sans 3'`), since `"` would end the attribute.
- izzy's JSON can be preceded by notices or a BOM: `Izzy.json()` finds the JSON inside.
- izzy's settings are relative to the app folder unless `x-relative: false`.

## Docs here

- `docs/handoff.md`: the hand-off to the CLI agent (items 1 to 26 and their stopgaps). Add new items at the end.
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
