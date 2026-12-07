# Design spec: a new app's database

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` and `apps.md` first: this spec changes two screens already drawn, Catalog › Apps' result after Create App (`apps.md`, the Apps board, concept C) and Settings › Database (`project.md`, the Configure canvas's DatabaseTab, D1 to D4, on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y). Everything there applies here and isn't repeated.

## The problem

An app's database is made by the app itself, the first time it runs. The CRM kit's `Data/Setup.cs` applies the migrations on start, then adds the roles, the workspace and the sample team (Israel, Dec 6). Create App writes the app, restores its packages and builds it, but never runs it. So right after a new app is made:

- Settings › Database lists `Data/app.db` as the app's file, and **Check the Connection** says "Couldn't open the database. Data/app.db isn't there (…). dotnet ef database update makes it, with its tables."
- Show Tables, and Sign-in's **Accounts**, fail the same way.
- `dotnet ef database update` needs the `dotnet-ef` tool, which many machines don't have.

The app looks broken, and nothing says that running it fixes it.

izzy's check already tells the case apart: `database check --json` gives `error.kind: "database-missing"` with `field: "File"`. Hand-off 64 asks izzy for `izzy database update` (applies the migrations, no `dotnet-ef`) and for the check to say when the app makes its database on start (`migratesOnStart`).

## 1. Catalog › Apps: a step that makes the database

### Today

After **Create App** the page shows the steps, each with its time and its lines: izzy writes the files, then **Restore**, then **Build**. Cancel stops after the step running. Then the result: ready (what the app has, Open in New Window, Open Here, Add to Workspace), or a failed restore or build (Restore Again / Build Again, Show Log), or cancelled.

### Wanted

A third step, **Make the database**, after Build, for an app with a database (SQLite, or a server that answers). It runs one of these:

- **Once izzy has it (hand-off 64):** `izzy database update`. This makes the tables only; the sample team and roles still come on the first run.
- **Until then:** the extension starts the new app (`dotnet run --no-build`), waits until it's ready, and stops it. That makes the database the way the app would, sample team included, and takes a few seconds.

### Questions to answer on the board

1. The step's name and its line while it runs ("Making the database…", "Starting the app once to make its database…").
2. Failure: the app's own first run can fail. For example, with no sample data and no `Admin:Email`, the kit stops with "No one can log in yet. Set Admin:Email…". What the result card says, and its buttons (Try Again, Show Log, Skip). The app itself is fine at that point: only its database isn't made.
3. Cancel during this step, and a server database that doesn't answer (SQL Server or PostgreSQL not running): the app is ready but its database isn't. How the ready card says so.
4. The ready card: one line saying the database is made and what's in it ("Data/app.db, with the sample team"), or nothing.

## 2. Settings › Database: a database that isn't made yet

### Today

The status line says "Your app keeps its data in SQLite (Data/app.db)." What your app has lists the file as if it existed. Check the Connection shows the red card "Couldn't open the database" with izzy's sentence.

### Wanted

When the file isn't there (SQLite: the extension can see it before any check), or izzy's check says `database-missing`: the status line says so before anything is clicked, for example "Data/app.db isn't made yet. Your app makes it the first time it runs.", with **Run the App** (the Project view's ▶). Once hand-off 64 is in, **Make It Now** (`izzy database update`) beside it. The file row in What your app has says "Not made yet". The same state on Show Tables and on Sign-in's Accounts ("The accounts are in the database, which isn't made yet.") with the same buttons.

### Questions to answer on the board

1. The status line's kind: a warning (amber), or the plain info line, since nothing is wrong.
2. Whether the red card still shows after Check the Connection, or the status line replaces it.
3. After Run the App: does the tab notice the file appear (the extension can watch for it) and go back to the normal line?
4. A server database (SQL Server, PostgreSQL) whose database doesn't exist yet: the same line, worded for a server.

## Not in this spec

- Making a database for an app with no migrations (izzy's `database add` gives an empty context; migrations are the person's).
- Applying pending migrations to an existing database (the check's warning card already says so, with `dotnet ef database update` to copy; once `izzy database update` exists, that card gets the button too).
