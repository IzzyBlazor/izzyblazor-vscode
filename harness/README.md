# Test harness

Scripts that run the compiled extension (`out/*.js`) outside VS Code. Run `npm run compile` first.

## Against the real izzy

Replaced by `npm test` (`src/test`), which runs the same Apply and Undo checks inside VS Code. See CLAUDE.md.

## Appearance page

`appearance.js` serves the Appearance page (Theme, Colors, Icons) with a stubbed `vscode`, VS Code's dark theme colors and sample data, at http://127.0.0.1:5123/: `node harness/appearance.js "$(pwd)" tokens.json`, where `tokens.json` is `izzy describe tokens --json` for an app. Open it in a browser; `?tab=1` opens the Colors tab. With `IZZY_THEME_JSON=<izzy show component izzy-theme --json>` the Theme tab has its settings (Brand Violet, Radius Lg just set), and `?measured` (`&fail` for a check that falls short) gives it contrast results. With `IZZY_ICONS_JSON=<izzy list icons --json>`, `?tab=2` shows the Icons tab with them. Codicons don't show there; everything else does.

## Configure page

`configure.js` serves the Configure page (`media/configure`) with a stub of the host's messages, at http://127.0.0.1:5126/: `node harness/configure.js "$(pwd)" <folder>`, where the folder has `email.json`, `database.json` and `auth.json` (`izzy email|database|auth --json` for an app). Query: `?tab=email|database|auth|policies|app` (app needs `app.json`, `izzy app --json`), `&state=review|applied|checked|failed|pending|setup`, `&light`, and `&click=<selector>` (repeatable) to click something once the page is drawn, such as `[data-kind="postgres"]`. Sign-in's People to preview as: `?tab=auth&click=[data-way="people"]`, `&people=none` for none of your own, `&nopiece` for an app without izzy's preview lines. A database that isn't made yet: `?tab=database&dbmissing` (`=server`, `=plain` for an app that doesn't make it on start), `&dbchecked` after Check the Connection. Elements' text fields stay dark in `&light` (the harness doesn't set their input variables).

## Add page

`add.js` serves the Add page (`media/add`) the same way, at http://127.0.0.1:5127/: `node harness/add.js "$(pwd)" <folder>`, where the folder has `page.json` and `razor.json` (`izzy add page --help --json`, `izzy add razor --help --json`). With `crud.json` and `crud-model.json` (`izzy add crud --help --json`, `izzy add crud <Model> --help --json`) also `?item=crudGrid|crudPages`, `&pro`, `&signedout`, `&nomodels`. With `templates.json`, `layouts.json` and `blocks.json` (each item's `izzy show page|layout|block <id> --json` as a `PageTemplate`: `id`, `name`, `summary`, `tags`, `tier`, `docs`, `picture`, `layouts` (`layoutPictures`, for a block with layouts), `requires`, `considerations`, and `parameters.properties` as `settings`) also `?item=tpl:<id>`, `?item=lay:<id>` and `?item=blk:<id>` (Hero's preview carries izzy's level-1 heading warning). Query: `?item=page|razor`, `&name=<Name>` (typed into Name), `&route=deals/` (the address started, as New Page Under This One… does), `&state=review|applied|refused|undone`, `&light`, `&click=<selector>`.

## Theme page (reference)

`form.js` serves Project › Configure's form (`formFor` in `configure.ts`) the same way, at http://127.0.0.1:5124/: `node harness/form.js "$(pwd)" database.json`, where `database.json` is `izzy database --json` (or `izzy email --json`, with `email` in the file's name) for an app. The repo path must be absolute. Headless Chrome's `--dump-dom --virtual-time-budget=4000` shows which fields the page hides.

From the old sandbox, without VS Code: `page.js` serves the Theme page's webview HTML with a stubbed `vscode`, `app.js` is a stand-in app, and `sample.js` serves the theme sample from a fake NuGet cache. Their paths point at the sandbox (`/home/claude/izzy-vscode`, `/tmp/...`), so adjust them before use. In VS Code, the Extension Development Host (F5) is the better way to try the Theme page.

## Preview

`preview.js` serves the Preview's toolbar (Preview as) with a stub, at http://127.0.0.1:5131/: `node harness/preview.js "$(pwd)" preview.json [port]`, where `preview.json` is `izzy preview --json` for an app (a person of your own is added). Query: `?case=me|as|policy|refused|unknown|needs|nologin`, `&menu` (the person menu open), `&light`. Codicons don't show there.

`properties.js` serves the Properties view with a stubbed `vscode`, at http://127.0.0.1:5129/: `node harness/properties.js "$(pwd)" <folder>`, where the folder has `inspect.json` (`izzy inspect <file>:<line>:<col> --json`), `components.json` (`izzy show component --all --json`) and `icons.json` (`izzy list icons --json`). `?light` for a light theme. The view is about 300 px wide in VS Code. `add.js` and `configure.js` read `icons.json` from their folder too, for the icon picker.
