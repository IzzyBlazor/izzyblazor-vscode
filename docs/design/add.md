# Design spec: Add

For the designer drawing the IzzyBlazor extension's screens. This is the second section after **Configure** (`project.md`, decided Dec 4 on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y). Read `project.md` first: it describes the product, the three IDEs, the UI kit (tree rows, Quick Pick, notifications, webview pages with VS Code Elements and theme variables only), the product owner's rules, and the Configure decisions. Everything there applies here and isn't repeated.

This spec covers **everything that adds something new to the person's app**: the rows under Project › Add, the same flows from their other entry points, the six **Page Templates** (Users, Roles, Audit log, Access denied, Legal, Maintenance) and the twelve **blocks** in izzy's catalog. It doesn't cover inserting a component's tag or example at the cursor, or drag and drop (the "editing a page" section, later), or New App (the "first run" section, later). The settings form and the review are shared with those, so what's decided here sets the pattern for them.

Design each screen for the best experience, within the platform. Where izzy can't do something yet, design it as if it can and mark it **Waits for izzy**.

## Why this pass

The Add flows were built before any design pass, one at a time, and now differ from Configure and from each other:

- **Two ways to review.** Configure reviews in its page: the files with +/−, Apply and Discard in the page, each diff opening beside it, then "Changed …" with Undo and Build the App in the page. Every Add flow instead opens the diffs, asks "3 files to change. Apply?" in a notification, and offers Undo and the build in more notifications.
- **Two ways to ask for settings.** A form with four settings or fewer is a series of Quick Pick steps; a longer one is a form page. The same item can be either, depending on how many settings izzy lists.
- **Forms that open slowly and lose context.** CRUD's model list is a dropdown whose unusable models are explained in a modal. A model's settings come from a second izzy call (about 2 s, now asked ahead).
- **Gates in different places.** CRUD Pages is gated before its form; a block's tier is checked before its form; izzy's own refusal is a modal after.

Settle **one shape for adding something**, then draw each item in it.

## What's there today

### Project › Add (rows, in this order)

| Row | Tooltip today | izzy |
| --- | --- | --- |
| New Page… | A .razor page with a route, render mode and layout, optionally added to the app's navigation. | `add page --name … [--route] [--folder] [--mode] [--layout] [--nav] [--access]` |
| New Component… | A .razor component without a route. | `add razor --name … [--folder] [--parameter Name:type …] [--child-content] [--typeparam T] [--item-template] [--code-behind] [--css]` |
| CRUD Data Grid… | One page whose grid lists a model class's records and adds, edits and deletes them in a dialog. | `add crud <Model> --mode Grid …` |
| CRUD Pages… (Pro) | A list with filters, a page for each record and a form page, for a model class with many fields. | `add crud <Model> --mode Pages …` |

Add is open by default; it sits under the closed Configure group (decided: what the app is, then what goes in it).

### Other entry points to the same flows

- **Explorer:** right-click a folder → New Page… / New Component… (that folder filled in); right-click a .cs file → CRUD Data Grid… / CRUD Pages… (that model filled in).
- **Command Palette:** every row above.
- **Catalog view and its item pages:** Add to App on a block (a hero, pricing, a footer), a page design, a kit or starter (the last two make a new app: not this section).
- **Editor:** the + button and the IzzyBlazor menu in a .razor page add a block at the cursor. The block's form gets **Page** and **Line**, filled from the cursor, which can be changed (`add block <id> --at <file>:<line>`).

### The settings form (`formPanel.ts`), today

An editor tab: title, subtitle, the important settings, **More settings** folded with a summary of what's in it, notes under fields, a live line under the fields saying what will be created and changed (izzy previews as you type), the izzy command with copy, and **Review Changes**. izzy describes the settings (JSON Schema: type, default, enum with titles, pattern with a message, `x-format` for paths and parameters, "Left out" notes for settings that don't apply). Four settings or fewer: Quick Pick steps instead.

## The items

### What izzy's catalog offers (alpha.33, the latest)

The source of truth is izzy, not this list: `izzy list --json` gives every item with its kind, tier, tags, summary, picture and screens; `izzy show <kind> <id> --json` gives an item's settings (`parameters`, JSON Schema), what it needs (`requires`) and what to know before adding it (`considerations`). Draw items from those fields, so a new item izzy adds shows up without a redesign. Settings named `Routable` and `Standalone` are for the docs' previews: never shown.

What adds to an existing app (kits and starters make a new app: the first-run section):

| Kind | Items (tier) |
| --- | --- |
| Pages (9) | Page (free) and Component (free): New Page and New Component. CRUD (free account; Pages mode and more are Pro). Users and roles, Roles and permissions, Audit log (Pro). Access denied, Legal page, Maintenance page (free account). |
| Blocks (12, all free account) | Blog articles, Contact, Cookie consent, Empty state, FAQ, Features, Footer, Hero, Pricing, Sign-up, Team, Testimonials. |
| Recipe (1) | Email (SMTP): now Configure › Email; izzy still lists it (hand-off 43). |

Tiers: **free** needs nothing; **account** needs a free IzzyBlazor account (signed in); **pro** needs Pro. Every item has a **picture** and most have **screens** (light and dark): use them wherever an item is picked.

### New Page…

**Job:** a blank page with an address.

**Settings** (`add page --help --json`): **Name** (a C# name; izzy refuses "Test Page", so the field reads words as the name they should be), **Route** (placeholder shows what izzy makes from the name: TestPage → /test-page), **Folder** (Browse), **Render mode** (Static, Server, WebAssembly, Auto), **Layout** (the app's layouts), **Add to the navigation** (on by default when the app has a nav menu), **Who may open it** (Everyone, Anyone signed in, or one of the app's policies; Site Map's Who May Open It… uses the same choice).

**After:** the new page opens in the editor. Its route shows in the Site Map.

### New Component…

**Job:** a component with no address.

**Settings** (`add razor --help --json`): **Name**, **Folder** (Browse), **Parameters** (a list: each a name and a type, the type picked from the component's type parameters, common types and the app's model classes, or typed), **Content between its tags** (`ChildContent`), **Type parameter** (`TItem`), **Item template**, **C# in a code-behind file**, **Its own CSS file**.

### CRUD Data Grid… and CRUD Pages… (a free account; Pages is Pro)

**Job:** pages that list, add, edit and delete a model class's records. Data Grid: one page, the grid adds and edits in a dialog. Pages: a list with filters, a page for each record, a form page.

**Settings** (`add crud [<Model>] --help --json`):

- **Model.** izzy lists the app's model classes, each with the modes it can use and a note when it can't be used ("no key property", "Mode Pages only"). Today: a dropdown, with the reasons for unusable ones in a modal. Draw a picker that shows them all, with why.
- **Mode** (Grid / Pages). Opening from CRUD Pages starts on Pages; it can be changed.
- **What people can do:** view, add, edit, delete (`--actions`; view alone is a list to read).
- **Columns** (`--fields`, Pro), **the column a linked record is shown by** (`--display`, Pro), **search** (which columns, Pro; none is free), **filters** (Pro) and where they sit (a bar, the column headers, both).
- **Where the data lives** (`--store`: Entity Framework, in memory, Dapper (Pro), behind an API for pages in the browser (Pro)), its connection and context. A model pulled from the database for Dapper defaults to Dapper.
- **Address, folder, layout, render mode, navigation link and its icon, the words** (plural and singular names).
- **Who may open them** (`--access`), or a policy each for view, edit, add and delete.
- **Several models in one run** (Pro).
- **One page alone** (Pro): `add page list|details|form <Model>` makes only the list, a record's page or the form, on the same options. A page links to the model's other pages; one not made yet gets a TODO comment and izzy names the command that makes it. Draw how someone picks "only the list" (or adds the missing form page later).

A run again for a model keeps what it was made with (mode, address, columns …) unless changed.

**No model yet:** the app's tables in Configure › Database › Tables can be made into models (Pro), and the picker should say so rather than only listing nothing.

**Waits for izzy (hand-off 40):** `add crud` on an address another page already has.

#### CRUD, second pass (Israel, Dec 5)

Built from the canvas (D1 to D8) in alpha.106, then looked at: **the layout is off.** "If I select a model, I may not know what columns it has, and I have to scroll all the way to the bottom to see them." The build put Columns, Search and Filters under More settings, after the address, the words, navigation and access, so what the pages will *show* is the last thing on a long page, closed. (The canvas' D1 did draw "Deal's fields" right under the model, a read-only table with each field's type and notes; the build missed it.) The canvas' "Several at once (Pro)" checkbox over the model list stands for "Several models in one run" above: the list's radios become checkboxes, and the settings under it apply to every model picked. It isn't built yet: izzy takes one model per `add crud`, so the page would run izzy once per model. Redraw the CRUD form with what the person is deciding in mind: *which records, shown how, edited by whom.*

**What's built, top to bottom** (screenshots from `harness/add.js`): Model as a scrolling list (13 rows in SuperCRM, about 300 px tall, each with its field count, links and mode chips); Mode (Data Grid / Pages); Make (Pages only: all three, or one page); What people can do (View, Add, Edit, Delete); Where the data lives; Address; the words (plural, singular); Navigation; Who may open them; then closed **More settings**: Columns, A linked record is shown by, Search, Filters, Where the filters go, Render mode, folder name, icon, folder, layout. The bar (what izzy will make, the command, Review Changes) sticks to the bottom.

**What izzy gives for each model** (`add crud --help --json`, `models[]`, alpha.33), so the columns can be shown the moment a model is picked, with no extra izzy run:

- `columns[]`: `name`, `label`, `kind` (text, longtext, email, phone, url, integer, decimal, date, datetime, bool, enum, link), `type`, `required`, `readOnly`, `shown` (false: not a column at all, such as a computed property), `neededFor` (the actions whose form must have it: a required column is locked while people can add or edit), `searchable` and `searchDefault`, `filter` (choice, record, dates, range, yes/no, or null with `filterWhy`: "text, which the search covers") and `filterDefault`.
- `references`, `collections` (what it links to and what links to it), `contexts`, `key`, `modes`, `note`.
- SuperCRM's for scale: Activity has 13 columns (links to Contact, Deal, AssignedTo, CreatedBy; Agenda is long text), Contact 12, Deal 12, Company 11, Supplier 3, CompanyLogo 1. UserRow can use Pages only. 13 models in all.
- izzy's defaults per model (`add crud <Model> --help --json`): plural, singular, address, store, folder name.

**Is the workflow clear?** (Israel asked on the canvas, Dec 5.) For one model, mostly, but the order follows izzy's flags, not the decisions. (1) Mode comes after the fields and repeats the side list's choice; it decides what the rest means, so it goes first or only in the side list. (2) The fields table's greyed boxes don't say why (Pro), and Search and Filters, about the same fields, are in More settings: one table, Shown / Search / Filter. (3) What people can do and Who may open them are one decision split by the store, address, words and navigation. (4) The store, words and address are mostly izzy's defaults: one summary line that opens to edit. (5) The model list folds to the picked model with Change. Suggested order: model, mode, what the pages show, who can do what, where it goes and how it's stored (a line), More settings. Several at once: shared settings as they are, a per-model switcher over fields, address and words (the design agent's proposal on the canvas); Israel: izzy could take per-model settings in one run or not, either works. **Decided (Israel, Dec 5): redraw** D1 to D4 in three sections (1 · Model with its fields, 2 · Pages, 3 · Details folded with a summary) and add D9, several models with model tabs; the extension's two changes (search and filters in the fields table, actions beside access) went to the design agent with it.

**Redrawn (Dec 5), decided before building (Israel):** build D1 to D9 as drawn, and align the whole Add page to its canvases (the side list with names only, no page heading, the bar: the sentence, then Review Changes, the command and copy in one row; New Blank Page's and New Component's fields as on theirs); Page Templates and Blocks stay out of the side list until built. Where the canvas and izzy differ: (1) without Pro, Details shows izzy's default search and filter columns, fixed, with "Picking them is Pro" (no search is free), and the review's Left out line follows izzy; (2) Several at once: tabs over each model's fields; Address and Words show izzy's default for each model, read-only, since izzy takes one `--route`/`--plural`/`--singular` per run (hand-off 51 asks for them per model); (3) an address taken is an error and Review Changes waits ("Pick another."; no "or replace that page" until hand-off 40). The field notes are only what izzy's data says: the key, set by the app (`readOnly`), long text.

**After the build (Dec 5, Israel):** no Mode field in section 2: CRUD Data Grid and CRUD Pages in the side list are the mode. Its line moves under the title as the item's description ("One page: the grid lists Deals…" / "A list with filters, a page for each Deal, and a form page."). A model that can use only the other mode switches the side list's item, with a note under the title ("UserRow can use Pages only, so this is CRUD Pages now."); picking an item the model can't use picks the first model that can ("…, so Activity is picked."). The gate's Use Data Grid selects CRUD Data Grid.

**Project › Add (Dec 5, Israel, on the canvas):** not one row per item, since the page's list will hold many page types (admin pages, templates, blocks). Built (alpha.118, Israel: build them now): shortcuts by kind, each opening the page on its group: **Page…** (blank, or from a template), **Component…**, **CRUD…** (list, add, edit, delete a model), **Block…** (a section in a page). The page's list uses the same groups: Pages, Components, For a model, Blocks. The rows don't grow as izzy adds templates and blocks; only the page does.

**Questions for the canvas:**

1. **Where the columns go.** Up front, right after the model? One table of the model's columns with a row each and Shown / Search / Filter as columns (needed ones locked, with why; a column that can't filter says izzy's `filterWhy`) instead of three separate checkbox lists? Or a preview of the list or grid the pages will have, its columns in order, beside the settings? Israel, on the canvas' model row "Deal 14 fields · links Contact, Company": a count you can't open is a tease. Whatever names a model's fields should show them where it says it. And the row's chevron reads as an expander that would open them, but it doesn't: a chevron must open what it promises, or not be there.
2. **The model picker.** 13 rows at 300 px pushes everything down, and you pick a model once. A compact picker (a dropdown or combobox with each model's facts and modes, unusable ones with why) with the chosen model's summary under it? Keep the full list only when the app has few models?
3. **Hierarchy.** Which settings belong up front (model, mode, columns, what people can do, who may open them?) and which are rarely changed (store, words, address, folder, icon, render mode, layout)? A two-column layout at 1400 (the settings, and the columns or preview beside them)?
4. **Pro labels** on Search (picking its columns is Pro; no search is free) where the columns are chosen, not in a separate list.
5. **One page alone** (Pages › Make): does picking "only the form" change which columns matter (the form's, not the list's)?

**States to draw:** 1400 and 600, dark and light. Activity picked (13 columns, links, a long-text column, required ones locked for Add and Edit); Supplier (3 columns); UserRow (Pages only) from CRUD Data Grid; search columns changed without Pro; View only (a list to read: nothing locked). Keep everything else as decided above (gates at the top, review and result in the page, the bar).

### Page Templates

Six of the nine pages are designs the app can have once: each is `izzy add page <id>` (`users`, `roles`, `audit-log`, `access-denied`, `legal`, `maintenance`), each with its own settings, picture and screens, grouped by izzy's tags (Account, Records, Errors and status, Legal, Content). Today they're only in the Catalog view's Pages group, added through the catalog's form, and nothing says which the app already has. Draw them as **one set, Page Templates**, each saying whether the app has it, what it needs first, and Add… or Open.

#### Admin pages: Users, Roles, Audit log (Pro)

**Job:** the pages an app's admins use. Three, each `add page <kind>`, each Pro, each for apps with **individual accounts** (Configure › Sign-in). Each page asks for a policy the Admin role has.

| Page | At | What it gives | izzy |
| --- | --- | --- | --- |
| **Users** | /admin/users | Everyone who can sign in, with search and filters; invite people by email; each person's name and roles; send a password reset, unlock, reset two-factor, deactivate, delete. | `add page users [--mode grid\|pages] [--admin <email> …]` |
| **Roles** | /admin/roles | The app's roles, what each is for and who has it, and a page per role where an Admin ticks what it lets people do. The app's policies become permissions. | `add page roles` |
| **Audit log** | /admin/audit | Every change to a logged record (each field before and after) and every sign-in, newest first, filtered by person, action, type and date; a page per event; a record's history on its own page. | `add page audit-log` |

What matters to the person, and the design has to show:

- **Order.** izzy: add the **audit log** and **email** (Configure › Email) **before Users**. The Users pages log their actions and email invites only if the app has those when they're made.
- **Users' mode is chosen once.** Grid (one page, dialogs to invite and edit) or Pages (a list, a page per person, an invite page). A run again keeps the mode; changing it means deleting the Users pages first.
- **The first Admin.** `--admin <email>` names them in appsettings.json: they get the Admin role when they sign in, once their email is confirmed, and outside Development only in an app that sends email. Without it, Configure › Sign-in's Give a User Roles does it by hand.
- **Roles changes how access works.** After it, policies are permissions ticked on the Roles page, and `add crud` gives each model's pages their own permissions (Customers.View, .Add, .Edit, .Delete). For pages made before, izzy prints the `set --access` lines that move them onto permissions: draw where those go.
- **The audit log needs a migration.** Its table goes in the accounts' context: `dotnet ef migrations add` makes it. Models are logged when they have `[Audited]`, which izzy puts on the models CRUD pages were made for.
- **Which ones the app has already.** `izzy auth --json` has `users` (null in SuperCRM); **Waits for izzy**: confirm what it says when the pages exist, and the same for Roles and the audit log.

Where they live is the open question: a Project › Add row (Admin Pages…), a section of Configure › Sign-in (beside accounts, roles and Give a User Roles), the Policies tab (Roles turns policies into permissions), or a combination. Draw two or three concepts with a recommendation.

Not available yet: removing them (**Waits for izzy**, not asked).

#### Access denied, Legal, Maintenance (free account)

Checked against alpha.33 (previews only): `add page legal` makes `Components/Pages/Privacy.razor`; `add page maintenance` makes its page and `Maintenance.cs` and changes Program.cs and appsettings.json; `add page access-denied` is a conflict with the starter's page until `--overwrite`.

| Page | What it gives | Settings (`show page <id> --json`) | What to show the person |
| --- | --- | --- | --- |
| **Access denied** | For people signed in without the role a page needs: names the role and who can give it, offers to switch accounts. | None to choose. | Needs individual accounts (Identity sends people there). It replaces the starter's `Components/Account/Pages/AccessDenied.razor`, so izzy needs `--overwrite`: say the old page is replaced and show it in the review. |
| **Legal** | A privacy policy, terms or any long page of prose, in numbered sections with an "On this page" list that follows you down. | **Title** (Privacy policy), **Route** (privacy), **Email** for questions (privacy@example.com), **Name** of the component (Privacy). | The text is a sample: it must be replaced and checked by someone who can advise. A Razor Page at the same address (`Pages/Privacy.cshtml`) stops showing. It can be added more than once (privacy, terms). |
| **Maintenance** | During planned work every request gets this page with status 503, saying when the app is back. | **Route** where it's always shown (maintenance), **Status page** address (optional, kept in appsettings.json), **Name** (Maintenance). | It's on while `Maintenance:Enabled` is true in appsettings.json: turning maintenance on and off is a setting of the app, not a page to add again (could belong on Configure › App). If App.razor sets the theme, the page's own `IzzyTheme` should match. |

**Waits for izzy:** which of these the app has (`.izzy/items.json` records what izzy made, but not pages made by hand or removed since); a command to turn maintenance on and off (not asked).

### Blocks

**Job:** a section from the catalog put into one of the app's pages, or into a layout. Twelve, all needing a free account (the gate comes before the form). Each has its own settings (`show block <id> --json`), its text prefilled with the app's name (`{{ProjectName}}`), and a place: **Into** (izzy's default: Home.razor for most, MainLayout.razor for Cookie consent) or **Page** and **Line** (`--at <file>:<line>`).

**Entry points:** the Catalog item page's Add to App, the editor's + and menu at the cursor (Page and Line filled from the cursor, both changeable), the Command Palette.

| Block | Its settings (besides the place) | What to show the person (izzy's considerations) |
| --- | --- | --- |
| Hero | Layout (Centered, Split), eyebrow and its link, headline, subhead, two buttons' text and links, media (Screenshot, Image, None), the screenshot's address or the image and its alt text, heading level (1, 2) | Its headline is the page's main heading unless the heading level is 2: a page with a level-1 heading already needs one or the other. |
| Features | Layout (Grid, Rows), columns (3, 2), title, lead | |
| Pricing | Billing (monthly and yearly, monthly only), eyebrow, title, lead, heading level, the compare link | |
| Testimonials | Layout (Quote, Cards, Logos, Stats), quote, author, role, photo | |
| Team | Title, lead, the hiring line and its link | |
| FAQ | Layout (Stacked, Split), title, lead, first open, one open at a time, the contact prompt and link | |
| Blog articles | Title, lead, the all-posts link | |
| Sign-up | Layout (Band, Split, Card), kind (Waitlist, Newsletter), a consent box, the privacy link | It doesn't store the address or send a confirmation: that's the app's to add where `SaveAsync` says. Works on a static page. |
| Contact | Title, lead, the privacy line and link | It doesn't send or store the message: that's the app's to add where `Send` says. Works on a static page. |
| Empty state | Kind (first use, no results), the action's link | For an empty list: it goes inside a list's page, not on its own. |
| Footer | Layout (Simple, Columns), show the brand, the copyright holder, links | It belongs to a layout: it goes nowhere unless a layout is picked as its place. |
| Cookie consent | The settings page's address, the policy link, floating, the names of its parts | The notice goes in the layout and the settings page at its own address. It keeps the visitor's choice; loading non-essential scripts only when `Consent.Allows` says so is the app's to add. Partly works in WebAssembly. |

Links in blocks point at pages the app may not have (privacy, contact, get-started): the design should say which don't exist yet and offer the Page Template that fills one (Legal for privacy).

**Open (asked Nov 29):** + from a file with no `@page` (App.razor) fills Page with that file; it could fall back to izzy's default instead.

### Related, drawn in other sections

- **A component's tag or docs example at the cursor** (`add component <Name> --at …`, the Components view, drag and drop): editing a page.
- **New App, kits and starters** (`new`, `init`; the Admin kit (Pro) makes an app with the admin pages built, and `new … --users` adds Users): first run.
- **The app's own colors** (`color add`): Appearance.
- **Models from the database's tables** (`database pull`, Pro): Configure › Database › Tables, built. CRUD's model picker should offer it when the app has no model for a table.

## States to draw for each item

- **Opening:** before izzy has answered (forms now open from kept answers, so this is rare but possible on the first open).
- **Filled, not valid:** a name that isn't a C# name, a route another page has, a required field empty, said under the field as typed.
- **Gated:** Pro or a free account needed: labeled before, explained and offered when used, before izzy runs.
- **Can't be added here:** no model class (CRUD), no individual accounts (Admin Pages), a model izzy can't use, Users already added in the other mode.
- **Review:** the files (new / changed, +/−), packages added, izzy's warnings and notes (CRUD's "Left out" settings, Admin Pages' order), Apply and Discard.
- **Applied:** what changed, Undo, Build the App, and the next useful step (open the new page, preview it, add its migration).
- **izzy refused or failed:** its sentence and what to do next.

## What to deliver

1. **The shape of adding something,** shared by every item here and later by New App and the editor's inserts: where the settings are asked (a page per item, one Add page with the items listed, the form page as it is), how review and Apply look, and where the result and Undo go. Two or three concepts with a recommendation, consistent with the Configure page (review in the page, diffs native, the bar with the command).
2. **Project › Add's rows** (labels, descriptions, Pro labels, hover buttons) and whether Admin Pages is one of them.
3. **Each item** drawn at 600 px and 1400 px, dark and light, in the states above, step by step from the click to the change applied. SuperCRM's data: models Contact, Company, Deal, Activity, Note, UserRow; policies ViewRecords, EditRecords, ManageUsers, ViewAudit; roles Admin, Manager, Viewer; no Users, Roles or audit-log pages yet.
4. **Admin Pages and the other page designs** (Access denied, Legal, Maintenance): two or three concepts for where they live, as one set of Page Templates, with the admin pages' order and one-time choices made clear, and where maintenance is turned on and off.
5. **CRUD:** the model picker with unusable models and why (and no model yet); picking one page alone.
6. **Blocks:** picking one (pictures, izzy's tags), its place (Into, or Page and Line), and izzy's considerations shown where they matter (a layout's footer, a hero's heading level, a form that's the app's to finish).

---

## Decisions

(Filled in from the product owner's answers on the canvas.)

- **"Page Templates"** (Israel, Dec 5, on the canvas): the six pages izzy's catalog adds once (Users, Roles, Audit log, Access denied, Legal, Maintenance), beside **Blocks** for sections, as Telerik and Radzen name them. Whole apps keep izzy's words, starters and kits, so "template" appears only as "Page Templates". The Catalog view's Pages group is renamed to match.
- **Concept B, one Add page** (Israel, Dec 5: "implement the recommendations"): every way in (Project › Add, the Explorer, the Command Palette, later the Catalog and the editor) opens "Add · <app>" on its item, the items down the side (a picker under 600 px). Settings, review and result all happen in the page, the diffs in the IDE's own diff editor beside it, as on Configure. No Quick Pick steps and no notification asks: the Name field takes focus and Ctrl+Enter reviews.
- **"New Blank Page…"** (as on the canvas) with "with an address", and New Component… with "A .razor component used by tag" (Israel, Dec 5: with a page item beside it, a component having no address is obvious); the CRUD rows say "one page, dialogs" and "list, record, form" (with "Pro ·" while the person hasn't Pro).
- **Checked as typed, before izzy runs:** a name that isn't a C# name (with the fix, "Use TestPage"), an address another page has (and whose file), a folder outside the app, a parameter that isn't a C# name or is there twice. Review Changes waits.
- **After Apply:** what changed with Undo and Build the App, then Next (open the file; for a page, Preview It and Show in Site Map), and Add another…. Undo says so in the page and offers the settings as they were. izzy's refusal (a file already there) is its own sentence in the page, with Back to Settings and Show izzy's Output. A file changed after the review: nothing written, the new review says so.
- **The open questions, as drawn** (Israel took the recommendations): Roles runs izzy's `set --access` lines for older pages in the same review (a checkbox, on by default); a block from + in a file with no `@page` keeps that file as Page; the audit log's migration is a next step on the Add page; maintenance on and off goes on Configure › App (waits for izzy); signed out, rows that need a free account say "Account". The first Admin's email is optional and starts empty.
- **CRUD on the page** (alpha.106): drawn as D1 to D8; the address taken is a note under the field, not a stop (the review asks before replacing, until hand-off 40); only what izzy marks Pro is gated (Pages, the Dapper and Http stores, picking the search's columns).
- **Page Templates as built (alpha.119, Dec 5; Israel: go ahead):** as the AdminPages and SitePages boards draw them, with izzy alpha.33's differences: a template izzy won't add to the app (the CRM kit's own Users, Roles and audit log) is **Not for this app** with the reason, no Add…; the admin pages' access is fixed by izzy (`--access` is refused), so Who may open it is text (ManageUsers, ViewAudit); First Admin is the extension's field sending `--admin` (not in izzy's settings); the audit log needs sign-in of any kind and an Entity Framework database, not individual accounts; whether the app has each is the extension's reading of `.izzy/items.json`, `auth --json`'s `users` and the app's routes (hand-offs 52 and 53). Not built: Roles' checkbox for izzy's `set --access` lines (izzy prints them; not yet seen, since SuperCRM can't take Roles), the migration reviewed in the page (the result gives the command to copy), maintenance on and off in Configure › App (waits for izzy).
- **Each template its own item (alpha.123, Dec 5; Israel on the canvas: the set was a third level of navigation, with no docs link and no pictures):** every template is an item under Pages (`tpl:<id>`), the page picture first (izzy's light or dark screen by the IDE's theme, no switch; its other screens as thumbnails), Docs ↗, In the app with Open; the admin order strip on the three admin items with their own step outlined. The list has Filter by name and an unlabeled tag dropdown ("All tags"; items with no tags always show); at 600 the picker is the item and the tag dropdowns. The group "For a model" is "CRUD", as drawn.
- **Blocks as built (alpha.133, Dec 5; the Blocks board, K1 to K11):** each block is its own item, `blk:<id>`, under Blocks at the end of the list in the site's order (Hero first), the same picture-first page as a template. Where izzy and the board differ: (1) izzy's tags and settings, not the board's illustrative ones: `x-hidden` settings aren't shown (so Cookie consent's Floating isn't), and Hero's address and image only show for the media that uses them; (2) the Pro values `x-tiers` marks (FAQ's Split, Features' Rows, Footer's Columns, Testimonials' Cards, Logos and Stats) are labeled on their switch and gated (Get Pro…, Use <the free one>); with the preview they fail inside izzy (hand-off 55); (3) Hero's heading note is izzy's own preview warning, shown by Heading level with "Use 2", only when izzy says the page has a level-1 heading, so the extension never reads the page; (4) Footer and Empty state have no default place in izzy (it would only print the markup): Footer's Layout starts on the app's default layout, Empty state's Page starts empty and Add Block… waits for one; (5) the other considerations go above the picture, each under a label for what it is (Needs for `requires`, Yours to finish, Good to know), at a paragraph's width with no box (alpha.134, Israel: one full-width box of look-alike lines was hard to read), except those about a setting or a flag (`--at`), which the place section says instead; (6) Where it goes is a switch, In a page (In a layout) or At a line, with the app's pages by address and its layouts, and a file from the cursor kept as it is (App.razor · no address, as decided); (7) a text and its own link sit side by side (Primary text | Primary link); a link to an address the app has no page at says so, with New Blank Page at that address or, for privacy and terms, the Legal page with its address filled in. After Apply: Preview the page (/ for a layout), Open it, Open <the method izzy says is the app's to finish>, and a button per missing page. **Stage 5 (alpha.137):** the Catalog's Add to App, the editor's +, Ctrl+Alt+I and a drop open the Add page on the block (or page template) instead of the old form: from the cursor with Where it goes set to At a line (`Into`, `__line`, `Place: 'line'`), else with izzy's place.
- **Built in stages:** (1, alpha.105) the page with New Blank Page and New Component; (2) CRUD; (3) Page Templates; (4) Blocks; (5) the Catalog's Add to App and the editor's + on the page.

- **Project › Add and Catalog as built (alpha.138, Dec 5; AddMain, AddConcepts, AddFlows):** your own in Project › Add (New Blank Page, New Component, CRUD Data Grid, CRUD Pages), each opening its page with no list; izzy's in Project › Catalog (Pages, Blocks, Components, Apps). Where the build differs from the boards: (1) the rows have no descriptions (Israel, alpha.123), only CRUD Pages' Pro label; (2) no Mode switch in CRUD (Israel: there is no mode), so each CRUD row opens its own item; (3) Catalog › Components shows the Components view and Catalog › Apps New App's picker, until they have boards; (4) the Catalog view is removed; (5) a Catalog row doesn't stay selected while its page is the active editor.

- **Catalog › Components as built (alpha.140, Dec 5; the Components board, C1 to C4):** the Catalog is its own view again (Pages, Blocks, Components, Apps), and the Components view is gone with its dragging. Components is the Add page with the library down the side: Recent, then every component by name (alpha.144, Israel: a name you know is quicker to find than its category; the board had izzy's categories folding); a filter by name, and a menu for one category, its categories sorted by name. A component's page: name, tag (with `TItem="…"` when it has a type parameter), Docs, summary, the picture at its own size on a quiet stage, render modes with izzy's note, **Where it goes** (a page and a line, from the cursor, changeable; one place shared by every component), then the API in folds (Options open with the 8 set most and Show all, a filter past 12, `bind` marked; Events open; Slots and Parts closed). **Insert** writes at once with no review (one tag, no files); after it the bar says what went where and that Ctrl+Z undoes it, with Insert Again and Show in Properties. Where izzy differs from the board: izzy has no option for a type argument, so the board's Type parameter field is a note on how to write it (hand-off 56); izzy inserts into `@code` without a word, so the page checks first (hand-off 56); izzy writes the tag on its own line above the line given (`<Button></Button>`), the bar's sentence quoting what izzy makes.
- **The picture (Dec 5, the board redrawn):** one 640 × 320 frame (2:1) for every component on a 688 column, the picture at the frame's width, centred; today's pictures (720 wide, 71 to 817 high) are cut when taller, until izzy makes them for the frame at 1280 × 640 (hand-off 57).

**D1 redrawn (Dec 6):** the model list is names only, with a label just where a model can't be used the normal way (Pages only with Pro, or izzy's reason with Open). Built in alpha.181: the fields and links move to the row's tooltip, and the picked model's own note from izzy to the line under the list.

**D9, many models (Dec 6, Israel):** the model tabs overflowed with eleven ticked. Up to four stay tabs; more are a dropdown, "Settings for [Workspace ▾]", with "N of M" and ‹ › to step, in the list's order. Built in alpha.182.

**D1's fields table (Dec 6):** a bordered table with headings Field, Type, Link shown by, In the dialog (In the form for Pages), a line under each row, the grip first. Built in alpha.183. Where it differs from the board: long text is in the dialog in izzy's data, so it shows a check with "long text", not "No · long text".

**D4, Details (Dec 6):** the section is its own fold, its line only what differs from the defaults; open, four groups in one column: Words and navigation (Plural and Singular labeled, an icon picker), Search and filters (one Pro label, + Field, Show filters in), Data (the store and the context once), Files (folder, layout, render mode). Built in alpha.184, except the icon picker (a text field until the `list icons` picker), and D4's "or replace that page" under a taken address (izzy refuses it; hand-off 40's answer has no replace).

**The bar's icon (Dec 6, Israel):** one per kind of line, the same on every item: error (fix something, or izzy refused), loading and spinning (izzy is working it out), lock (sign in or Pro), circle-slash (not for this app yet), warning (the change replaces files), info (what izzy will make), a check (inserted). Only the icon takes the color. Built in alpha.185.

**Components, the page's width (Dec 6, Israel):** a component's page is as wide as a template's (1104), not the board's 688, which left the API table cramped beside empty space. The picture stays at izzy's size (the component's real size), left-aligned in a frame that fits it; Where it goes keeps 688; sentences wrap at 90ch. Built in alpha.195.
