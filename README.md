# IzzyBlazor for VS Code

Build Blazor apps with [IzzyBlazor](https://izzyblazor.com) without leaving the editor.

- **Set up** your app's database, sign-in, email, policies, name and icons on one Settings page.
- **Add** pages, components, CRUD pages for your models, page templates, page layouts and blocks, and review every change before it's written.
- **Browse** every component, block, page and starter, with pictures and the full API.
- **Change** a component's options in a Properties panel beside your code, and reshape markup.
- **Preview** the page you're editing at phone, tablet and desktop sizes, reloading as you save.
- **Theme** your app and check its contrast, and **check** pages for accessibility problems.

Changes to your files are shown for review before they're written, and every change can be undone.

---

## Requirements

- **.NET 10 SDK** or later.
- **The `izzy` tool, 0.1.0-alpha.51 or later.** If it's missing or older, the extension offers to install or update it. To install it yourself:

  ```
  dotnet tool install -g IzzyBlazor.Cli --prerelease
  ```

  When an app pins its own izzy in `.config/dotnet-tools.json`, the extension uses that one, so its version matches the app.
- **Chrome or Edge**, for the accessibility audit.
- **A trusted folder** for commands that run izzy against your app or change its files. Browsing works anywhere.

---

## Get started

Open the IzzyBlazor icon in the Activity Bar.

- **Get Started** walks you through five steps: install izzy, sign in (free, or skip it), create an app or set one up, let your coding agent use izzy, and add a block or component. The step to do now shows only the buttons that fit the folder: **New App…** with no app, **Set Up IzzyBlazor in This App…** for an app that doesn't use IzzyBlazor yet. Your progress is kept across windows. Hide it from the view's ⋯ menu; **IzzyBlazor: Show Get Started** brings it back.
- Until the folder has an IzzyBlazor app, Get Started is the only view besides Help & Feedback. Once it has one, Get Started folds and **Project** and **Catalog** start open. **Site Map**, **Accessibility** and **Help & Feedback** start closed. Once you've made or opened an IzzyBlazor app, a window with no IzzyBlazor app shows a short start view with **New App…**, **Open Folder…** and your recent apps. **Properties** opens in the secondary side bar.

---

## Your project

The **Project** view has **Settings**, **Appearance**, **Tools** and **Add**, plus **Undo Last Change** while there's a change to take back. A number on a row says how many things need a look; point at it to see what they are. **▶** in the title bar runs **Preview with Hot Reload**, and **■** stops the app.

- **Settings** opens one page with a tab for each area:
  - **App:** the app's name, description, language, site icons, header icon, link preview and publishing details.
  - **Database:** SQLite, SQL Server or PostgreSQL. **Check the Connection** says which migrations the database lacks, and **Tables** makes C# models from the tables you pick (Pro).
  - **Sign-in:** accounts, Google, Microsoft, GitHub, Entra ID or OpenID Connect, each set up in a few steps and removed or switched in a reviewed change, and the app's accounts: their roles, confirming an email, and **Add a Person…**.
  - **Policies:** who may open which pages, every place each is used, and changing who gets in, renaming or removing one; **New Policy**.
  - **Email:** Mailpit, Resend, SendGrid or another server. **Check the Connection** signs in to it without sending anything.

  You review each change in the page, with each file's diff beside it, then apply it. Passwords go to user secrets on this machine, never into a file.
- **Appearance** opens the Theme, Colors and Icons tabs (see [Appearance](#appearance)).
- **Tools** has **Update IzzyBlazor…** (Pro), **Update izzy**, **Update the App to izzy's Version** when the app is behind, **Check Setup** and **Write Agent Files**.

The **Site Map** view lists your app's pages by title, arranged by address, with a lock on the ones that need sign-in. It selects the page you're on as you switch files or click through the preview. **Find a Page…** finds any page. Right-click a page to change its address and the links to it, among other things.

Right-click a page to preview it, open it to the side, check its accessibility, choose who may open it, start a new page under it, copy its address, or rename or delete its file. Renaming keeps the page's address and needs the C# extension, which updates the code that uses the page's name.

**Renamed IzzyBlazor names.** Before 1.0, IzzyBlazor still renames things now and then. Where your app uses a renamed or removed name, the Problems panel shows a warning. The light bulb (Ctrl+.) changes one to its new name, and **Change All** fixes every one.

**CSS variables.** In CSS and `.razor` files, type `--ib-` for the library's CSS variables and your app's own. Hover one for its light and dark values. Unknown and internal names get a warning.

izzy's MCP server is registered with VS Code, so agent mode can use IzzyBlazor's catalog and commands. **Write Agent Files** writes the IzzyBlazor skill and MCP settings for other coding agents.

---

## Add to your app

**Project › Add** makes your own files: **New Blank Page…**, **New Component…**, **CRUD Data Grid…** and **CRUD Pages…** (Pro). Each opens the **Add** page on that item. You can also right-click a folder › **IzzyBlazor** for a page or component there, or a model's `.cs` file for CRUD.

- **New Blank Page…** makes a page with an address, render mode, layout, a navigation link, and who may open it. Problems such as a taken address show under the field as you type.
- **New Component…** makes a component with its parameters, content between its tags, a type parameter, a code-behind file and a scoped CSS file.
- **CRUD Data Grid…** makes one page that lists a model's records and edits them in a dialog. **CRUD Pages…** makes a list, a page for each record and a form. Pick the model, then the pages, what the list can do (search, filters, tabs, bulk actions, a board, CSV import), then the details. With no model yet, start with sample data, make one from your database's tables or write a class.

The bar at the bottom says what izzy will make and shows its command. Its button (**Add Page…**, **Add Component…** and so on, or Ctrl+Enter) shows the review in the page, with each file as a diff beside it. Nothing is written until you choose **Apply**. Afterwards the page offers **Undo**, **Build the App** and what to do next. **Undo Last Change** stays in the Project view until your next change.

**From the catalog:** **Catalog › Pages** adds the pages an app has once (Users and roles, Access denied, a Legal page and more) and page layouts to build in (dashboards, records, a list beside its detail), and **Catalog › Blocks** adds ready-made sections such as a hero or pricing to a page or layout. **Catalog › Components** inserts a component's tag at a line, at once, and Ctrl+Z takes it back.

**At the cursor:** **Ctrl+Alt+I** (Cmd+Alt+I on Mac), or right-click › **IzzyBlazor** › **Insert a Component or Block Here…**, searches every component and block.

*Page layouts, blocks, CRUD Data Grid and most page templates need a free account. Pro block layouts, CRUD Pages and the admin pages need Pro.*

---

## Browse the catalog

The **Catalog** view has **Pages**, **Blocks**, **Components** and **Apps**.

- **Pages** and **Blocks** open their list beside each item's page, with izzy's pictures, docs and settings. Filter by name or by izzy's tags.
- **Components** lists every component, the recent ones first. Each component's page has its picture, its render modes and its full API: options with their types and defaults, events, slots and parts.
- **Apps** opens the starters and app kits to make a new app from.

**Search Catalog** finds any item by name. Items that need a free account or Pro say so.

---

## Create an app

**New App…** opens Catalog › Apps: the starters and app kits with their pictures. Give the app a name and a folder, choose how it works and how it looks, and the page says what izzy will create, with the command to copy. **Create App** writes the files, restores the packages and builds the app in the page, then offers to open it here, in a new window, or beside the folder you have open.

**Set Up IzzyBlazor in This App…** adds IzzyBlazor to the app you have: a Blazor Web App, or a Razor Pages or MVC app, which gets a Blazor root beside its pages. Its page says what kind of app it is, offers izzy's settings (the interactive mode, the theme preset and brand color, and keeping Bootstrap when the app links it), and shows every change for review before anything is written, with Undo after.

---

## Preview with Hot Reload

**Preview with Hot Reload** (▶ in the Project view's title bar, the editor's title bar, or right-click › **IzzyBlazor** › **Preview This Page**) runs your app with `dotnet watch` and shows the page you're editing beside your code.

- **Sizes.** Phone, Tablet and Desktop, with **Rotate**. The page renders at the device's real size, so your breakpoints apply.
- **Reloads.** When you save, the page reloads as soon as the change is applied, keeping its scroll position.
- **Links.** Links in your app work in the preview. Links to other sites open in your browser.
- **Preview as** (the person button after the address) shows the app signed out, as a role, as someone a policy lets in, as one of your app's own accounts (**Preview As an Account…**), or as a person of your own, without signing in as them. While it's someone other than you, the button, a band and a frame round the page say so, with **Back to Me**. The app needs izzy's preview piece in Program.cs (apps made with izzy 0.1.0-alpha.34 or later have it); the Preview offers to add it, reviewed like any change. Preview as works only in Development, for requests from your own computer. Add your own people (roles, claims, an account to act as) on Settings › Sign-in › People to preview as.
- **Follow Editor** keeps the preview on the page you're editing. The page's file is in the address field; click it to open the `.razor` file.
- **Where it opens.** The layout button picks beside, above or below your code. If you drag the preview somewhere else, it opens there again.
- **Forms and sign-in work** in the preview, and its cookies are kept apart from your browser's.

Changes reach the app when the file is saved. Turn on `izzyblazor.inspector.saveAfterChange` to see changes made in Properties right away.

---

## Appearance

**Appearance** (in the Project view) is one page with three tabs. Changes save as you make them, with **Undo**.

**Theme** edits the `<IzzyTheme>` tag in `App.razor`.

- **Settings:** preset, brand color (built-in or any hex), grays, color scheme, radius, density, fonts and heading weight. **Reset All** takes every setting off at once.
- **Fonts:** pick from suggestions shown in their own fonts. A web font your app doesn't load yet gets **Add it to App.razor**.
- **A sample** of IzzyBlazor's components in your theme, light or dark, with no build. Switch to **Your app** to see your own pages.
- **Contrast** is measured on the real colors in both schemes, against WCAG AA. One line under Gray says whether all checks pass, and **Details** opens the table. When a check fails, the page suggests the nearest brand color that passes. Project's **Appearance** row shows how many checks fail, and the **Accessibility** view has a row for the theme that opens this tab.

**Colors** lists your app's own colors, for things IzzyBlazor's don't cover, such as a plan or a category. Each shows light and dark, the contrast of text on it, and how pages use it (`Accent.Promo`, `var(--ib-color-promo)`). **Add Color**, **Rename…** and **Delete…** are there, and IzzyBlazor's own colors are listed below yours.

**Icons** has every icon in the set to search, copy by name, or insert at the cursor. The ones your app uses come first. To choose a component's icon from the same pictures, click its icon option in the Properties view.

*Needs a free account.*

---

## Change a component's options

Double-click a component's name to open the **Properties** view beside your code. Once it's open, it shows whichever component you click on.

- Options stay in their groups. The ones in use and the most important come first, and **Show N More** shows the rest.
- A bar in the margin marks the options the tag sets. Lists start with **Default**, which means the tag doesn't set it.
- Options that take a color list IzzyBlazor's colors, then your app's own.
- **Reset** beside an option's name takes it off the tag. Breadcrumbs show the components it sits in.

Each change is written into the open editor, so Undo works.

Without the panel, **Set an Option…** (Ctrl+Alt+O, or Ctrl+. on a tag) lists every option, and hovering a component's name shows what it is.

*Needs a free account.*

---

## Reshape markup

Put the cursor on an element, or select several, then press **Ctrl+.** (Cmd+. on Mac) or right-click › **IzzyBlazor**:

- **Wrap with…** puts a component around it. Suggestions that fit the spot come first.
- **Unwrap** removes an element and keeps what was inside it.
- **Extract to a Component…** moves the markup into a new `.razor` file beside the page and puts its tag in its place. Values it used from the page's `@code` become parameters.

*Needs a free account.*

---

## Check accessibility

Right-click a page and choose **Check Page Accessibility**, or use ▶ in the **Accessibility** view's title bar. izzy builds and starts your app, checks the page at desktop and phone widths in light and dark, then stops the app.

- **Results** by page, then problem, then element, most serious first, with a warning in the Problems panel for each.
- **Details** show the elements involved, their markup and the suggested fix.
- **Pages behind sign-in:** choose **Sign In…**, sign in as you usually do, and the page is checked. Apps made from the CRM kit can **Sign In as the Sample User** instead.
- **Check as** someone else: the view's **Check as** row (or **Check Accessibility As…** in its ⋯ menu) lists the same people as the Preview, your app's accounts included, and the next check opens pages as them, without signing in. Each result says who ("/deals as Viewer"). A page that person can't open is skipped and says so, with buttons to check it as someone who may, or **Check as Each Role**, which checks it once as each role. The Preview's person menu has **Check Accessibility as Each Role** too. Your app needs izzy's preview piece in Program.cs, as Preview as does.
- **Reports:** **Open Audit Report…** in the view's ⋯ menu opens the HTML report (each problem with a picture of the element), `results.json` or `tasks.md`, a list of fixes for a person or an agent. Each page row has its own report button, for the run that checked it. **Past Audits** lists earlier checks.

*One page at a time needs no account. A free account adds a verdict on each finding, a comparison with your last check and the report files. Pro checks the whole app in one run.*

---

## Plans

| | No account | Free account | Pro |
| --- | --- | --- | --- |
| Browse the catalog, insert components | ✓ | ✓ | ✓ |
| New app from the basic starter, new pages and components | ✓ | ✓ | ✓ |
| Settings, live preview | ✓ | ✓ | ✓ |
| Accessibility check, one page at a time | ✓ | ✓ | ✓ |
| Account starters, blocks, CRUD Data Grid, Access denied, Legal and Maintenance pages, the CRM kit | | ✓ | ✓ |
| Properties, Wrap, Unwrap and Extract, Appearance | | ✓ | ✓ |
| Audit verdicts, comparison and report files | | ✓ | ✓ |
| CRUD Pages, several models at once, picking columns, CSV import | | | ✓ |
| Admin pages, Notifications, Notes, Contact form, Reports and Help center pages, Pro block layouts, the Admin, Help desk and Requests kits | | | ✓ |
| Models from database tables, Update IzzyBlazor | | | ✓ |
| Accessibility check of the whole app | | | ✓ |

Reserving the founding price gives you Pro free while Pro is in preview. See [izzyblazor.com/pricing](https://izzyblazor.com/pricing).

---

## Settings

| Setting | What it does |
| --- | --- |
| `izzyblazor.inspector.open` | When Properties opens by itself: on a `doubleClick` (default), any `click`, or `manual`. |
| `izzyblazor.inspector.saveAfterChange` | Save the page after each change in Properties, so the preview shows it right away. Off by default. |
| `izzyblazor.theme.startApp` | On the Appearance page's **Your app** view, start the app if it isn't running. On by default. |
| `izzyblazor.theme.saveAfterChange` | Save `App.razor` after each change on the Theme tab, so the running app picks it up. On by default. |
| `izzyblazor.preview.position` | Where the preview opens: beside (the default), above or below the page you're editing. |
| `izzyblazor.formStyle` | How the remaining settings forms ask: `auto`, `quickPick` or `panel`. |
| `izzyblazor.buildAfterApply` | Build the app after applying changes: `ask`, `always` or `never`. |
| `izzyblazor.cliPath` | Path to the `izzy` command. Leave it as `izzy` to use the app's own or the global tool. |

## Keyboard shortcuts

| Shortcut | Command |
| --- | --- |
| Ctrl+Alt+I (Cmd+Alt+I) | Insert a Component or Block Here… |
| Ctrl+Alt+P (Cmd+Alt+P) | Show Component Properties |
| Ctrl+Alt+O (Cmd+Alt+O) | Set an Option… |
| Ctrl+. (Cmd+.) on an element | Set an option, show Properties, wrap, unwrap or extract |

---

## Help and feedback

If something doesn't work, run **Check Setup** (Project › Tools, or the **…** menu of Help & Feedback). It checks .NET, izzy, your app's versions, your account, the audit's browser, folder trust and whether F5 can run your app, and offers a fix for anything that's off. **Report a Bug** includes the result.

- [Documentation](https://izzyblazor.com/docs)
- [Release notes](https://github.com/IzzyBlazor/izzyblazor/releases)
- [Report a bug in the extension](https://github.com/IzzyBlazor/izzyblazor-vscode/issues/new/choose) (or **IzzyBlazor: Report a Bug**, which fills in your versions)
- [Report a bug in a component, izzy or a template](https://github.com/IzzyBlazor/izzyblazor/issues/new/choose)
- [Discussions](https://github.com/IzzyBlazor/izzyblazor/discussions)
- [Suggest a feature](https://github.com/IzzyBlazor/izzyblazor/discussions/new?category=ideas)
