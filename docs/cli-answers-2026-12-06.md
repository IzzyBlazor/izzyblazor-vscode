# izzy CLI answers, Dec 6: izzy 0.1.0-alpha.34, contract 5

izzy 0.1.0-alpha.34 (and the IzzyBlazor package) answer hand-off items 40 to 57, except 42 (where each component came from, on hold). Item 41 has its own answer page, https://claude.ai/artifact/8Qy5mazMRjZ7abeSVBsmyK (summarized below); the rest are the feature summaries in `izzy capabilities --json`, copied here. Item 55 (a block's Pro layouts) has no feature id: checked, `add block faq --layout Split --dry-run --json` on the Pro preview now makes its change.

## Item 41: Preview as a role (from the answer page)

- Starters and kits with login include the handler; `izzy init` has a `Preview` setting (on by default) for an app with login.
- A role persona is the app's first account with that role (by user name), looked up on each request; with none, a made-up user "Preview: <Role>".
- The app accepts the headers only from loopback (both the connection and any `X-Original-For`); in a container or WSL the token alone is enough. Token file `obj/izzy/preview-token`, which the app always writes at startup; the extension may pass a fresh `IZZY_PREVIEW_TOKEN` when it starts `dotnet watch`.
- Send `as`, not `name`. `project` is an object. Send the headers to the app's origin only, `_blazor/negotiate` and the WebSocket upgrade included; don't add `X-Forwarded-For`. A switch needs a reload (the circuit and antiforgery keep the user).
- Every response answered as a persona carries `X-Izzy-Preview: <as>` (redirects too): show the chip from it; missing means it didn't take (not Development, IzzyBlazor too old, another app).
- A 400 is one plain-text line starting "Preview refused:" (token, another machine, unknown persona, unreadable .izzy/preview.json, a page with its own scheme): show it with Retry, which rereads the token file.
- Outside Development `UseIzzyPreview()` does nothing and logs a warning.
- Empty and sample data is a later item.

## Contract 5 features

### catalog.no-recipes (item 43)

The recipe kind is gone: izzy list --json has no email item, and izzy show recipe email and izzy add recipe email are refused. Email is izzy email add smtp, under Configure.

### email.presets (item 46)

izzy email --json's settings have x-presets: [{ id (mailpit, resend, sendgrid, other), title, description, values { Host?, Port, Security, UserName? } (setting names as in properties; Port a number), passwordHint, docs (null for other) }]. A preset fills those settings; Password is still the person's.

### warnings.detail (item 48)

Every --json with warnings (auth, email, database, app, color list, upgrade, and every changeset's) has warningsDetail beside them, in the same order: [{ id (kebab-case, stable across releases; null for a sentence izzy doesn't classify yet), message (the warnings sentence), fix? { args (an izzy command without --project, to preview with --dry-run --json), label }, docs? (a URL) }]. forwarded-headers and authentication-order fix with auth set --forwarded-headers; page-titles with app set --titles app.

### auth.forwarded-headers (item 48)

izzy auth set --forwarded-headers [--proxy <address|network> ...]: a changeset over Program.cs that reads the proxy's X-Forwarded-For and X-Forwarded-Proto (ForwardedHeadersOptions, app.UseForwardedHeaders(), then app.UseAuthentication() and UseAuthorization() when missing). With no --proxy the trusted lists are cleared (a hosted proxy has no fixed address: keep the app reachable through it alone); --proxy 10.0.0.5 or 10.0.0.0/8 trusts only those (KnownProxies, KnownIPNetworks), replacing the cleared lists of an app that has them. Nothing to change: empty inserts, exit 0. auth add no longer names itself as this fix.

### routes (item 49)

izzy routes [--json]: { version, project, pages: [{ path, line (its first @page), routes, title (AppTitle's or PageTitle's plain text, else null), access { kind: everyone|authenticated|policy|roles, policy?, roles?, from? } }] }, every routed .razor file of the app by path. access is the page's own [Authorize] or [AllowAnonymous], else the nearest _Imports.razor's (from names it), else Program.cs's fallback policy (from is Program.cs); [AllowAnonymous] wins over [Authorize].

### set.access.inherited (item 49)

izzy set <file> --access Everyone (and add page --access Everyone) on a page whose folder's _Imports.razor has @attribute [Authorize…] writes @attribute [AllowAnonymous] on the page, as it does under a fallback policy, instead of an empty change.

### app.titles (item 50)

izzy app set --titles app: a changeset turning every .razor file's <PageTitle> into <AppTitle> (the title inside kept), so titles end with the app's name. The page-titles warning lists every file and names it.

### policy.schema (item 44)

izzy policy add --help --json and policy set --help --json: { id, name, kind: policy, tier, summary, parameters } as color add's, parameters JSON Schema with Name (x-positional; add: pattern ^[A-Z][A-Za-z0-9_]*$; set: enum of the app's policies), Role (array, x-option role, items.x-suggestions the app's roles), Authenticated (boolean, x-option authenticated: --authenticated alone, or --authenticated true|false, both taken now), Claim (array, x-option claim, type or type=value) and Description; the CRM kit's leaves out Authenticated and Claim, permissions leave out Role. The same schema is izzy policy --json's settings.

### policy.roles (item 44)

izzy policy --json and izzy auth --json give roles: [{ name, source: roles|policies, path }], the roles izzy user set --role takes (Security/Roles.cs's, or the CRM kit's Roles, else the ones the policies ask for).

### policy.uses (item 45)

izzy policy --json and izzy auth --json give each policy rule, permission (the Roles page's) and uses: [{ path, line, column, kind: page|part, route, text }]: a page when it's a routed page's @attribute [Authorize(…)] line (route its @page), a part otherwise (a nav link's Policy, AuthorizeView, code). Read from the app's .razor and .cs files outside comments: Policies.<Name>, and Policy="<value>" written out. izzy policy --json also gives permissions and settings.

### policy.edit (item 45)

izzy policy set <Name> [--role <Role> ...] [--authenticated true|false] [--claim <type>[=<value>] ...] [--description <text>]: the rule replaced by the one given (left out, it stays), and the summary izzy wrote follows it; policy rename <Name> --to <New>: the constant and every Policies.<Name> in the app (and Policy="<Name>" when its value is nameof(Name)); policy remove <Name>: refused while the app names it, exit 7, and with --json { removed: false, reason: "in-use", message, uses } as color remove. All three are changesets (--dry-run --json); permissions (the Roles page's) refuse set and rename. MCP: set_policy, rename_policy, remove_policy.

### user.list (item 44)

izzy user [list] [--json]: { version, project, users: [{ id, email, confirmed, roles }], roles: [{ name, source: roles|policies|database, path }] }, the app's Individual accounts read from its database as user set opens it; an app without them, or a database izzy can't open, exits 1 with why. MCP: list_users.

### auth.remove (item 47)

izzy auth remove individual|google|microsoft|github|entra|oidc [--dry-run --json]: a changeset (with deletes) taking a way to log in out, the reverse of auth add. google, microsoft, github: its .Add<Login>(…) call, package and settings section. individual, entra, oidc: the starter's files for it (Components/Account/, AccountMenu, Auth, AccessDenied, RedirectToLogin, Authentication/), its Program.cs lines and usings (UseAuthentication when nothing authenticates), its package and settings, and the shared files as the starter has them without login (or login's lines out of them); individual keeps the accounts' context, migrations and database, and Identity's package. Refused (exit 1) for individual while a login on top, the Users or Roles pages, the audit log or the CRM kit needs it. warnings name the pages that ask for login; notes the client secret left in user secrets. MCP: remove_auth.

### describe.crud-columns (item (new))

add crud --help --json --project <path> gives each model it can take key, contexts, columns: [{ name (as --fields takes it: a link by what it links to), property, label, kind (text, email, integer, money, date, enum, link, ...), type, required, readOnly, shown: true, neededFor (the actions, of add and edit, whose form can't leave it out), searchable and searchDefault (--search), filter (choice, yesNo, record, dates or numbers: how the list's bar filters it; null when it can't, with filterWhy) and filterDefault (--filters) }] then those crud leaves out ({ name, property, shown: false, why }), references: [{ name, property, navigation, target, display, displayChoices }] and collections: [{ navigation, target }], for a form's tree of models and columns.

### catalog.pictures (item 54, 57)

Every picture izzy names (list's and show's picture, show's screens, a component's picture) is { light, dark, light2x, dark2x, width, height }: light and dark the 1x files, light2x and dark2x the 2x, width and height the size to show it at in CSS pixels. Blocks, page templates and desktop screens are the page frame, 1280 by 800: a 1280 by 800 viewport at 1x and 2x, never scaled, a block centered top to bottom and a screen top-aligned, cut at the bottom with a fade when the page runs on; a starter's or kit's card 720 by 450; a phone screen 375 by 812 (screens keep thumbnail and thumbnailDark); every component 640 by 320, one frame for all, its picture scene (made for the frame) at its real size, never scaled or cut, except AppShell, AppSidebar and SiteNav, which are a whole page in the page frame, 1280 by 800. light and dark on a screen were its 2x files before contract 5.

### crud.route-taken (item 40)

izzy add crud refuses an address another page of the app has (its list, and in Pages mode its record and form pages, a parameter matching any parameter), before anything is written: "/activities is already the route of Components/Pages/Activities/Tasks.razor. Choose another --route.", exit 1, as add page refuses one. The set's own pages from an earlier run don't count. add crud --help --json's models give such a model a note: "/activities is already the route of …: set Route to another address." (after the model's other note, if it has one).

### crud.words-per-model (item 51)

izzy add crud with several models takes --route, --name, --singular and --plural as Model=value (--route Deal=sales/deals --plural Deal=Opportunities, once a model or with commas), as --fields does; a bare value is the one model's when there's one, and refused when there are several.

### page.template-in-app (item 52)

izzy add page <template> --help --json (and show page <template> --json) in an app (--project, else the folder izzy runs in) adds fits (false when the add would refuse: reason is its sentence; for a template that only needs login, the add's check), missing (what it needs that the app hasn't, by id: individual-accounts, sign-in, ef-database) and has: null, or an array with each copy the app has, { files, route, mode? } (Legal can be added more than once; mode for users), or { starter: true, files, route } for the login starter's own Access denied page. Outside an app the three are left out.

### page.admin-access (item 53)

add page users|roles|audit-log --help --json adds access { policy, roles }: the policy the pages ask for (ManageUsers, ManageUsers, ViewAudit) and the roles that have it in the app, else Admin. users' parameters have Admins (type array, items format email, x-option admin).

### preview.as (item 41)

izzy preview [show] [--json]: { version, contract, project { name, folder, server }, installed (Program.cs has both builder.Services.AddIzzyPreview(…) and app.UseIzzyPreview()), header: X-Izzy-Preview-As, tokenHeader: X-Izzy-Preview-Token, tokenEnv: IZZY_PREVIEW_TOKEN, tokenFile: obj/izzy/preview-token (from the server project's folder), personas: [{ name, as (the header's exact value), roles, claims { type: value }, user (an account's email or null), source: builtin|derived|policy|custom }], warnings, warningsDetail }. Builtins Me (me) and Signed out (signed-out); derived one per role izzy policy --json lists, then each role a page's [Authorize(Roles = …)] names then the role store's when izzy can open the accounts' database (role:<Role>, user the email of the first account with it by user name, else null); policy one per policy (policy:<Name>, named by its description else its name); custom from .izzy/preview.json in the server project (persona:<Name>). warningsDetail ids: preview-no-login (fix auth add individual), preview-middleware-missing, preview-services-missing, preview-middleware-order and preview-revalidation (fix preview add). izzy preview add [--dry-run --diff --json]: a changeset writing builder.Services.AddIzzyPreview<TUser>(); (the app's Identity user type; AddIzzyPreview() without Individual accounts) with its comment line before var app = builder.Build();, app.UseIzzyPreview(); on the line after app.UseAuthentication(); (a misplaced one moved), and the revalidating provider's IsPreview line when the app has Components/Account/IdentityRevalidatingAuthenticationStateProvider.cs; with Identity's accounts it turns a plain AddIzzyPreview() into AddIzzyPreview<TUser>(); an app that leaves authentication to ASP.NET Core gets app.UseAuthentication(), app.UseIzzyPreview() and app.UseAuthorization() after Build (or the UseForwardedHeaders() straight after it); empty inserts when it's all there; an app with no login, or with an IzzyBlazor older than 0.1.0-alpha.34, exits 1. izzy preview persona [list] [--json] gives { version, project, path, personas }; persona add <name> [--role <Role> ...] [--claim <type>=<value> ...] [--user <email>] and persona remove <name> are changesets over .izzy/preview.json ({ personas: [{ name, roles?, claims?, user? }] }); a name the file has (add) or hasn't (remove) exits 1. izzy audit --as <persona> (me, signed-out, role:<R>, policy:<P>, persona:<N>, or a persona's name) sends both headers on every request the browser makes, the WebSocket's included, and none on a request to another site (Fetch interception takes them off), with the token from IZZY_PREVIEW_TOKEN, else the project's obj/izzy/preview-token (--run gives the app a token of izzy's). The first page's answer must carry X-Izzy-Preview, else exit 1 with why; a 400 exits 1 with the app's reason. Results have previewAs, and report.md and report.html say the run was as a persona; --recheck reuses the past run's previewAs. init takes Preview (true by default; applied only to an app with login). MCP: show_preview, add_preview, add_preview_persona, remove_preview_persona; audit_page and recheck_finding take as.

### component.markup-only (item 56)

izzy add component --tag|--example --at refuses a line (or line and column) inside the page's @code or @functions block, or inside a tag's attributes: "Components/Pages/Reports.razor:5 is inside the page's @code block (lines 4 to 20), which is C#, not markup. Give a line outside it, such as 4, above @code.", exit 1. --tag takes --type <TParam>=<Type> (once a type parameter), written first on the tag (TItem="Deal"); a type parameter not given is a warning. --type with --example is refused: an example brings its own data.

