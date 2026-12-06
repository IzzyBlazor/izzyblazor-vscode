# Design passes

Every screen gets a design pass before it's built or reworked (Israel, Dec 4): a spec here, a canvas from the design agent, Israel's decisions written into the spec, then the build in stages with tests. The specs build on `project.md` (the product, the three IDEs, the UI kit, the rules).

| # | Section | Spec | Canvas | Status |
| --- | --- | --- | --- | --- |
| 1 | Configure (App, Database, Sign-in, Policies, Email) | `project.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Decided Dec 4, built (alpha.83 to 104) |
| 2 | Add (New Page, New Component, CRUD, the six Page Templates, the twelve blocks; the shared settings and review) | `add.md` | | Spec written Dec 4, with the design agent |
| 3 | Check (Check Accessibility, Past Audits) and Maintain (Update IzzyBlazor, Update izzy CLI, Generated), and the Project view as a whole | `project.md` describes them | | Not started |
| 4 | First run: Get Started, New App, Check Setup | | | Not started |
| 5 | Catalog: the view, Search Catalog, the item page | | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y (Components board) | The view, Pages, Blocks and Components built (alpha.137 to 149) |
| 5a | Catalog › Apps: starters and kits, New App, Set Up IzzyBlazor in This App | `apps.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y#play-e10c132c19d3 | Board done Dec 6, recommends concept C; waiting for Israel's yes |
| 6 | Editing a page: Components, insert and drag and drop, Properties, Set Option…, Wrap/Unwrap/Extract, the editor helpers | | | Not started |
| 7 | Site Map, the Accessibility view, Help | | | Not started |
| 8 | Appearance, Preview with Hot Reload (both had some review) | | | Last |
| 9 | Roles and access: Preview as someone else, Users on Sign-in, editing policies, removing a way to sign in (hand-off 41, 44, 45, 47) | `access.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y#play-484ba22af7f8 | Board done Dec 6; to read after Catalog › Apps |
| 2a | Add: CRUD's search and filters by izzy's columns, a component's type (`describe.crud-columns`, hand-off 56) | `add-columns.md` | | Spec written Dec 6, for the design agent |
