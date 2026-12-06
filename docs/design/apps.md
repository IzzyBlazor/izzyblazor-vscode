# Design spec: Catalog › Apps

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` first (the product, the three IDEs, the UI kit, the rules) and `add.md` (the Add page, concept B, which Catalog › Pages, Blocks and Components already use). Everything there applies here and isn't repeated.

This spec covers **making a new app**: the starters and app kits in izzy's catalog, from every way in. It also asks where **Set Up IzzyBlazor in This App** (adding IzzyBlazor to an app the person already has) belongs.

Design each screen for the best experience, within the platform. Where izzy can't do something yet, design it as if it can and mark it **Waits for izzy**.

## Why this pass

The Catalog view's four rows are Pages, Blocks, Components and Apps (decided Dec 5). The first three open the Add page with their list ("Catalog · Pages" and so on). **Apps still opens the old flow**, because it had no board (Dec 5: "open what exists"). Today:

1. A **Quick Pick**, "New IzzyBlazor app: choose a starter or app kit": nine rows, the name, a tier label (Pro, No account) and the summary cut off at one line. No pictures, though every item has one.
2. A **settings form** in an editor tab (`formPanel.ts`, the form the Add page replaced everywhere else): Name and Location first (Browse), then izzy's settings, More settings folded, the izzy command, **Create App…**.
3. A **modal**, "Create SuperCRM with 212 files?", with the folder and izzy's warnings.
4. A **progress notification**, "Creating SuperCRM…", while izzy writes the files and restores packages. Cancellable.
5. A **notification**, "SuperCRM is ready." with Open Folder and Add to Workspace. On failure: "SuperCRM was created, but a step after that failed (restoring packages or building). The log has the details." with Open Folder and Show Log.

Search Catalog on a starter or kit opens the old **item page** (`itemPage.ts`: pictures, screens, settings, the command) with **Create an App**, which goes to step 2. It's the last screen that page still serves.

The person never sees a starter's pictures and screens while choosing, and choosing and setting it up happen in two different kinds of screen.

## How making an app differs from adding to one

- **A new folder, not the open app.** Nothing is changed, so there are no diffs to review. izzy can still preview what it will make (`--dry-run --json`: the files, the generated settings, warnings), which is all a review could show.
- **It can take a while.** izzy runs `dotnet new`, then restores packages: seconds to a minute or more on a first restore. Progress and cancel belong in the screen.
- **What comes next leaves this window.** Opening the new folder in this window reloads it, so the page and everything open goes away. Opening it in a new window keeps this one. Adding it to the workspace keeps both. The result has to make those choices clear, and say which is the default.
- **There may be no app open.** Catalog › Apps, Get Started and the welcome view ("This folder has no IzzyBlazor app") all work with an empty window. The page can't assume a project: no "· SuperCRM" in its title, no app to read.
- **Undo doesn't apply.** Deleting the folder is the undo. Don't offer Undo.

## What izzy's catalog offers (alpha.33, the latest)

The source of truth is izzy, not this list. `izzy list --json` gives each item's `kind` (`starter` or `kit`), `tier`, `tags`, `summary`, `picture` (light and dark) and `proChoices`. `izzy show starter|kit <id> --json` gives `screens` (each with a caption and alt text, light and dark), `parameters` (JSON Schema), `requires` and `considerations` (empty for all nine today), `components`, `modes`. Draw from those fields so a new starter izzy adds shows up without a redesign.

| Item | Kind | Tier | Tags | Screens | Summary |
| --- | --- | --- | --- | --- | --- |
| IzzyBlazor App | starter | free | App shell | 6 | Microsoft's Blazor Web App, with its options and more, plus IzzyBlazor's components and theme in every render mode. |
| Sidebar app | starter | account | App shell, Navigation | 2 | An app shell with a header and a sidebar that becomes a drawer on phones. |
| Collapsible sidebar app | starter | account | App shell, Navigation | 3 | A full-height sidebar that collapses to an icon rail, the brand at its top and the account at its foot. |
| Top navigation app | starter | account | App shell, Navigation | 2 | Links across the header, folding into a menu on phones, and a centered page column. |
| List and detail app | starter | account | App shell, Records | 5 | A sidebar of views, a list, and the chosen item beside it; on phones two screens. |
| Content site | starter | account | Website, Marketing | 2 | Links in the header, a centered page column and a footer, no sidebar. |
| Docs site | starter | account | Website, Content | 3 | Sections in a sidebar, each article's headings beside it, previous and next links. |
| CRM | kit | account | Records | 15 | Contacts, companies, deals and activities, with reports, roles, an audit log and sample data. |
| Admin | kit | **pro** | Admin | 12 | An app with its admin pages built, so admins can invite users, give them roles and check an audit log. |

Tiers as elsewhere: **free** needs nothing, **account** a free IzzyBlazor account (signed in), **pro** Pro. `proChoices` names setting values that are Pro on a free item (labeled where they're picked, gated when used).

### Their settings

Every item has **Name** (the project and namespace; izzy's default is the folder's name) and **Location** (the folder the app goes in). The extension asks for these itself, as Name and Location, so they can be checked before izzy runs; the last Location is remembered. Name must be a C# name (letters, digits, dots and underscores, starting with a letter), and the folder `<Location>/<Name>` must not already have files in it.

**The seven starters** (in izzy's order; each setting is in all seven unless noted):

| Group (suggested) | Settings |
| --- | --- |
| Rendering | Render mode (None, Server, WebAssembly, Auto; default Server), Every page interactive (off) |
| Sign-in | Sign-in (None, Individual, Entra, Oidc; default None). With Individual only: Let people register (on), Passwords (on), Confirm email before sign-in (on), Two-factor authentication (on) |
| Database | Database (None, SQLite, SQL Server, PostgreSQL; default None), Use SQL Server LocalDB (off) |
| Look | Theme preset (Standard, Compact, Soft, Editorial), Brand color (a name or a hex), Navigation (Sidebar or Top; IzzyBlazor App only), Content width (Auto, Full, 64, 72, 80; not Docs site, Content site or List and detail app), Shell style (Tinted, Inset, Flat, Canvas; not Docs or Content site) |
| Coding agents and editor | Connect coding agents (off), Leave out editor files (off) |
| Project | Leave out sample pages (IzzyBlazor App only), Target framework (net10.0 only), Exclude launch settings, No HTTPS, Use a Program class, Use a .dev.localhost address, No restore |

**The two kits** have fewer: Confirm email and Two-factor (they always have Individual sign-in), Connect coding agents, Leave out editor files, Brand color, Content width, Shell style, and the Project group without No HTTPS or Use a Program class. **Admin** adds **Sample records** (a Customers area made as CRUD Pages, so the audit log and each record's History show something).

The Look group repeats what Appearance edits after the app exists (Preset, Brand, Shell, Content width). The Appearance page draws Brand as dots with names and Preset as a switch with a one-line hint; the same controls here would make the two read as one thing.

### izzy's commands

- `izzy new starter|kit <id> -n <Name> -o <folder> [--<setting> <value> …] --dry-run --json`: what it will make (the files, the "generated" settings such as ports, warnings), in about a second.
- The same without `--dry-run`, with the preview's generated settings and `--expect <hash>`: writes the app. If anything differs from the preview, nothing is written (exit 6): show the preview again.
- Restore and build failures after the files are written leave a usable folder with an error: the person can open it and fix it.

## Set Up IzzyBlazor in This App

`izzy init` adds IzzyBlazor to an app the person already has: a Blazor Web App, or an MVC or Razor Pages app (which gets a Blazor root beside its pages). Its settings: Theme preset, Brand color, Render mode (for MVC and Razor Pages: None or Server), Keep Bootstrap (leaves it where App.razor links it), Connect coding agents, Leave out editor files. It **changes the open app**, so it reviews like an Add item (diffs, Apply, Undo).

Today it's a button in the welcome view ("This folder has no IzzyBlazor app": New App…, Set Up IzzyBlazor in This App…) and a command, opening the old Quick Pick steps. Please say where it belongs: an item in the Apps list ("Your own app"), its own page, or elsewhere.

## Ways in

- **Catalog › Apps** (the Catalog view): the page with its list, on the item last used, IzzyBlazor App the first time.
- **Get Started › Create an app or set one up**, the welcome view's **New App…**, the Command Palette's **New App…**: the same page.
- **Search Catalog** on a starter or kit: the page, on that item. The old item page then has nothing left to show and goes.

## States to draw

- **Choosing:** the list (pictures, tiers, tags as a filter, as Catalog › Pages draws them) and an item's page with its picture and screens.
- **Gated:** an account item while signed out, Admin without Pro, a Pro choice on a free item: labeled before, explained with Sign In / Get Pro when used, before izzy runs.
- **Filled, not valid:** a name that isn't a C# name, a folder that already has files, no Location.
- **Ready:** what izzy will make (from its preview: "Creates SuperCRM in D:\Apps\SuperCRM: 212 files, an SQLite database, Individual sign-in"), the command with copy, **Create App** (no review step follows, so maybe no ellipsis: your call).
- **Creating:** writing the files, then restoring packages, with izzy's lines as they come, and Cancel.
- **Created:** where it is, and the ways to open it (this window, a new window, add to the workspace), with one as the default; maybe what to do first (Preview with Hot Reload, Settings, Get Started's next step).
- **Created, but a later step failed:** restore or build; the folder is usable; open it, see the log.
- **izzy refused or failed:** its sentence and what to do next. A folder that changed since the preview (exit 6): shown again, nothing written.
- **No folder open** and **an app already open** in this window (opening the new one replaces it: say so).

## What to deliver

1. **Catalog › Apps** drawn at 600 px and 1400 px, dark and light, in the states above, from the click to the app open. Two or three concepts for the item's page (the settings' grouping, how much shows before More settings, the Look group), with a recommendation, consistent with Catalog › Pages and the Add page (the list, the page, the bar with the sentence, the command and the button).
2. **Creating and the result**, in the page: progress, cancel, the ways to open the app.
3. **Set Up IzzyBlazor in This App:** where it lives, and its screens if it moves.
4. **Get Started's and the welcome view's entries** if they change.

---

## Decisions

The board: https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y#play-e10c132c19d3 (`project/CatalogApps.dc.html` on the Configure canvas), P1 to P11, S1 and S2, and the welcome views. Israel's answers on the canvas (Dec 6): the list has **no thumbnails** (an icon, the name and a Pro/Account label, as in Catalog › Pages); the checkboxes' alignment fixed; a kit's fixed sign-in reads "Sign-in is fixed: Individual accounts, in an SQLite database." Concept C, as recommended (Israel, Dec 6: "yes. as recommended. build this next."). Built in two stages: Catalog › Apps with creating and the result, then Set Up IzzyBlazor in This App and the welcome views.

- **One page, the Add page's shape.** Catalog › Apps is the same page as Pages, Blocks and Components: the list (Starters, then App kits, names only; Pro always labeled, Account only while signed out; the tag filter), the item's picture in the IDE's theme, its screens, Docs. The tab is "Catalog · Apps", never "· <app>", since no app may be open. At 600 the list becomes two menus on top.
- **Concept C: numbered sections by how hard a choice is to change.** 1 Where it goes (Name, Location with Browse, "Creates D:\Apps\X", the last location used, checked as typed), 2 How it works ("Hard to change later": render mode and Every page interactive, sign-in with its four options, database), 3 Look (Appearance's controls: preset, brand dots, navigation, shell style, content width), 4 Details folded with its summary (coding agents, editor files, sample pages, framework, HTTPS, launch settings). A kit has fewer: section 2 is its sign-in options and Sample records. Not A (25 controls before the button), not B (the look hidden behind a summary).
- **The bar:** izzy's preview sentence (`new … --dry-run --json`, run again as settings change), the command with copy, **Create App** with no ellipsis (nothing asks again).
- **Gates:** an Account starter signed out shows the gate first, keeps the picture, screens and Docs; the settings fill in after sign-in. Admin without Pro can be filled in; the bar waits for Pro. A Pro value on a free item (P4, illustrative: izzy alpha.35 marks no starter value Pro) is labeled where it's picked, explained under the field with Get Pro and Use <the free one>.
- **Not valid (P5):** a C# name with a suggestion, a folder with files and Show the Folder; the bar says how many to fix.
- **Creating (P6), in the page:** the steps Write the files, Restore packages, Build, each with its time, izzy's lines folded open under them; Cancel stops after the current step and says the files stay. Clicking another item asks first. The extension can run these as steps without izzy's help: `new … --no-restore` (with `--expect`), then `dotnet restore`, then `dotnet build`.
- **Created (P7, P8):** "X is ready", the path, what it has, then **Open it**: Open in New Window (the default when a folder is open: Open Here would close it and this page), Open Here, Add to Workspace; with no folder open Open Here is the default and Add to Workspace isn't offered. "When it opens, Get Started shows the first steps." Create Another App. No Undo: deleting the folder is the undo, and the page says so.
- **A later step failed (P9):** the step, izzy's or dotnet's line, "the folder is usable", Restore Again and Show Log; the ways to open it stay.
- **Exit 6 (P10):** a banner naming what appeared in the folder, the error under Location, the preview current again. **izzy refused (P11):** its sentence, what to do, Show Log, Try Again; settings kept.
- **Set Up IzzyBlazor in This App is not an Apps item** (Apps make a new folder; Set Up changes the open app). Its own page, "Set Up IzzyBlazor · <app>" (S1): what izzy found (kind, framework, styles), then `izzy init`'s settings (render mode None or Server for MVC and Razor Pages, preset, brand, Keep Bootstrap on when the app links it, More settings), the bar with Review Changes; the review in the page like an Add item (S2), Apply, Undo, Build the App. Opened from the Project view's welcome (shown when the folder has an app without IzzyBlazor), the Command Palette, and a link at the foot of the Apps list in that case.
- **Welcome views:** no folder open: "No folder is open." with **New App…** (opens Catalog › Apps) and Open Folder…; an app without IzzyBlazor: "OldCrm is a Razor Pages app without IzzyBlazor." with **Set Up IzzyBlazor in This App…** first and New App… second. Get Started's "Create an app or set one up" opens the same two pages.
- **What goes:** New App's Quick Pick, the old form and modal, the progress and result notifications, and the starters' and kits' item page (`itemPage.ts`).

**Stage 2 built (alpha.206, Dec 6):** Set Up IzzyBlazor in This App as its own page (S1, S2) and Get Started as the one place to start (the redrawn Get Started frames): no Project view until there is an IzzyBlazor app, the current step with one line and only the buttons that fit the folder, and Get Started folded with its count once the app exists.
