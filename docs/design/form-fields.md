# Design spec: form fields on every page

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` (the product, the three IDEs, the UI kit, the rules) first. The boards are on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y; everything decided there still holds unless it's named here.

This isn't a new page. It's one set of rules for a field's label, its empty state and its problems, used on every page that has a form: New Blank Page, New Component, CRUD, Catalog › Pages, Blocks and Apps, Set Up IzzyBlazor, and Settings (App, Database, Sign-in, Policies, Email). Properties, Set an Option… and Appearance are out: nothing there is required.

## What's wrong today

Checked in the code of 0.1.0-alpha.261 and against izzy 0.1.0-alpha.43.

**1. Nothing marks a required field.** You learn what's missing from the sentence in the bar at the bottom, one thing at a time.

**2. Gray text in an empty field means three different things:**

| It is | Examples | If you leave the field empty |
| --- | --- | --- |
| An example | Email's Server `smtp.example.com`, From `noreply@example.com`; New policy's Name `EditInvoices` | nothing is set, and it may be required |
| The value izzy will use | New Blank Page's Route `/invoices` and Folder, a database's Port | that value is used, and it's fine |
| The app's value now | Database's connection string | it stays as it is |

They look the same, so a required field with an example reads as filled in, and one that is fine to leave looks like the one that isn't.

**3. The same thing is said in different ways.** New Blank Page: "Give the page a name to see what will be created." Email: "Fill in Server and From address. Then izzy shows the files…". Database: "Fill in Server." New policy says it only after you press the button.

**4. When a problem shows differs too.** Most pages check as you type. New policy checks on the button. Nothing says a required field you skipped is empty until you read the bar.

## Every required field

There are few, which is why marking them is worth it. "Always" means izzy or the page can't go on without it.

| Page | Required | Already filled in? |
| --- | --- | --- |
| New Blank Page, New Component | Name | no |
| CRUD | a model (or sample data); at least one of What people can do | the actions are; the model may be |
| Catalog › Pages: Reports | Model, or sample data | no |
| Catalog › Pages: Users | how the pages are made (Mode), the first time only | no |
| Catalog › Blocks: Cookie consent | the names of its notice and its page | yes |
| Catalog › Apps | Name, Location | Location is |
| Set Up IzzyBlazor | none | |
| Settings › Email, setting it up | Server, From address | Server is, after a Start from choice |
| Settings › Database, SQLite | File | yes, once set up |
| Settings › Database, SQL Server or PostgreSQL | Server, Database | no |
| Settings › Database, a connection string | the connection string | no |
| Settings › Sign-in: Google, Microsoft, GitHub | Client ID | no |
| Settings › Sign-in: Entra ID | Tenant ID, Client ID | no |
| Settings › Sign-in: OpenID Connect | Authority, Client ID | no |
| Settings › Sign-in: Add a Person, New person to preview as | Email; Name | no |
| Settings › Policies: New policy | Name; who gets in (**at least one** of roles, claims or anyone signed in) | no |
| Settings › App | none | |

Two shapes need their own drawing: **one of these** (a policy's roles, claims or anyone signed in; a model or sample data) and **required only now** (a login's Client ID is required to add it, and is filled in after that).

A login's client secret isn't required: izzy adds the login without it, and signing in fails until this computer has it. The Sign-in tab already warns about that.

## Proposed rules

The starting point, for you to improve.

1. **Mark the required, not the optional.** Dim "Required" after the label, in the note's size. No asterisk: it needs a legend. The "optional" labels on People to preview as go away.
2. **Only while it's empty.** Once the field has a value the word goes, without the label or the field moving. A field that starts filled in never shows it; emptied, it does.
3. **Gray text is only ever an example, and starts with "e.g."** (`e.g. noreply@example.com`).
4. **A value izzy will use is shown as a value,** not as gray text. How is the main thing to draw. It has to say "this is what you get", follow what it's made from (the Route follows the Name), be replaceable by typing, and come back when emptied. Concepts: (A) the value in the field in the normal color, with a small "Auto" at its end; (B) the field empty and "izzy uses /invoices" under it; (C) the value as text with **Change**, and a field only after that.
5. **The app's value now is the field's value.** The connection string is the exception, because its password is left out: say "Your app's connection string is kept" under the empty field.
6. **A wrong value is said under its field as you type; a missing one isn't said until you've been there.** Leaving a required field empty, or pressing the button, turns "Required" to the error color with one line under the field ("Give the page a name."). A new page never opens in red.
7. **The bar says the same thing the same way everywhere:** "Fill in Server and From address." with all of them named, or "Fix Route." when something is wrong. Each name is a link that puts the cursor in that field, opening its fold when it's in one.
8. **The button stays disabled until it can work,** as today, and the bar beside it always says why.

## What each state needs

One field, in each of these, in dark, light and high contrast, at full width and at 600 px or narrower:

- required and empty; focused; left empty; filled in; filled in with a wrong value and its fix ("Use InvoiceList")
- not required, empty, with an example
- not required, with the value izzy will use; that value replaced; emptied again
- with a (i), a Browse… button, or a fixed unit beside it (the label row has little room at 600 px)
- a dropdown with nothing picked, a group of checkboxes where one is needed, a list with Add
- a field inside a closed fold that has a problem (Details on CRUD and Apps, More settings): what the closed heading shows

Then these pages whole, since they mix the most:

- **New Blank Page** just opened, and with a name typed (Route and Folder follow it)
- **Settings › Email** before it's set up, with a Start from choice and without
- **Settings › Database** switched from SQLite to SQL Server
- **Settings › Sign-in**: adding Google
- **Settings › Policies**: New policy, with nobody let in yet
- **Catalog › Apps** with no name yet

## Accessibility

- A required input is `aria-required`, so a screen reader says it with the label. The word "Required" is then hidden from it, or it's said twice.
- The line under a field is tied to it (`aria-describedby`), and a wrong value is `aria-invalid`.
- "Required" in the error color can't be the only sign: the line under the field and an icon come with it.
- The dim word needs 4.5:1 on the page's background in the default themes.

## For Israel to decide

1. **Which concept for a value izzy will use:** A, B or C. Recommended: A. The value sits where you'd change it, and nothing moves when you do.
2. **The Brand color box** on Apps, Set Up and Appearance shows `#0a7d5a` in gray beside dots where one is always picked. Recommended: it holds the picked dot's own color as its value.
3. **Settings another choice rules out,** such as a list setting on CRUD: disabled with the reason (as CRUD's list does since alpha.252) or hidden (as Database does when the kind changes). Recommended: disabled with the reason when you could turn it on from the same page and might look for it; hidden when it belongs to a different kind of thing, such as SQL Server's fields on SQLite.

## Waits for izzy

Nothing now. Since alpha.44 izzy marks what each command requires (hand-off item 76: `required`, `x-required-for`), and the pages read it. The sentence each field shows is still the page's own.

## Decisions

Israel, Dec 27, on the FormFields board (https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y, `project/FormFields.dc.html`): "proceed as recommended."

1. **A value izzy will use is concept A:** the value in the field with an "Auto" tag at its end. Typing replaces it, and emptying the field brings it back.
2. **The Brand color box holds the picked dot's color** as a real value.
3. **A setting another choice rules out** is disabled with the reason when it can be turned on from the same page, and hidden, with one line saying so, when it belongs to another kind of thing.

Where the build differs from the board:

- **The button looks disabled but answers.** Pressing it says what's missing under each field and puts the cursor in the first one.
- **The bar's icon is the info one until something has been said,** then the error one, so a page never opens in red. The board shows the error icon from the start.
- **Mailpit's port has no Auto tag.** The page sends it to izzy, as it does the server, so both say where they came from.
- **Commands are izzy's own** (`--provider`, `--name`), not the board's `--kind` and `--database`.

- **A policy with nobody let in says "Choose who gets in."** in the bar, not "Fix": nothing typed is wrong.
- **A database's port has no Auto value for a named SQL Server instance or LocalDB,** which don't use 1433.
- **The Brand box has no Auto tag.** Left empty, it holds the preset's color again.

Built in alpha.262 (the shared `media/fields/` and the Add page) and alpha.263 (Settings, Catalog › Apps, Set Up IzzyBlazor, Appearance's Brand box).
