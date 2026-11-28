# Sandbox test harness (reference)

Scripts used to test the Theme page without VS Code: `page.js` loads the compiled `out/theme.js` with a stubbed
`vscode` module and serves the webview's HTML on localhost; `app.js` is a stand-in app; `sample.js` serves the
theme sample from a fake NuGet cache; `run10.py` drives the page with Playwright. Paths point at the old sandbox
(`/home/claude/izzy-vscode`, `/tmp/...`): adjust before use. With VS Code and a real izzy available, prefer the
Extension Development Host.
