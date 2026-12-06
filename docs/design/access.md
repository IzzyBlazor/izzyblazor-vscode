# Design spec: Roles and access

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` first (the product, the three IDEs, the UI kit, the rules). The Settings page this spec extends was drawn on the Configure canvas (https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y: Sign-in, Policies, the E boards' tab strip). Everything there applies here and isn't repeated.

izzy 0.1.0-alpha.34 (Dec 6) added four things the extension has no screens for yet. They're all about **who can do what in the app**, and they meet in the same places, so they're one pass:

1. **Preview as someone else** (hand-off 41): see the running app as Signed out, as a role, as a policy, or as a person you define, without signing in as them.
2. **Users** (44, and `user add` from alpha.35): pick from the accounts izzy reads from the app's database instead of typing an email, and add an account.
3. **Editing policies** (45): change who gets in, rename, remove, and see every place a policy is used.
4. **Removing a way to sign in** (47): the reverse of adding Google, Microsoft, GitHub, Entra ID, OpenID Connect or individual accounts.

Design each for the best experience within the platform. The source of truth is izzy, not this text: the JSON below was read from izzy alpha.34 in SuperCRM (a CRM kit app with three roles and four policies).

## 1. Preview as someone else

### What it's for

Checking a page as each kind of visitor is the slowest part of building an app with sign-in. Today you sign out, sign in as another account (if you have one with that role), check, and sign back in. With Preview as, the Preview (the extension's live view of the running app beside the code, drawn on the Preview toolbar board, concept A with D's ⋯ menu) shows the app as a chosen person in one click, and switching back is one click too.

### How it works (izzy's answer, for what the screens must say)

- The app needs a small piece of izzy's in Program.cs (`AddIzzyPreview` and `UseIzzyPreview`). Starters and kits made with alpha.34 have it; older apps don't. `izzy preview add` writes it, as a reviewed change (diffs, Apply, Undo, as every other change). It does nothing outside Development and accepts requests only from this machine.
- An app **with no sign-in** can't use it: there's no one to be. izzy says so (`preview-no-login`, its fix is adding individual accounts).
- **Who you can be** (`izzy preview --json`'s `personas`), in izzy's order. SuperCRM's:

  | Name | Kind | Roles | Acts as account |
  | --- | --- | --- | --- |
  | Me | built in | (yours) | (you, as signed in) |
  | Signed out | built in | | |
  | Admin | a role | Admin | jamie@northstar.example |
  | Manager | a role | Manager | alex@northstar.example |
  | Viewer | a role | Viewer | taylor@northstar.example |
  | Seeing contacts, companies, deals, activities and reports | a policy (ViewRecords) | Admin, Manager, Viewer | jamie@… |
  | Creating, editing and deleting contacts, companies, deals, activities and notes | a policy (EditRecords) | Admin, Manager | jamie@… |
  | Settings & team: the members, the workspace and its settings | a policy (ManageUsers) | Admin | jamie@… |
  | The audit log | a policy (ViewAudit) | Admin | jamie@… |

  A role's person is the app's first account with that role; with none, a made-up "Preview: <Role>". A policy's is named by its description (long, as above), else its name. **Your own** people come from `.izzy/preview.json`: a name, roles, claims, and optionally an account's email (`izzy preview persona add|remove`, reviewed changes to that file).
- **Switching reloads the page** (the app keeps the signed-in user for the connection). The app answers each page with who it was shown as; when that's missing, it didn't take (not Development, IzzyBlazor too old), and the screen should say so rather than show a label that's wrong.
- **A refusal** is one sentence from the app starting "Preview refused:" (a stale token, an unknown person, an unreadable preview.json). It needs a **Retry**.
- **The accessibility check** can run as one of them too (`izzy audit --as <who>`): a page that needs sign-in can be checked as each role. Today the check signs in once with Sign In… or as the sample user.

### What's there today

- **The Preview's toolbar** (alpha.62): the address field (Reload, the page's file as a chip, Follow Editor), the device switch, Open in Browser, where it opens, the output, and a Live/Starting pill with Stop. Under 620 px the chip and the tools go to a ⋯ menu.
- **Accessibility**: Check a Page… asks for a page; a page that needs sign-in shows a lock with Sign In… / Sign In as the Sample User / Sign Out.

### Questions to answer on the board

- **Where "who" lives** on the toolbar, how it reads when it's "Me" (most of the time: probably quiet) and when it's someone else (it must be obvious, the way a browser shows a private window: you must never mistake the Admin's view for a visitor's).
- **The list**: built-ins, roles, policies, your own; the policies' long names; what a row says about who it acts as.
- **First use in an app without izzy's piece**: what the person sees on choosing someone, then the review, then the switch. And the app with no sign-in.
- **Your own people**: adding one (name, roles from the app's list, claims, an account) and removing it. Where that lives: in the menu, or on Settings › Sign-in or Policies.
- **Refused** and **didn't take**: the message, Retry, and what happens to the label.
- **Accessibility**: where "Check as" goes (Check a Page…, Run Again, the blocked-page lock), and how a result says who it was checked as.
- **From elsewhere**: the Site Map's page rows and the Policies tab (below) could offer "Preview as" the people who may open that page. Draw it if it helps.

## 2. Give a User Roles

### Today

On Settings › Sign-in, under individual accounts: an email box, the roles as checkboxes (the policies' roles plus typed ones) and Confirm their email; izzy checks first, then a modal confirms (it changes the database, so there's no review and no Undo). The Sign-in row in Project has the same thing as Quick Picks.

### What izzy gives now

`izzy user --json`: the accounts from the app's database, and the roles they can be given.

```json
{ "users": [
    { "email": "alex@northstar.example",  "confirmed": true,  "roles": ["Manager"] },
    { "email": "jamie@northstar.example", "confirmed": true,  "roles": ["Admin"] },
    { "email": "taylor@northstar.example","confirmed": false, "roles": ["Viewer"] } ],
  "roles": [ { "name": "Admin", "source": "roles", "path": "Security/Policies.cs" }, … ] }
```

An app without individual accounts, or whose database izzy can't open (not created yet, a server that's down), exits with why. `izzy user set <email> --role … --confirm-email` stays the change. A real app may have thousands of accounts.

**New in izzy alpha.35:** `izzy user add <email> [--role <Role> …]` makes an account in the app's database, its email already confirmed. It's how an app without a Register page gets its first admin. In Development izzy prints the app's own link for the person to set their password; an app that signs in by email sends people to its login page. Like `user set`, it changes the database, not files: no review, no Undo.

### Questions to answer on the board

- **Users** on the Sign-in tab: a list (email, confirmed, roles) with a way to change one person's roles, rather than an email box. Searching it when it's long. Or its own tab.
- **Changing roles** for one person, and the confirm (a database change, no Undo): keep the modal, or confirm in the page.
- **Adding a person** (`user add`): the email and roles, then izzy's link to set the password (copy it, or open it in the Preview or the browser). Most useful when the app has no Register page and no one can sign in yet.
- **States**: no accounts yet (the database is empty), the database can't be opened (with why and what to do: Settings › Database, `dotnet ef database update`), one person unconfirmed.

## 3. Editing policies

### Today

Settings › Policies (stage 4, drawn on the Configure canvas): the list of policies (name and rule) beside the selected one: its summary, **Who gets in** (role chips), a note "izzy can't change a policy yet. To change who gets in, edit it in Security/Policies.cs", **Pages behind it** and **Also checked in** (file and line, from the extension's own reading). New Policy is a form (roles, claims and Anyone signed in where the app's schema has them).

### What izzy gives now

- **Uses**, from izzy: each policy's `uses`, every place the app names it, as a page (a routed page's `[Authorize]` line, with its address) or a part (a nav link, an `AuthorizeView`, code). SuperCRM's ViewRecords has 19, EditRecords 14, ManageUsers 3, ViewAudit 1. Each: file, line, column, and the line's text (`<AuthorizeView Policy="@Policies.ViewRecords">`).
- **Change who gets in**: `izzy policy set <Name> --role … --authenticated true|false --claim … --description …` replaces the rule with the one given (what's left out stays). The settings are the same schema New Policy uses. A reviewed change.
- **Rename**: `policy rename <Name> --to <New>` changes the constant and every use in the app. A reviewed change (it can touch many files).
- **Remove**: `policy remove <Name>`, refused while the app uses it (it returns the uses), as the Colors tab's Delete is refused for a color in use.
- **Permissions** (an app made with the Roles page has them instead of policies; `permissions: true`) can't be changed or renamed here: they're the Roles page's.

### Questions to answer on the board

- **Editing in place**: Who gets in becomes editable on the selected policy (roles, Anyone signed in, claims, description), with the bar (what changes, the command, Review Changes) as New Policy has it.
- **Rename and Remove**: where they sit, Rename's field, Remove refused with its uses (open each one) and allowed when none.
- **Uses**: Pages behind it and Also checked in from izzy, with the line's text; 19 uses must stay readable (the Show all N pattern exists).
- **Permissions** apps: what's shown instead of the edit controls.
- **Preview as** (section 1) from a policy: "See it as someone who has this policy" and as someone who hasn't.

## 4. Removing a way to sign in

### Today

Settings › Sign-in lists every way of `auth add` in groups: **accounts** (Individual accounts), **logins on top of accounts** (Google, Microsoft, GitHub, which need accounts first), and **instead of accounts** (Microsoft Entra ID, OpenID Connect). A way that would be refused is shown with why ("Google needs Individual accounts first", "Replaces Individual accounts") and no action. There's no Remove.

### What izzy gives now

`izzy auth remove individual|google|microsoft|github|entra|oidc`, a reviewed change with deletes:

- **A login on top** (Google, Microsoft, GitHub): its call in Program.cs, its package and its settings. The client secret stays in user secrets (izzy notes it).
- **A way of its own** (individual, Entra, OpenID Connect): the starter's files for it (Components/Account/, the account menu, Access denied, the redirect to login…), its Program.cs lines, package and settings. **Individual keeps the accounts' database, context and migrations**: the people's accounts aren't deleted.
- **Refused** when something needs it, with why. In SuperCRM, removing individual accounts is refused: "the audit log, which records each login, the CRM kit's team, roles and invites (Security/Policies.cs) are written for Individual accounts, so izzy doesn't take them out from under them. Delete them first, then run izzy auth remove individual again." Logins on top also make individual refuse.
- **Warnings** name the pages that ask for sign-in (they'll still have `[Authorize]`).

This also makes **switching** possible: from individual accounts to Entra ID was "Replaces Individual accounts" and blocked; now it's remove, then add.

### Questions to answer on the board

- **Remove** on a way that's set up: where, and what the person reads first (it deletes files; the review shows them; Undo puts them back).
- **Refused**: izzy's sentence and what to do next (it names things to delete first).
- **Switching** from accounts to Entra ID or OpenID Connect: one flow (remove, then add, two reviews) or two steps the person takes; what "Replaces Individual accounts" becomes.
- **After removing individual**: the accounts' data is still in the database; say so.

## States to draw

For each section: the usual case in SuperCRM (the data above), empty (no sign-in; no accounts; no policies), izzy refusing with its sentence, working (izzy takes 0.3 to 2 s; the Preview reloads), and done (with Undo where it's a change to files). Dark and light, 600 px and full width for the Settings tabs; the Preview's toolbar at its narrow (under 620 px) and wide layouts.

## What to deliver

1. **Preview as**: the toolbar, the list, first use (adding izzy's piece), your own people, refused and didn't take; Accessibility's Check as. A recommendation if you draw more than one concept.
2. **Sign-in › Users**: the list, changing one person's roles, adding a person, its states.
3. **Policies**: editing in place, Rename, Remove, izzy's uses, permissions apps.
4. **Sign-in › Remove** and switching.

---

## Decisions

(Filled in from the product owner's answers on the canvas.)
