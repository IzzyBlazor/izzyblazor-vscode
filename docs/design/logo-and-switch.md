# Design spec: the header's logo, and after a change of database

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` first (the product, the three IDEs, the UI kit, the rules). Everything already decided on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y still holds unless it's named here.

Two separate pieces, each on a page that's already built:

| | Piece | Page | Read first |
| --- | --- | --- | --- |
| A | The header's icon, logo or neither | Settings › App | `project.md` |
| B | What's left after changing the kind of database | Settings › Database | `first-database.md` |

The facts come from izzy 0.1.0-alpha.47: its help, its JSON, and commands run in a copy of the sample CRM app, SuperCRM. izzy's own list is the source of truth: a setting it adds later should fit without a redraw.

---

## A. The header's icon, logo or neither

### The problem

Settings › App has a **Header icon** field that opens the icon picker. The person can change the icon, but can't remove it or use their own logo. izzy does both since alpha.46.

### What izzy takes

| Setting | What it does |
| --- | --- |
| Header icon | One of izzy's icons, such as Lucide.Handshake. Empty takes it out. |
| Header image | An SVG or PNG. izzy copies it into the app as `wwwroot/logo.svg` or `logo.png`; a file already in `wwwroot` is used where it is. |
| Header image, dark mode | A second file for the dark scheme. izzy refuses it without a header image. With none, the one image shows in both. |
| Hide the name in the header | For a logo that already spells the name. Screen readers still get the name. |

- The icon and the image replace each other: setting one takes the other out.
- One change applies to every place the header shows the name. SuperCRM has two (the phone header and the side bar), and a Help desk app has three, in two layouts.
- The logo is drawn 1.5rem high (24 px) at its own shape.
- izzy's help says a logo the person wrote in the code by hand is left alone, with a warning. This wasn't tried.

### The tab today

Two columns. On the right, **Icons and link preview**: Site icons (a list with small pictures, Add Icons…), Header icon, Link preview image (a 1200 × 630 box, Choose an Image…, Take It Out), Link preview title. The bar at the bottom has Review Changes. When only pictures changed, it has **Apply** instead and writes at once, with Undo, since a review of a picture shows nothing.

### Recommendation, to draw as concept A

One field, **In the header**, as a switch: **Icon · Image · None**.

- **Icon:** today's icon field.
- **Image:** the picture with Choose an Image… and Take It Out, an optional second one for dark mode, and Hide the name.
- **None:** the name alone.
- Above or beside it, a small drawing of the header's corner (the icon or logo and the app's name) that follows the choice. A 24 px logo that's hard to read shows there before it's applied.

### Questions to answer on the board

1. The preview: light and dark side by side, or one that follows the IDE's theme? A dark logo on a dark header is the mistake to catch.
2. Hide the name with None would leave the header with nothing. Recommendation: offer it with Image only. izzy allows it with an icon too, so is that worth a control?
3. Switching to Image before a file is chosen: is the field unfinished ("Choose an image"), with the bar waiting? Going back to Icon brings the old icon back.
4. Apply or Review Changes: a new image also changes the layouts. Recommendation: Apply at once with Undo, as for the other pictures, when only the header changed.
5. Its place: Site icons, the header and the link preview are three pictures of the same brand. Does the order or the heading change?
6. A logo written by hand in the code: what the field shows, and what it offers.

### States to draw

- Icon (Lucide.Handshake); None; Image with one file; Image with both files and the name hidden.
- Image picked with no file yet.
- A wide logo, and one that's hard to see in dark.
- A hand-written logo, with izzy's warning.
- 600 px.

---

## B. What's left after changing the kind of database

### The problem

Someone builds an app on SQLite, then changes **Kind** to PostgreSQL in Settings › Database. The extension reviews and applies the change, and izzy replaces the app's migrations with one for the new database. Two things are then left, **and their order matters**:

1. **Make the new database's tables.**
2. **Copy the old data into them, if they want it, before the app runs.**

The CRM and Help desk apps add their roles and sample accounts the first time they run. After that izzy refuses to copy, because the tables aren't empty. Today nothing on the page says so: the copy command is only in the review, which closes on Apply. After Apply the page also offers **Run the App** beside **Make It Now**, which is the wrong step for someone who wants their data.

### Already decided (Dec 28)

- The extension does the switch and the review.
- The extension offers **Make It Now** (`izzy database update`), which exists.
- **The extension doesn't copy the data.** It says the data is still in the old database and gives izzy's command to copy. Please don't draw a button that copies.
- Production databases are out of scope.

### What izzy says

The command, for a SQLite app that moved:

```
izzy database copy --from Data/app.db --from-provider sqlite
```

- It works between SQLite, SQL Server and PostgreSQL in every direction. The old database is only read, and either everything is copied or nothing.
- `--dry-run` lists the tables with their rows and says what won't fit.
- An old database on a server needs its connection string, with the password given separately. The extension never shows a password, so that command has a part for the person to fill in.

izzy refuses in these cases, among others:

| When | izzy says |
| --- | --- |
| The new database isn't made yet | "Data/new.db isn't there … izzy database update makes it now, with its tables." |
| The app has already run on it | "Data/app.db already has rows, in AspNetRoles, AspNetUsers, AuditEvents … and izzy copies only into empty tables. An app can add rows the first time it runs. If you don't need them, delete that database, make it again …" |

### What the extension can know

- That it made the switch, and from which database. It can remember this for the app after the window closes. It doesn't know about a switch made in a terminal.
- Whether the new database is made, from izzy's check.
- Whether the new database has rows, by asking izzy for the copy's dry run. That can't tell copied rows from ones the app added.

### Recommendation, to draw as concept A

After Apply, a short list takes the place of the usual "Changed … Undo" line, at the top of the tab, and stays until it's finished or closed:

1. ✓ **Changed to PostgreSQL.** Undo
2. **Make the database** · Make It Now
3. **Copy your data** (optional) · the command with Copy, and "Do this before you run the app."
4. **Run the App**

While it's there, the "isn't made yet" banner and its Run the App don't show as well.

### Questions to answer on the board

1. How step 3 is finished, since the person runs it in a terminal: a **Done** button, **Skip**, or the extension asking izzy? Recommendation: one Skip, and running the app finishes the list.
2. ▶ in the Project view still runs the app at any time. Does the list say what happened if the app ran before the data was copied, and what to do about it?
3. Undo after the new database was made: the app goes back to the old one, and the new database stays where it is. Does the list say so?
4. The server isn't answering at step 2: izzy's sentence and Try Again, as on Catalog › Apps.
5. An app with no data worth keeping shouldn't feel it has skipped something. How light can step 3 be?
6. Someone changes the kind, leaves, and comes back tomorrow: does the list open again, and does the Settings row in the side bar show anything?

### States to draw

- Right after Apply, SQLite to PostgreSQL.
- The database made, the copy next.
- Finished, and closed.
- The app ran before the copy.
- The old database was on a server (the command with a part to fill in).
- Step 2 failed: the server didn't answer.
- 600 px.

---

## Not in this spec

- The Footer block's **Replace the footer** choice, New Blank Page's Title and Description, and the Content site starter's header links. They're built (0.1.0-alpha.269).
- izzy's eleven page layouts (Dashboard overview, Record tabs and the rest). They're built with what's already drawn: a second group in Catalog › Pages, each on a page template's page with New Blank Page's form (Israel, Dec 29).
- Copying data from the extension, and moving a production database.
