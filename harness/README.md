# Test harness

Scripts that run the compiled extension (`out/*.js`) outside VS Code. Run `npm run compile` first.

## Against the real izzy

- `vscode-stub.js`: a stand-in for the `vscode` module. Real files, scripted answers to messages (`answer`, `reset`), and a record of what was shown (`shown`).
- `undo-test.js`: Apply and Undo through `reviewChanges`, with izzy writing the files. It adds the Hero block to Reports.razor and checks that Undo puts everything back, keeps edits made after the change when asked, removes the folders the change made, and works from Undo Last Change after the message is dismissed. It changes the app, so give it a copy:

  ```
  robocopy D:\Development\Dev\SuperCRM <scratch>\SuperCRM /E /XD bin obj
  node harness/undo-test.js <scratch>\SuperCRM
  ```

## Theme page (reference)

From the old sandbox, without VS Code: `page.js` serves the Theme page's webview HTML with a stubbed `vscode`, `app.js` is a stand-in app, and `sample.js` serves the theme sample from a fake NuGet cache. Their paths point at the sandbox (`/home/claude/izzy-vscode`, `/tmp/...`), so adjust them before use. In VS Code, the Extension Development Host (F5) is the better way to try the Theme page.
