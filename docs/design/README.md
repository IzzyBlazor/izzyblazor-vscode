# Design passes

Every screen gets a design pass before it's built or reworked (Israel, Dec 4): a spec here, a canvas from the design agent, Israel's decisions written into the spec, then the build in stages with tests. Status as of Dec 29. The specs build on `project.md` (the product, the three IDEs, the UI kit, the rules).

| # | Section | Spec | Canvas | Status |
| --- | --- | --- | --- | --- |
| 1 | Settings (first called Configure): App, Database, Sign-in, Policies, Email | `project.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.83 to 104, tabs since alpha.160) |
| 2 | Add and Catalog › Pages, Blocks: New Blank Page, New Component, CRUD, page templates, blocks, the shared review | `add.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.105 to 138; CRUD redrawn, alpha.181 to 184). Not built: Roles' checkbox that also updates who may open older pages |
| 2a | CRUD: what a list can do (views, bulk actions, board, CSV import, sample data, filter kinds) | `crud-lists.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.252): concept A |
| 2b | A component's type (`TItem`) on Catalog › Components | `add-columns.md` |  | Spec written Dec 6, no board yet |
| 3 | The side bar: the Project view and its rows | `project.md` | https://claude.ai/artifact/Ujp4PJEMHoBiyh58q2pDES | Built (alpha.151 to 163) |
| 3a | Update IzzyBlazor, Update izzy, Check Setup | `project.md` describes the first two |  | Work today, no design pass |
| 4 | First run: Get Started, the start view, Set Up IzzyBlazor in This App | `apps.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.206, 239 to 241) |
| 5 | Catalog › Components | `add.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.140 to 149, 195) |
| 5a | Catalog › Apps: starters and kits, New App | `apps.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.196 to 204) |
| 5b | A new app's database | `first-database.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.232, 233) |
| 6 | Editing a page: Properties, Set an Option…, Wrap/Unwrap/Extract, the editor helpers |  |  | Work today, no design pass (the icon picker, alpha.251, was built from the CRUD and Icons boards) |
| 7 | Site Map, the Accessibility view, Help & Feedback |  |  | Work today, no design pass of their own (Accessibility's Check as is in row 9) |
| 8 | Appearance: Theme, Colors, Icons |  | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.164 to 172) |
| 8a | The Preview's toolbar |  | https://claude.ai/artifact/JHNbSv86HWFhMivDTTxdst | Built (alpha.62) |
| 9 | Roles and access: Preview as, Accounts, editing policies, removing a way to sign in, Check as | `access.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.208 to 231, 242) |
| 10 | Form fields on every page: marking required ones, placeholders, where a problem is said | `form-fields.md` | https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y | Built (alpha.262, 263): concept A |
| 11 | The header’s icon or logo on Settings › App, what’s left after a change of database | `logo-and-switch.md` |  | Spec written Dec 29, no board yet |
