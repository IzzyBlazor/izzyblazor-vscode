# Design spec: Add

For the designer drawing the IzzyBlazor extension's screens. This is the second section after **Configure** (`project.md`, decided Dec 4 on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y). Read `project.md` first: it describes the product, the three IDEs, the UI kit (tree rows, Quick Pick, notifications, webview pages with VS Code Elements and theme variables only), the product owner's rules, and the Configure decisions. Everything there applies here and isn't repeated.

This spec covers **everything that adds something new to the person's app**: the rows under Project › Add, the same flows from their other entry points, and the new **Admin Pages**. It doesn't cover inserting a component's tag or example at the cursor, or drag and drop (the "editing a page" section, later), or New App (the "first run" section, later). The settings form and the review are shared with those, so what's decided here sets the pattern for them.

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

### New Page…

**Job:** a blank page with an address.

**Settings** (`add page --help --json`): **Name** (a C# name; izzy refuses "Test Page", so the field reads words as the name they should be), **Route** (placeholder shows what izzy makes from the name: TestPage → /test-page), **Folder** (Browse), **Render mode** (Static, Server, WebAssembly, Auto), **Layout** (the app's layouts), **Add to the navigation** (on by default when the app has a nav menu), **Who may open it** (Everyone, Anyone signed in, or one of the app's policies; Site Map's Who May Open It… uses the same choice).

**After:** the new page opens in the editor. Its route shows in the Site Map.

### New Component…

**Job:** a component with no address.

**Settings** (`add razor --help --json`): **Name**, **Folder** (Browse), **Parameters** (a list: each a name and a type, the type picked from the component's type parameters, common types and the app's model classes, or typed), **Content between its tags** (`ChildContent`), **Type parameter** (`TItem`), **Item template**, **C# in a code-behind file**, **Its own CSS file**.

### CRUD Data Grid… and CRUD Pages… (Pages is Pro)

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

**Waits for izzy (hand-off 40):** `add crud` on an address another page already has.

### Admin Pages (new, Pro)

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

### Other page designs: Access denied, Legal, Maintenance (free account)

Added Dec 4 (Israel, on the canvas: "what about other pages such as maintenance, access denied, legal"). izzy's catalog has nine pages: the blank page and component (New Page, New Component), CRUD, the three admin pages above, and these three. Each is `izzy add page <id>` like the admin ones: `add page access-denied`, `add page legal --title … --route … --email …`, `add page maintenance --route … --statuspage …` (checked against alpha.33: legal makes `Components/Pages/Privacy.razor`; maintenance makes its page and `Maintenance.cs` and changes Program.cs and appsettings.json; access-denied is a conflict with the starter's page until `--overwrite`). Today all six designs are only in the Catalog view's Pages group, added through the catalog's form. Draw them with Admin Pages as one set of **ready-made pages** the app can have, each saying whether the app has it.

| Page | What it gives | Settings (`show page <id> --json`) | What to show the person |
| --- | --- | --- | --- |
| **Access denied** | For people signed in without the role a page needs: names the role and who can give it, offers to switch accounts. | None to choose. | Needs individual accounts (Identity sends people there). It replaces the starter's `Components/Account/Pages/AccessDenied.razor`, so izzy needs `--overwrite`: say the old page is replaced and show it in the review. |
| **Legal** | A privacy policy, terms or any long page of prose, in numbered sections with an "On this page" list that follows you down. | **Title** (Privacy policy), **Route** (privacy), **Email** for questions (privacy@example.com), **Name** of the component (Privacy). | The text is a sample: it must be replaced and checked by someone who can advise. A Razor Page at the same address (`Pages/Privacy.cshtml`) stops showing. It can be added more than once (privacy, terms). |
| **Maintenance** | During planned work every request gets this page with status 503, saying when the app is back. | **Route** where it's always shown (maintenance), **Status page** address (optional, kept in appsettings.json), **Name** (Maintenance). | It's on while `Maintenance:Enabled` is true in appsettings.json: turning maintenance on and off is a setting of the app, not a page to add again (could belong on Configure › App). If App.razor sets the theme, the page's own `IzzyTheme` should match. |

**Waits for izzy:** which of these the app has (`.izzy/items.json` records what izzy made, but not pages made by hand or removed since); a command to turn maintenance on and off (not asked).

### A block on a page

**Job:** a section from the catalog (a hero, pricing, a footer, a sign-in panel) put into one of the app's pages.

**Entry points:** the Catalog item page's Add to App, the editor's + and menu at the cursor.

**Settings:** the block's own (`show block <id> --json`, such as Layout: Split), then **Page** (the app's pages) and **Line** (from the cursor when opened from the editor). Some blocks need a free account; the gate comes before the form.

**Open (asked Nov 29):** + from a file with no `@page` (App.razor) fills Page with that file; it could fall back to izzy's default instead.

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
4. **Admin Pages and the other page designs** (Access denied, Legal, Maintenance): two or three concepts for where they live, as one set of ready-made pages, with the admin pages' order and one-time choices made clear, and where maintenance is turned on and off.
5. **CRUD:** the model picker with unusable models and why; picking one page alone.

---

## Decisions

(Filled in from the product owner's answers on the canvas.)
