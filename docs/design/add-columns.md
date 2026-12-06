# Design spec: CRUD's search and filters, and a component's type

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` and `add.md` first: this spec changes two parts of the Add page already drawn (CRUD's 3 Details, board D4; Catalog › Components, boards C1 to C4, on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y). Everything there applies here and isn't repeated.

izzy 0.1.0-alpha.34 (Dec 6) gives data the two screens guessed at, or couldn't offer. The source of truth is izzy: the data below was read from it in SuperCRM.

## 1. CRUD: Search in and Filter by

### Today (3 Details › Search and filters)

- **Search in**: chips of the columns searched, + to add one. Without Pro, izzy's choice is shown with "Picking them is Pro", and **No Search** stays free.
- **Filter by**: chips, + Field.
- **Show filters in**: a switch (where the filter bar sits).

The + lists every column, so you can pick a column izzy can't search or filter, and find out only from izzy's refusal. Nothing says **how** a column is filtered.

### What izzy gives now

For each of the model's columns (`add crud --help --json`'s `models[].columns`), besides name, kind and type:

- `searchable` (the search can cover it) and `searchDefault` (izzy searches it when you pick nothing).
- `filter`: how the list's bar filters it, one of **choice** (an enum: pick values), **yesNo**, **record** (a link: pick a record), **dates** (a range), **numbers** (a range); or none, with `filterWhy`. And `filterDefault`.

Deal, in SuperCRM:

| Column | Kind | Search | Filter |
| --- | --- | --- | --- |
| Name | text | yes, by default | none: "text, which the search covers" |
| Company | link | | record, by default |
| Contact | link | | record, by default |
| Owner | link | yes | record |
| Value | decimal | | numbers |
| Stage | enum | | choice, by default |
| ExpectedClose | date | | dates |
| Source | enum | | choice |
| Scope | long text | yes | none: "text, which the search covers" |
| Created, Closed | date | | dates |
| LostReason | enum | | choice |

### Questions to answer on the board

- **Only what can be picked**: Search in offers the searchable columns, Filter by the filterable ones. Those that can't: hidden, or listed with why.
- **The filter's kind** on each chip or row (a range of dates, pick a record, pick values), so the person knows what the bar will show. Maybe a small picture of the filter bar.
- **izzy's defaults** read as such, and Pro: picking is Pro, izzy's defaults and No Search are free (unchanged).
- With **Several at once**, per model (as the other per-model settings are on the model's tab).

## 2. A component's type

### Today (Catalog › Components, a component's page)

A component with a type parameter (`<DataGrid TItem="…">`, `typeParameters: ["TItem"]` in izzy's `show component`) gets a note that the type can't be set here, because izzy couldn't write one. Insert puts the tag in without it, and the page doesn't compile until the person adds it.

### What izzy gives now

`izzy add component <id> --tag --type TItem=Deal` writes `TItem="Deal"` first on the tag; a type parameter left out is a warning. Several are possible (`--type` once each). The types worth offering: the app's models (the extension already lists them for New Component's parameter types: "Your app's models", then common types), or any type typed.

### Questions to answer on the board

- **The field** in Where it goes (or beside it): one per type parameter, a type picker (the app's models first, typing allowed), filled from what's likely (the model the page already uses?) or empty.
- **Left empty**: insert anyway with izzy's warning in the bar, or wait.
- The bar's sentence with the type ("Inserts `<DataGrid TItem="Deal">` in Deals.razor at line 7").

## States to draw

CRUD: Deal as above, a model with nothing searchable, without Pro, Several at once. Components: DataGrid with a model picked, left empty, a type typed that isn't in the list. Dark and light, 600 px and full width.

---

## Decisions

(Filled in from the product owner's answers on the canvas.)
