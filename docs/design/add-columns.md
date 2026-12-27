# Design spec: a component's type

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` and `add.md` first: this spec changes Catalog › Components (boards C1 to C4 on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y). CRUD's search and filters, once part of this spec, are in `crud-lists.md`.

## A component's type

### Today (Catalog › Components, a component's page)

A component with a type parameter (`<DataGrid TItem="…">`, `typeParameters: ["TItem"]` in izzy's `show component`) gets a note that the type can't be set here, because izzy couldn't write one. Insert puts the tag in without it, and the page doesn't compile until the person adds it.

### What izzy gives now

`izzy add component <id> --type TItem=Deal` writes `TItem="Deal"` first on the tag; a type parameter left out is a warning. Several are possible (`--type` once each). The types worth offering: the app's models (the extension already lists them for New Component's parameter types: "Your app's models", then common types), or any type typed.

### Questions to answer on the board

- **The field** in Where it goes (or beside it): one per type parameter, a type picker (the app's models first, typing allowed), filled from what's likely (the model the page already uses?) or empty.
- **Left empty**: insert anyway with izzy's warning in the bar, or wait.
- The bar's sentence with the type ("Inserts `<DataGrid TItem="Deal">` in Deals.razor at line 7").

## States to draw

DataGrid with a model picked, left empty, a type typed that isn't in the list. Dark and light, 600 px and full width.

---

## Decisions

(Filled in from the product owner's answers on the canvas.)
