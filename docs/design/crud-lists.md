# Design spec: what a CRUD list can do

For the designer drawing the IzzyBlazor extension's screens. Read `project.md` (the product, the three IDEs, the UI kit, the rules) and `add.md` (CRUD Data Grid and CRUD Pages) first. This spec changes the **Crud** board on https://claude.ai/artifact/6qdzNutzBNgsfWhbZ9fo5y; everything decided there still holds unless it's named here.

izzy (0.1.0-alpha.41) can now make much richer lists: tabs of saved views, actions on selected rows, a board, CSV import, and sample data to start from. None of it is on the page yet. The rules below come from izzy's own descriptions, and from previews run against the sample CRM app, SuperCRM. The one thing not tried is running izzy again on a model it already made pages for.

## The page today

Three numbered sections and a bar at the bottom:

1. **Model**: the model list (Several at once is Pro), then the picked model's fields as a table. With several, a tab per model up to four, then a dropdown.
2. **Pages**: which pages to make, what people can do (View, Add, Edit, Delete), the address, who may open them.
3. **Details**: folded, its line saying only what differs from izzy's defaults. Inside, four groups: Words and navigation, Search and filters, Data, Files.

CRUD Data Grid and CRUD Pages are separate items; there is no mode switch.

## What's new

| Setting | Data Grid | Pages | Plan |
| --- | --- | --- | --- |
| Views (tabs on the list) | no | yes | Pro |
| Bulk actions (on selected rows) | no | yes | Pro |
| Board (cards in columns), with its reasons and card fields | no | yes | Pro |
| CSV import | yes | yes | Pro |
| Sample data (no model needed) | yes | yes | follows the item: Pages is Pro |
| Search and filters: show how each field filters | yes | yes | picking is Pro, as today |

Apart from sample data, each is set per model, so with Several at once each model has its own. izzy also remembers them: its descriptions say a later run for the same model keeps them unless they're changed.

The example throughout is **Deal**: Name (text), Company, Contact and Owner (links; Owner is an account), Value (a number), Stage (Discovery, Qualified, Proposal, Negotiation, Won, Lost), Expected close (a date), Source (a choice), Scope (long text), Created, Closed (dates), Lost reason (a choice).

### Views

Tabs above the list, each with its count. The first is the one the page opens on.

- **By a field:** one choice, such as Stage, makes All and a tab for each value.
- **Your own:** each view has a name and one or more conditions, all of which must match. **All** is every record.
- **A condition** is a field and what it must be:
  - a choice: one or more of its values
  - a yes/no: yes or no
  - an account, such as Owner: the signed-in person, or nobody
  - any field that can be empty: empty
- Numbers, dates, text and links to other records can't be used, except to ask whether they're empty.

Example: **Mine** (Owner is the signed-in person), **Unassigned** (Owner is nobody), **Open** (Stage is Discovery or Qualified), **All**.

### Bulk actions

What people can do to the rows they select: set a choice, a yes/no or a link (Stage, Owner, Company), or **Delete**, which asks first. Setting a field needs Edit in What people can do; Delete needs Delete.

### Board

The list as cards in columns too, with a Board / List switch on the page. Moving a card changes the record. Each column loads 50 cards with a link for more; phones show the list.

- **Columns:** one of the model's choices (for Deal: Stage, Source or Lost reason), with all its values or some of them, in an order the person picks.
- **Ask for a reason:** a column can ask for a reason before a card moves there, kept in a text field of the record (for Deal: Name or Scope). Each column has its own field.
- **On a card:** the fields under its name; by default the list's first two columns.
- A model with no choice field can't have a board.

### CSV import

Adds Import to the list: people choose a file, match its columns, see what each row will do, then import. The person setting it up picks **how a row finds its record**:

- one field (Name), or several together (Company and Name)
- or none: every row is added as new

Import needs Add in What people can do, and doesn't work with data behind an API. Numbers such as Value can't find a record. When nothing stops two records from having the same value, izzy warns and says how to add a unique index.

### Sample data

Makes the pages with no model and no database: izzy writes a Customer class and 25 customers kept in memory, to replace later. It takes no model, and changes are lost when the app stops. izzy doesn't list Customer's fields beforehand.

The Reports page template already offers "Start with sample data" in its Model field.

### Search and filters

The page already offers only the fields izzy can search or filter. It doesn't say how each filter works:

| Kind | In the list | Deal's fields |
| --- | --- | --- |
| Choice | pick values | Stage (default), Source, Lost reason |
| Record | find a record | Company, Contact (defaults), Owner |
| Dates | a range, with presets | Expected close, Created, Closed |
| Numbers | lowest and highest | Value |
| Yes/no | yes or no | none in Deal |

Text fields have no filter, since the search covers them. Without Pro, izzy's picks are shown and **No Search** is free.

## The design question

**These settings decide what the app's users see, but Details is where the defaults hide.** Five more groups in Details would bury them and make it very long. Shown all at once, they would swamp someone who wants a plain list.

**Recommendation, to draw as concept A:** a new section between Pages and Details, **3 · The list**, and Details becomes 4.

- It holds Search, Filters, Views, Bulk actions, Board and Import, one compact row each: the name, what it is now in a few words ("Off", "Stage, Company and Contact"), and a way to change it. Search and Filters leave Details.
- Turning one on fills in a sensible choice at once, so it's never half set up. Views: by the first choice field. Board: the same field, all its values. Bulk actions: that field, and Delete if people can delete. Import: every row is added as new.
- Only one row is open at a time. Closed, it's a sentence: "Board by Stage, 6 columns, asks for a reason at Lost".
- Data Grid shows only Search, Filters and Import. The others aren't listed as disabled rows.

Please draw one or two alternatives as well, for example a small picture of the finished list whose parts (tabs, toolbar, checkboxes, Board / List switch, Import button) open their own settings.

## Questions to answer on the board

1. **Views editor:** how someone adds a view, names it, sets one or more conditions and changes the order, in 640 px and at 600 px or narrower. How "By a field" turns into "Your own" without losing what's there.
2. **Board columns:** picking and ordering values, and giving a column its reason field, without a second level of dialogs.
3. **When something else rules a setting out** (Delete is turned off while Bulk actions has Delete; the model has no choice field; the data is behind an API): the row says why in one line. Does a setting that stops being possible get dropped with a note, or stay with an error? Recommendation: dropped with a note, and back if the person undoes the change.
4. **Several at once:** these are per model. Do they follow the model tab, as search and filters do today? How does the section show which models have a board?
5. **Without Pro:** one Pro label for the section, or one per row? Can the rows be opened and tried, with the bar waiting, as on Catalog › Apps?
6. **Sample data:** where it's offered (first in the model list, under it, and when the app has no models), and what sections 1 and 3 show once it's picked. Recommendation: the fields and The list are replaced by one line about the Customer class.
7. **Filter kinds:** how each filter chip shows its kind (an icon, a word), and how the kind is read by a screen reader.

## States to draw

- CRUD Pages with Deal: everything off; views by Stage; the four example views with one being edited; a board with a reason at Lost; everything on and closed again.
- CRUD Data Grid with Deal: Search, Filters and Import.
- Bulk actions when Edit and Delete are off; a model with no choice field.
- Import with izzy's warning that two records can have the same Name.
- izzy refusing a setting: its sentence by the row it's about.
- Several at once with two models, one with a board.
- Without Pro; sample data picked; no models in the app.
- Dark and light, full width and 600 px or narrower.

## Waits for izzy

Hand-off item 70. Design as if izzy has it:

- **The values of each choice field.** izzy knows them (its refusal lists them) but doesn't give them as data, and Views, Board columns and reasons need them to pick from.
- **What each field can be used for:** a view's condition, a bulk action, a board, a reason, finding a record on import.
- **What an earlier run used,** so the page can start from the model's current views and board.

---

## Decisions

Israel, Dec 26: "I would build the new items as recommended", checking first if anything looked very different from the live pages. Built in alpha.252 as concept A.

- **3 The list** is its own section after Pages: its heading stays open, its settings are closed rows (Search, Filters, Views, Bulk actions, Board, Import), one open at a time. 4 Details stays closed.
- **1 Model and 2 Pages stay open** and never fold by themselves. A long table of fields shows eight and "Show All N Fields"; links always show.
- A setting ruled out by another choice says why in its row and isn't sent; the pick comes back when the choice does.
- With several models the settings are each model's own, on its tab.
- One Pro label for the section. Everything can be tried without Pro; the bar waits.
- **Start with sample data** is the first row of the model list, and the first button when the app has no models.

Where izzy differs from the boards: "All" is the only view with no conditions and can't be renamed; a view's name can't have a comma or an equals sign; the list made alone needs What people can do sent, or izzy turns Add, Edit and Delete off; a reason can only be kept in a text field.

Added while building: pages izzy made before start from their settings (`made`), and running again replaces them. Each is reviewed as a changed file, and Undo puts it back.
