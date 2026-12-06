# IzzyBlazor for VS Code

Build Blazor apps with [IzzyBlazor](https://izzyblazor.com) without leaving the editor.

- **Browse** every component, block, page and starter, with screenshots and the full API.
- **Create** an app, a page or a component, and **insert** blocks and components at the cursor.
- **Change** a component's options in a Properties panel beside your code.
- **Reshape** markup: wrap, unwrap, or extract to a new component.
- **Preview** the page you're editing at phone, tablet and desktop sizes, reloading as you save.
- **Check** pages for accessibility problems.

Every change is shown before it's made, and can be undone.

---

## Requirements

- **.NET 10 SDK** or later.
- **The `izzy` tool, 0.1.0-alpha.33 or later.** If it's missing or older, the extension offers to install or update it. To install it yourself:

  ```
  dotnet tool install -g IzzyBlazor.Cli --prerelease
  ```

  When an app pins its own izzy in `.config/dotnet-tools.json`, the extension uses that one, so its version matches the app.
- **Chrome or Edge**, for the accessibility audit.
- **A trusted folder** for commands that run izzy against your app or change its files. Browsing works anywhere.

---

## Get started

Open the IzzyBlazor icon in the Activity Bar.

- **Get Started** walks you through five steps: install izzy, create an app or set one up, sign in (free), add a block or component, and let your coding agent use izzy.
- **Project** and **Components** start open; **Help and Feedback** starts closed. VS Code remembers what you open or close.
- **IzzyBlazor: Get Started** in the Command Palette opens the full walkthrough.

---

## Browse the catalog

The **Catalog** view holds izzy's designs:

- **Pages** and **Blocks** open a page with their list down the side: the page templates with a check once your app has one, the blocks by name. Filter either list by name or by izzy's tags.
- **Components** opens a page with every component down the side: the ones you inserted recently under **Recent**, then all of them by name, with a filter by name and a menu for one category. Each component's page has its picture, its render modes, and its full API in folds (options with their types and defaults, events, slots, parts).
- **Apps** lists the starters and app kits, to make a new app. Each has its own page, with screenshots at desktop and phone sizes.

- **Search.** **Search Catalog** finds any item by name and opens its page.
- **Labels.** Items that need a free account or Pro say so.

---

## Create an app

**New App…** starts from a starter or an app kit, on one page:

- **Name and location** first, then the starter's settings.
- **The files it will create**, listed by folder, update as you fill it in.
- **Command line**, closed at the bottom, has the matching izzy command with a button to copy it.

**Set Up IzzyBlazor in This App…** adds IzzyBlazor to an existing Blazor app.

---

## Add to your app

**A component** from **Catalog › Components**: **Where it goes** is a page and a line, filled in from the cursor in the `.razor` page you were editing. You can change either, and a line inside `@code` is pointed out before anything runs. **Insert** puts the tag there at once, with no review, since it's one tag and no new files. The page opens beside, and Ctrl+Z in the editor takes it back. **Show in Properties** then shows its options.

**Ctrl+Alt+I** (Cmd+Alt+I on Mac), or **Insert a Component or Block Here…** on right-click, searches every component and block at the cursor, recent components first.

If the cursor is inside another tag's attributes, the new tag goes just after that tag.

A block opens the **Add** page on that block, with **Where it goes** set to the page and line at the cursor. Change either to put it somewhere else, or switch to **In a page** and let izzy pick the spot.

Make new files from **Project › Add** (**New Blank Page…**, **New Component…**, **CRUD Data Grid…**, **CRUD Pages…**), or right-click a folder › **IzzyBlazor**. Each opens the **Add** page on that item, with its settings:

- **New Blank Page…** makes a page with an address, render mode, layout, a link in the navigation, and who may open it (everyone, anyone signed in, or one of your policies). Leave the address empty for one made from the name. A name with spaces or an address another page has is said under the field as you type, with the fix.
- **Page templates** (**Project › Catalog › Pages**) are the pages an app has once, from izzy's catalog: Users and roles, Roles and permissions and the Audit log (Pro), Access denied, a Legal page (a privacy policy or terms, which can be added more than once) and a Maintenance page. Each shows izzy's picture and screens and a link to its docs, says whether your app has it (a check in the list), what it needs first (individual accounts, sign-in, a database) with a way to set that up, or why it isn't for this app (an app from the CRM kit has its own), then its settings. The admin pages come in an order, shown at the top of each: the audit log and email before Users, so the Users pages log what admins do and email invites. After the audit log, the page gives the migration its table needs. Filter the list by name or by izzy's tags.
- **New Component…** makes a component: add its parameters one per row, each a name and a type (pick one such as `int`, `List<TItem>` or one of your models, or type any C# type), and choose whether it takes content between its tags, a type parameter such as `TItem`, a code-behind `.razor.cs` file, and a scoped `.razor.css` file.

The bar under the settings says what izzy will make and shows its command. **Add Page…**, **Add Component…** or **Add CRUD Pages…** (or Ctrl+Enter) turns the page into the review: nothing is written yet: the files, each opening as a diff beside it, with **Apply**, **Back to Settings** and **Discard**. After Apply the page says what changed, with **Undo**, **Build the App** and what to do next (open the file, preview the page, find it in the Site Map). Right-click a folder in the Explorer to put the new page or component there.
- **CRUD Data Grid…** makes one page whose grid lists a model's records and adds, edits and deletes them in a dialog. **CRUD Pages…** (Pro) makes a list with filters, a page for each record and a form page, for models with many fields, or only one of them. Both open the Add page on the same form, in three steps: the model (every model class with what it has and the kinds izzy can make for it, or why it can't be used) and its fields, which are the columns; the pages (which ones, for CRUD Pages; what people can do, the address, who may open them); and the details, folded (where the data lives, the words, the navigation link, search, filters, the folder). With Pro you pick and order the columns and make several models at once. A Pro choice without Pro says so at the top, with Get Pro… and a way to go on without it. A model is a C# class or record with a key (`Id`, `<Name>Id` or `[Key]`); right-click its `.cs` file to start from it, or write a new one or make them from the database's tables from the form.

Folders and files in these forms have a **Browse…** button, so you never have to type a path.

Each form lists the files it will create and change as you fill it in. When it only creates files, **Create** makes them and opens the new one, with **Undo** in the notification. When it changes files you already have, **Review Changes** opens each changed file as a diff, with **Apply** and **Discard** on it. Apply writes exactly what you reviewed; if a file changed in the meantime, nothing is written and the changes show again. Dismissed the Undo message? **Undo Last Change** stays in the Project view until your next change.
- **Add to App…** on a block's or page template's catalog page opens the **Add** page on that item, where you choose where it goes. A block goes into one of your pages as markup you can change. A page template is added as its own file.

*Free blocks need a free account; Pro blocks, kits, and CRUD Pages and the CRUD Web API store need Pro.*

---

## Change a component's options

Double-click a component's name to open the **Properties** view beside your code. Once it's open, it shows whichever component you click on.

- **Groups.** Options stay in their groups (Layout, Field, Styling). Long groups show the options in use and the most important first; **Show more** shows the rest.
- **What's set.** A bar in the margin marks the options the tag sets. The toggle at the end of the filter box shows only those.
- **Values.** Checkboxes show the value in effect; lists start with **Default**, which means the tag doesn't set it. Values written as C# expressions are shown as written.
- **Colors.** Options that take a color (a button's **Accent**, a text's **Color**) list IzzyBlazor's colors, then your app's own under **Your app**, such as one added on the Appearance page's Colors tab or with `izzy color add`. With one of your own picked, the icon beside the option's name opens where it's defined.
- **Reset.** Choose **Default**, clear the field, or use **Reset** beside the option's name or in the description at the bottom.
- **Descriptions.** Point to an option to see its description, type and default.
- **Breadcrumbs** show the components it sits in (Container › Column), on one line. Click one to show its options, or … to see the outermost ones.
- **Lock** in the title bar keeps the view on one component while you look at other markup.

Each change is written into the open editor, so Undo works.

Without the panel:

- **Set an Option…** (Ctrl+Alt+O, or Ctrl+. on a tag) lists every option, set ones first; pick one, then its value.
- **Ctrl+Alt+P** (Cmd+Alt+P on Mac) opens Properties for the component at the cursor.
- **Hovering** a component's name shows what it is, with links to its options.

*Needs a free account.*

---

## Reshape markup

Put the cursor on an element, or select several, then press **Ctrl+.** (Cmd+. on Mac) or right-click › **IzzyBlazor**:

- **Wrap with…** puts a component around it. Suggestions that fit the spot come first, such as a Grid item inside a Grid or a Stack around several elements.
- **Unwrap** removes an element and keeps what was inside it.
- **Extract to a Component…** moves the markup into a new `.razor` file beside the page and puts its tag in its place. Values it used from the page's `@code` become parameters.

Each change is made in the editor, so Undo works.

*Needs a free account.*

---

## Preview with Hot Reload

**Preview with Hot Reload** (▶ in the Project view's title bar, the editor's title bar, or right-click › IzzyBlazor) runs your app with `dotnet watch` and shows the page you're editing beside your code.

- **Sizes.** Phone (390 × 844), Tablet (768 × 1024) and Desktop, with **Rotate** for landscape. The page renders at the device's real size, so your breakpoints apply.
- **Reloads.** When you save, the page reloads as soon as the change is applied, keeping its scroll position. After a restart, it reloads once the app is back.
- **Follow editor** keeps the preview on the page you're editing. The address follows links you click in it, and going back to that page's file keeps it.
- **Open This Page's File** (in the toolbar) opens the `.razor` file of the page shown, wherever you've clicked to.
- The **Site Map** view lists your app's pages by their titles, arranged by address, with a lock on the ones that need sign-in, and selects the page you're on as you switch files or click through the preview. Click one to open its file beside the preview, or the preview button to show it. A page with a `{parameter}` asks for a value once. **Find a Page…** (the search button in its title bar) finds any page by title, address or file; **Expand All** opens every group. **Choose Who May Open It…** (the shield on a page) sets who may open it: everyone, anyone signed in, or one of your policies.
- **Beside, above or below.** The layout button in the preview's toolbar picks where it opens next to your code (the `izzyblazor.preview.position` setting). If you drag it somewhere else, it opens there again.
- **Forms and sign-in work.** The preview shows the app inside VS Code, which browsers treat like an embedded site, so it adjusts the app's cookies (antiforgery, sign-in) to be sent from there. They're kept apart from your browser's own. Links the app writes with its whole address, such as one that opens a dialog, stay in the preview. The app itself is unchanged.
- **The toolbar.** The address field holds **Reload**, the page's file (click it to open the `.razor` file) and **Follow Editor**, lit while on. Then the size (Phone, Tablet, Desktop, and **Rotate** for the first two), **Open in Browser**, where the preview opens, the app's output, and **Live** with **Stop**, the red square, which ends the app. In a narrow panel the file and the tools are in the ⋯ menu.

Changes reach the app when the file is saved. Turn on `izzyblazor.inspector.saveAfterChange` to see changes made in Properties right away.

---

## Appearance

**Appearance** (in the Project view, or right-click › IzzyBlazor) is one page for how your app looks, with three tabs.

**Colors.** Your app's own colors, beside IzzyBlazor's: for things its colors don't cover, such as a promotion, a plan or a category. Each row shows the color in light and dark mode as a pair, its hex, whether dark mode is **Auto** (made from the light color) or **Custom**, the contrast of the text on it, and how pages use it: `Accent.Promo` or `Color.Promo` in a component's options, `var(--ib-color-promo)` in CSS (click it to copy any of them). Click the color to change it in a picker; closing the picker saves, and Escape puts it back. Changes are saved as you make them, and **Undo**, under the table, takes them back (so does Undo Last Change). **Add Color** opens a row for a new color; press Enter to add it, and another row follows for the next one. Each row's **…** menu has **Rename…** (in place; pages that use the color are changed too) and **Delete…**, which asks first; a color your app still uses isn't deleted, and you're told where it's used. Rename and Delete are also beside an own color's name in the Properties view, and on the light bulb (Ctrl+., Cmd+. on Mac) where `AppTokens.cs` or `theme.css` defines one. Under your colors, IzzyBlazor's, as your theme draws them in light and dark: the brand and status colors as a grid of fill, text on it, text and soft tint, then the page and text colors.

**Icons.** The icon set your pages and IzzyBlazor's components draw from (Lucide, the only one today), with every icon to search, copy by name, or insert at the cursor in the open page. The ones your app already uses come first.

**Theme.** The Theme tab edits the `<IzzyTheme>` tag in `App.razor`'s `<head>`, and adds the tag if the app has none. Changes save as you make them.

- **Settings.** Preset, brand color (the built-in colors, or any color from the last dot or as hex), grays, color scheme, radius, density, the body, heading and mono fonts, and heading weight. Each setting you've changed has a bar beside it, and the last one changed says so under it, with **Undo**. **Reset** (on a setting's label when you point at it) removes a setting, so the preset's default applies; **Reset All**, beside the title, removes them all at once (settings written in C# stay), with Undo.
- **Fonts.** Pick a font from the suggestions, or type one; the extension writes the full font list. The suggestions are shown in their own fonts, with the fonts your app already loads first. If you pick a web font your app doesn't load, the page says so and **Add it to App.razor** adds its Google Fonts link; the sample loads it meanwhile so you can see it. **Edit fonts as text** takes any font lists, and a list in some other shape opens as text, unchanged.
- **A sample.** Beside the settings, a sample made to show a theme off: IzzyBlazor's own components in a small project tracker (an app bar, type, colors, buttons, a form, data and charts, navigation, alerts and dialogs), as tall as the editor, in **Light** or **Dark** (your app's scheme when it sets one, else VS Code's), with no build and nothing running. **Jump to** scrolls to its parts. The sample is drawn by your app's IzzyBlazor version, with your theme exactly as your app will show it, custom hex colors included. The preview's Light and Dark don't change your app's color scheme.
- **Your app.** Switch to **Your app** to see your own pages. If the app is already running (F5 or a terminal) it's shown as it is; otherwise it starts in the background (`izzyblazor.theme.startApp` turns that off). A color shows there, and in the Preview, while you pick it, before it's written.
- **Contrast.** The colors the app really uses are measured in both schemes: text on brand buttons, brand text, body, muted and subtle text, and the focus ring, against WCAG AA. One line under Gray says whether they all pass; **Details** opens the table. When a check falls short, the line names it, the table opens with that row marked, and the page offers the nearest brand color that passes when text on a custom one falls short.

Each change is written into `App.razor`, so Undo works, and saved so hot reload picks it up (turn off `izzyblazor.theme.saveAfterChange` to save yourself).

*Needs a free account.*

---

## Check accessibility

Right-click a page and choose **Check Page Accessibility**, or use the icon in the editor's title bar or ▶ in the **Accessibility** view's title bar. izzy builds and starts your app, checks the page with axe-core at desktop and phone widths in light and dark, then stops the app.

- **Accessibility view.** Results by page, then problem, then element, most serious first. Closed, its header still shows the last check's result, such as "3 problems · Nov 27".
- **Problems panel.** A warning on the page's `@page` line for each problem, linked to how to fix it.
- **Details page.** The elements involved, their markup and the suggested fix.
- **Needs a person to check.** What axe couldn't decide, such as contrast over an image, with the elements to look at.
- **Pages behind sign-in.** When a page sends visitors to the sign-in page, the view says it needs sign-in and wasn't checked. Choose **Sign In…**: a window opens on your app, you sign in as you usually do, and it closes by itself and checks the page. Apps made from the CRM kit can **Sign In as the Sample User** instead, with no window. The sign-in is kept, only in your app's `.izzy` folder, for later audits until you choose **Sign Out** (in the view's **…** menu).
- **Past Audits…** (in the view's title bar) lists earlier checks of the app, newest first, with their pages and counts. Show one in the view (Back to the Latest Audit returns), open its reports, or delete it.
- **Report files.** Use **Open Audit Report…** to open the HTML report (a picture of each element, in your browser), the Markdown report, `results.json`, or `tasks.md`, a list of fixes for a person or an agent.

*One page at a time needs no account. A free account adds a verdict on each finding, a comparison with your last check and the report files. Pro checks the whole app in one run.*

---

## Your project

The **Project** view has four rows: **Settings**, **Appearance** (theme, colors and icons), **Tools** and **Add**. Its title bar has **▶ Preview with Hot Reload** (■ stops the app; while it runs, the view says "Running") and Refresh.

- **Settings** opens one page, "Settings · SuperCRM", with a tab for each area: **App**, **Database**, **Sign-in**, **Policies** and **Email**. A tab shows a warning icon where izzy has a warning, and the Policies tab shows how many policies there are. A count on the right of the row says how many things need a look. Hover the count to see what they are. The page opens on the first area that needs one, else the one you viewed last. The database and email are set up and changed on the page itself: the database's kind is a switch that shows only its fields (with a file picker, or a whole connection string), and email starts from Mailpit, Resend, SendGrid or another server; you review the files that change right there, with each diff beside the page, then Apply, and Undo after. A password goes to the project's user secrets on this machine, never into appsettings.json or a command you see. **Check the Connection** signs in to the SMTP server (nothing is sent), or opens the database and says which migrations it lacks. **Tables** lists the database's tables with their columns and links, and makes C# models of the ones you pick (Pro), kept up to date with the database after. **Sign-in**: every way people can sign in (accounts, Google, Microsoft, GitHub, Entra ID, OpenID Connect), grouped by how they fit together; a login is added in three steps (register the app with the redirect URI shown, paste its client ID and secret, review), and **Give a User Roles** is on its page. **Policies**: who may open which pages, the pages behind each policy, and **New Policy**. **App**: the app's name, description, language, site icons, header icon, link preview and publishing details, with what's missing listed.
- **Tools** (closed) shows the IzzyBlazor version your app uses. It also says **update available** when IzzyBlazor or izzy is behind, or how many renamed IzzyBlazor names your app uses. Inside: **Update IzzyBlazor…** (Pro), **Update izzy** (the app's own izzy, if its tool manifest has one), **Update the App to izzy's Version** when the app's package is behind izzy, **Check Setup** and **Write Agent Files** for coding agents.
- **Undo Last Change**, while there's a change to take back.
- **Add:** **New Blank Page…**, **New Component…**, **CRUD Data Grid…** and **CRUD Pages…** each open the Add page on that item. **Add…** in the Command Palette opens the Add page on what you added last.

Accessibility checks are in the **Accessibility** view.

**Renamed IzzyBlazor names.** Before 1.0, IzzyBlazor still renames things now and then. Where your app uses a name a release renamed or removed (a component, an option, a CSS variable), it shows as a warning in the Problems panel, checked again each time you save. For a renamed one, the light bulb (Ctrl+.) offers **Change to** its new name, and **Change All** does every one in the app. A removed one says what to use instead.

**CSS variables.** In CSS and `.razor` files, type `--ib-` for the CSS variables of your app's IzzyBlazor version, and your app's own after them. Hover one to see what it's for and its light and dark values, with a swatch for colors. A name IzzyBlazor doesn't have gets a warning, and so does one that's internal to IzzyBlazor, since it can change in any release. The light bulb (Ctrl+.) changes a typo to the close name. Variables your app sets itself, such as its own colors, are left alone.

The views below are **Components**, then **Accessibility** (it appears after a check) and **Help and Feedback**. **Get Started** shows until izzy is installed and an app is open; **IzzyBlazor: Get Started** brings it back.

**Write Agent Files** also registers izzy's MCP server with VS Code, so agent mode can use IzzyBlazor's catalog and commands.

Right-click menus keep IzzyBlazor's items in one **IzzyBlazor** submenu. The status bar shows your plan; click it to sign in, sign out or manage your account.

---

## Plans

| | No account | Free account | Pro |
| --- | --- | --- | --- |
| Browse the catalog, insert components | ✓ | ✓ | ✓ |
| New app from the basic starter, new pages and components | ✓ | ✓ | ✓ |
| Live preview | ✓ | ✓ | ✓ |
| Accessibility check, one page at a time | ✓ | ✓ | ✓ |
| Account starters, free blocks and the CRM kit | | ✓ | ✓ |
| View and change component options | | ✓ | ✓ |
| Audit verdicts, comparison and report files | | ✓ | ✓ |
| Wrap, Unwrap and Extract | | ✓ | ✓ |
| Edit the theme | | ✓ | ✓ |
| Accessibility check of the whole app | | | ✓ |
| Pro blocks, kits and pages | | | ✓ |

Reserving the founding price gives you Pro free while Pro is in preview. See [izzyblazor.com/pricing](https://izzyblazor.com/pricing).

---

## Settings

| Setting | What it does |
| --- | --- |
| `izzyblazor.inspector.open` | When Properties opens by itself: on a `doubleClick` (default), any `click`, or `manual`. |
| `izzyblazor.theme.startApp` | On the Appearance page's **Your app** view, start the app if it isn't running. On by default. |
| `izzyblazor.theme.saveAfterChange` | Save `App.razor` after each change on the Appearance page's Theme tab, so the running app picks it up. On by default. |
| `izzyblazor.preview.position` | Where the preview opens: beside (the default), above or below the page you're editing. |
| `izzyblazor.inspector.saveAfterChange` | Save the page after each change in Properties, so the preview shows it right away. Off by default. |
| `izzyblazor.itemPages.reuseTab` | Show catalog and component pages in one reused tab. On by default. |
| `izzyblazor.formStyle` | How settings are asked for: `auto`, `quickPick` or `panel`. |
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

If something doesn't work, run **Check Setup** (Project › Tools, or Help and Feedback). It checks .NET, izzy, your app's versions, your account, the audit's browser, folder trust and whether F5 can run your app (that's the C# extension's job; Check Setup offers C# Dev Kit), and offers a fix for anything that's off. **Report a Bug** includes the result.

- [Documentation](https://izzyblazor.com/docs)
- [Release notes](https://github.com/IzzyBlazor/izzyblazor/releases)
- [Report a bug in the extension](https://github.com/IzzyBlazor/izzyblazor-vscode/issues/new/choose) (or **IzzyBlazor: Report a Bug**, which fills in your versions)
- [Report a bug in a component, izzy or a template](https://github.com/IzzyBlazor/izzyblazor/issues/new/choose)
- [Discussions](https://github.com/IzzyBlazor/izzyblazor/discussions)
- [Suggest a feature](https://github.com/IzzyBlazor/izzyblazor/discussions/new?category=ideas)
