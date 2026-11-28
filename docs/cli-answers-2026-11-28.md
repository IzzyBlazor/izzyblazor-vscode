# izzy CLI: answers, Nov 28

Answers to items 1 to 5 and 7 to 20 of the hand-off (https://claude.ai/artifact/S4fGKmxMCku5ndqeJa9BTW). All are released in 0.1.0-alpha.31 (Nov 28, nuget.org; the docs site and the account's catalog are on it too): move the extension's minimum to alpha.31, or check `izzy capabilities --json` (contract 2) and turn features on by id. Release notes: https://github.com/IzzyBlazor/izzyblazor/releases/tag/v0.1.0-alpha.31. Item 8 changes the contract: read it first. Items 1, 10 to 15 and 17 to 20 are new (`6ba60ae4`,`31d9df58`, `eeb784d5`, `c0d8605e`, `ba028276`, `0b859792`, `1230a96b`, `96eafa09`, `b33dd53b`, `7bd64436`, `0f59e399`).

## 1. Auditing pages behind sign-in (done)

**A page that needs sign-in says so.** A load that ends on a sign-in page (a password field, after the page led there, or Identity's `…/Account/Login`) isn't checked. It has `signInRequired: true` beside `landed`, an `error` ("This page needs sign-in: it led to …", or with a kept sign-in the app no longer takes: "…and the saved sign-in didn't let it in (it may have expired)…"), and empty `violations` and `incomplete`. The run gets a top-level `warnings` line per address. Summary, report.md and report.html say it, and never "No findings" ("Nothing was checked, so there are no findings to report"); tasks.md gets a First: "Sign in for the audit". It counts as not checked, so `--fail-on` exits 1; without it, a run where every load needs sign-in still exits 0 and prints its JSON. Show "This page needs sign-in" when any page has `signInRequired`.

**`--sign-in`** opens a visible window (izzy's own browser, a fresh profile) at the page, or at `/Account/Login?ReturnUrl=…` when the page didn't ask. The person signs in however the app does it. izzy notices when the window is back on the app outside the sign-in steps and the page lets the cookies in, closes the window and audits. 15 minutes, or the window closed first: exit 1, nothing kept. `izzy audit /deals --run --sign-in --json`.

**Kept:** `.izzy/sign-in.json` (owner-only, `.izzy/.gitignore` written, sent nowhere but the app), reused by every later audit of the host with no flag, the next `--run` on a new port too. Once the app stops taking it, `signInRequired` again with the "didn't let it in" error: offer sign-in again. `izzy audit --sign-out` deletes it (alone: audits nothing, exit 0).

**`--sign-in sample`:** the kit's sample user (new manifest field `sampleUser`; Izzy CRM: Jamie Davis, `jamie@{Seed:Domain}` and `{Seed:Password}` from `appsettings.Development.json`), found through `.izzy/items.json`, signed in headless by filling the form. Needs the project. Exit 1 with one sentence when the app has no such kit, a setting is missing or the form refuses: fall back to `--sign-in`. Offer Sign in as the sample user when `.izzy/items.json` names `crm`.

**Signed in:** results have `signIn { as (null after --sign-in), at, kept }`. `--cookie` still works and wins over a kept cookie of its name. Email + `IZZY_AUDIT_PASSWORD` for CI: not built (Israel: not now).

**Updated after review:** a sign-in page is Identity's `…/Account/Login`, a page with a password field and a return address (`ReturnUrl`, `redirect_uri`, `next`…), or another site's page with an email or password field or a return address; a signed-in page with only a password field (Change password) is audited. Access denied (`…/Account/AccessDenied`) is `accessDenied: true`, not checked, with an error and a `warnings` line. `signInCommand` in the results (`izzy audit /deals --run --sign-in sample`), also in the warnings and tasks.md. A kept sign-in is checked first: when the app no longer takes it the run goes signed out, with no `signIn`. The window's instructions go to stderr even with `--json`. The window finishes when the app has set a new cookie and the page lets it in (passwordless, a path base, http to https; a public start page alone no longer counts). Cookies go only to their own host. Signed-in loads no longer wait 20 s (Development keeps a request open). Reports say "Audited signed in as …". `--sign-in sample` refuses before building.

Free for one page; `--site` stays Pro. Features `audit.sign-in-required`, `audit.sign-in`. Commits `6ba60ae4`, `d0484de6`.

## 15. `izzy upgrade --plan --json` (done)

`izzy upgrade --plan [--to <version>] [--no-restore] [--project <path>] --json`: what moving the app to a release takes, before it moves. Writes nothing. Pro (exit 3 otherwise). Without `--to`, the newest release on nuget.org.

**The solution:** it reads the projects the solution (the one listing the app's server project) lists, the `Directory.Packages.props` and `Directory.Build.props` above them, and the tool manifest `dotnet izzy` finds from the server project's folder; `izzy update`, `upgrade` and `check` read the app the same way (a server-only App starter app used to keep its izzy on the old version). Paths are relative to the solution's folder; with no solution, the app's folder. Versions count as an attribute or a `<Version>` element; a floating version, range or property goes under `unchecked`.

**The answer:**

- `from` (oldest version the projects name), `to`, `izzy`.
- `packages`: each IzzyBlazor/IzzyBlazor.Core reference with a version, plus izzy in the solution's tool manifest: `kind` (`package` or `tool`), `id`, `path`, `line`, `version`, `to` (null for a range or property, which update leaves alone).
- `requires`: `kind` (`framework` or `package`), `name`, `version` (packages: the minimum), `reason`, `met`, `have` (`{ path, line, value }` for each place the app sets it).
- `needsYou`: `kind`, `path`, `line` (nullable), `message`. Kinds: `global.json` (pins an older SDK without latestMajor), `docker` (older .NET image), `ci` (setup-dotnet, UseDotNet@2, or an image in .github/workflows, azure-pipelines\*.yml, .gitlab-ci.yml, bitbucket-pipelines.yml, from the repository's folder), `package` (when the framework moves: ASP.NET Core, EF Core, Extensions packages on the old .NET), `restore` / `sdk` (what the trial restore refused, in NuGet's words).
- `unchecked`: same shape. `hosting`, `feed` (once per feed, by address), `restore` (skipped, stopped after 3 minutes, or failed without a reason), `framework` (set by a property), `requirements`.
- `restored`: true, false, or null with `--no-restore`.
- `changes` and `uses`: what the releases in between renamed or removed and where the app uses it, as `izzy upgrade` gives them.
- `warnings`.

**The trial restore:** the project files (plus Directory.Build.targets and NuGet.config, including one above the app) copied to a temp folder, moved to the new versions and frameworks, then `dotnet restore`. A few seconds; needs the network. `--no-restore` skips it.

**Requirements:** each release's package now has `tools/izzy/requirements.json`; izzy reads the target's from the NuGet cache, else its own copy (release not newer than izzy), else downloads the package. Every release so far needs `net10.0` and Microsoft.AspNetCore.Components.Web 10.0.0.

**After the plan:** `izzy update --to <to>`, then `izzy upgrade --apply`. Neither changes a `needsYou` file: show them for the person. Feature `upgrade.plan`; `upgrade --plan` is its own command in `capabilities`. Commit `1230a96b`.

## 20. New Component options, and paths marked as paths (done)

`izzy add razor --name <Name> [--folder <folder>] [--parameter <Name:type> …] [--child-content] [--typeparam <T>] [--code-behind] [--css]`

- **`--parameter`**, once per parameter (`--parameter Title:string --parameter "Items:List<TItem>"`): `[Parameter] public string? Title { get; set; }`. A name alone is a string. Reference types and type parameters get `?`; value types don't. The name starts with a capital letter. izzy refuses a name given twice, the component's own name, and `ChildContent`.
- **`--child-content`:** a `ChildContent` `RenderFragment?`, shown as `@ChildContent`.
- **`--typeparam TItem`:** an `@typeparam` line; two separated by a comma. The usage comment names a type parameter no parameter uses.
- **`--code-behind`:** the members in `Name.razor.cs`, a `public partial class` in the folder's namespace; the `.razor` then has no `@code`.
- **`--css`:** `Name.razor.css` and a root `<div class="order-list">` for it to style; a `warnings` entry when App.razor doesn't link the app's `styles.css`.

**describe:** `describe razor --json` and `describe page --json` list the settings; `Name`, `Parameters`, `ChildContent` are `x-priority: important`. Both summaries end before the command.

**A list setting (new shape):** `Parameters` is `"type": "array", "items": { "type": "string" }`, `"x-option": "parameter"`, no default. Show a list of text fields with Add and Remove, and pass `--parameter <value>` once for each entry. In a changeset's `settings` and in `.izzy/items.json` it's a JSON array (`["Title:string", "Count:int"]`, empty `[]`). Every other setting is still a string.

**Paths:** `"x-format": "folder"` (or `"file"`, none yet) and `"x-relative"`:

- `true`: from the app's project folder, with `/`: `Folder` in razor, page and crud. izzy refuses `..` and absolute paths, so Browse should start in the project and give back the relative path.
- `false`: anywhere. `describe starter|kit --json` now gives a new app's `Name` (`x-option: name`, `-n`) and `Output` (`x-option: output`, `-o`, titled Location) first in `parameters`, so New App's form can come from the schema. If you keep your own Name and Location fields, skip these two.

Only these settings are paths; drop the guess by name. Features `add.razor-options`, `describe.lists`, `describe.paths`. Commit `0f59e399`.

## 19. Pages for a Model (done)

- **Name:** the item is **Pages for a Model** in izzy and on the docs site; id and command unchanged (`crud`, `izzy add crud <Model>`).
- **Keywords:** items now have `keywords` (other words people search for them by) in `list --json` and `describe --json`, empty when none. Pages for a Model: `CRUD`, `admin pages`, `list and form`, `data grid`. Match searches against them too.
- **Summary:** ends at "…from the model class in your app."
- **Important settings:** `Model` (hidden), `Mode`, `Store`, `Render` are `x-priority: important` and come first. No related-records setting yet (item 3).
- **No flags in descriptions:** Plural: "the plural of Singular, else of Name"; Folder and Render: "when Store is Http"; Nav: "Off leaves the nav as it is"; Name: "the model's plural by default". Both catalogs checked; the Empty state block's Page to place it on was the only other one.
- **Real defaults:** `izzy describe crud --model Activity [--project <path>] --json` sets each setting's `default` to what `add crud` would pick for that model in that app: `Model`, `Name` (Activities), `Singular`, `Plural`, `Route` (activities), `Store` (Ef with a DbSet, else Memory; Http when the app's pages all run in the browser), `Context`, `Authorize` (boolean). An unknown model exits 1. Your own plural logic can go.
- **Screens:** like kits: the grid page, its edit dialog, the delete question, then Pages mode's list, a record's page and the form (captioned "(Pro)"), then the grid on a phone (`"phone": true`), light and dark with thumbnails, under `https://izzyblazor.com/img/templates/crud/` (live now).
- **Render modes:** `describe --json` now gives `modesNote` for every item (null when none): "WebAssembly and Auto need the Http store (Pro): the pages go into the .Client project and call an API that crud adds to the server. Every other store reads the database on the server." Http is the choice's name in the settings, so the note uses it.

Features `item.keywords`, `describe.modes-note`, `describe.crud-defaults`. Commit `7bd64436`.

## 18. Code in option descriptions (done)

Code in the XML docs comes through as Markdown backticks: Chart's `Refresh` reads ``How often the chart reads its data again, at least a second, such as `Refresh="TimeSpan.FromSeconds(5)"`.``

- **Where:** each option's `description` in `describe component --json` (and `--all`), the `summary` of each slot and event, and `inspect`'s `choices` summaries. A component's own `summary`, a part's included, comes from the docs site's list, which already uses backticks.
- **What becomes code:** `<c>`; `<paramref>` and `<typeparamref>` as the name; `<see cref="X"/>` as `` `X` `` (`ButtonSize.Md`, `OnRefresh`). A `<see>` with its own text keeps only that text.
- **Parsing:** plain CommonMark code spans. Code holding a backtick is wrapped in two, with a space inside when it starts or ends with one. Nothing else is Markdown.
- **Older apps:** `describe` reads the app's own package's data, so an app on 0.1.0-alpha.30 or earlier still gets plain text. Show backticked spans when there are any; no version check needed.

Feature `describe.code`. Commit `b33dd53b`.

## 17. Pictures for components (done)

`describe component --json` (and `--all`) and `list --json` give each component a `picture` `{ light, dark }`, the shape blocks use; a part has `null`. It shows the component's first example as its docs page draws it, 720 pixels wide at 1x, cut at 900 tall, light and dark. Please show them at most about 360 CSS pixels wide (`max-width: 360px`), so they stay sharp on high-DPI screens. URLs: `https://izzyblazor.com/img/components/<component id>.webp` and `-dark.webp`; live now. Examples get no picture: an example usually comes with containers and setup that get pulled out after inserting, so leave the example list as text. An app on 0.1.0-alpha.30 gets the pictures too. Feature `describe.pictures`. Commit `96eafa09`.

## 13. `izzy capabilities --json` (done)

From the same list the help is made from. `version`; `contract` (2; alpha.30, which lacks the command, is 1); `plans` (`free`, `account`, `pro`, `item`: the item's own tier from `list --json`); `changesetOptions`; `commands`, each with `name`, `usage`, `plan`, `options`, `settings`, `proChoices`, `note`; `features`, each with `id`, `contract`, `summary` (`capabilities`, `changeset.expect`, `audit.files-with-json`, `describe.important`, `theme.vars`, `theme.sample`, `describe.tokens`, `token.edit`, `check`, `describe.pictures`, `describe.code`, `item.keywords`, `describe.modes-note`, `describe.crud-defaults`, `inspect.choices`). Turn features on by id. Commit `ba028276`.

## 14. `izzy check --json` (done)

`izzy check [--to <version>] [--project <path>] --json`, free, no account, writes nothing. The changes of every release up to the app's version (or `--to`'s), found in its `.razor`, `.cs` and `.css` files (not bin, obj, node_modules, wwwroot/lib); CSS variables wherever written. Answer: `version`, `files`, `warnings`, `uses`: each the change (`release`, `of` incl. new `variable`, `name`, `member`, `to` or `note`) plus `path`, `line`, `column`, `offset`, `length`. Quick fix: replace `length` chars at `offset` with `to`; for a renamed component also rename its closing tag. `izzy upgrade` (Pro) now covers CSS variables too. Commit `0b859792`.

## 12. The app's own tokens in `inspect` (done)

`inspect --json` has `choices`, keyed by type, for each token type the tag's options use (`Accent` for a Button, `Color` for a TextBlock; match by the option's `x-type` without `?`). Each list: the library's values in order, then the app's own, each with `name`, `write` (`Accent.Promo`), `summary`, `own`, `token` (the app's, when written as `Accent.Token("promo")`), `path` and `line` of its definition. izzy finds the app's members in every `extension(Accent)` / `extension(Color)` block of its `.cs` files.

**Which types take `Token(…)`:** only `Accent` and `Color`; `describe tokens --json` lists them as `tokenTypes`. Lengths, radii and shadows are CSS variables (item 10). Commit `c0d8605e`.

## 11. The app's own colors: `izzy add token`, `rename token`, `remove token` (done)

`izzy add token <name> --light <color> [--dark <color>] [--on <color>[,<dark color>]] [--types accent,color] [--dry-run] [--json] [--expect <hash>]`

- **The CSS:** `--ib-color-<name>` and `--ib-color-on-<name>` as `light-dark()` pairs in `wwwroot/theme.css`. With none, izzy creates it and links it in `Components/App.razor` right after `izzyblazor.css`, written as that link is. With one, it goes into its first `:root` block; a name it already has gets the new colors, with a warning.
- **The C#:** `Accent.<Name>` and `Color.<Name>` in the app's existing `extension(Accent)` / `extension(Color)` blocks, else in `Theme/AppTokens.cs` (the `.Client` project's when there is one), one class per type, in the app's root namespace so pages need no using. `--types` picks which; both by default.
- **What isn't given** comes from the app's own library's `BrandPalette`: the dark fill and the text on each. Given colors are kept. A pair under 4.5:1 is a `warnings` entry. `--on` is one color or `light,dark`. Working out the rest needs a hex `--light`.
- **Refused:** a name the library has (`primary`, …); a name that isn't lowercase letters, digits and dashes.

`izzy rename token <name> <new name>` renames the declarations, members, their `Token("…")`, and the app's uses (`Accent.Promo`, `Color.Promo`, `Token("promo")`, `var(--ib-color-promo)`). `izzy remove token <name>` takes out the declarations and members; while the app uses it, it writes nothing, exits 1 and names each `file:line`.

**Contract:** changesets like `set` and `wrap`, with `hash`, `generated` and `--expect`. No account. Not items. Commit `eeb784d5`.

## 10. The library's CSS variables: `izzy describe tokens` (done)

`izzy describe tokens [--project <path>] --json` lists every `--ib-*` variable of the app's library version, from the library itself: a registry beside the components' gives each public one its group, type and description, and the build reads its value from the library's CSS. A variable added to `tokens.css` without a registry entry fails the build, so the list can't drift.

- `version`, `source`, `projectVersion`: as `describe component --all` gives them. An app on 0.1.0-alpha.30 or earlier has no token data in its package: izzy uses its own copy, `source` is `"tool"`, and stderr says so.
- `groups`: the group names in order, as the docs' Tokens page has them, then the components' own.
- `tokens`: every variable, public ones first in group order, then the internal ones. Every field is present, null when it doesn't apply: `name`, `group`, `type` (`color`, `length`, `font`, `number`, `shadow`, `time`, `easing` or `other`), `public`, `description`; `value` as `tokens.css` writes it; `light` and `dark`, that value per scheme with `light-dark()` and the variables it reads worked out; `default`, for a variable `tokens.css` doesn't declare, what it is when unset ("the primary color", or `--ib-radius-control`); `components`, for a component's own variable; `replaces`, the old names releases renamed to it.
- `renamed`: every renamed or removed variable, as `izzy update` lists changes (`release`, `of: "variable"`, `name`, then `to` or `note`).
- `theme`: `IzzyTheme`'s parameters as the JSON Schema `describe component` gives, with `x-option` on each (the option `theme vars` takes).

**Internal:** an internal entry has only its `name` and `public: false` (and its value when `tokens.css` declares it). A name in neither list isn't one of the library's. About 0.1 s a run. Commit `31d9df58`.

## 16. The theme sample: `izzy theme sample` (done)

A page that shows a theme on the library's own components, for the Theme page's default view. It's a small project tracker, Relay, in eight sections: shell, type, color, actions, forms, data, navigation, and feedback and overlays. Everything is drawn in its state on load with no script, including a field's focus ring, a highlighted menu item, a toast, a menu and a dialog drawn on the page.

`izzy theme sample [theme vars' settings] [--base <url>] [--project <path>] --json`

It takes the same settings as `theme vars` (`--preset`, `--brand`, `--color-scheme`, …), with the same errors. The answer:

- `version`, `source`: as `theme vars` gives them.
- `assets`: the folder with `izzyblazor.css`, the other stylesheets and the fonts. That's the app's package (`staticwebassets`) or the copy beside izzy.
- `html`: the whole page. Its `<head>` has a `<base>`, `izzyblazor.css`, then what `IzzyTheme` writes (the same as `theme vars`' `head`). Without `--json` it prints the page alone.

**Stylesheets:** the page links `izzyblazor.css`, `chart.css` and the fonts relative to its `<base>`. By default that's a `file://` address of `assets`. A webview can't load that, so add `assets` to `localResourceRoots` and pass `--base` with its webview address, ending in `/`: `--base "${webview.asWebviewUri(assetsUri)}/"`. `assets` stays the same for one library version, so you can ask once and reuse it.

**Sections:** each `<section>` has an `id` and `data-izzy-section` (`shell`, `type`, `color`, `actions`, `forms`, `data`, `navigation`, `feedback`), so you can scroll to what a setting changes:

- fonts and heading weight: type;
- brand and gray: color;
- radius: actions and forms;
- density: forms and data;
- chart palette: data.

**Re-rendering:** a run takes about half a second. On a change you can either render the page again, or keep the page and swap only `theme vars`' `head` into it as item 9 describes (about 170 ms). The sample's markup doesn't change with the settings; only the head does. Render again when the library version changes.

**Width:** it's laid out for about 1024px and reads at 768. Below 1024 the shell's search field is left out, and the type and overlay sections stack.

**Older apps:** an app whose package predates the sample (0.1.0-alpha.30 and earlier) gets izzy's copy, with this line on stderr: `IzzyBlazor … has no theme sample: using this izzy's.` `source` is then `"tool"`. If no stylesheets can be found, izzy ends with exit code 1 and asks for `--base`. Commit `3f517cdd`.

## 9. Hex brand and gray: `izzy theme vars` (done)

**The answer is no:** `data-ib-brand` and `data-ib-gray` take only the built-in names (brand: blue, ink, indigo, violet, teal, green, rose; gray: neutral, slate, stone). A hex color's palette is worked out in C# (`BrandPalette`, `GrayPalette`), with each text and fill pair checked at 4.5:1 in light and dark, which a stylesheet can't do. It stays that way, so the preview and the app always show the same colors.

**Instead, a new command** gives what `IzzyTheme` writes into `<head>`, from the library's own code:

`izzy theme vars [--preset …] [--brand …] [--gray …] [--radius …] [--density …] [--chart-palette …] [--scrollbars …] [--color-scheme auto|light|dark] [--body-font …] [--heading-font …] [--mono-font …] [--heading-weight …] --json`

The options take `IzzyTheme`'s values, written in lowercase: `--chart-palette okabe-ito`, `--radius full`, `--brand #0f766e`. The answer:

- `version`: the library version the tags are worked out for (this izzy's);
- `meta`: `[{ "name": "ib-preset", "content": "compact" }, …]`, the meta tags the theme CSS matches for what it chooses by name;
- `css`: the style block's CSS (a hex color's palette, the charts' brand colors, the fonts and heading weight), or null;
- `head`: both as HTML, ready to put in `<head>`: the meta tags, then `<style data-ib-theme-style>`.

**In the preview:** load `izzyblazor.css` once. On each change, replace the preview's `meta[name^="ib-"]` tags and its `style[data-ib-theme-style]` with `head`. The theme CSS matches the meta tags through `:root:has()`, so inserting them restyles the page without a reload. The values are `light-dark()` pairs, so one answer covers both schemes: set `color-scheme` on the preview to show light or dark. A run takes about 85 ms; start one after the person stops typing a hex. Without `--json` it prints `head` alone.

A bad value ends with exit code 1 and one line, such as `--radius is one of: none, sm, md, lg, full. Got "huge".` The Inter preload link `IzzyTheme` also writes isn't included: the preview loads its fonts itself.

**Updated (`6deabc04`): the app's own library.** izzy now renders the `IzzyTheme` of the IzzyBlazor package the app restored, so the tags are that version's. Without a restored app it uses the copy of the library that comes with izzy. What changes for the extension:

- `version` is the library's version: the app's package, or izzy's copy. A new field, `source`, says which: `"package"` or `"tool"`, as `describe` says it.
- It finds the app from the working folder, or from `--project <path>`. Run it from the app's folder.
- The options are that `IzzyTheme`'s parameters in lowercase with hyphens. An app on an older version may lack some. Giving one ends with exit code 1: `IzzyTheme in IzzyBlazor 0.1.0-alpha.23 has no --scrollbars. It takes: …`, listing the ones it has.
- When it uses izzy's copy for an app on another version, stderr says: `Using this izzy's IzzyBlazor (…); the app is on …. Restore the app to use its own.` The answer is still printed.
- A run takes about 170 ms now, since it loads the library and renders.
- izzy now needs the ASP.NET Core runtime. The .NET SDK includes it.

Commits `bc4ae473`, `6deabc04`.

## 7. `x-priority: important` on every component (done)

`describe component --json` and `--all --json` set `"x-priority": "important"` on up to 8 options of each component and part, in the same place blocks have it (each property's schema). The JSON's shape hasn't changed since `da54bacd`; where the choice comes from has.

**Updated (`90a0b4e9`): the library names them.** Each component says which of its options matter most, beside its definition (`[ImportantParameters]`), and all 293 components and parts were chosen against their docs pages. The CLI's rule from the hero example is gone. The order is the component's: its required options first, then a field's `Label` and `Hint`, then those it names, most important first.

- DataGrid: `Items`, `ItemKey`, `Searchable`, `SelectionMode`, `EditMode`, `FilterRow`, `PageSize`, `Caption`.
- Chart: `Items`, `Argument`, `Title`, `Stacking`, `Orientation`, `Height`, `Legend`.
- Select: `Label`, `Hint`, `Items`, `ItemText`, `Placeholder`, `ItemGroup`.
- CardBody: `Flush`, `Gap`, `Direction`.

**When a component marks none,** that's a choice: its options are all fine-tuning (AppHeader, a chart's download button) or it has none of its own. Show them all behind "more", with nothing open first.

**Older data:** describe reads the components.json in the app's own IzzyBlazor.Core package. An app on 0.1.0-alpha.30 or earlier has no marks in it at all. When no component in an answer marks any, keep the stopgap, the group's first six. Commits `da54bacd`, `90a0b4e9`.

## 8. izzy writes the files, and records them (done)

**Decided:** izzy writes. The extension previews with `--dry-run --json` as it does now. On Apply it runs the same command again without `--dry-run`, so izzy writes the files, adds the packages, restores where a new app needs it, and records the item in `.izzy/items.json`. The review stays the extension's; only the write moves to izzy.

**What's new in every changeset's JSON:**

- `hash`: the SHA-256 (hex) of what the changeset writes: its `creates`, `inserts`, `packages` and `conflicts`, not its warnings or settings.
- `generated`: the settings izzy picked itself because none was given, by name, such as `{ "KestrelHttpPort": "5123", "KestrelHttpsPort": "7123", "UserSecretsGuid": "…" }`. Today these are a new app's ports and GUIDs. Empty (`{}`) when there are none.

**Apply:** the preview's command without `--dry-run`, plus `--<name> <value>` for each entry of `generated`, plus `--expect <hash>`. Keep `--json` to read the result (`"written": true`). Without the `generated` settings, a new app gets other ports, its changes differ from the preview, and `--expect` refuses it.

**When something changed since the preview** (a file the changes touch was edited, a file to create appeared), izzy writes nothing and ends with **exit code 6**, saying on stderr: "These aren't the changes that were previewed, so nothing was written: a file they change has changed since. Preview them again." The extension previews again and shows the new changes.

Every command that writes a changeset takes `--expect`: `add` (block, page, razor, component, crud), `new`, `init`, `set`, `wrap`, `unwrap`, `extract`, `update` and `upgrade`. The edits (set, wrap, unwrap, extract) aren't items and aren't recorded, so the extension may keep applying those itself, as now; `--expect` is there if it would rather not. With `--stdin` nothing is ever written, as before.

**Example, a block:**

- Preview: `izzy add block hero --layout Split --dry-run --json` gives `"hash": "3f…"`, `"generated": {}`.
- Apply: `izzy add block hero --layout Split --expect 3f… --json`

**Example, a new app:**

- Preview: `izzy new starter blazor -n Acme --dry-run --json` gives `"generated": { "KestrelHttpPort": "5123", … }`.
- Apply: `izzy new starter blazor -n Acme --KestrelHttpPort 5123 --KestrelHttpsPort 7123 --UserSecretsGuid … --expect <hash> --json`

The fallback (`izzy record`, for an extension that writes itself) isn't built: it isn't needed with this. Commit `ee7796ee`.

## 2. report.html beside `--json` (done)

With `--json --out <folder>`, `--format …,html` already wrote `report.html`, but without the element pictures. It now has them: pictures are taken whenever files are written. `--json` decides only what goes to stdout; the files are whatever `--format` names, and `written.files` lists them. `--json` without `--out` still writes no files and takes no pictures. izzy doesn't refuse `html` here, so the extension's retry without it isn't needed with this version. Commit `eada1058`.

## 3. Pages for a Model and related records (done)

**Are relationship pickers built?** No, not in the CLI and not in the Pro catalog. So there is no related-records setting for `describe crud --json` yet. When pickers arrive, they'll come as a setting listed there with its Pro choice in `proChoices`.

**The note.** One note per run now names every linked property: another model, or a list of them. It's worded by plan, as you proposed:

- Pro, a preview too: "Contact, Deal, AssignedTo and CreatedBy link to other records, so the pages leave them out. Pickers for linked records aren't available yet."
- Free or account: the same first sentence, then "Pickers for linked records are planned for IzzyBlazor Pro." We said "planned" rather than "Pro adds pickers for them" because Pro doesn't have pickers yet.
- One property: "Invoices links to other records, so the pages leave it out. …"

It's still a `warnings` entry, so the Left out heading can show it as it is. It no longer starts with `Model.Property:`, so match it by "link to other records" or "links to other records". The computed-property note and the others keep their old form (`Activity.End: worked out from other properties, not stored: left out.`). A list of anything else that isn't a model, such as `List<string>`, now says "a list, which crud's pages don't show" instead of calling it related records. Commit `f7ac2cf5`.

## 4. Setting descriptions on the IzzyBlazor App starter (done)

Both suggestions are taken as written:

- Render mode: "How interactive components run: on the server, in the browser (WebAssembly) or both (Auto). None makes every page static."
- Sign-in: "None, or Individual: accounts kept in the app's database, with ASP.NET Core Identity's pages in IzzyBlazor's style."

The pass over the rest: Theme preset and Brand color no longer start by repeating their label ("The theme preset: …", "The brand color: …"), here and in `izzy init`. Target framework now says "The .NET version the app is built for." The other starters and kits take their settings from the App starter, so this covers them too. Commit `2fec460c`.

## 5. The account line after "templates aren't published" (done)

When izzy has already said why the account's templates couldn't be had (not published for this version, or the service out of reach), it leaves out "… comes with a free IzzyBlazor account." It prints just "The account's templates for izzy 0.1.0-alpha.30 aren't published yet. Update izzy, or try again later." The exit code is still 4. Signed out, the line and "Run izzy login." are still printed. Commit `ef6fc584`.
