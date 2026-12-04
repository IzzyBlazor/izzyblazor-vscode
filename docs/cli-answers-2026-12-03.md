# izzy's commands regrouped: VS Code hand-off (contract 4)

From https://claude.ai/artifact/5kBWvJ64kTpUHFxjHkwxJ8 (exported Dec 4, 2026). Released in izzy 0.1.0-alpha.33.

**From:** the izzyblazor repo, Nov 29, 2026. **Ships in:** 0.1.0-alpha.33, not released yet (the newest release is alpha.32). Checked against the code on Dec 3, 2026.

izzy now follows the shape that clig.dev, the Azure and gcloud CLIs, and .NET 10's `dotnet package add` use:

- **App services are noun groups.** A bare group shows the service's state. `check` is a subcommand, not a flag.
- **Commands that write code into the app stay verb-first.**
- **The catalog uses `list` and `show`.**

The old forms are gone, with no aliases. Each one fails with exit 1 and a message naming the new command. Read `izzy capabilities --json`: `contract` is 4, and the new features are `cli.groups`, `upgrade.one` and `new.kit-steps`.

## Added since Dec 2

- **Kits run steps (feature `new.kit-steps`, contract 4).** A kit's izzy.json can list izzy commands (`add page users|roles|audit-log`, `add crud <Model>`, each with an optional condition on the kit's settings). `izzy new kit <id>` runs them over the new app in memory, so `--dry-run`, `--diff`, `--json` and `--expect` see one changeset. Each step's item is recorded in `.izzy/items.json` as its own command records it. dotnet steps (the migration and database update) run after the write and restore.
- **The admin kit (Pro).** `izzy new kit admin` makes an app with the Audit log, Roles and Users pages and a sample Customers CRUD. It shows in `izzy list --json` beside the CRM kit.
- **Docs links moved.** The `docs` field of `izzy list --json` and `show --json` now gives `https://izzyblazor.com/tools/cli/crud-datagrid` for crud and `https://izzyblazor.com/tools/cli/permissions#…` for users, roles and audit-log. The old `/docs/tools/…` addresses redirect permanently, so stored links keep working.
- **Template summaries reworded.** Values only: no field changed shape.

## Commands

| Was | Now |
| --- | --- |
| `describe app [--json]` | `app [--json]` (or `app show`) |
| `set app …` | `app set …` |
| `describe database [--json]` | `database [--json]` |
| `describe database --check` | `database check [--timeout <s>]` (exit 1 when the check fails, JSON too) |
| `add database …` / `set database …` | `database add …` / `database set …` |
| `describe auth [--json]` | `auth [--json]` |
| `add auth <provider> …` | `auth add <provider> …` |
| `add policy <Name> …` | `policy add <Name> …` |
| (in `describe auth --json`'s `policies`) | also `policy [--json]`: `{ version, project, path, policies: [{ name, roles, authenticated, claims, rule }] }` |
| `set user <email> …` | `user set <email> …` |
| `add users …` | `add page users …` (Pro since Dec 1; `add users-page` is refused with a message naming the new form) |
| `set page <file> --access <who>` | `set <file> --access <who>` (a file with no `:line:col` is the page) |
| `add token <name> …` | `color add <name> …` |
| `rename token <a> <b>` / `remove token <name>` | `color rename <a> <b>` / `color remove <name>` (refusal still exit 7) |
| `list tokens [--json]` (the app's colors) | `color [--json]` |
| `describe tokens [--json]` (the library's variables) | `list tokens [--json]` |
| `describe icons [<word>] …` | `list icons [<word>] …` |
| `describe starter\|kit\|block <id>` | `show starter\|kit\|block <id>` |
| `describe component <Name>` / `--all` | `show component <Name>` / `show component --all --json` |
| `describe page\|razor [--project]` | `add page\|razor --help --json [--project]` |
| `describe crud [--model M] [--project]` | `add crud [<Model>] --help --json [--project]` |
| `describe init` | `init --help --json` |
| `describe token` (add token's schema) | `color add --help --json` |
| (new) | `email [--json]`, `email add smtp …`, `email set …`, `email check` |
| `update [--to] [--dry-run]` | `upgrade [--to]`: the plan, which writes nothing |
| `update` (write) | `upgrade --apply [--to] [--no-build]` |
| `check [--to] --json` | `upgrade [--to] --json`: its `uses` are check's, plus `renamed` |
| `upgrade [--apply]` (Pro) | the same command: listing is free, renames with `--apply` need Pro |
| `upgrade --plan` (Pro) | unchanged |
| `update --global` | gone: `dotnet tool update -g IzzyBlazor.Cli --prerelease` |

Every `--help --json` answers exactly what the old `describe` answered. A command without a schema answers `--help --json` with exit 1 and a message.

## izzy upgrade --json

The changeset JSON as before (`inserts`, `hash`, `generated`, `written`), plus:

- **`from` and `to`:** the app's IzzyBlazor version and the target.
- **`renamesFrom`:** `--from` or the recorded release; `null` means every release up to the target, which is what `check` looked at.
- **`renamesTo`:** the target, or this izzy's own version when the target is newer.
- **`pro`**
- **`changes`:** what the releases renamed or removed, each as `update --json` gave it.
- **`uses`:** each with path, line, column, offset and length, the change's own fields, and `renamed`, which is true when Pro renames it.

The `inserts` are the version moves first, then the renames (only with Pro). Without `--apply` nothing is written. For editor diagnostics, call `izzy upgrade --json` where you called `izzy check --json`, and read `uses`.

## MCP tools

- **Renamed:** `describe_item` is now `show_item`, `describe_app` is `show_app`, `describe_auth` is `show_auth`, `describe_database` is `show_database` (it no longer takes `check`), and `add_users` is `add_users_page`.
- **New:** `check_database`, `show_email`, `add_email`, `set_email` and `check_email`.
- **`show_item` with no kind:** for `crud`, `page`, `razor` and `init` it answers that command's `--help --json`, which is the same schema `describe` gave.

No tool takes a password: `izzy email set --password-stdin` and `izzy database set --password-stdin` stay in the user's terminal.

## Email (new, for a panel if you want one)

`izzy email --json` returns:

- `provider`: `smtp` or `null`.
- `sender`: the file's path.
- `identity`: `{ sender, throughEmailSender }`, or `null` without Individual accounts.
- `logsOnly`: true when no server is set, so in Development each email goes to the log.
- `password`: `{ set, key, inSettings }`, never the value.
- `userSecrets`.
- `settings`: JSON Schema. Each property has `x-option` (no dashes, as the other services'); `Password` is `writeOnly` with `x-option: password-stdin`.
- `warnings`.

`email check --json` adds `check: { ok, authenticated, secure }`, or `check: { ok: false, error: { kind: auth|network|tls|other, message } }`.
