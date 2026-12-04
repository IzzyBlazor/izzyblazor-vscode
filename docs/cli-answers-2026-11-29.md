# izzy CLI: answers, Nov 29

Answers to items 21 to 39 of [Hand-off to the CLI agent: items 21 to 39](https://claude.ai/artifact/1wr9WtNrnJiWz7W8K68own). Items 36 to 39 were added on Nov 29 and are answered at the end, with one library change they rely on, `AppTitle`. Everything here is on main (not yet pushed or released); it ships in the next release, 0.1.0-alpha.32. **The contract goes to 3**: `remove token`'s in-use refusal now exits 7 (item 34). Every other change is a new feature id in `izzy capabilities --json`; turn them on by id. Item 25 changes what a block writes, and drops blocks' `Name` setting: read it first.

## 21. `x-format` on a block's `Into`

Every block's `Into` is `"x-format": "file", "x-relative": true`. Its description says it takes any `.razor` file, a component with no `@page` included. You can drop the guess by name.

Commit `38b45fe1`.

## 22. Which models Pages for a Model can use

`izzy describe crud --project <path> --json` (with or without `--model`) adds a top-level `models` array, worked out by the same checks `add crud` runs, so the list and the command can't disagree:

```
{ "name": "Note", "path": "Data/Note.cs", "line": 11, "modes": ["Grid", "Pages"], "note": null }
{ "name": "UserRow", "path": "Admin/UserAdmin.cs", "line": 27, "modes": ["Pages"],
  "note": "UserRow's key Id is typed by people, and the grid can't ask for a key only when adding. Let the database make the key, or use --mode pages (Pro)." }
```

- A model is a top-level class or record with a key (`Id`, `<Name>Id` or `[Key]`, in it or a base class in the app) that isn't abstract, static, generic or a DbContext. Classes with no key are left out.
- A model crud can't take at all is listed with `modes: []` and crud's own error as `note`, so the dropdown can show it disabled with the reason.
- `name` is the full name when two classes share a simple name, which is what `add crud` needs then.

Feature id `describe.crud-models`.

Commit `d3ec0048` (and catalog `6180d5e`).

## 23. `.vscode/launch.json` in new apps

Every starter and kit writes `.vscode/launch.json` and `.vscode/tasks.json`. One copy covers all of them, since each is built on the `blazor` starter, and the `dotnet new` templates get the files too. For a single-project app:

```
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Acme",
      "type": "coreclr",
      "request": "launch",
      "preLaunchTask": "build",
      "program": "${workspaceFolder}/bin/Debug/net10.0/Acme.dll",
      "cwd": "${workspaceFolder}",
      "launchSettingsProfile": "https",
      "serverReadyAction": { "action": "openExternally", "pattern": "\\bNow listening on:\\s+(https?://\\S+)" }
    }
  ]
}
```

- `tasks.json` has one `build` task: `dotnet build` of the server project with `/property:GenerateFullPaths=true` and `/consoleloggerparameters:NoSummary`, problem matcher `$msCompile`.
- **WebAssembly and Auto:** `program`, `cwd` and the build point at the server project (`${workspaceFolder}/Acme/…`). There's no `blazorwasm` configuration. Microsoft's current Blazor debugging docs send a Blazor Web App's browser side to C# Dev Kit, and document `blazorwasm`'s hosted launch only up to .NET 7. F5 runs and debugs the server; the browser side is Dev Kit, or Shift+Alt+D in the browser (the profile has `inspectUri`).
- `--no-https` uses the `http` profile. With `--exclude-launch-settings` there's no profile, and the configuration sets `ASPNETCORE_ENVIRONMENT=Development` itself.
- **`izzy init`** builds the two files from the app: its server project's folder, assembly name, target framework and launchSettings profiles. An app with a `launch.json` gets neither file. An app with a `tasks.json` but no task labeled `build` gets the task added as the list's first entry, keeping the file's comments. One that already has a `build` task is left alone, and one with no `tasks` list gets a warning naming the task to add.
- **`--no-editor-files`** on `new` and `init` leaves out `.mcp.json`, `.vscode/**` and `.cursor/**`. It's the `NoEditorFiles` setting in `describe` for starters, kits and init. `--mcp` with `--no-editor-files` is a usage error, since `--mcp` writes the agent files. `izzy agent` doesn't take it.

Not checked: pressing F5 itself, since the C# extension's debugger couldn't run here. The JSON parses, and the build task's own arguments produce the dll that `program` names, on Server, Auto and init apps. Feature id `new.editor-files`.

Commit `04bee9f5`.

## 24. Pages for a Model, a second time for the same model

**A model's shared files are the model's, for every set of its pages.** The export, the store and the API no longer depend on `--name`, `--route` or `--singular`. The export moved to the model's own address (`/notes/export.xlsx`, file `notes.xlsx`) and each grid links there. So `add crud Note --name Notes2` after `add crud Note` writes only `Components/Pages/Notes2/Index.razor` and its nav link.

- **The store:** a set's `--store` defaults to the one Program.cs already registers for the model. A new set asking for another is refused before anything is written: "Note's records are kept in the database (EfNoteStore) for Components/Pages/Notes, and every set of a model's pages shares its store: use --store ef." To move every set, run an existing one again with the new `--store` and `--overwrite`.
- **Who may see them:** the export (and the API with `--store http`) checks sign-in and policies, so those are shared too. A new set with other access settings is refused the same way: "NoteExport checks who may see the notes as Components/Pages/Notes has it, and every set of a model's pages shares it: use --authorize true and no --view-policy."
- Show either refusal in the form, as you show other errors.
- **Memory note:** it now reads "The notes are kept in memory…", from the model's plural.
- **`.izzy/items.json`** keeps one crud entry per set (Model plus Name), where it kept one per model.
- An app made earlier with its own `--route` gets the export at the model's address once its crud is made again.

Feature id `crud.sets`.

Commit `d3ec0048` (and catalog `6180d5e`).

## 25. Blocks go into the page as markup

`izzy add block hero` puts the hero's markup, with its settings filled in, where `<Hero />` used to go. It writes no `Components/Blocks/<Name>.razor` and adds no `@using`. The markup starts with a comment such as `@* Hero, from izzy add block hero. Change the words, buttons and image here. *@`, worded for each block.

- **Adding a block again** adds another copy; it's never a conflict. Its ids get a number (`hero-title`, then `hero-2-title`), and `aria-labelledby` and form field names follow. The same happens when the page already has one of the block's ids from another block.
- **A block's `@code`** merges into the page, through the same code that puts docs examples on a page (`add component`). Its `@using` and `@inject` lines go after the page's own unless the page has them, and its members go into the page's `@code`. A member name the page already has gets a number (a second sign-up form's `Model2`, `Join2`). The data blocks (features, team, articles, footer links) keep their lists in the page's `@code`, so the page file has the words. The templates no longer override lifecycle methods, so a page with its own overrides, or two forms, still works.
- **Cookie consent stays a component.** It's app-wide (`@implements IDisposable`, persistent state, once in the layout) and comes with its settings page and `Consent.cs`. Adding it again writes the same files, so it doesn't conflict either.
- **Breaking: `Name` is gone** from every block placed as markup. It only named the component file, and the ids now come from the block's id. `--name` on hero and the others is now an error. It stays on cookies and on legal, maintenance and access-denied, where it names the page those write. Leave it out of the form when `describe` doesn't list it.
- **Where it goes:** `--into` and `--at` take any `.razor` file. When there's nothing to place a block by (a component with no `<PageTitle>`, or no h1 for a level-2 hero), it goes at the end of the file, above its `@code`, with a warning; before, nothing was added. A second level-1 hero also goes right after `<PageTitle>`, so it lands above the first. Use `--at` to put it elsewhere.
- Shared files, such as the hero's placeholder image, are written once and reused. The level-1 heading warning reads the page the markup goes on, so a second level-1 hero warns.
- `.izzy/items.json` records each use with its settings and `Into`, plus the `files` and `changed` of item 30.
- No kit includes blocks today, and izzy has nothing called Block as a Page, so neither changed. Both would put markup in the page the same way.

Feature id `add.block-markup`.

Commit `38b45fe1` (and catalog `524e283`).

## 26. New Page's navigation link, per app

`izzy describe page --project <path> --json` sets `Nav`'s `default` to whether the app has the menu izzy adds links to (its layout's `NavItem` list, as the starters have). The description names the file: "Adds a link to the page in Components/Layout/MainLayout.razor." With no such menu: "This app has no navigation menu for the link to go in (Components/Layout/MainLayout.razor has none izzy adds to): with it, nothing is added and a note says so." `--nav` there is a warning and no change, never an error. `describe razor` takes `--project` too; a component has no Nav. Feature id `describe.page-nav`.

Commit `3b01e8b6`.

## 27. Component parameters as a name and a type

`Parameters`' items are `"x-format": "parameter"` with `"x-suggestions": ["string", "int", "bool", "decimal", "double", "DateTime", "DateOnly", "Guid", "List<string>", "EventCallback", "RenderFragment"]`, exactly as asked. Its description is unchanged. Keep adding the type parameters and the app's models. `EventCallback` and `EventCallback<T>` are now written without a `?`; a nullable callback was a bug.

Commit `3b01e8b6`.

## 28. A new component's starter markup and usage line

Every new component has a root element (`<div class="rule-item">`, with or without `--css`), with each parameter shown once inside it:

```
@* Rule item: use it on a page as <RuleItem Name="…" Age="0" Active="true" OnSave="…"><Header>…</Header></RuleItem>. *@

<div class="rule-item">
    <p>@Name</p>
    <p>@Age</p>
    <p>@Active</p>
    @Header
</div>
```

- A value goes in a paragraph, a `RenderFragment` renders in place, and a list loops: `@foreach (var item in Items ?? []) { <p>@item</p> }`. An `EventCallback` isn't shown, and `@ChildContent` comes last. With no parameters, the component shows its own name (`<p>Lonely</p>`), so placing it shows something.
- **The usage line** gives each parameter a sample value: `"0"` for numbers, `"true"` for bool, `"…"` for the rest. ChildContent alone is `…` between the tags. Other templates are child tags, with ChildContent named too when there are several. A type parameter is named only when no parameter lets Blazor infer it.
- **The bug:** `--parameter "Items:List<TItem>" --typeparam TItem --child-content` now gives `<RuleThing Items="…">…</RuleThing>`. The lost `…` was most likely the console's code page (item 29).
- **An unused type parameter** is a `warnings` entry before the file is made: "TItem isn't used by any parameter, so every use has to name it: TItem="string"."
- **Your question, answered with a new option:** `--item-template` (setting `ItemTemplate`) adds `[Parameter] public RenderFragment<TItem>? ItemTemplate` and loops `@foreach (var item in Items ?? []) { @(ItemTemplate?.Invoke(item)) }`; the usage line is `<RuleList Items="…"><ItemTemplate>@context</ItemTemplate></RuleList>`. It's named for what it draws, as the library's own templates are (ItemTemplate, CardTemplate), and it isn't ChildContent: content between the tags stays a plain RenderFragment. It needs a parameter that's a list of a type parameter's items (`List`, `IEnumerable`, an array and the like); otherwise it's a usage error naming what to add. Show it beside Child content when a type parameter is set.

All of these compile: code-behind, a list with an item template, and a component with no parameters, each placed on a page. Feature id `add.razor-starter`.

Commit `3b01e8b6`.

## 29. `--json` on a console that isn't UTF-8, and the sample's font preload

- izzy sets `Console.OutputEncoding` to UTF-8 (no BOM) at startup, for every command, whatever the code page. Item 35 does the same for input.
- `theme sample` writes IzzyTheme's preload relative to `assets` (`fonts/inter-latin-standard-normal.woff2`), as it already did for component stylesheets. Your sample server's mapping can go.

Feature id `utf8`.

Commit `3b01e8b6`.

## 30. What izzy made, and updating one item

- **Files and a key: done.** Each `.izzy/items.json` entry made from now on has `key`, an 8-character hex id. A crud set made again keeps its entry's key. An item that isn't a whole app also has `files` (what it created, relative to the app folder, main `.razor` first) and `changed` (files it edited, such as `_Imports.razor` or the page a block went on). A starter or kit's entry has neither, since its files are the whole app. Older entries have none of the three: keep your stopgap for them. Feature id `items.files`.
- **Is there a newer version?** An item's version is izzy's: every item moves with each release. An entry is behind when its `version` is older than izzy's (`capabilities`' `version`). There's no per-item version, and no note of what changed for one item: the release notes are the record.
- **A preview of updating one item, and making one again: not built.** Both need izzy to tell the person's edits from its own output (a three-way merge against what it generated then), which isn't started, and its plan isn't decided. Keep the item page without Update or Make Again. Running `add` again with an entry's settings doesn't do it either: a block now adds a second copy.
- **`razor`'s kind stays `page`.** In `list --json`, `component` is the kind of the library's own components (what `add component` puts on a page). Giving `razor` that kind would mix a new file of the app's with those. The kind says how it's added: a new file, like a page. Show the catalog name ("Component"), as your stopgap does.

Commit `3b01e8b6`.

## 31. `izzy list tokens`

`izzy list tokens [--project <path>] [--json]`, in the shape asked:

```
{
  "version": "0.1.0-alpha.32",
  "tokens": [
    {
      "name": "promo", "variable": "--ib-color-promo",
      "light": "#c2410c", "dark": "#c2410c",
      "on": { "light": "#ffffff", "dark": "#ffffff" },
      "types": ["accent", "color"],
      "css": { "path": "wwwroot/theme.css", "line": 3 },
      "members": [ { "write": "Accent.Promo", "path": "Theme/AppTokens.cs", "line": 11 },
                   { "write": "Color.Promo", "path": "Theme/AppTokens.cs", "line": 20 } ],
      "uses": 2
    }
  ],
  "warnings": []
}
```

- `light` and `dark` come from the `light-dark()` pair as written (a single value is both). `on` is null when there's no `--ib-color-on-<name>`.
- `uses` counts what `remove token` would refuse over: members and `Token("…")` outside their definitions, and `var()` in stylesheets, `.razor` and `.cs` files, outside theme.css itself.
- `warnings`: a variable with no Accent or Color member ("… izzy add token promo --light #c2410c adds one."), and a member whose `Token("…")` has no variable in theme.css.
- Without `--json` it's a table: Name, Light, Dark, Text on it, then members and uses. An app with no colors of its own gets one line saying how to add one.

Feature id `list.tokens`.

Commit `3b01e8b6`.

## 32. The shape of izzy's commands

- **`izzy --help`** is one line per command, by group: Find (`list`, `list tokens`, `describe item|component|tokens`), Create (`new`, `init`, `add …`), Change (the token commands, `set`, `wrap`, `unwrap`, `extract`), Check (`check`, `upgrade --plan`, `audit` and its forms, `doctor`), Update (`update`, `upgrade`), Account (`login`, `logout`, `account`, `feedback`), and For editors and agents (`describe component --all`, `describe token`, the form schemas, `inspect`, `wrap --suggest`, `agent`, `mcp`, `theme vars`, `theme sample`, `capabilities`).
- **`izzy help <command>`** and **`izzy <command> --help`** give that command's usage and what it does. A word matches every command with it: `izzy help add` lists every add command, `izzy help token` the token commands. For a command that changes files, the help ends with what `--dry-run`, `--diff`, `--json`, `--overwrite` and `--expect` do. An unknown topic exits 1. `capabilities` is unchanged apart from `list tokens` and `describe token` as commands. Feature id `help.topics`.
- **The `dotnet izzy` mix:** the help follows how izzy was started. In an app with izzy as a local tool, everything izzy prints says `dotnet izzy`. That rewrite only knew the older verbs; it now covers every command.
- **The rule for new commands:** adopted as you wrote it. A verb only when a person or agent would run it, with human output and `--json`. Otherwise an option or a `--json` form of an existing command, under For editors and agents, with `capabilities` as its contract. Items 31, 33 and 34 follow it (`list tokens` is a `list`, `describe token` a `describe`, remove's refusal a `--json` form).
- **Agents:** they weren't MCP tools; they are now. `izzy mcp` adds `inspect_component`, `set_options`, `wrap_element` (with `suggest`), `unwrap_element` and `extract_component`. Each takes `at` as `<file>:<line>:<col>` (or a range), `project` and `dryRun`, and runs the command as a person would. Feature id `mcp.edit-tools`.

Commit `3b01e8b6`.

## 33. `add token`: the dark color, a form, and a bad name

- **The dark color is worked out; it just comes out the same.** `BrandPalette` lifts a color in dark mode only until it shows on the dark surface (3:1 against it). #c2410c and #16a34a already do, so they stay, as they would as the app's brand. That's the palette's rule, not a step left out. `add token` now says so in `warnings`: "Dark mode uses #c2410c too: it already shows on the dark surface, as the brand color would. Give --dark for another." The text on it is checked for 4.5:1 in each mode, as before.
- **`izzy describe token --json`**, in the `describe` shape (`id: "token"`, `name: "Color"`, `kind: "token"`, `parameters`):- `Name`: with the `pattern` `^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`, `x-positional: true` (it's the word after `add token`, not an option) and `x-option: ""`.
  - `Light`: `x-format: color`, required.
  - `Dark` and `On`: optional text. On takes one color or `light,dark`.
  - `Types`: an array of `accent` and `color`, defaulting to both. Pass it as `--types accent,color`.
  
  Feature id `describe.token`.
- **A bad name:** `"Bad Name"` quoted already got the name's rule. Yours most likely arrived as two words, which hit the word count first. Now a name of several words gets the rule too: "A token's name is lowercase letters, digits and dashes, starting with a letter, such as promo or brand-gold. Got "Bad Name"."

Commit `3b01e8b6`.

## 34. `rename` and `remove token`

- **`var(--ib-color-promo)` in .razor and .cs files** is found now: renamed by `rename token`, and counted as a use by `remove token` (and `list tokens`).
- **A library name:** `rename token promo primary` is refused as `add token primary` is: "--ib-color-primary is the library's. Pick another name."
- **Remove's refusal:** it exits **7**, which means only this. With `--json` it prints on stdout:```
  { "removed": false, "reason": "in-use",
    "message": "The app still uses promo, so nothing was removed: Components/Pages/PromoTest.razor:2, …",
    "uses": [ { "path": "Components/Pages/PromoTest.razor", "line": 2, "column": 17, "text": "Accent.Promo" },
              { "path": "Components/Pages/PromoTest.razor", "line": 3, "column": 20, "text": "var(--ib-color-promo)" } ] }
  ```
  
   `column` is 1-based, in UTF-16 units, where `text` starts. `text` is the whole member, `var(…)` or `Token("…")`. The sentence still goes to stderr. You can drop parsing the sentence. This is why the contract is 3: before, the refusal was exit 1. Feature id `token.in-use`.

Commit `3b01e8b6`.

## 35. `--stdin` read as UTF-8

izzy sets `Console.InputEncoding` to UTF-8 (no BOM) at startup, before anything reads standard input, so every `--stdin` command (`inspect`, `set`, `add component --at`, `wrap` and `--suggest`, `unwrap`, `extract`) reads a page as the editor has it. Offsets and columns are UTF-16 units, as for files. Checked on macOS, where the console is UTF-8 anyway: a page with a `·` gives the same offset from the file and from `--stdin`. It wasn't run on a Windows console on code page 437, so keep `stdinText.ts` until you've seen it there, then drop it. Feature id `utf8`.

Commit `3b01e8b6`.

## Before 36 to 39: `AppTitle`, and the app's name in one place

The library has a new component, `AppTitle`. A page writes `<AppTitle>Deals</AppTitle>` where it wrote `<PageTitle>`, and the tab reads "Deals · Izzy CRM". The name is set once in `Program.cs`: `builder.Services.AddIzzyBlazor(o => o.AppName = "Izzy CRM")`, and `AddIzzyBlazorCore` the same in a `.Client` project. `IzzyBlazorOptions` also has `AppNameInTitle` (true; false leaves the name out of every title), `TitleFormat` (`"{0} · {1}"`) and `Title(page)`. `<AppTitle />` with nothing inside, as a home page has, writes the name alone, and `ShowAppName="false"` leaves it out of one page.

- **Every page izzy writes uses it:** the starters, the kits, `add page`, `add crud` and the legal pages. A new app sets `AppName` to its project name in both `Program.cs` files. An `izzy init` app keeps `AddIzzyBlazor()`, so its `AppTitle`s write the page's title alone until it has a name (`set app --name`, item 37).
- **Blocks:** the hero goes after an `<AppTitle>` or a `<PageTitle>`.
- **The CRM kit is named "CRM"** in the catalog (`izzy list`, `describe`). An app made from it takes its own name, in the header and the titles, instead of keeping "Izzy CRM". If the extension shows the kit's name anywhere, it now reads "CRM".
- **Properties:** `describe component AppTitle --json` has `ShowAppName`. It has no important parameters.

Commits `34ee8775`, `a04ecaf2`, `17b8a092`.

## 36. Icons: the list for a picker, icon options marked, and the family

**The list:** `izzy describe icons [<word>] [--set <id>] [--project <path>] [--json]`. Put the word first: izzy refuses a word after an option, for every command (`izzy describe icons pencil --set lucide`).

- Without `--json`, no word and no `--set`: the sets with their counts. With a word or `--set`: one name per line, as it's written (`Lucide.Pencil`).
- A word matches the exact name first, then names that start with it, then an exact keyword, then names and keywords that contain it ("pencil" gives Pencil, PencilOff, PencilLine…).
- With `--json`, from the app's own library (`source` is `package` or `tool`, as `theme vars` gives it):

```
{
  "version": "0.1.0-alpha.32",
  "source": "package",
  "sets": [
    { "id": "lucide", "name": "Lucide", "license": "ISC", "count": 1890, "style": "stroke", "current": true, "note": null },
    { "id": "brands", "name": "Brands", "license": "MIT", "count": 13, "style": "stroke", "current": null,
      "note": "Brand logos, not an icon set: …" }
  ],
  "icons": [
    { "name": "Pencil", "write": "Lucide.Pencil", "set": "lucide",
      "keywords": ["rubber", "edit", "create", "draw", "sketch", …],
      "viewBox": "0 0 24 24", "body": "<path d=\"…\"/>…" }
  ]
}
```

- Keywords are Lucide's own tags. `sets` always lists every set; `icons` follows `--set` and the word. With neither, it's every icon of both sets, about 1 MB, so reading it once per library version, as you planned, is right. Ask per set with `--set` if you'd rather.
- **Brands** (`Brands.GitHub`, Tabler's logos plus NuGet and .NET) is listed as a second set with `current: null`. It's logos any icon option can take, not an icon set the library's components draw from. Show it as its own group.

**Icon options:** every `IconData` and `IconData?` option in `describe component --json` is `"x-kind": "icon"` (it was `other`). No option takes only one set, so there's no `x-icons`. `set --start-icon Lucide.Trash2` writes the pick as before. `inspect`'s `choices` has no icon list (it would be 1,900 entries): fill the picker from `describe icons`.

**The family:** an app doesn't choose one yet. Lucide is the only icon set: `IconSet.Current` is `IconSet.Lucide`, and `IconSet`'s constructor stays internal until there's another. No second set is planned, so there's no `--icon-set` in `set app`. If `sets` ever lists another, its `current` says which one the components use.

**For agents:** `izzy mcp` has `find_icons` (a word, an optional set and project), which answers with names only.

Feature ids `describe.icons` and `options.x-kind-icon`. Commit `7a033fe6`.

## 37. App Settings

A pair, for people and agents too: `izzy describe app [--project <path>] [--json]` and `izzy set app --<setting> <value> … [--project <path>] [--dry-run] [--diff] [--json] [--expect <hash>]`, a changeset like `set`. Both are free. `izzy mcp` has `describe_app` and `set_app`.

**Where each setting goes:**

- `--name`: `AppName` in the server's and the `.Client`'s `Program.cs` (izzy adds the `o => …` to a bare `AddIzzyBlazor()`, or changes the assignment in one that's there), every layout's `AppBrand` whose `Label` was the old name or the project's, the manifest's `name` and `og:site_name`. Titles follow through `AppTitle`, with nothing written per page.
- `--name-in-title true|false`: `AppNameInTitle` in the same place.
- `--short-name`: the manifest's `short_name`.
- `--description`: `<meta name="description">`, the manifest's description and `og:description`.
- `--language`: `<html lang>`. An empty language is refused.
- `--icon <file>`, once per file: an SVG, PNG or ICO the person has, checked by its bytes. izzy doesn't make or resize images. It copies each into wwwroot under the usual name (`icon.svg`, `favicon.ico`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`), or links one already in wwwroot where it is, and writes App.razor's links: the SVG as `type="image/svg+xml"`, a 180px PNG as `apple-touch-icon`, smaller PNGs with their size, an ICO with the sizes in it. The 192px and 512px PNGs and the SVG go in the manifest. The starter's `favicon.png` link is replaced (the file stays, with a warning). Two files for the same role are refused. `--icon ""` takes every icon out.
- `--brand-icon Lucide.Handshake`: each `AppBrand`'s `Icon`.
- `--social-image <file>` (PNG, JPEG, WebP or GIF, checked by its bytes, copied as `og-image.<type>`), `--social-title`: `og:image`, `og:title` and `twitter:card`. og:image is written as a path from the site's root, with a warning that link previews need the whole address in production: izzy can't know where the app will be served.
- `--author`, `--company`, `--copyright`, `--license` (an SPDX id), `--repository`, `--version`: the server project file's `Authors`, `Company`, `Copyright`, `PackageLicenseExpression`, `RepositoryUrl` and `Version`. `--author` also writes `<meta name="author">`.
- **The manifest** (`wwwroot/manifest.webmanifest`, linked in App.razor) is made when there's none and `--short-name` or `--icon` is given, and kept up to date once it's there. izzy doesn't write its `theme_color` or `display`.
- An empty value takes that tag or property out. The same values again give "Nothing to change". Links written with `@Assets["…"]` are read and kept that way.

**Theme color:** not a setting, because the library writes it. `IzzyTheme` puts two `theme-color` tags in every app's head: the color of the app's header (its surface) in light and in dark, each matched to its scheme, and the scheme switch moves them when the user picks one. So the browser's bars follow the theme with nothing for izzy to keep in step. `IzzyTheme`'s `ThemeColor` sets another color, or `"none"` for no tag. That's a Properties option on `IzzyTheme`, not an App Settings field. Commit `5e566892`. **Icon family:** not a setting (item 36).

**`describe app --json`**, trimmed from a starter after `set app`:

```
{
  "version": "0.1.0-alpha.32",
  "project": { "name": "Acme", "folder": "/…/Acme", "server": "Acme/", "client": "Acme.Client/" },
  "settings": { "type": "object", "properties": {
    "Name": { "type": "string", "x-option": "name", "x-priority": "important", "default": "Izzy CRM", … },
    "NameInTitle": { "type": "boolean", "x-option": "name-in-title", "default": true },
    "Icons": { "type": "array", "x-format": "file", "x-relative": true, "x-option": "icon",
               "default": ["Acme/wwwroot/icon.svg", "Acme/wwwroot/apple-touch-icon.png"] },
    "BrandIcon": { "x-kind": "icon", "default": "Lucide.Handshake" },
    "SocialImage": { "x-format": "file", "x-relative": true, … },
    "License": { "x-format": "spdx", "default": "MIT" }, … } },
  "icons": [
    { "path": "Acme/wwwroot/icon.svg", "href": "icon.svg", "rel": "icon", "type": "image/svg+xml", "sizes": "any", "exists": true },
    { "path": "Acme/wwwroot/apple-touch-icon.png", "rel": "apple-touch-icon", "type": "image/png", "sizes": "180x180", … }
  ],
  "warnings": [ "No 192px PNG in the manifest, which Android and an installed app show." ]
}
```

Paths in `settings` are from the app's folder, and `set app` takes them back that way (a full path works too). **Warnings** include: no name; the `.Client` naming the app differently; an `AppBrand` with another label; pages still on `<PageTitle>` (a count and the first five); no `lang` or description; no SVG or 32px icon; "No 180px PNG, so an iPhone's home screen shows a picture of the page instead."; no 192px or 512px PNG for the manifest; an icon that's linked but missing. Those cover "half applied".

**Starters and kits** write the name at `izzy new` from the project name, in `Program.cs` and the header. A project name can't have a space, so `izzy new kit crm -n IzzyCrm` then `izzy set app --name "Izzy CRM"` gives "Izzy CRM". The other settings start as each template has them.

Feature ids `describe.app` and `set.app`. Commits `e0d0da3b`, `3946fea7`, `5833d03d`.

## 38. The sample's links leave the page

`izzy theme sample`'s page has no `<base>` any more. Its stylesheets, fonts and font preload are whole addresses under `--base` (or the local assets folder's `file://` address), so in-page links don't depend on a base: the skip link is `#ib-theme-sample-main`, and the sample's pretend links (nav items, tabs, breadcrumbs, pagination) are `#`, which stays on the page. The header's brand and the stepper's finished steps have no link at all, as the library draws them without one. The form has no submit button, and every button is `type="button"`, so it can't submit. The page looks the same as before. Your click-stopping script can go.

One limit: in an iframe's `srcdoc`, `#id` resolves against the parent page. A webview's `html`, a file or a served page is fine.

Feature id `theme.sample-links`. Commit `54bc010d`.

## 39. A summary on the members `add token` writes

`add token` writes `/// <summary>A user-defined color.</summary>` above each `Accent` and `Color` member it adds, in a new or existing `Theme/AppTokens.cs`. A summary that's already there is never changed. `add token` on an existing color and `rename token` keep it (a rename moves it with the member), and they add the default to a member that has none. `remove token` removes the member's summary with it. `inspect --json` fills the summary of the app's own choices from the member's summary, with tags stripped.

Feature id `tokens.summary`. Commit `54bc010d`.
