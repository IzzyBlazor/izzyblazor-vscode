# Changelog

All notable changes to IzzyBlazor for VS Code. The extension needs the `izzy` tool, 0.1.0-alpha.33 or later.

## Unreleased: first release

The first public version of IzzyBlazor for VS Code.

### Browse

- **Components** view, with the components you used lately under **Recent** and the rest by category.
- **Catalog** of starters, app kits, pages and blocks, labeled with the account or plan they need (a Pro label shows only while you don't have Pro, here and everywhere else). A blank page or component is **New Page…** and **New Component…** in Project › Add. **Search Catalog** finds any item by name.
- An item page for everything in the catalog, opened in a preview tab that the next click reuses, as files do. Double-click or **Keep Open** to keep it. Blocks, pages and kits show screenshots at desktop and phone sizes, their render modes and their settings. Components show every option with its type and default, plus events, slots, parts and examples.

### Create and add

- **New App…** from a starter or app kit, in a form that lists the files it will create as you fill it in.
- **New Page…** makes a page with a route, render mode, layout and a link in the navigation. The link is on by default when the app has a navigation menu (an app shell or NavMenu), off when it hasn't. **New Component…** makes a component with no route, with its parameters (a name for each, and a type chosen from a list that includes your type parameters and your app's models, or typed in), content between its tags, a type parameter, its C# in a code-behind file, and its own CSS file. Both are under **Project › Add**, or right-click a folder.
- **CRUD Data Grid…** and **CRUD Pages…** (Pro) make pages that list and edit a model's records, run on the server, in WebAssembly or Auto: one page with a grid that edits in a dialog, or a list, a page for each record and a form page.
- **Set Up IzzyBlazor in This App…** adds IzzyBlazor to an existing Blazor app.
- Insert a component or block at the cursor three ways: the **+** button, dragging it into the page (hold Shift as you drop), or **Ctrl+Alt+I** (Cmd+Alt+I on Mac). A block's form starts with the page and line it goes on, from the cursor, and either can be changed; with no line, izzy places it after the page's title.
- Forms list the files they'll create and change. New files are created straight away, with Undo; changes to your existing files are shown first as diffs, with Apply and Discard.

### Reshape markup

- **Wrap with…**, **Unwrap** and **Extract to a Component…** from the light bulb (Ctrl+.) or right-click, on an element or a selection. Wrap suggests the components that fit the spot first. Each change can be undone.

### Properties

- The **Properties** view, in the side bar on the right, opens when you double-click a component's name and then shows whichever component you click on. A lock keeps it on one component. You can change them there, and each change is written into the open editor.
- Breadcrumbs show the components this one sits in, on one line (the outermost fold into … when the view is narrow; click it to see them all). Click one to show that component's options.
- A filter finds an option by name. A toggle shows only the options the tag sets, and a bar in the margin marks them.
- Options that take a color (Accent, Color) list IzzyBlazor's colors, then your app's own, and open where yours is defined. Color's long list is grouped as on the Appearance page's Colors tab: Brand, Status, Page and surfaces, Text and lines, then Your app.
- To reset an option, choose **Default**, clear the field, or use **Reset**.
- The pane at the bottom describes the option you point at, and otherwise the one with focus. It keeps one height, so the options don't move as you point.
- **Set an Option…** (Ctrl+Alt+O, or Ctrl+. on a tag) changes an option without the view. Accent and Color list IzzyBlazor's colors and your app's own there too, in the same groups. Hovering a tag shows what the component is, with links to its options.
- The view follows edits made anywhere: undo, other commands, typing and formatters.

### Preview

- **Preview with Hot Reload** runs the app with `dotnet watch` and shows the page beside your code at phone, tablet or desktop size. Phone and tablet can be rotated.
- The page reloads when hot reload applies a change, keeping its scroll position, and again after a restart.
- Pages with forms show in the preview, which removes their frame-blocking header. Links a page writes with the app's whole address (such as a link that opens a dialog) stay in the preview. The app itself is unchanged.
- **Follow editor** keeps the preview on the page you're editing, and the address follows links you click. Going back to the file of the page you clicked through to (`/deals/5`) keeps that address.
- **Open This Page's File** in the preview's toolbar opens the `.razor` file of the page it shows.
- The preview's toolbar is one row. The address field holds Reload, the page's file (`Deals/Detail.razor`, click to open it) and the **Follow Editor** toggle. Then the size (Phone, Tablet, Desktop, with Rotate for the first two), Open in Browser, where the preview opens and the app's output, and at the end a **Live** pill with **Stop**, a red square. In a narrow panel the file and the tools move to a ⋯ menu.
- The preview opens beside, above or below the page you're editing: the layout button in its toolbar, or the `izzyblazor.preview.position` setting. Move it somewhere else yourself and it opens there again.

### izzy 0.1.0-alpha.33

- The extension reads `izzy capabilities` once per izzy version and turns features on by what izzy says it has, not by its version number. It asks the app's own izzy (from its tool manifest), even when you open a folder above the app.
- izzy writes what you review: Apply runs the previewed command with its hash, so izzy adds the packages and records the item, and refuses if a file changed since the preview (the changes then show again). Changes to existing files open as diffs with **Apply** and **Discard** on them; it's all or nothing. **Undo** puts back the files, the project file and izzy's record, and removes folders the change made. If you edited a changed file after applying, Undo asks before putting it back, so your edits aren't lost. Dismissed the message? **Undo Last Change** stays in the Project view and the Command Palette until your next change, and says what it will do before doing it.
- A new app keeps the ports shown in its preview.
- CRUD fills its names, route, store and other choices from what izzy would pick for the chosen model, and they follow when you choose another model. Choices you changed yourself stay. The models are the ones izzy can make pages for; one that can't use a data grid (a key people type) starts on CRUD Pages, with izzy's reason under Model.
- Search matches an item's other names (CRUD, admin pages). Item pages show a note on render modes, and components show their picture.

### Appearance

- **Appearance** (in the Project view) is one page for how the app looks, with three tabs: **Theme**, **Colors** and **Icons**.
- **Colors** lists your app's own colors, for Accent and Color options and as CSS variables: each with its light and dark color (a picker or hex), the text on it and its contrast, and how pages use it (`Accent.Promo`). Changes are saved as you make them, with **Undo** (and Undo Last Change): close a color's picker or finish typing its hex, and it's written. **Add Color** opens a row for a new one; press Enter and another row follows for the next. Leave the dark color empty and izzy works it out from the light one. Rename a color in place. **Remove** asks first. Rename and Remove are on each row, and also in the Properties view (beside an own color's name when it's picked) and on the light bulb (Ctrl+.) where `AppTokens.cs` or `theme.css` defines one. Renaming changes the pages that use it too. A color your app still uses isn't removed: you're told where it's used. Under them, IzzyBlazor's colors by group, as your theme draws them in light and dark.
- **Icons** names the icon set your pages and IzzyBlazor's components use (Lucide) and how to use one.
- **Theme** edits the app's `<IzzyTheme>`: preset, color scheme, radius and density as switches (each preset with a line on what it is, each radius drawn with its corner), brand color and grays as color dots with a picker and hex for your own, and fonts. One short line under a setting at most; its full documentation is on the label's tooltip. **Reset All** takes every setting off the tag at once (settings written in C# stay), with Undo. It adds the tag when the app has none.
- A sample page made to show the theme off opens at once, large, in light or dark (one at a time, up to 1200 pixels wide), and follows each change quickly ("Updating…" shows while it does), with its links and forms there to look at, not to follow: IzzyBlazor's own components in a small project tracker, drawn by your app's IzzyBlazor version with your theme exactly as your app will show it, custom hex colors included, at the size a browser shows it whatever VS Code's zoom. **Your app** shows the running app instead. A color shows while you pick it.
- Fonts are picked as a font and a fallback style, from suggestions shown in their own fonts (the app's own fonts first), with a warning and **Add it to App.razor** when the app doesn't load a web font. **Edit as text** takes any font list. Heading weight is a list of weights.
- Contrast is measured from the colors the app really uses, in both schemes, against WCAG AA: one line under the sample, with the table behind it, and the nearest passing brand color offered when text on a custom one falls short.
- Help with IzzyBlazor's CSS variables in CSS and `.razor` files, from your app's IzzyBlazor version: `--ib-` completes to the library's variables (and your app's own), hovering one shows what it's for and its light and dark values, with a swatch for colors, and a name the library doesn't have, or one that's internal to it, gets a warning. A typo changes to the close name from the light bulb (Ctrl+.).

### Accessibility

- **Check Page Accessibility** builds and starts the app, checks a page with axe-core at two widths in light and dark, then stops the app.
- Results are grouped by page, problem and element in the **Accessibility** view and the Problems panel. A details page for each problem shows its markup and the suggested fix.
- **Needs a person to check** lists the elements axe couldn't decide on.
- Pages behind sign-in: a page that leads to the sign-in page says it needs sign-in and wasn't checked, never "no problems found". **Sign In…** opens a window on your app where you sign in as you usually do, then checks the page; apps made from the CRM kit can also **Sign In as the Sample User**, with no window. The sign-in is kept for later audits of the app until **Sign Out**. A page the signed-in account can't open says so too.
- **Past Audits…** lists earlier checks; show one in the view, open its reports, or delete it.
- With a free account, each run adds a verdict on each finding, a comparison with your last check marking what's new and fixed, and its report files: HTML with a picture of each element, Markdown, `results.json` and `tasks.md`. Pro checks the whole app in one run.

### Project and setup

- The **Project** view groups what acts on your app under Configure, Add, Check and Maintain, below Preview with Hot Reload and Appearance.
- Forms open at once: the extension asks izzy ahead for what they show and keeps it until your app's files change, and a click that still waits shows a progress bar.
- **Project › Configure** opens one **Configure** page with a tab for each of the app's **App**, **Database**, **Sign-in**, **Policies** and **Email**; each row in Project opens its tab and says what the app has now ("Not set up", "SQLite · Data/app.db"), and the Configure group says when something in it needs a look ("1 thing to look at", named in its tooltip). A tab starts with what works and what needs you, in a sentence, then what the app has. Each setting has one short line at most, and an (i) beside the few that need more.
- **Database** is set up and changed on its tab: what the app has (its kind, its file or server, the connection and where it's set, the DbContext and the line that registers it, the package and the migrations), then the settings in place. **Kind** is a switch (SQLite, SQL Server, PostgreSQL) that shows only that kind's fields, and SQL Server's only for the way it signs in; picking another kind says first what happens to your data (izzy doesn't move it) and your migrations. The file has **Browse…**, and **Use a Connection String Instead** takes a whole connection string, hidden in the command shown. **Check the Connection** opens the database: when migrations aren't applied it names them, with `dotnet ef database update` to copy.
- **Sign-in** says how people sign in ("Individual accounts · Google"). The tab lists every way, grouped: accounts kept in the app's database, Google, Microsoft and GitHub logins on top of them, and Microsoft Entra ID or OpenID Connect instead of them. Each says whether the app has it; one that can't be added yet stays in the list and says why (Google needs accounts first; Entra ID replaces them). A login is added in three steps on the page: where to register the app, with its redirect URI to copy; the client ID and secret (the secret goes to user secrets); then the changes to review. The accounts' options show what was chosen when they were added, and the two you can still change. **Give a User Roles** (on the tab, and the button on the Sign-in row) gives an account roles or confirms its email, in the app's database, after asking, and says on the page what changed. When the app with accounts would fail to sign people in behind a proxy (Fly, Cloudflare, a load balancer), the tab's status line says so, with **Add to Program.cs…** (reviewed like any change) and **Why?** for the details and a link to learn more.
- **Policies** lists the app's rules for who may open a page beside the one you pick: who it lets in, the pages behind it and the parts of pages shown only to its people, each opening in the editor. **New Policy** makes one from roles, claims or anyone signed in, shows the izzy command as you fill it in, and is reviewed on the page before it's written.
- **Email** is set up and changed on its tab: start from Mailpit on this machine, Resend, SendGrid or another server, then change any setting in place (a bar in the margin marks the ones you changed, and the izzy command they make is shown with Copy). **Review Changes** lists the files that will change, with what izzy says to look at; pick one to see it beside the page, then **Apply** or **Discard**. After Apply the page says what changed, with **Undo** and **Build the App**. **Check the Connection** signs in to the SMTP server without sending anything, and the tab keeps the answer with when it was checked. Passwords go to user secrets on this machine, never into a file or a shown command. Search Catalog finds Email (SMTP) too, and opens this tab.
- **App** is what the app is, apart from how it looks: its name (and whether page titles end with it), the short name under its icon on a phone, the description search results show, its language, and the publishing details kept in the project file (author, company, copyright, license, repository, version). Beside them: the site icons with their pictures and sizes (add the files you have, or take one out), the header icon, and the image and title a shared link shows. What needs a look is said under the field it's about, in a line: a header that still shows another name (with a link to it), pages whose titles leave the name off, the icon sizes phones look for, the link preview's address in production. Changes are reviewed on the page like the other tabs.
- The **Site Map** view lists your app's pages by their titles ("Deal pipeline"), arranged by address with each one's address beside it (`/deals`, then `/{Id}` under it), and a lock on pages that need sign-in. The pages under one start closed; **Expand All** and **Collapse All** in its title bar open or close them all, and **Find a Page…** finds any page by title, address or file, closed groups included. As in the Explorer, the page you're on is selected as you switch files or click through the preview. Click a page to open its file next to your code, never over the preview (an open preview follows it), or use the preview button beside it. A page with a `{parameter}` asks for a value once and remembers it.
- **Check Setup** checks the .NET SDK, izzy, your app's IzzyBlazor version, your account, the audit's browser, the editor and whether F5 can run your app (it needs the C# extension, and offers C# Dev Kit), adds izzy's own checks, and offers a fix for each problem.
- **Write Agent Files** sets up instructions for coding agents. izzy's MCP server is registered with VS Code, so agent mode can use IzzyBlazor's catalog and commands.
- Names IzzyBlazor renamed or removed show as warnings where your app uses them, in `.razor`, `.cs` and CSS files (CSS variables too), checked again each time you save. A renamed one changes to its new name from the light bulb (Ctrl+.), a component's closing tag included; **Change All** does every one in the app. **Project › Maintain** shows how many there are, and **Check for Changed IzzyBlazor Names** in the Command Palette checks again.
- **Project › Maintain › Generated** lists what izzy made in your app: the app kit or starter, and each page, component and block. Click one for its page: the version and settings it was made with, its file (for a block, the page it went on), its documentation, and its page in the catalog.
- **Update IzzyBlazor…** (Pro, under **Project › Maintain**) shows what moving your app to the newest IzzyBlazor takes before anything changes: the package versions and the app's own izzy, the .NET version and packages the new release needs, files you need to fix (global.json, Dockerfiles, CI), what couldn't be checked, the names your app uses that changed, and everything renamed or removed in between. **Update to …** then shows you the new versions and the names izzy renames for you as one change to apply, then offers a build. Names you need to change yourself show in the Problems panel.
- Uses the app's own `dotnet izzy` when the app pins one, and **Update izzy CLI** updates that one. **Update the App to izzy's Version** moves the app's IzzyBlazor package, and its own izzy, to match, and you review the change before it's applied.
- A first-run walkthrough, **Get Started**, covers five steps from installing izzy to connecting your coding agent.
- The status bar shows your plan, and clicking it lets you sign in, sign out or manage your account.
- **Send Feedback** and **Report a Bug** fill in your versions. Report a Bug opens the extension's bug form on GitHub with your versions and Check Setup's result filled in.
- Every panel uses VS Code's own controls and follows your editor's font size and theme.
