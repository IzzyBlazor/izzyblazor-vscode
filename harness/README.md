# Test harness

Scripts that run the compiled extension (`out/*.js`) outside VS Code. Run `npm run compile` first.

## Against the real izzy

Replaced by `npm test` (`src/test`), which runs the same Apply and Undo checks inside VS Code. See CLAUDE.md.

## Appearance page

`appearance.js` serves the Appearance page (Theme, Colors, Icons) with a stubbed `vscode`, VS Code's dark theme colors and sample data, at http://127.0.0.1:5123/: `node harness/appearance.js "$(pwd)" tokens.json`, where `tokens.json` is `izzy describe tokens --json` for an app. Open it in a browser and pick the Colors tab. Codicons don't show there; everything else does.

## Theme page (reference)

From the old sandbox, without VS Code: `page.js` serves the Theme page's webview HTML with a stubbed `vscode`, `app.js` is a stand-in app, and `sample.js` serves the theme sample from a fake NuGet cache. Their paths point at the sandbox (`/home/claude/izzy-vscode`, `/tmp/...`), so adjust them before use. In VS Code, the Extension Development Host (F5) is the better way to try the Theme page.
