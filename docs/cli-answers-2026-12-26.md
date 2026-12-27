# izzy 0.1.0-alpha.42 (contract 18): answers to hand-off 65 to 70

From the hand-off page, https://claude.ai/artifact/W92W6aewAECrNYK3p9kkKx, Dec 26. All six are done. The ids are izzy's `features`.

- **65, Preview as** (`preview.installs`, `preview.accounts`). `upgrade --apply` and `auth add individual|entra|oidc` add the lines when the app has a login and lacks them, said in `notes`; `upgrade --plan --json` lists them in `adds: [{ id: "preview", paths, message }]`. `--no-preview` leaves them out. `init` did this already, and new CRM kit apps have them. `X-Izzy-Preview-As: user:<email>` works. `preview --json`'s `accounts` is true only with Individual accounts and an app on alpha.42 or later: check it before offering accounts.
- **66, the catalog** (`doctor.templates`). Each version keeps its own copy, cleared after 30 days unused. A copy goes into place whole and is checked on use; a damaged one is downloaded again. `doctor` has a `templates` check.
- **67, the account key.** Written safely, and a command carries on with the key in hand when it can't be saved.
- **68, Notes in the CRM kit** (`show.page.data`). `fits: false` with the reason.
- **69, page details** (`show.page.data`, `show.page.reports`). `migration` and `route` on `show page <id> --json`. `migration` is also null in an app that has the tables; `route` is null for notes, reports and a blank page. `show page reports --json` has `models`, each with `date`, `amount` and `by` as `{ choices, default }`, its own `route`, and a `note` when it can't have a report.
- **70, CRUD's list settings** (`crud.list-settings`). On each column `values`, `view`, `canBeEmpty`, `bulk`, `board`, `boardReason`, `importKey`, `unique`, and also `boardNone` and `boardCard`. On each model `made`, `madeOthers` (its other sets of pages) and `keyImport` (people type its key, so `--import` takes it).
  - `made` uses the settings' names with a small first letter, lists as arrays, and leaves out what wasn't picked. It's the set with the usual name, else the first: pass its `name` when that isn't the usual one.
  - A later run keeps the picks it isn't given, but not `mode`: send it every time.
  - `unique` is for one column alone.

66 and 67 were tested on a Mac by the CLI agent. Tried here on Windows, Dec 26: alpha.41 and alpha.42 in turn and side by side kept both catalogs, and eight commands at once all worked. The key wasn't due for renewal, so 67's exact case wasn't hit.
