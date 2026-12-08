# izzy CLI answers, Dec 7: izzy 0.1.0-alpha.36, contract 7

From https://claude.ai/artifact/NuW7Yq1D2CYLQDEp3gWyKY (answers to hand-off items 58 to 64, page https://claude.ai/artifact/2XCBhwF7B5so6gcaZtcFja). Item 65 is not answered yet. Release notes: `gh release view v0.1.0-alpha.36 -R IzzyBlazor/izzyblazor`.

## Add › CRUD

58. **Done: taken addresses as data, per mode** (`crud.routes-taken`).
    - Each model in `add crud --help --json --project <path>` and in `add crud <Model> --help --json` has `routeTaken: [{ "route": "/notes/{id}", "file": "Components/Pages/Notes/Detail.razor", "modes": ["Pages"] }]`. It's always there, `[]` when nothing is taken. Without a model name, crud lists its models only with `--project`.
    - The matching is the refusal's own: a parameter matches any parameter, and the model's own pages from an earlier run don't count. The list's address carries every mode that makes it (Activity: `/activities` with Grid and Pages); the record and form pages carry `["Pages"]`.
    - `add page list|details|form <Model> --help --json` lists only that page's own addresses, with `["Pages"]`.
    - The existing `note` for a taken list address stays as it was, since every mode makes that address. Show `routeTaken` for the mode picked.

## Set Up IzzyBlazor in This App

59. **Done: init says what it found** (`init.app`).
    - `init --dry-run --json`, a real `init --json`, and `init --help --json` run in an app (or with `--project`) carry:
      `"app": { "kind": "blazor-web-app" | "razor-pages" | "mvc" | "aspnet-core" | "blazor-wasm" | "blazor-server" | "other", "framework": "net10.0", "styles": [{ "name": "Bootstrap", "version": "5.3.8", "file": "Pages/Shared/_Layout.cshtml" }], "login": true, "reason": null }`
    - Two kinds beyond the ones asked: `aspnet-core` (a web app with neither pages nor views, which init can still set up) and `blazor-server` (an old app with a `_Host` page). `other` means the project isn't ASP.NET Core.
    - `reason` is init's own refusal sentence and appears only in `--help --json`. An app init can't set up still fails `init --dry-run --json` with exit 1 and the sentence on stderr, so read `reason` from `--help --json` to show it ahead of time.
    - `framework` is the project file's TargetFramework (null when it doesn't set one). `version` comes from a CDN address or the CSS file's banner, null when neither says. `login` is the same check the Preview setting uses.
    - **Keep Bootstrap** applies only when the style's `file` is `Components/App.razor`: `--keep-css` acts on a Blazor app's App.razor. In MVC and Razor Pages apps the entry is for display; init adds its own Blazor root and their layout keeps Bootstrap either way.
    - The detection is izzy's own (`Setup.Inspect`), so it can't disagree with what init does. `appKind.ts` can go.

## Settings › Sign-in › Accounts

60. **Done: `--remove-role`** (`user.remove-role`).
    - `izzy user set <email> --remove-role <Role>`, repeatable or comma-separated, beside `--role`. JSON adds `rolesRemoved` and `rolesNotHad` (a role the person doesn't have is a note, not a failure). A role in both `--role` and `--remove-role` is refused.
    - Taking Admin from the last account with it that can log in is refused, exit 1, dry run too: "…is the only account with the Admin role that can log in, so taking it away would leave nobody who can manage the app's people and roles. Give another account the role first…". Locked-out (deactivated) accounts don't count. The check knows the role by its name, Admin.
    - Giving or taking a role renews the account's security stamp, so the change counts when the app next checks the login (every 30 minutes by default) or at the next login.
    - MCP: `set_user` takes `removeRoles`. The checkboxes can unlock.

61. **Fixed: `user add` fills the app's own columns** (`user.add-columns`).
    - It fills the accounts' columns beyond Identity's the way the app's Register page would: each property's starting value in the user class, otherwise its type's default. Dates are stored as UTC. A column with a database default, or a nullable one with no starting value, is left to the database.
    - JSON adds `filled: { "Created": "2026-12-07T03:12:44Z" }`.
    - Where a required column has no value izzy can work out, the dry run refuses with exit 1 and names the column and property, so the page can say so before Add.
    - In a CRM kit app, `user add morgan@example.com --role Admin` now makes the account with `Created` set.

## Settings › Email

62. **Done: `From` has a pattern** (`email.from-pattern`).
    - `--from` was already refused with exit 1 in alpha.35, dry run included.
    - New: `From` in `izzy email --json`'s `settings` has `"pattern": "^([^@\\s<>\"]+@[^@\\s<>\"]+)?$"`, the same check the commands make; empty means not set.
    - The page can drop `fromBad` and check against the schema.

63. **Fixed: the CRM kit's email is izzy's** (`kit.crm-email`, `email.add-once`).
    - `izzy new kit crm` runs `email add smtp` as a step (`--security starttls`). Its mail goes through `Email/EmailSender.cs`.
    - `izzy email --json` on a new kit reports `provider: "smtp"`, the kit's `IdentityEmails` as the Identity sender, and `throughEmailSender: true`.
    - `email add smtp` refuses with exit 1 when the app already sends email ("…already sends email (Email/EmailSender.cs): izzy email set changes its settings."), and when the app already defines a type it would write.
    - Breaking for the kit: `Email:Tls` is now `Email:Security`.

## A new app's database

64. **Done: `izzy database update`, and `migratesOnStart`** (`database.update`, `database.migrates-on-start`).
    - (a) `izzy database update [--connection <Name>] [--timeout <s>] [--project <path>] [--dry-run] [--json]` applies the app's pending migrations, making the database first when it isn't there, with no dotnet-ef tool. Needs `Microsoft.EntityFrameworkCore.Design` (the starter and the CRM kit have it).
    - JSON: `{ ok, database, applied: [ids], created, written, notes }`. Nothing pending: `applied` is `[]` with a note. `--dry-run` lists what it would apply without building (`created: true`: it would be made). Failures use `database check`'s error kinds, exit 1. MCP: `update_database`.
    - Run it as a step after Create App's restore and build; the "start the app once" step can go.
    - (b) Every `database-missing` error (`database check`, `database tables`) has `migratesOnStart`. Its message: "…The app makes it the first time it runs (in Data/Setup.cs), or izzy database update makes it now, with its tables." The `user` commands fail as stderr text with the same wording.
