# Design spec: the Project section

For the designer drawing the IzzyBlazor extension's screens. This covers the **Project** view in the IzzyBlazor side bar and every screen its rows open. Other sections (Site Map, Components, Properties, Catalog, Accessibility, Help) get their own specs later.

Draw each item for the best experience and the most use the person can get from it, within the platform below. Where izzy can't do something yet, design the screen as if it can and mark what waits (the "Waits for izzy" lines), so the design doesn't need redoing when izzy catches up.

## What the extension is

IzzyBlazor is a component library for .NET Blazor apps. `izzy` is its command-line tool: it makes pages, sets up email, databases and sign-in, checks accessibility and updates the library. The extension is a front end over izzy. Every change to the person's app comes from izzy, shown as a preview of the changes first.

The person is a .NET developer building a Blazor web app (a CRM, an admin tool, a SaaS app) in VS Code. They know C# and Razor. Many don't know ASP.NET Identity, Entity Framework or SMTP details by heart, and that's what izzy saves them.

The test app used throughout is **SuperCRM**: a CRM made from the CRM app kit, with SQLite, Individual accounts, four policies (ViewRecords, EditRecords, ManageUsers, ViewAudit) and roles Admin, Manager and Viewer. Use its data in mockups.

## Three IDEs, one design

This extension is one of three: **VS Code, Visual Studio and Rider** will each get one, all over the same izzy. Design so as much as possible is shared:

- **Put the experience in pages.** A page (HTML in an editor tab) can run in all three: VS Code's webviews, Visual Studio's WebView2, Rider's JCEF browser. Side-bar rows, Quick Picks, notifications and VS Code's diff editor are each IDE's own and get built three times, so keep them thin: a row says the state and opens a page; a step that needs a choice happens in the page, not in a Quick Pick.
- **The review step in the page too.** Each IDE has its own diff viewer, so the page lists what will change and has Apply and Discard; opening a file's diff is a link to the IDE's own viewer.
- **Theme from the IDE, not from VS Code.** Pages use one set of color and font names the host fills in from its theme (VS Code's `--vscode-*`, Visual Studio's environment colors, Rider's look and feel). Draw with VS Code's colors for now, but don't rely on anything only VS Code has (codicons are fine: a page can carry the font).
- **What's per IDE:** the side-bar tree (VS Code's Project view, a Visual Studio tool window, a Rider tool window), commands and menus, the diff viewer, editor features (completion, hovers, warnings, the light bulb).

## The UI kit

In VS Code, the extension can only use what VS Code gives it. Each surface has its own rules.

### Tree views (the side bar)

The Project view is a VS Code tree. A row has, and only has:

- an icon (a [codicon](https://microsoft.github.io/vscode-codicons/dist/codicon.html), tinted with a theme color at most),
- a label, then a description in dimmer text on the same line,
- a tooltip (Markdown, shown on hover),
- buttons shown on hover at the row's right end (codicons, inline actions), and a right-click menu,
- a click action, and an open/closed state if it has children,
- a progress bar across the top of the view while something loads.

No custom styling, no second line, no badges inside rows, no controls (text fields, toggles, dropdowns). The view's title bar can have buttons too. The view is usually narrow (250 to 350 px) and shares the side bar with other views.

### Quick Pick, input box, notifications

- **Quick Pick**: VS Code's command-palette-style list at the top of the window. Items have a label, description, detail line and icon, with separators, single or multi-select, and buttons on items. Good for choosing one thing quickly; poor for anything with more than a few fields.
- **Input box**: one line of text, a prompt, live validation.
- **Notifications**: bottom-right toasts with up to three buttons, or a **modal** dialog (blocks the window) with buttons and a detail paragraph. Progress notifications for long runs.

### Webview tabs (pages in the editor area)

For anything richer, the extension opens a page in an editor tab. Pages are built with:

- **[VS Code Elements](https://vscode-elements.github.io/)** only: `vscode-button` (primary, secondary, icon), `vscode-textfield`, `vscode-textarea`, `vscode-single-select` / `vscode-multi-select` (dropdowns, combobox), `vscode-checkbox`, `vscode-radio-group`, `vscode-tabs` (`vscode-tab-header`, `vscode-tab-panel`), `vscode-collapsible`, `vscode-table`, `vscode-tree`, `vscode-badge`, `vscode-label`, `vscode-form-group` / `vscode-form-helper`, `vscode-divider`, `vscode-icon` (codicons), `vscode-progress-ring`, `vscode-split-layout`, `vscode-toolbar-button`, `vscode-context-menu`.
- Plain HTML where Elements has nothing (a list with a selection, a chip).
- **VS Code theme variables only** for color (`--vscode-foreground`, `--vscode-descriptionForeground`, `--vscode-list-activeSelectionBackground`, `--vscode-button-background`, `--vscode-errorForeground`, `--vscode-textLink-foreground`, `--vscode-panel-border` …) and VS Code's font and size. Every page must work in light, dark, high contrast dark and high contrast light. No brand colors, no images except the app's own (a component screenshot, a color swatch).
- A page can't open a native file dialog or read files itself: the extension does that on a message, so a Browse button is fine.
- A page can be any width, from half an editor (about 500 px) to a full wide screen. Design for 600 px and 1400 px.

The page to match is **Appearance** (Project › Appearance): tabs across the top, a settings column beside a live preview.

### Rules from the product owner

- Plain words and short sentences. Say what happened and what to do next. Name things as the person sees them ("Your app", "CRUD Pages"), never izzy's internals (no "changeset", "dry run", "contract", "capability", "provider" where "kind" or the name will do).
- Buttons are verbs in Title Case: "Review Changes", "Apply", "Add to App", "Set Up Email". An ellipsis when another step follows ("Choose a Model…").
- **Gates are shown and explained, never hidden.** Free, account and Pro features are all listed. "Pro" shows next to a feature only while the person doesn't have Pro, and using it explains and offers the upgrade.
- **Every change is reviewed.** izzy previews the change; the person sees the files as diffs with **Apply** and **Discard**; after Apply a notification offers **Undo**. Exceptions are noted per item (the Colors tab writes at once with Undo; a database change has no Undo).
- Every path field gets a Browse button. Every shown command has the shared copy button, and is written for the person's shell.
- A secret (a password, a client secret) is never shown, never put in a command line, and goes to the project's user secrets on this machine.

## The shared flow: Review Changes

Most actions end here, so it's worth getting right once. Today: the form's primary button is **Review Changes**. izzy previews; VS Code opens the changed files as side-by-side diffs (new files as plain editors); a notification says "SuperCRM: 3 files to change. Apply?" with **Apply** and **Discard** (closing the diffs counts as Discard). Apply writes; if a file changed since the preview, izzy refuses and the changes are shown again. Then "Changed 3 files" with **Undo**, and a build is offered. Project gets an **Undo Last Change** row until the next change.

The form itself (`formPanel.ts`) is an editor tab: the title, a subtitle, the important settings, "More settings" folded with a summary of what's inside, a live line under the fields saying what will be created and changed (from izzy's preview, as you type), the izzy command with a copy button, and the buttons. Short forms (four settings or fewer) are asked as Quick Pick steps instead.

Waits for nobody: open to redesign, as long as the person sees every file before it's written.

## The Project view

What acts on the person's app, top to bottom:

| Row | Description shown | Opens |
| --- | --- | --- |
| IzzyBlazor (a fact) | the app's library version | nothing (tooltip: the project file) |
| izzy (only when versions differ) | "0.1.0-alpha.33 (the app uses alpha.32)" | nothing |
| Preview with Hot Reload | "Running" / "Starting…" | the Preview tab; Stop on hover |
| Appearance | | the Appearance page |
| Undo Last Change (only after a change) | what it undoes | asks, then undoes |
| **Configure** (closed) | | Email, Database, Sign-in, Policies |
| **Add** (open) | | New Page…, New Component…, CRUD Data Grid…, CRUD Pages… (Pro) |
| **Check** (closed) | "2 problems · Dec 3" | Check Accessibility…, Past Audits |
| **Maintain** (closed) | "Update available", "3 changed IzzyBlazor names" | Update IzzyBlazor… (Pro), Update izzy CLI, Update the App to izzy's Version, Generated (one row per item izzy made) |

With several apps in the folder, each app is a row and these sit under it.

The order is deliberate (product owner, Dec 4): what the app is (Appearance, Configure), then what goes in it (Add), then checking and upkeep. Add stays open and high so it's never pushed out of the small view. Keep that intent; the shape can change. Design question for the whole view: should rows that open pages say what's there (as Configure's do), and should Configure become one page with tabs (Email, Database, Sign-in, Policies) like Appearance, rather than four rows each with its own flow?

---

## Configure (first priority)

The product owner finds the Email, Database and Sign-in experience confusing today. Policies was just rebuilt as a page and is the starting point for the others' shape.

Common to all four: izzy reads the app's state (what it has now) and gives the settings for setting it up or changing it, with the app's current values as defaults. A change is izzy's preview, then Review Changes. The rows show the state in their description; the tooltip has more.

**Today's problems** (the designer's own read; the product owner hasn't listed his):

- Each row opens a bare form. There's no place that shows what the app has now, so a person who only wants to look gets a form to fill.
- Sign-in is a Quick Pick of six ways and then a form for one way, so the person never sees all of their sign-in in one place.
- The connection check (Email, Database) is an icon that only shows on hover.
- Give a User Roles… is another icon that only shows on hover, and it's a chain of an input box, a multi-select and a modal.
- Policies opens a page while the other three open forms: four rows, three behaviors.

### Email

**Job:** the app sends email (Identity's confirm-your-address and reset-password mail, and its own) through an SMTP server.

**State** (`izzy email --json`): whether it's set up (`provider`: `smtp` or none); the server, port, security, user name, From address and name; whether a password is set in user secrets on this machine (never its value); whether Identity's emails go through it; whether Development only writes each message to the log; warnings.

**Settings** (`email add smtp` to set up, `email set` to change): Host, Port, Security (auto, STARTTLS, SSL, none), User name, Password (secret), From, From name.

**Actions:** Set Up Email / change settings, reviewed. **Check the Connection** (`email check`): signs in to the server and sends nothing; says it worked, or why it didn't (network, TLS, sign-in) in plain words.

**States:** not set up (the app sends no email; in Development it can still log messages); set up with no password on this machine; set up and working; check failed.

**SuperCRM:** not set up.

### Database

**Job:** where the app keeps its data, through Entity Framework Core.

**State** (`izzy database --json`): kind (SQLite, SQL Server, PostgreSQL) or none; the context class and where it's registered (Program.cs line 46); the package and version; the connection (its name, value without a password, where it's read from: appsettings.json, user secrets, environment), its fields (SQLite: the file; servers: host, port, database name, whether a password is set); the migrations folder and the migrations; every connection the app has; warnings.

**Settings** (`database add`, `database set`): Kind; then for SQLite the file; for SQL Server and PostgreSQL host, port, database name, user, password (secret); SQL Server's sign-in kind (SQL, Windows, three Entra kinds) with user and password only for some; SQL Server's Encrypt and Trust server certificate; PostgreSQL's SSL mode; or a whole connection string instead (secret, shown without its password).

**Actions:** set up / change, reviewed (another kind changes Program.cs, the package and the starter's migrations; the data isn't moved: say so). **Check the Connection** (`database check`): opens the database and lists migrations applied, pending and unknown to the app.

**Waits for izzy** (planned next, design them in): **Show Tables** (`database tables`: the tables and their columns) and **Make Models from Tables…** (`database pull`, Pro: C# model classes from existing tables).

**SuperCRM:** SQLite, `Data/app.db`, ApplicationDbContext, one migration, all applied.

### Sign-in

**Job:** how people sign in. One base and logins on top:

- **Individual accounts**: accounts in the app's database with Identity's pages (drawn with IzzyBlazor), passkeys, an account menu. Options: let people register (chosen once), passwords (chosen once), confirm email before sign-in, two-factor. Passkeys are always on.
- **Google, Microsoft account, GitHub**: logins on top of Individual accounts. Each needs a client ID and a client secret from that provider's console, and the redirect URI registered there.
- **Microsoft Entra ID** or **OpenID Connect** (Auth0, Okta, Keycloak): replace Individual accounts, one at a time. Entra: tenant, client ID, redirect path, secret. OIDC: authority, client ID, extra scopes, secret.

**State** (`izzy auth --json`): the ways the app has, each with its settings, whether its secret is set here, its redirect URIs and where to register; Individual accounts' options; the app's development address; warnings (a secret in appsettings.json, an ID missing, Program.cs without UseForwardedHeaders so sign-in breaks behind a proxy).

**Rules izzy enforces:** Google, Microsoft and GitHub need Individual accounts first; Entra ID and OpenID Connect can't sit beside Individual accounts. Show what can't be added and why, never hide it.

**Actions:** add a way or change its settings (`auth add <way>`, reviewed; run again it changes settings); **Give a User Roles…** (`user set <email> --role … [--confirm-email]`): gives an existing account roles or confirms its email, in the app's database (no Undo: a database change). izzy checks first and says "No account has the email …" when there isn't one.

**Waits for izzy:** a list of the accounts (email, roles, confirmed), so roles can be given from a list instead of a typed email; the roles the app has (today: the roles its policies use). Remove a way of signing in: not asked yet; design it in if it matters.

**SuperCRM:** Individual accounts; no Register page; email confirmed before sign-in; two-factor; passkeys; warning about UseForwardedHeaders. Sample accounts jamie@northstar.example (Admin) and alex@northstar.example (Manager).

### Policies

**Job:** named rules for who may open a page or use part of one: any of some roles, a claim (department = Sales), or anyone signed in.

**Today (alpha.82):** a page: the list (name, who it lets in) beside the selected policy: its description, Who gets in (role chips), a note that izzy can't change a policy yet with a link to its line in Security/Policies.cs, **Pages behind it** (title and address, each opening the file), **Also checked in** (files that show parts only to these people, with the line). **New Policy** turns the details side into a form: name (checked as typed), what it allows, roles (the known ones as checkboxes, others typed), anyone signed in, claims. Review Changes. Screenshots: `harness/policies.js` renders it.

**State:** `auth --json`'s `policies` (name, summary, roles, authenticated, claims, file and line) and the policies file. Pages and parts are read from the app's files until izzy reports them.

**Waits for izzy (hand-off 45):** change a policy's rule, remove it (refused while pages use it, listing them), rename it (every use changes too), and its uses from izzy. Design editing in place.

**Related, next:** putting a page behind a policy (`set <page> --access <Policy>`) from the Site Map's row; the Policies page could do it too ("Add a page…").

**SuperCRM:** ViewRecords (Admin, Manager, Viewer; 13 pages), EditRecords (Admin, Manager; Imports preview, and parts of most pages), ManageUsers (Admin; Team), ViewAudit (Admin; Audit log).

### App Settings… (planned, design it in)

What the app is: name, short name, description, site icon (favicon sizes from one image), header icon, language, social preview image, and publishing details (author, company, copyright, license, repository, version). From izzy's `app` / `app set`. Kept apart from Appearance because it's what the app is, not how it looks. It may belong in Configure.

---

## Add

Superseded by `add.md` (Dec 4), which covers these and Admin Pages in full.

### New Page… and New Component…

**Job:** a blank .razor page (with an address) or component (without one).

**Settings** (izzy's `add page --help --json` / `add razor --help --json`). Page: name, route (shown as izzy will make it from the name: TestPage → /test-page), folder, render mode, layout, a link in the app's navigation (on by default when the app has a nav menu), who may open it (a policy, planned). Component: name, folder, parameters (each a name and a type picked from common types, the component's type parameters and the app's model classes, or typed), content between its tags, a type parameter, C# in a code-behind file, its own CSS file.

**Entry points:** Project › Add, right-click a folder in the Explorer, the Command Palette.

### CRUD Data Grid… and CRUD Pages… (Pro)

**Job:** pages that list and edit a model class's records. Data Grid: one page, a grid that adds, edits and deletes in a dialog. Pages (Pro): a list with filters, a page per record and a form page.

**Settings** (`add crud [<Model>] --help --json`): Model (izzy lists the app's model classes, each with the modes it can use and a note when it can't, such as "no key property"), Mode (grid or pages), the store (Entity Framework, in memory…), render mode, the route, the pages, the fields shown and left out ("Left out" with why).

**Entry points:** Project › Add, right-click a .cs file, the Command Palette.

**Problems known:** the model list is a dropdown with reasons in a modal; a model's settings take a second izzy call (about 2 s, now asked ahead).

---

## Check

### Check Accessibility…

**Job:** izzy runs the app and audits pages for accessibility (axe), one page free, the whole app with Pro. Results go to the Accessibility view and VS Code's Problems panel, with reports.

**Flow:** pick a page (from the app's routes; a `{parameter}` asks for a value), izzy builds and starts the app, audits, stops it. Pages behind sign-in: izzy says so (not "no problems"), with **Sign In…** (a browser window), **Sign In as the Sample User** (when the app has one) and **Sign Out**.

### Past Audits

Earlier runs: show one in the Accessibility view, open its reports, delete it.

---

## Maintain

### Update IzzyBlazor… (Pro)

**Job:** move the app to the newest IzzyBlazor.

**Today:** a page from `izzy upgrade --plan --json`: Needs you (unmet requirements: .NET version, global.json, Docker, CI files), Names to change (renamed and removed names the app uses, by file), What moves (packages and versions), Not checked, and every change by release in folds. **Update to …** runs one reviewed change (versions and renames together), then the build.

### Update izzy CLI

Updates the izzy tool (the app's own when it pins one, else the global one). Shows izzy's version, and "too old for this extension" when it is.

### Update the App to izzy's Version

Shown when the app's library is older than izzy. One reviewed change.

### Generated

One row per item izzy made in the app (from `.izzy/items.json`): its name and kind. Click: a page with what it is, its version, its file, Open File, Show in Catalog, Documentation, and the settings it was made with.

**Waits for izzy (hand-off 30):** **Update** (this item is older than the library has) and **Make Again** (with changed settings).

---

## Preview with Hot Reload

**Job:** runs the app with `dotnet watch` and shows it beside the code.

**Today:** an editor tab with a toolbar (designed on the design canvas in Nov, concept A with D's ⋯ menu): the address field with Reload, the page's file as a chip, Follow Editor (the preview follows the file you open); a phone/tablet/desktop switch; Open in Browser; where it opens (beside, above, below the editor); the log; a Live/Starting pill with Stop. Under 620 px the chip and tools go to a ⋯ menu. **Planned:** Preview as a role (see the app as a Viewer or signed out) and an inspect mode (pick a component on the page to select it in the code).

Not in scope for a redraw unless the Project-wide design changes how it's started.

## Appearance

**Job:** how the app looks. Tabs: **Theme** (preset, color scheme, radius, density as switches; brand and gray colors as dots; fonts; a live sample of the library in light or dark; contrast checked in one line), **Colors** (the app's own colors as a table with light and dark swatches and contrast, written at once with Undo; the library's colors below, read-only), **Icons** (the icon set).

Decisions to keep (product owner): one color scheme at a time, not both; no phone/tablet/desktop widths on the sample; no preset pictures; short hints, izzy's long descriptions on hover; the sample never scrolls by itself; color changes write at once instead of a review each.

Not in scope for a redraw now. It's the reference for page style.

---

## What to deliver

For **Configure** first, then the rest of Project in the order above:

1. The Project view as a whole: rows, descriptions, hover buttons, and whether Configure becomes one page.
2. For each item: the screen(s), drawn at 600 px and 1400 px wide, in dark and light; its empty, set-up, error and gated states; and the flow step by step from the click to the change applied.
3. Where izzy can't do something yet, the finished design with that part marked "Waits for izzy".
4. Two or three concepts where the right shape isn't obvious (Configure as one page vs. separate pages; where Give a User Roles lives), with a recommendation.

---

## Decisions (Dec 4, on the Configure canvas https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y)

- **Concept C:** Email, Database, Sign-in and Policies stay as rows showing their state, and each opens one Configure page on its tab. App Settings is a fifth tab, "App".
- **Settings are editable at once**, like VS Code's Settings editor: the tab shows the app's values, and Review Changes appears once something differs.
- **Review in the page, diffs native:** after Review Changes the same tab lists the files that change with Apply and Discard; each file opens in the IDE's own diff viewer. No Apply notification for changes started from a page. A secret alone says "No files change" and saves.
- **Give a User Roles asks every time** (a database change, no Undo). `user set --role` adds roles; it doesn't take any away.
- **The Configure row counts warnings** ("1 to look at"), as Check counts problems.
- **Email presets** (Mailpit, Resend, SendGrid, Other server): the extension's list until izzy gives one (hand-off 46).
- **Removing a way of signing in** waits for izzy (hand-off 47); shown as Remove… marked so.
- **Roles offered** are the policies' roles plus typed ones, until izzy lists the app's roles (hand-off 44).
- **The fix for "no UseForwardedHeaders"** is `auth add individual`, as izzy's warning says.
