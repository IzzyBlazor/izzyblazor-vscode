# Test harness

Scripts that run the compiled extension (`out/*.js`) outside VS Code. Run `npm run compile` first.

## Against the real izzy

Replaced by `npm test` (`src/test`), which runs the same Apply and Undo checks inside VS Code. See CLAUDE.md.

## Theme page (reference)

From the old sandbox, without VS Code: `page.js` serves the Theme page's webview HTML with a stubbed `vscode`, `app.js` is a stand-in app, and `sample.js` serves the theme sample from a fake NuGet cache. Their paths point at the sandbox (`/home/claude/izzy-vscode`, `/tmp/...`), so adjust them before use. In VS Code, the Extension Development Host (F5) is the better way to try the Theme page.
