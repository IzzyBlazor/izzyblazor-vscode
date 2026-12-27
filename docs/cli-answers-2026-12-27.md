# izzy 0.1.0-alpha.44 (contract 19): answers to hand-off 71 to 76

From the hand-off page, https://claude.ai/artifact/PX9QRwFVGzNAWKt6uhBQSz, Dec 27. All six are done, and each was tried here on a new CRM kit app. The ids are izzy's `features`.

- **71, a new app's warnings** (`warnings.level`). Every new app, starter or kit, has the whole icon set and its manifest, linked. Every `warningsDetail` entry has a `level`: `"suggestion"` for `description-missing`, `"warning"` for the rest. The CRM kit's Program.cs reads the forwarded headers.
- **72, a page's address** (`set.route`, `routes.links`). `izzy set <file> --route <address> [--from <address>] [--with-pages-under]`, with `--dry-run --json` and `--expect`. Its JSON adds `route: { path, from, to }`, `links` (how many change), `unsure: [{ path, line, column, text, reason }]` and `under: [{ path, from, to, moved }]`.
  - Refused (exit 1, a sentence): an address another page has, one with other parameters than the page's, and a page with several addresses without `--from`.
  - `izzy routes <address> --json` gives that page with `links: [{ path, line, column, text, route, sure, reason }]`, for all of the page's addresses and including links in the page itself. `reason` is null when it's sure. No page there: exit 1.
  - The pages izzy made keep the new address when their command is run again.
- **73, `{parameter}`s** (`page.parameters`). `add page` writes a `[Parameter]` for each one, typed by its constraint. An address the router can't read is refused, such as one with a part after an optional one.
- **74, a picture for each layout** (`show.block.pictures`). `x-pictures: { "<Layout>": { light, dark, light2x, dark2x, width, height } }` on the Layout setting. `picture` is the default layout's.
- **75, colors** (`color.from`). `darkFrom: "light" | "given"` and `onFrom: "color" | "given"` on each token. `onFrom` is null when the color has no text color, and both are null when izzy can't read the library's palette.
- **76, required settings** (`schema.required`). `Name` in `required` for `add page` and `add razor`, `Model` for `add page list|details|form`. `x-one-of` on `policy add` (only what the app's policies take), Reports and `add crud` (Model or Sample). `x-required-for` on email's Host and From (`smtp`) and on a database's File (`sqlite`), Host and Name (`sqlserver`, `postgres`); not needed when ConnectionString is given.
