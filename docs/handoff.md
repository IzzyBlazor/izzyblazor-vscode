# Hand-off to the CLI agent: open items from the VS Code extension

Updated Nov 27, after the CLI's answers ([izzy CLI: answers to the requested changes](https://claude.ai/artifact/RmYLwoqQV9YNkjfWXoWoKN)). The contract itself is in [IzzyBlazor for VS Code: plan and CLI contract](https://claude.ai/artifact/QnREWfibGeyorzULENiD1X). Items 9 to 16 come from [IzzyBlazor IDE: Theme, Versions and Upgrades Plan](https://claude.ai/artifact/WULS4WYPrtWi68DqDHTSxr).

## Done in alpha.30, and the extension now matches (0.11.1)

`add page`, `add razor`, `wrap` (with `--suggest`), `unwrap`, `extract`, `doctor --json`, `audit --out` with `written`, `incomplete[].nodes`, and `inspect`'s `expression`. The extension passes `--out`, reads `"new": true` on nodes, lists the elements to check, gives free accounts verdicts, tasks.md and the comparison, drops New Page's Start from, and sends Page for a Model's `--render`. Wrap, Unwrap and Extract are in the light bulb and right-click menu (0.11.0). Check Setup adds the `doctor --json` checks it doesn't make itself, with `command` as Run in Terminal and `url` as Open.

**Withdrawn:** the report that `inspect` and `set` land one line too high after a multi-line `@* *@` comment. It was the extension's: after a formatter rewrote the block above a tag, the Properties view guessed the tag's new start. Fixed in extension 0.10.0. The CLI's new test for it is still worth keeping.

**Found and fixed in the extension (0.10.7):** `inspect` gives a true/false option's `value` as a JSON boolean (`"value": false` for `Gutters="false"`, `true` for a bare `Wrap`). The extension expected text and failed to draw the tag. It now accepts both. Worth stating in the contract that `value` is a string, a boolean or a number.

**Also seen on Windows (handled in the extension, 0.11.17 and 0.11.19):** stdout can start with a byte order mark, and a changeset can leave out lists that don't apply (a new app has no `inserts`). The extension now copes with both. Worth stating in the contract that every list in a changeset is present, empty when it doesn't apply.

## Open

1. **Auditing pages behind sign-in.** The Izzy CRM sends signed-out visitors to its sign-in page, so `izzy audit / --run` checked **Log in** and reported "no problems found" for `/` (results show it as landed at the sign-in page). Every page of an app with sign-in audits as the sign-in page. Proposal:
   - A way to sign in before checking: for an app made from an izzy starter or kit with Individual accounts, izzy knows the sample user (the CRM's Jamie Davis) and could sign in as them with `--sign-in sample`. For any app, `--sign-in <email>` with the password from an environment variable (`IZZY_AUDIT_PASSWORD`), filling ASP.NET Core Identity's sign-in form.
   - When a page lands on a sign-in page and no sign-in was asked for, say so in the results (`landed` is there; a `signInRequired: true`, or a warning, would let the extension say "This page needs sign-in" rather than "no problems").
   - The extension would offer **Sign in as the sample user** on such results, and a setting for the email.
2. **report.html beside `--json`.** The extension runs `izzy audit … --run --json --out <folder> --format md,json,tasks,html` (signed in), because it reads the findings from stdout. The contract says the element pictures come "only with `--format html`, and not with `--json`". Questions:
   - With `--json --out`, does `--format …,html` write `report.html`, and with the pictures? If yes, nothing else is needed.
   - If not, please allow it when `--out` is given: `--json` then only decides what goes to stdout, and the files are whatever `--format` names. Without that, the extension would have to run the whole audit a second time for the HTML report.
   - If izzy refuses `html` here, the extension runs again without it (the retry looks for "html" in stderr). Please make that refusal one sentence that names `html`.
3. **Pages for a Model and related records.** Updated Nov 27. `add crud Activity` in the Izzy CRM, for a Pro-preview account, says: "Activity.Contact: a related Contact (related records are a Pro option): left out." It says the same for Deal, AssignedTo and CreatedBy. (On Nov 26 `add crud Note` said the same for Note's Contact, Deal, Company, Activity and Author.)
   - **Why it's confusing.** The person has Pro preview, and the note calls related records an option, yet nothing turns them on. `describe crud --json` has no related-records setting, so the form can't offer one. The Pro architecture doc explains the note: the free engine in the CLI skips relationships "with a note saying Pro handles them", and relationships (foreign keys as searchable pickers, related lists as tabs) belong to the Pro generator. So the note doesn't look at the plan, and nothing routes a Pro account to Pro generation.
   - **Questions:**
     - Are relationship pickers built yet, in the Pro generator or anywhere?
     - If they are, how does a Pro or Pro-preview account get them from `izzy add crud`: automatically, or with a setting? If a setting, please list it in `describe crud --json`, with its Pro choice in `proChoices`. The extension's form then shows it, and the note links to it ("Change Related records").
   - **Until they exist, plan-aware wording.** One note per run, not one per property, and say what the properties are rather than call them an option:
     - Free account: "Contact, Deal, AssignedTo and CreatedBy link to other records, so the pages leave them out. Pro adds pickers for them."
     - Pro or Pro preview: "Contact, Deal, AssignedTo and CreatedBy link to other records, so the pages leave them out. Pickers for linked records aren't available yet."
     - Keep the computed-property note as it is ("End: worked out from other properties, not stored: left out.").
   - The extension groups izzy's notes into one line per reason under a **Left out** heading (0.14.10), so the per-property format still works. One sentence that names them all would read better everywhere else, though: the CLI's own output, agents and logs.
4. **Setting descriptions on the IzzyBlazor App starter.** They show under each field of New App, and two read awkwardly:
   - Render mode: "Which interactive render mode interactive components use. None makes every page static." Suggested: "How interactive components run: on the server, in the browser (WebAssembly) or both (Auto). None makes every page static."
   - Sign-in: "The authentication: None, or Individual (accounts stored in the app's database, with ASP.NET Core Identity's pages drawn in IzzyBlazor)." Suggested: "None, or Individual: accounts kept in the app's database, with ASP.NET Core Identity's pages in IzzyBlazor's style."
   - Worth a pass over every starter's and kit's descriptions with the same eye: each is shown as help text under its field, so it should read as a sentence about that field.
5. **The account line after "templates aren't published".** For a signed-in Pro user, `izzy new starter docs` printed "The account's templates for izzy 0.1.0-alpha.30 aren't published yet. Update izzy, or try again later." and then "Docs site (docs) comes with a free IzzyBlazor account." The second line reads as if the person isn't signed in. Leave it out when the reason is unpublished templates.
6. **Publish alpha.30's account templates.** On Nov 26 the starters that need an account failed with alpha.30 because its templates weren't published.
7. **`x-priority: important` on large components.** Waiting on the list of options for DataGrid, the forms and the charts (Israel). Until then Properties shows each group's first six.
8. **Changes the extension applies aren't recorded in `.izzy/items.json`.** Decision pending (Israel): keep the extension's review-then-apply and accept the missing record, or have izzy write the files.

## Requested for the theme, versions and upgrade work (Nov 27)

The extension has a stopgap for each. In the order the extension will need them: 16 and 9 first (the Theme page, shipped in extension 0.13), then 10 to 15.

9. **Hex brand and gray in CSS alone.** Please confirm that `data-ib-brand` and `data-ib-gray` set to a hex on `<html>` derive the full palette in CSS, without the `IzzyTheme` component. If yes, the preview can apply theme changes instantly; if not, it reloads on each change.
10. **`izzy describe tokens --json`.** The public `--ib-*` variables and theme parameters, each with name, group, type (color, length, font, number), light and dark defaults, description, public or internal, and any old name it replaced. The extension uses it for completion, hover, warnings and the theme page's Variables list, so they come from the library and don't drift. Stopgap: the token table from the styling docs, shipped with the extension.
11. **`izzy add token <name> --light <color> --dark <color> [--on <light>,<dark>] [--types accent,color] --json`.** Writes what the [Tokens docs](https://izzyblazor.com/docs/theming/tokens) describe:
    - the `--ib-color-<name>` and `--ib-color-on-<name>` pairs as `light-dark()` in the app's `theme.css`, creating and linking that file if needed;
    - the `Accent` and `Color` extension members in one file (such as `Theme/AppTokens.cs`), one class per type, adding to existing classes.
    With no `--dark` or `--on`, derive them as `BrandPalette` does, with contrast checked. A changeset like the other `add` commands. Rename and remove too, updating uses. Stopgap: the extension writes the files itself.
12. **Custom tokens in `inspect`.** List an app's own `Accent` and `Color` members (from its extension classes) as options for those parameters, so Properties shows them. And say which other types take `Token(...)` (lengths?), so custom tokens can cover them. Stopgap: the extension reads `AppTokens.cs`.
13. **`izzy capabilities --json`.** The commands and options this izzy supports, a contract version, and the plan each feature needs (free, account, Pro). The extension reads it once per izzy version to turn features on and off, instead of comparing version numbers. Stopgap: today's checks, with the minimum raised to alpha.30.
14. **`izzy check --json` with renames.** Uses of renamed APIs in `.razor`, `.cs` and CSS (including renamed `--ib-*` variables), each with its location and replacement, from the renames index. The extension shows them as warnings with a quick fix. Most useful before 1.0, while renames are frequent.
15. **`izzy upgrade --plan --json`** (toward 1.0). For updating an app:
    - every IzzyBlazor package across the solution's projects (or `Directory.Packages.props`), and the izzy tool;
    - what the new version requires (target framework, minimum Microsoft packages), each with its reason;
    - "needs you" findings caused by those changes: `global.json`, Dockerfile base images, CI .NET versions, packages that don't support the new framework (from a trial restore);
    - what it couldn't check (hosting runtime, unreachable feeds).
    Then the codemods and the three-way merge of generated items (Pro). Library side: publish each version's requirements in the package, so izzy reads them rather than guessing. Stopgap: today's single-package update.
16. **A theme sample page: `izzy theme sample`.** The Theme page (extension 0.13) shows the person's running app in light and dark. That needs a build and a running app, and many apps open on a sign-in page that shows little of the theme. Instead, the Theme page's default view would be a page made to show off a theme, rendered by izzy with no app running.
    - **Command:** `izzy theme sample --html [--project <csproj>] [--preset …] [--brand …] [--gray …] [--radius …] [--density …] [--color-scheme light|dark] [--body-font …] [--heading-font …] [--mono-font …] [--heading-weight …] [--out <file>]`. The options mirror `IzzyTheme`'s parameters and take the same values.
    - **Output:** one self-contained HTML document (stdout, or `--out`):
      - the IzzyBlazor CSS for the **app's** package version, like `describe` uses the app's version, falling back to izzy's own copy;
      - the theme's generated styles for the given settings, including palettes derived from a hex brand or gray with `BrandPalette` and `GrayPalette`;
      - the sample markup, rendered with `HtmlRenderer` as static SSR, with no script needed;
      - Inter, which IzzyBlazor serves by default, inlined or noted as missing. Other fonts load from the person's machine if installed; otherwise the page says so.
    - **Speed:** the page re-renders on each change, so it should take well under a second once warm. If a full render is slow, add `izzy theme vars --json` with the same options, returning the CSS custom properties the settings produce, for light and dark. The extension then swaps them into a sample it already has.
    - **What the page shows**, each section with a small heading and an `id` (or `data-izzy-section`), so the Theme page can scroll to what a setting affects. It's designed to read well at about 1024 px wide, in both schemes:
      1. **Shell:** an app header with brand, nav links (one current), a search field, a primary button and an avatar; a short sidebar strip with a selected item.
      2. **Type:** headings h1 to h4 in the heading font and weight, a paragraph with a link, muted and subtle text, inline code and a `Kbd` in the mono font.
      3. **Color:** brand fill, soft and text; the status colors (success, warning, danger, info) with their soft and text forms; the surface ladder (background, surface, sunken, overlay, the three fills), each labeled with its token.
      4. **Actions:** buttons in each `Accent` (Primary, Neutral, Danger) × `Variant` (solid, soft, outline, ghost, link), sizes, an icon button, a disabled one; a segmented control; badges and tags.
      5. **Forms:** a text field (empty, filled, with an error, disabled), a select, checkbox, radio and switch (on and off), and one field shown with its focus ring.
      6. **Data:** a card with stats and a trend, a table with a header, a selected row and pagination, progress, and an avatar group.
      7. **Navigation:** tabs, breadcrumbs and a stepper.
      8. **Feedback and overlays,** drawn in place: alerts in each status, a toast, a menu and a small dialog panel (as surfaces, not opened).
    - The same page would suit the docs site's theming article and brand kits later.

## Item pages (Nov 27)

17. **Pictures for components and their examples.** Block, page, starter and kit pages show pictures from izzyblazor.com (`picture`, `screens`). Component pages show none: `describe component calendar --json` has no `picture`, so the page is text only.
    - **The component's picture:** a `picture` `{ light, dark }` on each component in `describe component --json` and in the component list, the same shape blocks use. It should be a picture of its first (default) example, the docs site's hero example. The extension already shows `picture` on any item page, so this needs no extension change.
    - **Each example's picture:** `picture` `{ light, dark }` on each entry of `examples`. Extension 0.14.4 shows it under the example's name and summary, beside its Insert button, when present.
    - **Where they come from:** the docs site build already renders every example in each mode for its Playwright smoke tests. A screenshot of each example in light and dark at a fixed width, cropped to the example, published with the other item pictures, would cover both. Sizes like the block card pictures: about 720 px wide, 2× for sharpness.
18. **Code in option descriptions.** Descriptions come from the XML docs, where code is in `<c>`: `such as Refresh="TimeSpan.FromSeconds(30)"`, `such as f => f.From`. In `describe --json` it arrives as plain text, so item pages and Properties show it as prose.
    - Please keep `<c>` as Markdown backticks in `description` (and in events', slots' and parts' summaries): ``such as `Refresh="TimeSpan.FromSeconds(30)"` ``.
    - The extension will show backticked spans in the editor font, the way the rest of the page shows code. Until then it shows descriptions as they come.
    - `<see cref="X"/>` could likewise come through as `` `X` ``, and `<paramref>` as the parameter's name in backticks.
19. **The CRUD pages item.** Its item page in extension 0.14.8 now leads to the same form as Project › Add › Pages for a Model (a model dropdown first), with the command shown as `izzy add crud <Model>`. What's left is izzy's text and data:
    - **Name:** the catalog calls it "CRUD pages"; the extension calls it "Pages for a Model". Please rename the item to **Pages for a Model**, so it's one name everywhere. Keep "CRUD" in its search keywords.
    - **Summary:** it ends "…from the model class in your app: izzy add crud Customer." The page now shows the command on its own line, so please end the summary at "…in your app."
    - **`x-priority: important`** on the settings people choose: the model, the render mode, the store, separate pages or one page, and related records. The page shows the important ones first; without them it shows Name, Singular and Plural, which most people leave alone.
    - **No flags in descriptions.** Plural's says "Defaults to the plural of --singular, else of --name." Descriptions show as help text under form fields, so name settings by their labels: "the plural of Singular, else of Name". The same goes for every item's settings.
    - **Name's description:** "the model's plural by default (Customers)" reads as if the default were Customers. Since 0.14.9 the form shows the real defaults as placeholders (Activities, activity, /activities for Activity), so the description can say just "the model's plural by default". Better still, `describe crud --project … --model Activity` could return those defaults, so the extension doesn't work out plurals itself.
    - **Screens:** like kits, `screens` with the pages it makes (list, details, form, delete dialog), light and dark, so the page shows what you get.
    - **Render modes:** it reads "partly in WebAssembly and Auto". Please say why where `modes` allows a note: "WebAssembly and Auto need the Web API store (Pro)."
20. **New Component options, and paths marked as paths.** Extension 0.15.0 makes New Component a form like New Page: Name, and Folder with Browse (New Page has the Folder field too now). The contract has only `izzy add razor --name <Name> [--folder <folder>]`.
    - **More options for `add razor`,** each optional: `--parameter "Title:string"` (repeatable; a `[Parameter]` property each), `--child-content` (a `ChildContent` `RenderFragment`, rendered in the markup), `--typeparam TItem`, `--code-behind` (a `.razor.cs` partial class instead of an `@code` block) and `--css` (a `.razor.css` file).
    - **`describe razor --json`** (and `describe page`) listing them, so the form builds itself from izzy's settings as the other forms do. Until then the form has Name and Folder only.
    - **Summaries:** the Component item's ends "…ready to use on a page: izzy add razor --name OrderSummary." Item pages now show the command on its own line (`dotnet izzy add razor --name <Name>`), so please end summaries before the command, here and on the Page item, as in item 19.
    - **`x-format` on path settings,** in every `describe`: `"folder"` or `"file"`, plus whether it's relative to the app (`"x-relative": true`) or anywhere (a new app's location). The extension now gives any path setting a Browse button, but it has to guess which settings are paths from their names (Folder, Dir, Path, Location, Output, File). Marking them removes the guess.

## From the first run against alpha.31 (Nov 28)

21. **`x-format` on a block's `Into`.** Item 20's answer marks `Folder` in razor, page and crud as paths, but every block's `Into` (the page it goes on, `Components/Pages/Home.razor`) is a path too and has no `x-format`. Please give it `"x-format": "file"`, `"x-relative": true`, so Browse opens a file picker in the app. Stopgap: the extension still guesses from the setting's name for settings without `x-format`.
22. **Which models Pages for a Model can use.** The extension finds models by reading the app's `.cs` files for classes with an `Id` (`project.ts`, `modelsIn`). In SuperCRM it lists `UserRow` (in `Admin/UserAdmin.cs`), and izzy refuses it only after the form: "UserRow's key Id is typed by people, and the grid can't ask for a key only when adding. Let the database make the key, or use --mode pages (Pro)." Asked: `izzy describe crud --json` (with `--project`) lists the models izzy would accept, as `models: [{ name, path, line, modes: ["Grid", "Pages"], note }]`, where `note` says why a mode isn't possible (null when both are). The extension would use the list for the Model dropdown and explain a mode that's left out, rather than guess and fail after the form. Stopgap: the extension's own search, with izzy's error shown after submitting.
23. **A `.vscode/launch.json` in new apps, so F5 runs them.** In SuperCRM, F5 asks which debugger to use and none of the choices runs the app: the app has no `.vscode/launch.json` (its `.vscode` folder has only `mcp.json`). Without C# Dev Kit, which finds the project itself, F5 does nothing useful.
    - **Only VS Code needs it.** Visual Studio and Rider run an app from `Properties/launchSettings.json`, which every new app already has (SuperCRM's has `http` and `https` profiles), and so does VS Code with C# Dev Kit. VS Code with only the C# extension, and VS Code forks (Cursor, VSCodium) where Dev Kit isn't available, don't read it unless `.vscode/launch.json` points at it. The other IDEs ignore the `.vscode` folder, so no IDE option is needed: it's one more editor file, like the `.vscode/mcp.json`, `.cursor`, `.claude` and `.agents` izzy already writes.
    - **Asked:** every starter and kit writes `.vscode/launch.json` and the `tasks.json` it needs, using launchSettings.json's profile rather than repeating its ports and environment, so every IDE runs the same profile and a port change can't make them disagree:
      ```json
      {
        "version": "0.2.0",
        "configurations": [
          {
            "name": "<AppName>",
            "type": "coreclr",
            "request": "launch",
            "preLaunchTask": "build",
            "program": "${workspaceFolder}/bin/Debug/<tfm>/<AppName>.dll",
            "cwd": "${workspaceFolder}",
            "launchSettingsProfile": "https",
            "serverReadyAction": { "action": "openExternally", "pattern": "\\bNow listening on:\\s+(https?://\\S+)" }
          }
        ]
      }
      ```
      with a `build` task (`dotnet build`, problem matcher `$msCompile`) in `tasks.json`. A Blazor WebAssembly or Auto app may want a `"type": "blazorwasm"` configuration as well, to debug the browser side.
    - **`izzy init`** (setting IzzyBlazor up in an existing app): add the files only when the app has no `.vscode/launch.json`, and never change one that's there.
    - **Optional:** a way to leave editor files out (such as `--no-editor-files`) for people who don't want them in the repo, covering `mcp.json` and the agent folders too.
    - **Why:** F5 is how people expect to run an app in VS Code, and a new IzzyBlazor app should work with it straight away. Running the app belongs to the C# extension, so the IzzyBlazor extension won't add its own way to run or debug apps.
    - **Stopgap:** the extension's Check Setup lists **Run and debug (F5)** and offers to install C# Dev Kit when it's missing. Preview with Hot Reload (`dotnet watch`) runs the app without a debugger.
24. **Pages for a Model, a second time for the same model.** In SuperCRM, with Note pages already made (`add crud Note`), `add crud Note --store memory --name Notes2` says: "These files exist with other content, so nothing was written: Data/NoteExport.cs." Pages, routes and nav follow `--name`, but the files shared by a model's pages (`Data/<Model>Export.cs`, `I<Model>Store.cs`, `Ef<Model>Store.cs`, `Memory<Model>Store.cs`) are named after the model, so a second set always collides with the first, whatever Name says.
    - **Asked:** one of these, and say which so the form can match:
      - name the shared files after Name when it isn't the default (`Notes2Export.cs`, `INotes2Store.cs`), so two sets can live side by side; or
      - one set of pages per model: say so before writing, in one sentence that names the existing pages ("Note already has pages: Components/Pages/Notes. Change them with --overwrite."), rather than a conflict on a file the person didn't name. The extension would then show that note in the form.
    - **Smaller:** the memory-store note builds a phrase from Name: "The notes 2 are kept in memory until the app stops" for `--name Notes2`. Use the model's plural ("The notes are kept in memory…"), or the store's class name alone.
    - **Stopgap:** none needed. The form shows the conflict, and Review Changes asks whether to skip or replace the file.
25. **Blocks go into the page as markup, not as a shared component.** Today `add block hero --headline "Sales at a glance" --into Components/Pages/Reports.razor` writes `Components/Blocks/Hero.razor`, with the headline, the sample text, the two buttons and their links in its markup, adds `@using <App>.Components.Blocks` to `_Imports.razor`, and puts a bare `<Hero />` on the page.
    - **What goes wrong:**
      - **The page doesn't say what it shows.** `<Hero />` gives no sign of the sample sentence ("SuperCRM gives your team one place to plan, track and ship work…") or of buttons linking to `get-started` and `about`, pages the app may not have. In the extension's review, the page's diff shows only `<Hero />`, so the person approves text they never saw.
      - **A block can't be used twice.** With Hero.razor already in the app, `add block hero --into Components/Pages/Search.razor --headline "A different headline"` says "These files exist with other content, so nothing was written: Components/Blocks/Hero.razor." The choices are to keep the file (the new headline is silently dropped and both pages say the same thing) or `--overwrite` (the first page changes too).
      - **The settings promise more than the file keeps.** The form asks for one use's words, then writes them into a file every use shares.
    - **Asked:** a block is a ready-made arrangement of primitives. Adding it puts that markup into the page at `--into`/`--at`, with the settings filled in:
      ```razor
      <Section Spacing="SectionSpacing.None" … aria-labelledby="hero-title">
          <Container Size="ContainerSize.Lg" …>
              <Heading Level="1" id="hero-title" …>Sales at a glance</Heading>
              <TextBlock …>One or two sentences on why it matters.</TextBlock>
              <Button Href="get-started" …>Get started</Button>
              …
      ```
      - **No `Components/Blocks/<Block>.razor`** and no `@using` for it. Reuse is adding the block again: each use is its own copy with its own words, so adding it twice is never a conflict.
      - **Unique ids per use.** The markup has ids (`id="Hero-title"` with `aria-labelledby="Hero-title"`). Two heroes on one page, or a hero and another block, must not repeat them: make each use's ids unique (`hero-title`, then `hero-2-title`), and keep `aria-labelledby` pointing at its own heading.
      - **A comment at the top** saying where it came from and that it's the page's to change, as Hero.razor has today: `@* Hero, from izzy add block hero. Change the words, buttons and image here. *@`.
      - **Shared files stay shared:** the placeholder image (`wwwroot/images/hero-screenshot.svg`) is written once and reused when it's already there with the same content.
      - **Block as a Page** and kits that include blocks: the same, the block's markup in the page.
      - **The per-use warnings fit better:** "Reports.razor already has a level-1 heading" now applies to the markup it's about, and `HeadingLevel` changes that heading only.
      - **`.izzy/items.json`:** record each use (block, version, file) if izzy needs it, though a copied block isn't upgraded as a unit.
    - **Why:** that's what inserting a block means in block libraries (Tailwind UI, shadcn/ui's blocks, Flowbite): the section's markup in your page, yours to rewrite. The page then shows what it displays, the review shows the real text, and each primitive (`Heading`, `Button`, `Image`) can be edited in the extension's Properties view, which already handles library components.
    - **For the extension:** nothing new is needed. Reuse is the **+** button (insert again). A person who wants one shared section makes it a component of their own: **New Component…** and the block inserted into it, or **Extract to a Component** on markup already in a page, then adds the `[Parameter]`s they want. So please make sure `--into`/`--at` take any `.razor` file, including a component with no `@page`, and say so in the block's description of `Into`.
    - **Not asked, considered:** a shared `Hero.razor` with a `[Parameter]` for each setting and the values on each tag (`<Hero Headline="…" />`). It would keep pages shorter, but it needs a parameter design per block and `inspect` support for the app's own components, and Extract to a Component already gives that when someone wants it.
    - **Stopgap:** none in the extension: it can't change what izzy generates. Until then, a block's content is visible only in `Components/Blocks/<Block>.razor`, which the extension opens after Apply.
26. **New Page's navigation link, per app.** `izzy describe page --json` gives Nav `"default": false` for every app, and takes no `--project`, so it can't tell an app with a menu from one without. Whether a new page should get a link depends on the starter: an app with an app shell (`AppShell`, as the CRM kit has) or a `NavMenu` wants one by default; an app without a menu has nowhere to put it.
    - **Asked:**
      - `describe page --project <csproj> --json` (and `describe razor`, for consistency), with Nav's `default` true when the app has a main menu a link can go in, false when it hasn't.
      - When it hasn't, a `description` that says so ("This app has no navigation menu for the link to go in."), and say what `--nav` does then: a warning and no change, or an error.
      - izzy knows where the link goes (it writes it), so it's the right one to decide. Ideally it also names the file in the description ("Adds a link to Components/Layout/MainLayout.razor").
    - **Why:** New Page is the most common thing people add, and the default should be right for the app: a link when there's a menu, none when there isn't.
    - **Stopgap:** the extension looks for `AppShell`, `NavMenu` or `NavItem` in the app's layouts and `NavMenu.razor` (`project.ts`, `hasNavigation`), and sets the default from that. Other menus, like the account pages' `ManageNavMenu`, don't count.
27. **Component parameters as a name and a type.** `describe razor --json` gives `Parameters` as `"type": "array", "items": { "type": "string" }`, with entries like `Title:string`. The extension's form asks for each parameter's name and type in two fields: the name as text, the type as a list to choose from or type into. Nothing in the schema says this list is parameters, so the extension has to recognise `x-option: parameter`.
    - **Asked:** mark the entries' format, and suggest types:
      ```json
      "Parameters": {
        "type": "array",
        "items": {
          "type": "string",
          "x-format": "parameter",
          "x-suggestions": ["string", "int", "bool", "decimal", "double", "DateTime", "DateOnly", "Guid", "List<string>", "EventCallback", "RenderFragment"]
        },
        "x-option": "parameter", ...
      }
      ```
      - `x-format: parameter`: each entry is `Name` or `Name:Type`, as `--parameter` takes it.
      - `x-suggestions`: the types offered, in the order shown. izzy knows which types its generated code handles well, so it should own the list. The extension adds the type parameters you type in (`TItem`, `List<TItem>`, `IEnumerable<TItem>`, `EventCallback<TItem>`) and the app's model classes.
      - The same marks fit any later setting that takes parameters (a block or page with `[Parameter]`s, say).
    - **Why:** typing `Name:type` by hand means knowing the format and the C# type names, and a typo like `Title;string` only shows up in the result. Two fields with a list of types make the common cases one pick.
    - **Stopgap:** `markParameterLists` in `form.ts` adds these marks to an array setting with `x-option: parameter`, with the extension's own type list (`PARAMETER_TYPES`), and replaces its description with "A [Parameter] property for each. Its type is string unless you choose another." When izzy sends `x-format`, its description and suggestions are kept and only the app's models are added.
28. **A new component's starter markup and usage line.** `add razor` makes a component that renders nothing unless it has `--css` (an empty `<div class="…">`) or `--child-content` (`@ChildContent`). Put on a page, `<RuleItem />` shows nothing, so there's no sign it worked. Seen with alpha.31:
    ```razor
    @* Rule item: use it on a page as <RuleItem />. *@

    @code {
        [Parameter] public string? Name { get; set; }
        [Parameter] public int Age { get; set; }
        [Parameter] public string? Occupation { get; set; }
    }
    ```
    - **Asked:**
      - **A root element always:** `<div class="rule-item">`, as `--css` makes today. Scoped CSS reaches only the component's own plain elements, not a child component's root, so a `div` (not `Stack` or another library component) keeps `--css`, now or added later, working.
      - **Each parameter shown once inside it**, as a starting point to rewrite: a value as `<p>@Name</p>`; a `RenderFragment` rendered in place (`@Header`); a list as `@foreach (var item in Items) { <p>@item</p> }`; an `EventCallback` left out. `@ChildContent` stays where it is now, inside the root.
      - **The usage comment names the parameters**, with a sample value each: `<RuleItem Name="…" Age="0" Occupation="…" />`. With child content: `<RuleItem Name="…">…</RuleItem>`.
      - **Bug:** with `--parameter "Items:List<TItem>" --typeparam TItem --child-content` the comment reads `use it on a page as <RuleThing>.</RuleThing>.`: the content between the tags is missing (`…`?) and so is `Items`. Expected: `<RuleThing Items="…">…</RuleThing>`, with `TItem` left out because Blazor infers it from `Items`. Today `TItem="string"` is written only when no parameter uses it, which is right.
      - **A type parameter no parameter uses:** a `warnings` entry ("TItem isn't used by any parameter, so every use has to name it: TItem=\"string\".") so the form can show it before the file is made.
    - **A question, not asked yet:** for a generic component with a list of `TItem` and child content, would `ChildContent` be better as `RenderFragment<TItem>` (an item template), with the starter looping `@foreach (var item in Items) { @ChildContent?.Invoke(item) }`? That's the usual shape of a generic list component in Blazor, but it changes the component's API, so it may want its own option (`--item-template`?) rather than being the default. Your call.
    - **Why:** a new component should show something the moment it's placed, and the review should show what it renders. Deleting placeholder lines is quicker than writing them, and the usage line is what people copy.
    - **Stopgap:** none: the extension doesn't change what izzy makes. The form now puts Type parameter right before Parameters (at the top, not under More settings), so `TItem` is declared before a parameter uses it and shows up in the types offered.
29. **`--json` on a console that isn't UTF-8, and the sample's font preload.** Two small things found while moving the Theme page to `izzy theme sample` (alpha.31):
    - **`--json` output in the console's code page.** Run from a terminal whose code page is 437 (Windows' default in cmd and Git Bash), izzy writes its JSON in that code page, not UTF-8, and characters the code page lacks become look-alikes: the sample's curly quotes come out as `"` *unescaped inside a JSON string*, so `izzy theme sample --json` can't be parsed at all, and `·` comes out as byte `0xFA`. Started with no console (as VS Code's extension host starts it), izzy writes UTF-8 and the extension is fine, so this only hits scripts and people in a terminal.
      - **Asked:** set `Console.OutputEncoding = new UTF8Encoding(false)` at startup (at least with `--json`), so the output is UTF-8 whatever the console. Or escape non-ASCII in `--json` (System.Text.Json's default encoder does), which keeps the output ASCII.
      - **Stopgap:** none needed in the extension.
    - **The font preload in the sample's `<head>`.** IzzyTheme's `<link rel="preload" href="_content/IzzyBlazor.Core/fonts/inter-latin-standard-normal.woff2">` resolves against the sample's `<base>` (the `assets` folder), which has `fonts/` at its top, not `_content/IzzyBlazor.Core/fonts/`, so the preload is a 404. The stylesheet's own `@font-face` loads the font, so it's only a wasted request and a console error.
      - **Asked:** in the sample, write the preload relative to `assets` (`fonts/inter-latin-standard-normal.woff2`), or leave it out.
      - **Stopgap:** the extension's sample server maps `assets/_content/<package>/…` onto `assets/…` (`themeSample.ts`).

## Maintain › Generated (Nov 28)

30. **What izzy made, and updating one item.** The extension's Project › Maintain › Generated lists `.izzy/items.json` again (alpha.32): one row per item, named from `izzy list --json` (the kit's name, or the item's own `Name` setting with the catalog name beside it), its kind and the version it was made with, and its settings in the tooltip without ports, GUIDs, empty values and `NoRestore`/`ExcludeLaunchSettings`/`LocalhostTld`. Clicking a row opens the item's own page (alpha.33): what it is, the version and settings it was made with, its main file, and what can be done with it (Open File, Show in Catalog, Documentation). Update and Make Again would go on that page. Asked:
    - **The files each item made.** An entry has `id`, `version` and `settings` only. Asked: `files: ["Components/RuleItem.razor", "Components/RuleItem.razor.css"]` (relative to the app folder, the main file first) on each entry, as izzy wrote them, so the list can show them and open the right one. A key per entry (`key`, a short stable id) would help too: two `razor` entries are told apart only by their settings today, and Update needs to say which one. Stopgap: for an entry with a `Name`, the one `<Name>.razor` in the app (none when there are two or more); everything else opens its item page.
    - **Is there a newer version of an item?** Asked: either `version` on each `izzy list --json` entry (the item's own version, compared with the entry's), or `izzy items --json` listing the app's entries with `newer: "<version>" | null` and a one-line `note` of what changed. Which is it, and is an item's version the same as izzy's (every item moves with each release), or its own?
    - **A preview of updating one item.** Asked: a command such as `izzy update item <key> --dry-run --json` that gives a changeset like `add` (`hash`, `generated`, `--expect`, exit 6), with the item's files moved to the new version and the person's own edits kept or listed as conflicts (`conflicts: [{ path, note }]`). The extension would show Update on each row with a newer version and review it like any other change. Is this the Pro three-way merge from item 15, and is any of it free?
    - **Making an item again with its settings.** Asked: whether izzy can rerun an entry, `izzy add <id> --from-items <key> --dry-run --json` (or `izzy remake <key>`), giving a changeset that shows what differs from the files as they are now, at the same version or at izzy's. For a file the person deleted or broke, it's the way back; with a changed setting (a page's route, a component's parameters) it's "edit how it was made". Stopgap: none, the page shows the settings only.
    - **Also seen:** `izzy list --json` gives `razor` (Component) `"kind": "page"`. A component isn't a page; `"kind": "component"` would let the list and the catalog say so. Stopgap: the row says the catalog's name ("Component"), not the kind.
    - **Stopgap until then:** the list and each item's page, with no Update or Make Again.

## The app's colors, and the shape of izzy's commands (Nov 28)

31. **`izzy list tokens`: the app's own colors.** The extension is adding New Color…, Rename and Remove for the app's colors (`add`, `rename`, `remove token`, answer 11). Adding needs no list; renaming and removing need one to pick from, and the best place for all three is a **Your colors** section on the Theme page, each color with its light and dark swatch. Today the only way to see the app's colors is `inspect`'s `choices` for one tag, which has the name and where the C# is, but not the colors.
    - **Asked:** `izzy list tokens [--project <path>] [--json]`, beside `list block` and `list component`, so a person at a terminal can see their colors too. Without `--json`, a table: name, light, dark, the text on it. With `--json`:
      ```json
      {
        "version": "0.1.0-alpha.31",
        "tokens": [
          {
            "name": "promo",
            "variable": "--ib-color-promo",
            "light": "#c2410c", "dark": "#fb923c",
            "on": { "light": "#ffffff", "dark": "#1c0a00" },
            "types": ["accent", "color"],
            "css": { "path": "wwwroot/theme.css", "line": 2 },
            "members": [ { "write": "Accent.Promo", "path": "Theme/AppTokens.cs", "line": 9 },
                         { "write": "Color.Promo", "path": "Theme/AppTokens.cs", "line": 17 } ],
            "uses": 3
          }
        ],
        "warnings": []
      }
      ```
      `uses` is how many places use it (what `remove token` would refuse over), so Remove can say "used in 3 places" before running. `warnings` for a half-made token: a CSS variable with no member, or a member whose `Token("…")` has no CSS variable.
    - **Why:** one place to see and manage the app's colors, and the Theme page can show them with the library's. It's a `list` for people first, with `--json` for the extension, not a command only the extension would run (see 32).
    - **Stopgap:** New Color… under Project › Add (`add token`, reviewed like any change). Rename and Remove where a color already shows: the Properties view when one of the app's own colors is picked, and the light bulb on its member in `AppTokens.cs` or its variable in `theme.css`. No list until this lands.

32. **The shape of izzy's commands: keep front-end commands out of people's way.** Many hand-off items came from the extension, so we reviewed whether izzy is collecting commands only a plugin would run. Of the 42 in `capabilities`:
    - **About 30 are for people and agents:** `new`, `init`, `add …`, `rename`/`remove token`, `update`, `check`, `upgrade`, `audit`, `doctor`, `agent`, `mcp`, `login`/`logout`/`account`, `feedback`, `list`, `describe item|component|tokens`. Most hand-off answers landed here (`check`, `upgrade --plan`, `describe tokens`, the token commands), which is the good case: the extension's need made izzy better at the terminal too.
    - **About 7 are shaped for editors:** `inspect`, `set`, `wrap` (and `--suggest`), `unwrap`, `extract`, `add component --at`. They take `file:line:col` and `--stdin`, so no one types them, but they're izzy's API for any tool that edits pages, agents through `izzy mcp` included. Worth keeping, as a group.
    - **About 5 are only for front ends:** `capabilities`, `describe component --all`, the form schemas (`describe page|razor|crud|init`), `theme vars`, `theme sample`. These were mostly added as options on existing verbs rather than new verbs, which is right and worth keeping as the rule.
    - **Asked:**
      - **Group `izzy --help`.** Today it's 40 usage lines in one list, then about 60 lines of prose, with `capabilities --json` beside `login` and "for an editor's side panel" between `add component` and `wrap`. Suggested groups: Create (`new`, `init`, `add …`), Change (`set`, `wrap`, `unwrap`, `extract`, the token commands), Check (`check`, `audit`, `doctor`, `upgrade --plan`), Update (`update`, `upgrade`), Account, and last **For editors and agents** (`inspect`, `wrap --suggest`, `capabilities`, `describe … --all`, the schemas, `theme vars`, `theme sample`, `mcp`). Move the prose to `izzy help <command>` (or `izzy <command> --help`), leaving one line per command in `izzy --help`.
      - **Fix the `dotnet izzy` / `izzy` mix in the help.** The older lines say `dotnet izzy …` and the newer ones (`rename`/`remove token`, `wrap`, `unwrap`, `extract`, `check`, `upgrade`, `doctor`, `theme`, `capabilities`) say `izzy …`, in the same run. It looks like the help follows how izzy was started, but the newer commands hardcode `izzy`.
      - **A rule for new commands, on both sides.** Before adding a verb: would a person or an agent run it? If yes, it gets human output and `--json`, and a place in the help where people look (`list tokens`, not a JSON-only command). If only a front end would, it's an option or a `--json` form of an existing command, listed under For editors and agents, and `capabilities` is its contract. The extension will ask in that shape from now on.
      - **Agents:** do the editor-shaped commands (`inspect`, `set`, `wrap`, `unwrap`, `extract`) come through `izzy mcp` as tools? If not, they probably should, which would make them useful beyond the extension.
    - **When:** before 0.1.0. Renaming or regrouping is cheap now, since neither side is released and the extension turns features on by capability id, not by command text. If a command is renamed, keep its capability id (or tell us the new one) and the extension follows.
    - **Stopgap:** none needed; the extension works as it is.

33. **`add token`: the dark color, a form, and the error for a bad name.** Found while building New Color… (alpha.31, on a copy of SuperCRM):
    - **The dark color isn't worked out.** Answer 11 says what isn't given comes from the app's `BrandPalette`, the dark fill included. But `izzy add token promo --light "#c2410c"` writes `--ib-color-promo: light-dark(#c2410c, #c2410c)` and `--ib-color-on-promo: light-dark(#ffffff, #ffffff)`: the light color in dark mode too. The same with `--dry-run` (`sale --light "#16a34a"` gives `light-dark(#16a34a, #16a34a)` and on `light-dark(#111111, #111111)`). Expected: a dark fill from the palette, as the brand color gets, and the text on each worked out for contrast. Asked: work it out, or say in `warnings` that dark mode uses the light color.
    - **A form for it.** `add token` has no `describe`, so the extension builds its own: Name, Light color, Dark color. Asked (the shape item 32 suggests: an option on `describe`, not a new verb): `izzy describe token --json` with its settings as JSON Schema, like `describe page|razor` (`name` with its pattern, `light` and `dark` with `x-format: color`, `on`, `types` with its choices and default), so the form follows izzy as the other forms do.
    - **A bad name gets only the usage line.** `izzy add token "Bad Name" --light "#16a34a"` exits 1 with `Usage: …` and no reason. Asked: say what's wrong ("A color's name is lowercase letters, digits and dashes, such as promo or sale-green."), as the library-name refusal already does ("--ib-color-primary is the library's. Pick another name, …").
    - **Stopgap:** New Color… asks for a name (checked as lowercase letters, digits and dashes, and not one of the library's colors, from `describe tokens`), a light color as hex, and a dark color as hex that's optional, saying it's the light color unless given. Then `add token --dry-run --json`, reviewed and applied like any change.

34. **`rename` and `remove token`: `var()` in .razor files, a library name, and remove's refusal as JSON.** Found while building Rename and Remove (alpha.31, on a copy of SuperCRM with `izzy add token promo`, a page with `<Button Accent="Accent.Promo">` and `<div style="color: var(--ib-color-promo)">`):
    - **`var(--ib-color-promo)` in a .razor file is missed.** `rename token promo sale --dry-run --json` changes `theme.css` (both variables), the four places in `AppTokens.cs`, and `Accent.Promo` on the page, but not the `var(--ib-color-promo)` in the page's `style` attribute. In a .css file it's renamed. `remove token promo` misses it too: with only that use left, it removes the color and leaves the page reading a variable no one sets. Asked: find CSS variables in .razor files as `izzy check` does (answer 14: "CSS variables wherever written").
    - **Rename takes a library name.** `rename token promo primary --dry-run --json` gives a changeset that writes `--ib-color-primary` and `Accent.Primary` over the library's. `add token primary` is refused; asked: refuse it the same way for the new name of a rename. (A name the app already has is refused: "wwwroot/theme.css already has --ib-color-sale.")
    - **Remove's refusal is a sentence only.** While the app uses the color, `remove token promo --dry-run --json` exits 1 with nothing on stdout and "The app still uses promo, so nothing was removed: Components/Pages/PromoTest.razor:2. Change those first, or rename it with izzy rename token." on stderr. Asked (an existing command's `--json` form, item 32): with `--json`, the refusal as JSON on stdout, for example `{ "removed": false, "reason": "in-use", "message": "…", "uses": [ { "path": "Components/Pages/PromoTest.razor", "line": 2, "column": 17, "text": "Accent.Promo" } ] }`, and its own exit code (or say exit 1 means only this) so a front end can tell it from a failure.
    - **Stopgap:** the extension checks a new name locally (lowercase letters, digits and dashes; not one of the library's colors from `describe tokens`; not the old name). On remove's exit 1 it reads the `path:line` pairs from the sentence ("still uses") and offers Open It / Show Them and Rename…. A `var()` left in a .razor file after a rename or remove gets the extension's unknown-variable warning once `theme.css` no longer sets it.

35. **`--stdin` isn't read as UTF-8.** Found when Properties put `Accent="Accent.Neutral"` after a Button's `>` in SuperCRM's `Components/Pages/Deals/Detail.razor` (alpha.31). The page has a `·` (U+00B7) earlier on. `izzy set Components/Pages/Deals/Detail.razor:36:26 --accent Accent.Neutral --dry-run --json` answers offset 2061, right before the `>`; the same with `--stdin` and the file's own UTF-8 bytes on standard input answers 2062. izzy reads standard input in the system's code page, so the `·`'s two UTF-8 bytes count as two characters. Every `--stdin` command is off by one for each such byte before the place: `inspect` (its `start` and offsets), `set`, `add component --at`, `wrap` (and `--suggest`), `unwrap`, `extract`, and the column on the command line too. Text izzy copies from the page comes back wrong as well (`unwrap` gave `<p>Price � 5</p>` for `<p>Price · 5</p>`).
    - **Asked:** read standard input as UTF-8 always (`new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false))`, or `Console.InputEncoding = Encoding.UTF8` before reading), whatever the console or code page. Offsets and columns in UTF-16 code units, as now for files.
    - **Stopgap:** when the editor's text has characters outside ASCII, the extension sends each UTF-16 unit outside ASCII as `_` (one for one, so offsets and columns match the editor's), then puts the page's characters back into any text in izzy's answer that copies the page (`stdinText.ts`). It needs no change to izzy's answers, and it keeps working once izzy reads UTF-8; it can go then.

## Appearance and App Settings (Nov 29)

The extension is moving Edit Theme into an **Appearance** page with tabs: **Theme** (today's page), **Colors** (the app's own colors, items 31 and 33) and **Icons** (the icon family). Beside it, an **App Settings** form for what the app is: its name, description, site icon, language and publishing details. These two items are what that needs from izzy.

36. **Icons: the list for a picker, icon options marked, and choosing the family.** In the Properties view an icon option (`<Button StartIcon="Lucide.Pencil">`) is read-only: `describe component Button --json` gives `StartIcon` as `"x-kind": "other", "x-type": "IconData?"`, and `inspect`'s `choices` has nothing for it, so there's no list to offer. The library bundles one set, Lucide (1,890 icons, `IzzyBlazor.Lucide`), and its `IconSet` docs say a different set "can be swapped in later"; `IconStyle` already mentions Tabler and Heroicons.
    - **Asked: the icons.** `izzy describe icons [--set <id>] [--project <path>] [--json]` (a `describe` form, as item 32 suggests; a person could use it too, to find an icon's name). Without `--json`, the sets and a count; with `--set` and a search word, matching names. With `--json`: `version`, `source` (as `describe tokens`), `sets: [{ id: "lucide", name: "Lucide", license: "ISC", count: 1890, style: "stroke", current: true }]`, `icons: [{ name: "Pencil", write: "Lucide.Pencil", set: "lucide", keywords: ["edit", "write"], viewBox: "0 0 24 24", body: "<path …/>" }]`. `body` is what `IconData` holds, so the picker draws each icon as the app would. The extension reads it once per library version (it can be large; say if it should come per set).
    - **Asked: mark icon options.** `"x-kind": "icon"` on every option of type `IconData` or `IconData?` (and `"x-icons": "lucide"` if an option takes only one set), so a form shows the picker instead of treating it as read-only. `set --start-icon Lucide.Trash2` already works; nothing new is needed to write the pick.
    - **Asked: the app's family.** How does an app choose its set (`IconSet.Current` in `Program.cs`, an `IzzyTheme` attribute, something else), and which sets are planned? When there's more than one, a way to choose it that izzy writes (for example `izzy set app --icon-set tabler`, see 37), and `describe icons` saying which is `current`. The Icons tab would show the choice; today it's Lucide only.
    - **Why:** an icon is one of the most common options on a page (156 uses in SuperCRM), and the name has to be known by heart or looked up on lucide.dev. A searchable grid with pictures, in Properties and Set an Option…, makes it a pick.
    - **Stopgap:** none. The extension could read names from the library's XML docs but couldn't draw them, so the picker waits for this list. Icon options stay read-only.

37. **App Settings: the app's name, description, site icon, language and publishing details.** In SuperCRM the app's name ("Izzy CRM") is written in the header's `AppBrand` in `MainLayout.razor`, next to `Icon="Lucide.Handshake"`; page titles name only the page ("Access denied"); the favicon is `wwwroot/favicon.png` linked in `App.razor`; `<html lang="en">`; there's no meta description, no web app manifest, no `theme-color`, no social preview tags, and the project file has no author or license. A name lives in several files, so one setting izzy writes everywhere beats editing by hand.
    - **Asked:** a pair a person would run too (item 32's shape): `izzy describe app [--project <path>] [--json]`, what the app has now and the settings as JSON Schema (like `describe page|razor`), and `izzy set app --<setting> <value> … [--project <path>] [--dry-run] [--diff] [--json] [--expect <hash>]`, a changeset like `set`, writing each setting wherever it belongs. Settings, with where we'd expect each to go (izzy knows better):
      - **Name** (`--name "Izzy CRM"`): the header's `AppBrand` `Label`, a title suffix for every page ("Deals · Izzy CRM", through a layout or `PageTitle` convention), the manifest's `name`, `og:site_name`.
      - **Short name** (`--short-name`): the manifest's `short_name`, for a phone's home screen.
      - **Description** (`--description`): `<meta name="description">`, the manifest, `og:description`.
      - **Site icon** (`--icon <file>`, SVG or PNG, `x-format: file`): `favicon.ico`, the PNG sizes and `apple-touch-icon.png` made from one image, the `<link>` tags in `App.razor`, the manifest's `icons`. `describe app` gives the current files and sizes so the form can show them.
      - **Header icon** (`--brand-icon Lucide.Handshake`, `x-kind: icon`): `AppBrand`'s `Icon`.
      - **Language** (`--language en`): `<html lang>`.
      - **Social preview** (`--social-image <file>`, `--social-title`): `og:image`, `og:title`, `twitter:card`.
      - **Theme color:** `<meta name="theme-color">` from the theme's brand color (light and dark), written by izzy whenever the brand changes, with no setting of its own. Say if you'd rather it be one.
      - **Publishing:** `--author`, `--company`, `--copyright`, `--license` (an SPDX id), `--repository <url>`, `--version`: the project file's `Authors`, `Company`, `Copyright`, `PackageLicenseExpression`, `RepositoryUrl` and `Version` (what `dotnet publish`, containers and NuGet read), and `<meta name="author">`.
      - **Icon family** (`--icon-set`, from 36), once there's a choice.
    - **Also asked:** a starter or kit writes these from the app's name at `izzy new` (today the kit's own name, "Izzy CRM", stays in a copy named SuperCRM), and `describe app` reports a setting that's half applied (the name in the header but not the titles) in `warnings`.
    - **Why:** what an app is called and how it shows up in a browser tab, a bookmark, a home screen and a shared link are among the first things anyone changes in a new app, and today it means finding five places by hand.
    - **Stopgap:** none. The extension doesn't write app files itself, so the App Settings form waits for this. The Appearance page is built in the meantime.

## The theme sample (Nov 29)

38. **The sample's links leave the page.** `izzy theme sample --base <url>/assets/` writes `<base href="<url>/assets/">`, and its links are `href="#"` (and the skip link `./#ib-theme-sample-main`). With that base, `#` resolves to the assets folder, so clicking a nav item, a tab or a breadcrumb loads `<url>/assets/#`: a blank page. In the extension's Theme tab the frame went white.
    - **Asked:** links in the sample that don't go anywhere: no `href` on the pretend ones (buttons where they're tabs and toggles), and in-page links that don't depend on `<base>` (the skip link to `#ib-theme-sample-main` included). A form in the sample shouldn't submit.
    - **Why:** the sample is for looking at the theme. A link that blanks it out looks like a bug, in the extension and for anyone opening `izzy theme sample` in a browser.
    - **Stopgap:** the extension's sample server adds a small script to the sample that stops clicks on links and form submits (they keep their hover and focus styles). The app's own preview isn't touched.

## The app's colors in the editor (Nov 29)

39. **A summary on the members `add token` writes.** Hovering `Accent.Robin` in a page shows only `Accent AccentExtensions.extension(Accent).Robin { get; }`, where IzzyBlazor's own show `Accent Accent.Primary { get; }` and "The brand color, for the main action." The C# hover reads the member's `/// <summary>`, and izzy writes `public static Accent Promo => Accent.Token("promo");` in `Theme/AppTokens.cs` without one.
    - **Asked:** a default `/// <summary>A user defined color.</summary>` on each `Accent` and `Color` member izzy writes. The person changes it in `AppTokens.cs` if they want to say what it's for; no option for it.
    - **Asked:** never change a summary that's there (it may be the person's); `add token` on an existing color and `rename token` keep it. Add the default to a member that has none whenever izzy writes that color. Fill inspect's `choices` `summary` for the app's own from it (today `null`).
    - **Why:** the app's colors should read like IzzyBlazor's wherever they show: the C# hover, completion and the Properties view's list.
    - **Stopgap:** none; the extension doesn't write the app's C#.

## Pages for a Model (Nov 29)

40. **`add crud` makes a page at an address the app already uses.** In SuperCRM (izzy 0.1.0-alpha.33, checked again Dec 5), `izzy add crud Activity --store ef --mode grid --dry-run --json` creates `Components/Pages/Activities/Index.razor` with `@page "/activities"`, which `Components/Pages/Activities/Tasks.razor` already has. `warnings` names only the left-out properties. Applied, the app builds, and opening `/activities` fails with two pages on one address. `add page` already checks this: `izzy add page --name Clash --route activities` is refused with "/activities is already the route of Components/Pages/Activities/Tasks.razor. Pick another --route."
    - **Asked:** the same check in `add crud`, for every page it makes (the list, and with `--mode pages` the record and form pages): refused before anything is written, naming the file that has the address and the option to change (`--route`), exit 1 like `add page`'s. Its own pages from an earlier run of the same set don't count (they're overwritten).
    - **Asked:** `add crud <Model> --help --json` says so too, so the Add page can show it before the review (today Activity's `Route` default is `activities`, with no `note`): a `note` on the model in `models` ("/activities is already the route of Components/Pages/Activities/Tasks.razor: set Route to another address."), or `x-default` of `Route` already moved to a free one. Your choice; say which.
    - **Why:** the app breaks on a page the person didn't touch, with an error that doesn't point at what izzy made. The Add page fills Address in from izzy's default, so the person has no reason to change it.
    - **Stopgap:** the Add page compares the address with the app's own pages' `@page` routes and says under Address "/activities is already the address of Components/Pages/Activities/Tasks.razor. Pick another."; Add the Data Grid… waits until it's changed.
    - **Answered (alpha.34, `crud.route-taken`), stopgap gone (alpha.180):** izzy refuses the address and puts a note on the model; the Add page shows the note on the model's row and izzy's refusal, from its preview of the values shown, under Address.

## The Preview (Dec 4)

41. **Preview as a role, or signed out.** The Preview is the running app, so it shows only what the signed-in user reaches. Generated pages branch on access (Contacts has a `_canEdit` branch and sits behind `Policies.ViewRecords`), so a developer signed in as an admin never sees what a Viewer or a signed-out visitor gets. The full proposal is the doc https://claude.ai/artifact/9mKCKJ6VxpncN6MPf7XxG4 ("izzy CLI hand-off: Preview as a role").
    - **Asked:** a `preview` group (feature `preview.as`, open tier): `izzy preview [--json]` (state: `version`, `contract`, `installed`, `header`, `tokenEnv`, `tokenFile`, `personas`, `warnings`), `preview add` (the handler's registration in `Program.cs` under `IsDevelopment()`, a changeset like every write), `preview persona add <name> --role <r>... [--claim k=v]... [--user <email>]`, `preview persona remove <name>`, `preview persona [--json]`. With no `.izzy/preview.json`, personas come from the app: `me`, `signed-out`, one per role and one per policy. MCP: `show_preview`, `add_preview`, `add_preview_persona`.
    - **Asked:** a development-only handler in the library (`AddIzzyPreviewIdentity()`): `X-Izzy-Preview-As` replaces the user with the persona's principal; registered only in Development, loopback only, a per-run token in `X-Izzy-Preview-Token` (from `IZZY_PREVIEW_TOKEN` when the extension starts `dotnet watch`, else written to `obj/izzy/preview-token`), a 400 with a reason for an unknown persona or bad token, one log line per override. It runs after cookie authentication so signed-out overrides a valid cookie, and keeps personas out of Identity's security-stamp revalidation.
    - **Asked:** `izzy audit --as <persona>`, so pages behind sign-in are checked without the Sign In window or the sample user.
    - **Why:** checking what each role sees is most of what reviewing generated pages means, and today it takes a second account and signing out and in.
    - **Stopgap:** nothing built. Sign in as a second user in the Preview: the relay keeps the app's cookies, so it stays out of the developer's browser.
    - **Extension, once it's in:** a Preview as menu in the Preview's toolbar (Me, Signed out, each role and policy), set up through `preview add --dry-run --json` and Review Changes; the relay sends both headers on every request, `_blazor/negotiate` and the WebSocket upgrade included, and reloads; an "As Viewer" chip until set back to Me.

42. **Where each component came from, for the Preview's inspect mode.** The Preview will get an inspect toggle: hover outlines a component, click selects it in the code and in Properties, and moving the cursor in the code outlines the rendered element. The rendered page has to say where each IzzyBlazor component came from, and Blazor doesn't emit source locations.
    - **Asked:** in Development only, each IzzyBlazor component renders `data-izzy-src="Components/Pages/Contacts/Index.razor:44:9"` on its root element (plain HTML maps to its nearest IzzyBlazor parent, which is enough, since the inspector edits components). Feature `preview.inspect`, no effect on production output. Two ways, pick or propose another, after a spike:
      - **Build time:** an MSBuild step or source generator adds a hidden dev-only parameter carrying `file:line:col` to each IzzyBlazor tag.
      - **izzy's map:** `izzy inspect <file> --json` lists each component tag's position in source order, components render only a stable per-file sequence number, and the extension joins the two.
    - **Also asked:** does either cost anything measurable at render time in Development?
    - **Why:** picking a component on the page is the quickest way to its code and its settings.
    - **Stopgap:** none; inspect mode waits for this.

## The catalog (Dec 4)

43. **`list --json` still returns the `email` recipe.** In izzy 0.1.0-alpha.33, `izzy list --json` has one item of kind `recipe`: `email`, "Email (SMTP)", with `show recipe email` behind it. But `izzy list --help` names only starter, kit, page, block and component; setting up email is `izzy email add smtp`, under Configure; and `add recipe email` still runs but isn't in the help any more.
    - **Asked:** is the recipe kind on its way out? If so, take `email` out of `list --json` (and `show recipe`), or say which recipes are still planned and what command each one runs. If recipes stay, `list --help` should name the kind, and each recipe's `show --json` should give the command that sets it up (`command: ["email", "add", "smtp"]`), so the extension doesn't map ids to commands itself.
    - **Why:** Search Catalog lists `email` beside the page templates, blocks and components, and the extension has to know it means Project › Configure › Email; it once led to a command that isn't in izzy's help.
    - **Stopgap:** the Catalog view (Pages, Blocks, Components, Apps) lists no recipes. Search Catalog still finds Email (SMTP), and picking it opens Project › Configure › Email.

## Configure (Dec 4)

44. **A form and a role list for `policy add`, and the accounts for `user set`.** In izzy 0.1.0-alpha.33, `izzy policy add --help --json` says "has no settings schema", and no command lists the roles `user set --role` takes (Security/Roles.cs's when the app has the Users page, else the ones its policies ask for). `auth --json` has `users: null`.
    - **Asked:** `policy add --help --json` with settings like `auth add`'s: Name (`pattern` for a C# name), Role (`type: array`, `x-option: role`, `items.x-suggestions` the app's roles), Authenticated (boolean, a flag with no value), Claim (`type: array`, `x-option: claim`), Description. And `roles: [{ name, source }]` in `policy --json` and `auth --json`, the list `user set --role` accepts. And `users` in `auth --json` (email, roles, confirmed), or an `izzy user [--json]` listing the accounts, when izzy can open the database.
    - **Why:** Project › Configure's Policies tab has New Policy, and its Sign-in tab has Give a User Roles. The extension builds the policy form itself, and asks for an email in a box with no list.
    - **Stopgap:** New Policy's form (roles, claims, Anyone signed in) is the extension's own, and `policyArgs` in `configure.ts` writes its command (`--authenticated` sent with no value, since `--authenticated true` is refused); the roles offered are the union of the policies' `roles` (`policyRoles`); the email is typed, and `user set --dry-run --json` checks it before the change is asked about.

45. **Change, remove and rename a policy, and where each is used.** In izzy 0.1.0-alpha.33, `policy add` on a name the app has is refused ("change its rule there"), and there's no `policy set`, `remove` or `rename`. Nothing says which pages a policy guards.
    - **Asked:** `policy set <Name> [--role …] [--authenticated true|false] [--claim …] [--description …]` (the rule replaced, not added to); `policy remove <Name>`, refused while a page or component names it, exit 7 with `uses` in its JSON as `color remove` does; `policy rename <Name> --to <New>`, which changes every `Policies.<Name>` too. And `uses` on each policy in `policy --json` / `auth --json`: `{ path, line, kind: page|part, route? }`, a page being one whose `[Authorize(Policy = …)]` names it.
    - **Why:** Project › Configure's Policies tab shows the list beside the selected policy's details (who gets in, the pages behind it, the parts checked in code). Its details are read-only and point at Security/Policies.cs, since izzy can only add.
    - **Stopgap:** the details say izzy can't change a policy yet, with a link to its line. The uses are read from the app's .razor and .cs files (`policyUses` in `configure.ts`: `Policies.<Name>` outside comments; a page when the line is an `@attribute [Authorize…]` in a file with `@page`).

46. **Email presets.** Project › Configure's Email tab starts from a preset: Mailpit on this machine (a test inbox), Resend, SendGrid, Other server. Each fills Host, Port and Security, and says what goes in User name (Resend's is `resend`, SendGrid's `apikey`) and where to get the password.
    - **Asked:** the presets in `email --json`'s settings, so every IDE shows the same list: `x-presets: [{ id, title, description, values: { Host, Port, Security, UserName? }, passwordHint, docs }]`, or `email add smtp --preset <id>`.
    - **Why:** the extension is the first of three (VS Code, Visual Studio, Rider); a list kept in each would drift, and izzy knows the providers' current settings.
    - **Stopgap:** the extension's own list in its Email tab, filling the same settings `email add smtp` takes.

47. **Remove a way of signing in.** Entra ID and OpenID Connect can't sit beside Individual accounts, and nothing takes Individual accounts (or a Google, Microsoft or GitHub login) away, so an app made with accounts, like SuperCRM, can never move to Entra ID.
    - **Asked:** `auth remove <way> [--dry-run --json]`: a login's settings, package and registration taken out; for `individual`, what can go (the Account pages, the menu, the registration) and what stays (the accounts' tables and data, with a note), refused while a login needs it. Its preview like any other change.
    - **Why:** Configure › Sign-in lists every way, and says why Entra ID can't be added; the way forward should be a button, not hand edits.
    - **Stopgap:** the Sign-in tab lists Entra ID and OpenID Connect with "Replaces Individual accounts, which the app has", says removing Individual accounts is something izzy can't do yet, and shows what each would ask for (where to register, the redirect URIs, its settings). There's no Remove button.

48. **Warnings with their fix and a link.** izzy's warnings are sentences, and some end with the command that fixes them ("Program.cs has no UseForwardedHeaders: … izzy auth add individual adds it."). A page can only show the sentence: no button for the fix, no link to read more, unless the extension recognizes each warning by its text.
    - **Asked:** warnings as objects in every `--json` that has them (`auth`, `email`, `database`, and the changesets'): `{ id: "forwarded-headers", message, fix?: { args: ["auth", "add", "individual"], label: "Add to Program.cs" }, docs?: "https://…" }`, `id` stable across releases. `fix.args` is a command the front end previews with `--dry-run --json` and reviews like any other change. While the old shape is out there, a separate `warningsDetail` beside `warnings` would keep both working.
    - **Also asked:** whether `auth add individual` is the command meant for this fix. Adding accounts to an app that has them reads oddly; `auth set --forwarded-headers` (or a `fix` command taking a warning's id) would say what it does. Its preview today changes only Program.cs, as it should. And whether the fix should keep clearing `KnownIPNetworks` and `KnownProxies`, which trusts the headers from anyone: the Sign-in tab says the app must be reachable only through the proxy.
    - **Why:** Configure's tabs (and the other two IDEs after them) should turn every warning into "what's wrong, the fix, learn more" without a list of izzy's sentences in each IDE.
    - **Stopgap:** the Sign-in tab knows this one warning from `auth --json`'s `forwardedHeaders: false` (with individual accounts) and turns the tab's status line amber ("Signing in will fail behind a proxy until Program.cs reads its headers.") with **Add to Program.cs…** (izzy's `auth add individual`, reviewed in the page) and **Why?**, which opens what fails and where, Learn More (Microsoft's proxy and load balancer guide), and the note about reaching the app only through the proxy. Other warnings stay sentences.

## Who may open a page (Dec 4)

49. **A page's access, read; and Everyone under a folder's `[Authorize]`.** `izzy set <file> --access Everyone|Authenticated|<Policy>` changes who may open a page, but nothing in izzy 0.1.0-alpha.33 says who may open it now, and Everyone on a page whose folder's `_Imports.razor` has `@attribute [Authorize]` (Identity's Account/Manage pages) changes nothing and says nothing: the changeset is empty, with no warning, and the page still needs sign-in.
    - **Asked:** the app's routed pages with their access, as a command a person would run too: `izzy routes [--json]` (or under an existing verb if one fits), each `{ path, line, routes: ["/deals"], title, access: { kind: "everyone" | "authenticated" | "policy" | "roles", policy?, roles?, from? } }`, where `from` is the `_Imports.razor` the access comes from when it isn't the page's own. And for Everyone under an inherited `[Authorize]`: write `@attribute [AllowAnonymous]` on the page, or refuse with a sentence naming the `_Imports.razor`, never an empty change.
    - **Why:** the Site Map's rows get **Who May Open It…** (a lock on the ones that need sign-in, the policy in the tooltip, a pick of Everyone, Anyone signed in and the app's policies). The extension needs the current access to mark it in the pick, and the same answer in the Visual Studio and Rider extensions.
    - **Stopgap:** the extension reads it (`pageAccess` in `pages.ts`): the page's own `[Authorize]`, `[Authorize(Policy = Policies.X)]`, `[Authorize(Roles = "…")]` or `[AllowAnonymous]`, else the nearest `_Imports.razor` above it inside the app. Under an inherited `[Authorize]`, Everyone is listed with why it can't be picked ("Account/Manage/_Imports.razor makes every page in its folder need sign-in") and an Open button, not sent to izzy.
    - **Answered (alpha.34, `routes`, `set.access.inherited`), stopgap gone in part (alpha.194):** Everyone under a folder's `[Authorize]` is izzy's `[AllowAnonymous]` on the page, picked like the others. The page's access is still read by the extension (`pageAccess`), which is instant; `izzy routes --json` gives the same.

## App Settings (Dec 4)

50. **Move pages from `<PageTitle>` to `<AppTitle>`.** `izzy app --json` warns "52 pages use <PageTitle>, so their titles don't end with the app's name: use <AppTitle> (…)", but no command makes the change: `app set --name` only says titles "follow through AppTitle". Changing them by hand is 52 files.
    - **Asked:** a command that does it, previewed like any change: `izzy app set --titles app` (every page's `<PageTitle>` to `<AppTitle>`, the title inside kept), or `izzy upgrade`'s renames taking it on. And the warning as an object with this fix (item 48's shape), plus every file in it rather than the first five and "…".
    - **Why:** Configure › App says how many pages leave the name off; a count with nothing to do about it is noise (Israel, Dec 4).
    - **Stopgap:** an exception to "izzy is the only source of changes" (Israel, Dec 4): **Change Them to AppTitle…** under the App tab's "End page titles with the name" swaps the tag names in every .razor file of the app outside bin, obj and wwwroot (`appTitles` in `configurePage.ts`), reviewed in the Configure page like izzy's changes (files and diffs, Apply or Discard, Undo), written only if no file changed since the review. Checked on a copy of SuperCRM: it builds, and izzy's warning is gone.

## Add › CRUD (Dec 5)

51. **A per-model address and words when `add crud` makes several models.** `izzy add crud Contact Deal Company` takes per-model `--fields`, `--display`, `--search`, `--filters` and `--icon` (`Model=…`), but `--route`, `--plural`, `--singular` and `--name` are one value for the run.
    - **Asked:** the same `Model=value` form for them: `--route Deal=/sales/deals`, `--plural Deal=Opportunities`, `--singular Deal=opportunity`, `--name Deal=Opportunities`, with a bare value still meaning the one model when there's one.
    - **Why:** the Add page's Several at once (Pro) shows a tab per model over its fields, address and words; the address and words are what people most often change per model.
    - **Stopgap:** each tab shows izzy's own address and words for that model, read-only; to change them, make that model on its own.
    - **Answered (alpha.34, `crud.words-per-model`), stopgap gone (alpha.192):** each model's tab has its own Address, Plural and Singular, sent as `--route Deal=…` and so on for the models that differ. `--name` stays izzy's per model (the page has no per-model folder name).

## Add › Page Templates (Dec 5)

52. **Whether a page template fits the app, and whether the app has it.** Catalog › Pages has a page for each of the six page templates (`users`, `roles`, `audit-log`, `access-denied`, `legal`, `maintenance`), each saying whether it can be added and whether the app has it. In izzy 0.1.0-alpha.33 the only way to know a template doesn't fit is its preview failing: `izzy add page users --dry-run --json` in an app from the CRM kit exits 1 with "Security/Policies.cs keeps the app's roles and who has them (the CRM kit's), and the app has its own screen for them…" on stderr, and so do `roles` and `audit-log`. Nothing says which templates the app already has.
    - **Asked:** in `izzy add page <id> --help --json` (or one call for all, such as `izzy list --kind page --json` run in an app), per template: `fits` (`true`, or `false` with izzy's `reason`, the same sentence the add would print), `missing` (the `requires` the app doesn't meet yet, by id: `individual-accounts`, `email`, `ef-database`), and `has` (`null`, or `{ files, mode, route }` when the app has it: Users' mode, the legal pages made, by route, since Legal can be added more than once; the starter's own Access denied as `{ starter: true }`).
    - **Why:** gates are shown and explained before the click, not after a failed preview; the admin pages come in an order (audit log, email, Users, Roles) that the page draws with each step's state.
    - **Stopgap:** the extension reads `.izzy/items.json` (an entry with the template's id) and the app's routes (`/admin/users`, `/admin/roles`, `/admin/audit`, a Legal page's route) for "In the app"; an app whose items.json names the CRM kit gets "Not for this app" on Users, Roles and Audit log, with izzy's reason as written above; anything else is found by the preview when Add Page… is clicked, and izzy's refusal is shown in the page.
    - **Answered (alpha.34, `page.template-in-app`), stopgap gone (alpha.193):** each template's `fits`, `reason`, `missing` and `has` come from `show page <id> --json` in the app; the page reads them (Not for this app with izzy's reason, what's missing with its Set Up button, In the app or the starter's own page), and asks izzy again after Apply and Undo. `.izzy/items.json` isn't read any more.

53. **`users`' `--admin` and the admin pages' access in their settings.** `izzy add page users --help --json`'s `parameters` has `Mode` (and hidden `AuditLog`, `Email`, `Passwords`) but not `--admin <email> …`, which its `--help` text names. And Users, Roles and Audit log each ask for a fixed policy (`ManageUsers`, `ViewAudit`, …) that only the help text says; `--access` is refused ("Unknown option --access.").
    - **Asked:** `Admins` in `parameters` (`type: array`, `items: { format: email }`, `x-option: admin`), and the policy each asks for as data (`"access": "ManageUsers"`), with the role that has it.
    - **Why:** the page builds its fields from `parameters`; one izzy doesn't list is the extension guessing at a flag. Who may open the pages is shown with them.
    - **Stopgap:** the page adds a First Admin field (optional, empty) sending `--admin`, and shows who may open it from the help text: `ManageUsers` or `ViewAudit` ("The Admin role has …"), and for Roles "Admins".
    - **Answered (alpha.34, `page.admin-access`), stopgap gone (alpha.193):** First Admin shows when izzy lists `Admins` and is sent through its `x-option` like any list setting; Who may open it is izzy's `access` (the policy and the roles that have it).

## Pictures (Dec 5)

54. **Each picture at 1× and 2×, and its scale.** Catalog › Pages and Catalog › Blocks show a template's or block's picture large, to read. In izzy 0.1.0-alpha.33 a template's `screens` are 2× captures only (`…/templates/users/person.webp`, 2160 × 1350, an app laid out at 1080), and its `picture` 1× only (`…/img/blocks/legal.webp`, 960 × 600). On a 100% display a 2× screen drawn 1080 wide is halved, and its text goes soft; on a 150% or 200% display a 1× picture is stretched, and blurs. Neither says which it is.
    - **Asked:** in `show <kind> <id> --json`, for `picture` and each of `screens`: both sizes, `{ "light": …, "dark": …, "light2x": …, "dark2x": …, "width": 1080, "height": 675 }` (the size it's meant to be shown at, in CSS pixels; `light`/`dark` the 1× files, `light2x`/`dark2x` the 2×). The same for the thumbnails is not needed.
    - **Why:** with both, the page draws a picture at its own size and lets the browser pick the file for the display (`srcset`), so its text is as sharp as the app's own on any display.
    - **Stopgap:** screens are taken as 2× and drawn at half their width, pictures as 1× and drawn at their width, each never larger, so nothing is stretched; clicking the picture shows it at 100% (one image pixel to one screen pixel), to scroll and read. Component pages use item 57's frame instead.
    - **Answered (alpha.34, `catalog.pictures`), stopgap gone (alpha.194):** every picture is drawn with `srcset` (its 1× and 2× files) at izzy's `width` and `height`, narrower when the page is; `drawnSize`, `data-scale` and the measuring after load are gone, here and on the starters' and kits' page.

## Add › Blocks (Dec 5)

55. **A block's Pro layouts fail.** In izzy 0.1.0-alpha.33, signed in on the Pro preview (`izzy account --json`: `"plan": "preview"`), every block setting value that `x-tiers` marks `pro` stops the preview with exit 1: `izzy add block faq --layout Split --dry-run --json` prints "faq: an insert's textFrom names layouts/Split.razor, which isn't in its files." The same for `features --layout Rows`, `footer --layout Columns --into Components/Layout/MainLayout.razor`, and `testimonials --layout Cards` and `--layout Stats`. The free layouts work.
    - **Asked:** the Pro layouts' files in the blocks izzy downloads for a Pro (or preview) account, so these previews make their changes; and, for a plan without Pro, the same refusal the other Pro items give (exit code and message naming Pro), not the missing file.
    - **Why:** the Add page offers each block's layouts as a switch, the Pro ones labeled, and Add Block… previews and applies what izzy makes.
    - **Stopgap:** without Pro the page stops a Pro layout before izzy runs (Get Pro… or Use <the free one>); with Pro or the preview, izzy's sentence shows in the bar, and Add Block… shows its refusal in the page.
    - **Answered (alpha.34):** the Pro layouts' files come with the blocks (FAQ's Split previews). Without Pro the page still stops a Pro layout before izzy runs, as every gate does.

56. **`add component --tag` at a line: `@code`, and type parameters.** Catalog › Components inserts a component's tag above a line of a page (`izzy add component <id> --tag --at <file>:<line> --stdin --dry-run --json`). In izzy 0.1.0-alpha.33, a line inside the page's `@code` block gets the tag there too, which breaks the page (`button --tag --at Reports.razor:5` on a page whose `@code {` is line 4 inserts `<Button></Button>` into the C#). A component with type parameters (`show component line-chart`: `"typeParameters": ["TItem"]`) gets its tag without one (`<ChartLineSeries Value="" />`), and there's no option to give one.
    - **Asked:** (a) refuse a line (or line and column) inside `@code`/`@functions`, or inside a tag's attributes, with izzy's own sentence and a non-zero exit, or move it to the nearest place markup can go and say so in `warnings`; (b) an option for a type argument, such as `--type TItem=Deal` (repeatable), written as `TItem="Deal"` on the tag. Both for `add component --example` too.
    - **Why:** the Components page fills Where it goes from the cursor, which is often in `@code`; and a chart or grid whose type Blazor can't infer doesn't compile until the type is written.
    - **Stopgap:** the extension checks for `@code` itself (a brace count, `inCodeBlock`) and says so under Where it goes before izzy runs, and moves a line inside a tag's attributes below the tag (`safeLine`). For a type parameter the page says what it is and how to write it on the tag, with no field.
    - **Answered (alpha.34, `component.markup-only`), (a) built (alpha.194):** a line in `@code` is izzy's to refuse, its sentence under Where it goes (and in the Icons tab's Insert at Cursor); `inCodeBlock` stays for the Insert picker and blocks, which izzy's answer doesn't cover. A line inside a tag's attributes is still moved below the tag by the extension (izzy would refuse it). (b) `--type` waits for its design board (`docs/design/add-columns.md`).

## Catalog › Components' pictures (Dec 5)

57. **One frame for every component's picture.** Catalog › Components shows a component's `picture` (`show component <id> --json`) above its settings, in one 640 × 320 frame (2:1) for every component, as the design board has it (Israel, Dec 5). In izzy 0.1.0-alpha.33 the 176 pictures are all 720 wide (1×) but from 71 to 817 high (Breadcrumb 720 × 71, Scheduler 720 × 817): ratios from 0.9:1 to 10:1, so no one frame fits them.
    - **Asked:** every component's picture captured for the frame: 1280 × 640 (2×; 640 × 320 at 1×), light and dark, the component at its real size and centred; a small one as up to three of its variants in a row; a big one (grids, charts, Scheduler) built to fit the 576 × 256 safe area (1152 × 512 at 2×), not cut. With item 54, `show component` saying the size and scale, or giving 1× and 2× files.
    - **Why:** every component's page then has the same picture size, sharp on any display, with nothing stretched or cut, and the page doesn't jump as you go down the list.
    - **Stopgap:** the page draws today's pictures in the 640 × 320 frame at the frame's width (720 shrinks to 640) and centred; a tall one is cut at the frame's edges (Israel: fine during the preview, since the pictures change before the release).
    - **Answered (alpha.34, `catalog.pictures`), stopgap gone (alpha.194):** izzy's pictures are made for the frame, 640 × 320 (AppShell, AppSidebar and SiteNav a page, 1280 × 800); the frame takes the picture's own size and shape.

## Add › CRUD, after alpha.34 (Dec 6)

58. **`add crud --help --json` doesn't warn when a CRUD Pages address is taken.** Item 40's answer (`crud.route-taken`) gives a model a note when its list's address is taken (Activity: "/activities is already the route of Components/Pages/Activities/Tasks.razor: set Route to another address."), and `add crud` refuses it. But the note covers the list's address only. In SuperCRM (izzy 0.1.0-alpha.34), `Components/Pages/Notes/Detail.razor` has `@page "/notes/{Id:int}"`: `izzy add crud --help --json` gives Note no `note`, `izzy add crud Note --help --json` none either (`Route` default `notes`), `add crud Note --mode Grid --dry-run --json` succeeds, and `add crud Note --mode Pages --dry-run --json` exits 1 with "/notes/{id} is already the route of Components/Pages/Notes/Detail.razor. Choose another --route."
    - **Asked:** the model's note covers every address the mode would make: in Pages mode the record and form pages too (`/{route}/{id}`, `/{route}/new`, `/{route}/{id}/edit`, a parameter matching any parameter, as the refusal already checks). Since the list in `add crud --help --json` isn't for one mode, either one note naming the mode ("In Pages mode, /notes/{id} is already the route of Components/Pages/Notes/Detail.razor: set Route to another address.") or the taken addresses as data on the model, such as `routeTaken: [{ route: "/notes/{id}", file: "Components/Pages/Notes/Detail.razor", modes: ["Pages"] }]`, which the page can show for the mode picked. Your choice; say which. The same for `add page list|details|form <Model>` (one of Pages' pages alone), which takes only its own address.
    - **Why:** the Add page shows the note on the model before anyone picks it, and the refusal only after izzy's preview. With Note picked in CRUD Pages, the bar says "Fix the address" though the model said nothing and the Address field shows `/notes`, which isn't the address in conflict.
    - **Stopgap:** none needed. The Add page shows izzy's refusal under Address once its preview comes back, and the Add button waits for that preview (alpha.187).
    - **Answered (alpha.36, `crud.routes-taken`), built (alpha.227):** each model's `routeTaken` (route, file, modes) is checked for the mode picked (and the one page made alone) while the model keeps izzy's address, so the Add button waits before any preview; a typed address is still izzy's preview's to refuse.

## Set Up IzzyBlazor in This App (Dec 6)

59. **`init --dry-run --json` doesn't say what it found in the app.** The Set Up page (the Apps board's S1) and Get Started's step 2 say what the app is before izzy changes it: "OldCrm is a Razor Pages app without IzzyBlazor", and on the page App, Kind, Framework and Styles ("Bootstrap 5, linked in Pages/Shared/_Layout.cshtml"). izzy decides all of this itself (a Blazor root beside Razor Pages or MVC; `--interactivity` only for those; `--keep-css` when the layout links Bootstrap) but its preview (izzy 0.1.0-alpha.35) has only the files, packages and settings.
    - **Asked:** the preview says what it found, for example `"app": { "kind": "razor-pages" | "mvc" | "blazor-web-app" | "blazor-wasm" | "other", "framework": "net10.0", "styles": [{ "name": "Bootstrap", "version": "5", "file": "Pages/Shared/_Layout.cshtml" }], "login": true }`, and the same from a command that writes nothing and needs no settings (`izzy init --help --json` run in the app, or `izzy project --json`), so the side bar can name the app's kind without a preview. A folder izzy can't set up: `kind: "other"` and izzy's reason.
    - **Why:** the page shows only the settings that apply (Interactive mode for MVC and Razor Pages, Keep Bootstrap when the app links it, Preview as a role with sign-in), and the side bar names the app's kind. Today the extension reads Program.cs and the layouts itself and can disagree with izzy.
    - **Stopgap:** `appKind.ts` reads the project file (`TargetFramework`), Program.cs (`AddRazorComponents`, `AddControllersWithViews`, `AddRazorPages`, `AddControllers`, Identity) and the layouts (`Pages/Shared/_Layout.cshtml`, `Views/Shared/_Layout.cshtml`, `Components/App.razor`, `wwwroot/index.html`) for a Bootstrap link.
    - **Answered (alpha.36, `init.app`), stopgap gone (alpha.227):** the Set Up page and Get Started's line read `init --help --json`'s `app` (`appKind.ts` only words it now); Keep Bootstrap shows only when Bootstrap is linked in `Components/App.razor`; izzy's `reason` is shown in place of the settings when init would refuse.

## Settings › Sign-in › Accounts (Dec 6)

60. **`user set` can't take a role away.** The Accounts list on the Sign-in tab (the roles board's U1/U2: Change Roles opens a person's row with the roles as checkboxes) can only add: `izzy user set alex@northstar.example --role Viewer --dry-run --json` in SuperCRM (izzy 0.1.0-alpha.35) gives `rolesGiven: ["Viewer"]` and Alex keeps Manager. Nothing takes Manager back.
    - **Asked:** a way to take a role away, either `--remove-role <Role>` (once per role) beside `--role`, or `--roles <Role> …` that sets the whole list. Either way `--dry-run --json` saying what changes, e.g. `rolesGiven` and `rolesRemoved`. Your choice; say which. Taking away the last Admin could be refused or warned, as you see fit.
    - **Why:** a person's roles shown as checkboxes read as "tick what they should have"; unticking one should work. Today the only way is the app's own Users page, which an app without the admin pages doesn't have.
    - **Stopgap:** the roles a person has show checked and locked, with "izzy can't take a role away yet, so the roles they have stay checked."
    - **Answered (alpha.36, `user.remove-role`), stopgap gone (alpha.227):** Change Roles starts from the roles the account has, every one can be unticked (`--remove-role`), the line says who gets and loses what; izzy's refusal for the last Admin shows in the page.

61. **`user add` fails in an app from the CRM kit.** `izzy user add morgan@example.com --role Admin --json` in SuperCRM (izzy 0.1.0-alpha.35) exits 1 with "izzy couldn't make the account (other): SQLite Error 19: 'NOT NULL constraint failed: AspNetUsers.Created'." The kit's `ApplicationUser` has a required `Created` that izzy leaves empty. `--dry-run` succeeds, so the preview says it will work. In a sidebar starter with Individual accounts it works and gives `passwordLink`.
    - **Asked:** `user add` fills the account's required columns the way the app's Register page would (the kit's `Created` is the time it's made), or, where it can't know a value, the dry run refuses with which column and why, so the page can say so before anyone clicks Add.
    - **Why:** Add a Person… is how an app gets its first admin; in the CRM kit app it fails after the person confirmed a database change.
    - **Stopgap:** izzy's sentence shows in the page ("Nothing changed").
    - **Answered (alpha.36, `user.add-columns`):** Add a Person works in a CRM kit app; the test checks `filled.Created`.

## Settings › Email (Dec 6)

62. **`email add smtp --from` takes a name and only warns.** In SuperCRM (izzy 0.1.0-alpha.35), `izzy email add smtp --host localhost --port 1025 --from Maliwaln8 --dry-run --json` succeeds with the warning `--from is an email address, such as noreply@example.com, not "Maliwaln8": the name goes in --from-name.`, and Apply would write it. The schema's `From` (`email add smtp --help --json`) has no `format` or `pattern`, so the Email page can't tell before the review.
    - **Asked:** `From` in the schema with `"format": "email"` (or a `pattern` with `x-pattern-message`), and the dry run refusing a value that isn't an address (exit 1, the same sentence), as `set` and `add` refuse other values that can't work. Same for `email set --from`.
    - **Why:** an app that sends from a name fails at the first email, long after the setting was made. The page checks fields as they're typed from izzy's schema; this one has nothing to check against.
    - **Stopgap:** the Email page checks From itself (`fromBad` in `configure.js`: something@something) and says "Add an email address, such as noreply@example.com. Put the name in From name." under the field, with Review Changes waiting.
    - **Answered (alpha.36, `email.from-pattern`), stopgap gone (alpha.227):** the page checks From against izzy's `pattern` (`fromBad`).

63. **izzy doesn't recognize the email its own CRM kit sets up, and sets up a second one that doesn't build.** An app made with `izzy new kit crm` already sends email: the kit writes `Email/Mailer.cs` (with its own `EmailOptions`), `IdentityEmails` and `Reminders`, all reading the `Email` section, and `.izzy/items.json` records the kit. Yet `izzy email --json` in a fresh kit (izzy 0.1.0-alpha.35) says `provider: null`, so the Email tab offers to set email up. `email add smtp --dry-run --json` then creates `Email/EmailOptions.cs`, `Email/EmailSender.cs` and `Components/Account/IdentityEmailSender.cs` and registers them in Program.cs, with no warning and no conflict. After Apply, `dotnet build` fails: `Email/Mailer.cs(23,21): error CS0101: The namespace 'SuperCRM.Email' already contains a definition for 'EmailOptions'`. Program.cs also registers `IEmailSender<ApplicationUser>` twice (izzy's, then the kit's, which wins).
    - **Asked:** izzy treats the kit's email as set up: `email --json` reports it (its server and From from the `Email` section, the kit's files as `sender`, `settings` for `email set`), `email set` and `email check` work on it, and `email add smtp` refuses (exit 1: the app already sends email; `email set` changes it). Simplest may be for the kit to use the same sender `email add smtp` writes. Either way, izzy shouldn't write a file that defines a type the project already has.
    - **Why:** an app izzy made should be read correctly by izzy's own commands. The page's Review Changes listed three new files and looked safe; the app broke at the next build.
    - **Stopgap:** none in the extension (it shows what izzy reports). An app in this state is fixed by taking out izzy's three files and its Program.cs lines; the kit's own email keeps working from the same `Email` section.
    - **Answered (alpha.36, `kit.crm-email`, `email.add-once`):** nothing to build; `email add smtp`'s refusal shows in the page like any other.

## A new app's database (Dec 6)

64. **A new app's database isn't made until the app first runs, and nothing izzy offers makes it.** `izzy new kit crm` (izzy 0.1.0-alpha.35) writes the app and its migration (`Data/Migrations/00000000000000_InitialSchema`), but `Data/app.db` appears only when the app starts (`Data/Setup.cs` runs `MigrateAsync`, then the roles, the workspace and the sample data). Until then `izzy database check --json` gives `{ "ok": false, "error": { "kind": "database-missing", "field": "File", "message": "Data/app.db isn't there (…). dotnet ef database update makes it, with its tables." } }`, and `database tables` and `user --json` fail the same way. The app looks broken right after it was made. `dotnet ef database update` needs the `dotnet-ef` tool, which many machines don't have and the app's tool manifest doesn't list.
    - **Asked:** (a) a command that applies the app's migrations without `dotnet-ef`, under the existing verb: `izzy database update [--connection <Name>] [--project <path>] [--json]`, its JSON saying what was applied (`applied: [ids]`, `created: true` when it made the file or database) and failing with `check`'s error kinds. The extension would run it as a step after Create App's restore and build. (b) `database check`'s `database-missing` saying how this app makes it: when the app migrates on start (the kit's `MigrateAsync`, or any `Database.Migrate`/`EnsureCreated` izzy can see), something like `"migratesOnStart": true` and a message that says the app makes it the first time it runs, with `izzy database update` as the other way rather than `dotnet ef database update`.
    - **Why:** after New App the Database tab, Sign-in's Accounts and Show Tables all say the database can't be opened, with a command most people can't run. Running the app fixes it, but nothing says so.
    - **Stopgap:** Catalog › Apps starts the new app once after its build (until "Application started"), then stops it, as a step "Make the database"; the Database tab, on `database-missing`, says the app makes it the first time it runs, with Run the App. Both wait for a design pass.
    - **Answered (alpha.36, `database.update`, `database.migrates-on-start`):** the Database tab's pending-migrations card and Accounts' can't-read card copy `izzy database update` (alpha.227). The Make the database step and the not-made-yet line wait for the design board (`docs/design/first-database.md`).

## Preview as, with nothing to set up (Dec 6)

65. **Preview as should work in every app with sign-in with nothing to set up, as any account, not only as a role's first one.** izzy 0.1.0-alpha.35 already gives a person for each role and each policy (`preview --json`'s `derived` and `policy` people), which is what most people want: no test users to make. Two things still stand in the way.
    - **(a) Older apps don't have the piece.** An app made before alpha.34 has no `AddIzzyPreview`/`UseIzzyPreview`: `izzy preview --json` in SuperCRM says `installed: false`, and only `izzy preview add` adds them. `izzy upgrade --apply` doesn't (it moves the package to the version that has the piece but leaves Program.cs without it), nor do `init` or `auth add individual|entra|oidc` on an app that gains sign-in.
    - **(b) Only a role's first account.** A role's person acts as the app's first account with that role (SuperCRM's Viewer is taylor@northstar.example). Seeing the app as another account (a second Viewer whose records differ, the one whose email isn't confirmed) takes a person of your own with `--user`, written to `.izzy/preview.json`.
    - **Asked:** (a) `upgrade --apply`, `init` and `auth add individual|entra|oidc` include `preview add`'s change when the app has a login and lacks the piece (said in the change's `notes`), and `upgrade --plan --json` lists it under what the update changes. (b) The app's middleware takes `X-Izzy-Preview-As: user:<email>` for any account in the app's accounts database (Development and the run's token, as today), answering `X-Izzy-Preview: user:<email>` and refusing an unknown one with "Preview refused: no account <email>."; `preview --json` says it does (`"accounts": true`), without listing them (an app can have thousands: the extension lists them from `izzy user --json`, the first 50 and a filter, as the Sign-in tab's Accounts do).
    - **Why:** Israel (Dec 6): "ideally, in most cases I would just be able to preview with the built in users without having to setup a specific testing role." The people izzy gives are that, once the piece is there; previewing as an existing account finishes it.
    - **Stopgap:** (a) Settings › Sign-in › People to preview as lists izzy's people first and, when `installed` is false, offers **Add to Program.cs…** (`preview add`, reviewed in the page, then the app the extension runs restarts); the Preview's first-use card stays. (b) None: a person of your own with Acts as an account.
    - **Checked on alpha.41 (Dec 26):** a new starter with Individual accounts and the admin, helpdesk and requests kits have the piece. **The CRM kit doesn't:** `izzy new kit crm` has accounts but no `AddIzzyPreview`/`UseIzzyPreview`, so `preview --json` says `installed: false` in a brand-new app. Please add it to the kit too. (a) still stands for older apps: `upgrade --apply --to 0.1.0-alpha.41 --dry-run --json` on an alpha.36 CRM kit app adds no `AddIzzyPreview`, and `--plan --json` doesn't mention it.
66. **Two izzy versions on one machine delete each other's downloaded catalog, and izzy doesn't notice a damaged one.** Found Dec 26 with alpha.36 and alpha.41 side by side: an app that pins its izzy in `.config/dotnet-tools.json` while the global izzy is another version is the everyday case.
    - **What happens:** each version removes `~/.izzy/catalog/<other version>.pro` when it downloads its own. If the other is running, both can fail: `System.IO.IOException: Access to the path '…\.izzy\catalog\0.1.0-alpha.36.pro\admin' is denied` (an unhandled exception, with a stack trace), or `No catalog at …\0.1.0-alpha.36.pro`.
    - **Worse, a half-deleted catalog is used as if it were whole.** With six folders left in `0.1.0-alpha.41.pro`, signed in with the Pro preview: `add crud Activity --mode Grid --route activity-log --dry-run --json` gave `creates: []` with changes to `Program.cs` and `MainLayout.razor` (applying it would link to pages that don't exist), `add page legal` said "Legal page (legal) comes with a free IzzyBlazor account." (exit 4), and `doctor` said everything was ok.
    - **Asked:** (a) keep other versions' catalogs, or remove only ones unused for some weeks, and never fail a command because the clean-up couldn't delete a file. (b) Download to a temporary folder and rename it into place, with a marker or file count that's checked on use; download again when it doesn't match. (c) `doctor` checks it.
    - **Stopgap:** none.
67. **Two izzy commands at once crash when both renew the account key.** `new kit crm` run twice at the same moment, both exit with an unhandled `System.IO.IOException: The process cannot access the file '…\.izzy\key' because it is being used by another process` (`AccountSession.Save` in one, `AccountSession.ReadKey` in the other).
    - **Why:** the extension runs izzy side by side (a page's settings, blocks and components are read together), and an agent may run it beside the editor. It happens only when the key is due for renewal, so it looks random.
    - **Asked:** write the new key to a temporary file and rename it over the old one, open it for reading with `FileShare.ReadWrite | FileShare.Delete`, retry briefly, and carry on with the key in hand when renewal can't be saved.
    - **Stopgap:** none.
68. **`show page notes` says it fits the CRM kit, and `add page notes` refuses.** In an app from `izzy new kit crm`, `show page notes --json` has `fits: true, reason: null`; `add page notes --dry-run` exits 1 with "Security/Policies.cs keeps the app's roles and who has them (the CRM kit's), and the CRM kit has its own notes."
    - **Asked:** `fits: false` with that sentence as `reason`, as Users, Roles and Help center do. Worth checking the other new pages the same way.
    - **Stopgap:** the page shows izzy's refusal in its bar when it previews the change.
69. **What the new pages need before they're added, as data.** The Add page has to read these from izzy's sentences:
    - **(a)** `show page <id> --json`: `migration`, the name izzy suggests for the page's tables ("Notifications", "Notes", "ContactForm", "HelpCenter", "AuditLog"), null with none. The extension finds it with a pattern in `considerations`.
    - **(b)** `route`: where the page goes with its default settings, null for one that has no address (Notes is a section of other pages). The extension keeps a list of ids.
    - **(c)** `show page reports --json` in an app: `models`, the models a report can be made for, each with its date, amount and breakdown choices and izzy's own pick, as `add crud --help --json` gives its `models`. The extension uses CRUD's columns, and learns izzy's pick from the preview's `settings`.
70. **What CRUD's new list settings can use, as data.** `--views`, `--bulk`, `--board`, `--board-ask`, `--board-card` and `--import` are going on the extension's CRUD page, where people pick instead of typing. `add crud <Model> --help --json`'s `models[].columns` doesn't have what the pickers need (alpha.41).
    - **(a) A choice's values.** For `kind: "enum"`, add `values: [{ "name": "NoDecision", "label": "No decision" }]` in the enum's order, the label from `[Display]`. izzy already knows them: `--board Stage:Nope` answers "It takes Discovery, Qualified, Proposal, Negotiation, Won, Lost."
    - **(b) What each column can be used for,** as `searchable` and `filter` do for search and filters: `view` (`"choice"`, `"yesNo"`, `"account"` or null) and `canBeEmpty` (it can be asked for with `:none`), `bulk`, `board`, `boardReason` (text people can write) and `importKey` (`Value` is refused: "can't tell one record from another"), and whether it's `unique`, so the page can pick a good key and know when izzy will warn.
    - **(c) What an earlier run used.** These settings are "kept for later runs", but the page can't show what's kept. In `models[]`, `made`: the settings the model's pages were made with (`mode`, `views`, `bulk`, `board`, …), null when izzy hasn't made any.
    - **Why:** without (a) the page would have to read the app's C# itself, or make people type value names.
    - **Stopgap:** none; the page waits for its design board (`docs/design/crud-lists.md`).

## A new app's first warnings (Dec 26)

71. **A brand-new app starts with warnings about things izzy could have put there.** Checked on alpha.42 with `izzy app --json` and `izzy auth --json` in new apps:
    - **Every one tried** (starters blazor, docs, site and sidebar; the CRM kit) has `apple-icon-missing` and `description-missing`. The only icon is the IzzyBlazor `favicon.png`, 32 × 32.
    - **The CRM kit** also has `forwarded-headers`; the sidebar starter with Individual accounts doesn't.
    - **Asked:** (a) Starters and kits come with the whole icon set, made from the IzzyBlazor mark: `icon.svg`, `favicon.ico` or the 32px PNG, `apple-touch-icon.png` (180px), and the 192 and 512px PNGs with their `manifest.webmanifest`, all linked in App.razor.
    - (b) `description-missing` stays, but marked as a suggestion rather than something wrong (`"level": "suggestion"` in `warningsDetail`, `"warning"` for the rest). Only the person can write the description, and a made-up one would hide that it's missing.
    - (c) The CRM kit's Program.cs gets the forwarded headers the sidebar starter has, or the reason it shouldn't is in the warning.
    - **Why:** Israel (Dec 26) opened Settings on a new app and saw warning icons before changing anything. A warning should mean something needs a look.
    - **Stopgap:** none.
    - **Answered in alpha.44** (`warnings.level`): a new app has the whole icon set, `level` tells a suggestion from a warning, and the CRM kit reads the forwarded headers.

## A page's address (Dec 26)

72. **Changing a page's address, and what links to a page.** The Site Map's right-click menu now has Rename File… and Delete File…. The rename is VS Code's own: the C# extension updates the class, the tags and the C# that names it, and the `@page` line stays as it was. Nothing changes an address, because to the C# extension it's only text. In a new CRM kit app, 14 files have an address that starts with `deals`: `Href="deals"`, `NavigateTo("deals")`, `$"deals/{id}"`.
    - **Asked:** (a) `izzy set <file> --route <address> [--from <address>]`, beside `set <file> --access`, with `--dry-run --json` and `--expect` as usual. It changes the `@page` line, the page's nav link and the links to it written as text, in .razor and .cs. `--from` says which address when the page has several. An address another page has is refused, as `add page` does. The file and its class keep their names: the two are separate (Israel, Dec 26).
    - (b) In its JSON, `unsure: [{ path, line, column, text, reason }]`: the places that may lead to the page and that izzy leaves alone (an address put together in code, a `StartsWith("/settings")`), so the review can list them.
    - (c) `under: [{ path, from, to }]`: the pages whose addresses start with this one's (`/deals/{Id:int}` when `/deals` moves). They stay unless `--with-pages-under` is given, which moves them and their links too.
    - (d) `izzy routes <address> --json`: that page alone, with `links: [{ path, line, column, text, sure }]`, so the extension can say what still links to a page before it's deleted. `izzy routes` for a person could show the count.
    - **Stopgap:** none for the address: the menu doesn't offer it. Delete File… says that any links to the address will stop working, without saying where they are.
    - **Answered in alpha.44** (`set.route`, `routes.links`): as asked, plus `links` and `moved`.
73. **`add page` with a `{parameter}` in its address makes a page that can't open.** `izzy add page --name Zed --route 'deals/{Id:int}/zed'` writes `@page "/deals/{Id:int}/zed"` and no `Id` property. Blazor needs one: it throws "does not have a property matching the name 'Id'" when the page opens. (From Blazor's rules and izzy's `--diff`; not run.)
    - **Asked:** write a `[Parameter]` for each `{parameter}`, typed by its constraint (`:int` is `int`, none is `string?`, `?` makes it nullable, a catch-all is `string?`).
    - **Stopgap:** the Site Map's New Page Under This One… isn't offered on a page whose address has a parameter. A route typed by hand still gets there.
    - **Answered in alpha.44** (`page.parameters`): `add page` writes the `[Parameter]`s. The stopgap is gone.

## A picture for each layout (Dec 26)

74. **`show block <id> --json` has one picture per block, and the site has one per layout.** Seven blocks have a Layout: Hero, Features, Call to action, Testimonials, FAQ, Sign-up and Footer. The site has a light and a dark picture for each choice (`img/blocks/cta/split.webp`, `split-dark.webp`, 2560 × 1600). izzy's JSON (alpha.42 and alpha.43) gives only `picture`, with `screens` empty, so the page showed the banner while Split was picked.
    - **Asked:** (a) On the setting, `x-pictures: { "Split": { light, dark, light2x, dark2x, width, height } }`, a picture for each value of the `enum`, in the same shape as `picture`. Any setting that changes the look could have it later (Hero's Media, Empty state's Kind, Pricing's Billing have no pictures today).
    - (b) `picture` is the default layout's. Hero's is Split now, but `--layout` defaults to Centered.
    - (c) 1× files (1280 × 800) beside the 2× ones, as `picture` has.
    - **Stopgap:** the extension builds the addresses from `picture` and the layout's name (`layoutPictures` in `addPage.ts`), and falls back to `picture` when one doesn't load.
    - **Answered in alpha.44** (`show.block.pictures`): `x-pictures` on the Layout setting. The stopgap is gone.

## Colors (Dec 27)

75. **`color --json` doesn't say whether a color's dark one was given or worked out.** `color add` without `--dark` works it out from the light color, and lifts it when it wouldn't show on the dark surface (`#7a1a1a` gives `#a84640`). In `izzy color --json` both kinds are only `dark: "#…"`. The Appearance page's Colors tab shows Auto or Custom, and leaves out `--dark` for Auto when the light color changes, so it has to know which.
    - **Asked:** on each of `tokens`, `darkFrom: "light"` when `dark` is what izzy would work out from `light` today, else `"given"`. Comparing the two is enough: nothing needs to be kept in theme.css. The same for the text on it, `onFrom: "color" | "given"`.
    - **Why:** the tab took a dark color that differs from the light one as given, so a lifted one showed as Custom, and a new light color kept the old dark one.
    - **Stopgap:** the extension previews `color add auto-check --light <color> --dry-run --json` once for each light color and compares (`AutoDarks` in `appColors.ts`).
    - **Answered in alpha.44** (`color.from`): `darkFrom` and `onFrom` on each token. The stopgap is gone.

## Required settings (Dec 27)

76. **Settings a command can't do without aren't in its schema's `required`.** Checked on alpha.43: `required` is there for the ways to sign in (`ClientId`, `TenantId`, `Authority`), `color add` and `policy add`'s Name. It's missing where izzy itself refuses: `add page` and `add razor` without `--name`, `add page reports` without a model or `--sample`, `policy add` with nobody let in.
    - **Asked:** (a) `Name` in `required` for `add page --help --json` and `add razor --help --json`.
    - (b) `x-one-of: [["Role", "Authenticated", "Claim"]]` on `policy add`, and `[["Model", "Sample"]]` on Reports: at least one of each list is needed.
    - (c) `email add smtp` and `database add|set`: which settings have to be filled in for it to work, even though izzy writes the change without them. For email that's Host and From. For a database it depends on the kind, as `x-providers` does now: `x-required-for: ["sqlserver", "postgres"]` on Host and Name, `["sqlite"]` on File.
    - **Why:** the form-field pass (`docs/design/form-fields.md`) marks required fields on every page, and the other two IDEs will need the same list.
    - **Stopgap:** the extension keeps its own list.
    - **Answered in alpha.44** (`schema.required`): `required`, `x-one-of` and `x-required-for`. The stopgap is gone.

## App kits (Dec 28)

77. **A new Admin, Help desk or Requests app stops as it starts, because izzy writes no migration for its tables.** Checked on alpha.44: these kits write only `00000000000000_CreateIdentitySchema`, and `new kit` ends with "Then, in the app's folder: dotnet ef migrations add HelpDesk --output-dir Data/Migrations, then dotnet ef database update." (`AdminPages`, `Requests` for the others). `izzy database update` right after says "Nothing to apply". Help desk then stops in `Data/Setup.cs` with "no such table: DeskSettings". The CRM kit has no such step: it writes `00000000000000_InitialSchema` with everything.
    - **Asked:** (a) These three kits write their migration as the CRM kit does, so a new app starts with `izzy database update` alone.
    - (b) If a kit can't: `migration: { "name": "HelpDesk", "dir": "Data/Migrations" }` in `new … --dry-run --json` and in `show kit <id> --json`, as `show page` has `migration`. Today only the printed text says it.
    - (c) `izzy database update` and `database check` say when the models have changes no migration has (EF Core's `HasPendingModelChanges`), with the command to add one, instead of "Nothing to apply".
    - **Why:** Create App ran `izzy database update`, which answered `ok`, so the page said the app was ready.
    - **Stopgap:** the extension reads the name and folder from izzy's printed line (`migrationIn` in `appsPage.ts`) and runs `dotnet tool restore` and that `dotnet ef` command before `izzy database update`.
