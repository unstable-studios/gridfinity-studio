# App structure: one organization project, seen whole

## Status

Agreed in outline with Mike on 2026-12-29. The first drawing, with baseplates as a workspace of
their own, was turned down (decision 1). The second
([app-structure-frame.html](app-structure-frame.html), rendered as
[images/app-structure-frame.png](images/app-structure-frame.png)) puts the space, the baseplates,
the bins and their pockets in one outline and one canvas, and he agreed to it, to the words and to
shipping phase by phase (decision 5). The library's meaning is settled (decision 3), and saving
your own reusable things is planned for and not built here (decision 4).

The plan was merged on 2026-12-29 and the groundwork (phase 0, #881 to #885) was merged on
2026-12-30. Phase 1's screens are drawn ([phase-1-outline.html](phase-1-outline.html), rendered as
`images/phase-1-outline-1.png` to `-8.png`) and agreed (decision 9). Phase 1 is built and merged.
Its eight steps (#893, #894, #895, #896, #915, #913, #897 and #898) are closed, and so is #920 from
the polish list, which went in with them: a dimmed control gives its reason on or beside itself.
The last step, #898, merged as #923 on 2027-01-01. What the steps built follows, in the order they
were built. The first (#893) made working on baseplates a state of its own and changed nothing in
the window. The second (#894) landed in two halves. Its second half was the first to change what
the window shows: the space the project has
to fit in, which the code and the project file call the drawer, has a row that selects it, and its
controls and a baseplate's moved from the left panel into the properties. The outline itself is
#895, which is built, in four parts. The space's outline is on the canvas all the time, behind the
bins while they are worked on. Every list of the Design left panel is a tree view built from one
row (`OutlineTree` and `OutlineRow` in `components/left-panel/`), with one Tab stop a list and the
arrow keys between its rows. The panel is the outline of the whole project and no longer swaps
with the Baseplate tool: Space, with the row "Size" and the size, or "No size set" and Set size;
Baseplates, with Add at its title and a row for each; Bins, with Add at its title and each bin's
pockets, dividers, patterns and groups under the bin's row; then Not in a bin, then Pocket
library, with rows that open and close (`buildOutline` in `lib/outline.ts`, `useOutline`, and
`useOutlineOpen` for which rows are closed). A baseplate's row or the Size row starts work on
baseplates and a bin's or a pocket's ends it, and the first selected row is scrolled
into view when the selection changes outside the panel (`useShowSelectedRow`). The Shapes list, the
Add bin section and the baseplates' own set of sections are gone. Adding by size is #896, which is
built: Add at Bins and at Baseplates opens one row under the title with a width, a depth and a
button (`AddBySize` in `components/left-panel/`, `useAddRows` for whether each row is open and the
size it starts at; decision 9, screen 4), and the grid of squares is gone from there and from a
bin's and a baseplate's properties. Since #915, which is built, a number field changes by a drag on
its value or its label and never by the mouse wheel (decision 11). Since #913, which is built, the
window says "space" wherever a person reads it or a screen reader speaks it (decision 10): the
Size row's properties are Space properties, with Fill space; a baseplate's have In the space, with
Pad to space; and a baseplate's screw holes for fixing it down are Mounting screw holes. The tool
rail is #897, which is built: the tools left the top bar for a rail floating over the canvas beside
the outline (`ToolRail.tsx`), Select first and the rest following the selection, with More for the
other tools and the commands that can run on the selection (`toolRail` in `lib/tool-rail.ts`
decides what it holds; decisions 7 and 8, screen 8). A divider's rail is Select and Divider, and a
selection of more than one kind gets Select alone, each with More. The last step is #898, which
is built: Hide outline, on the line of the project's name and in Edit, folds the left panel to
that line, in Design and in Print, and the rail moves under it (screen 6); it is kept for the
app, not in the project. The properties keep their heading and Delete selected in place while
their fields scroll, and end above History (screens 5 and 7). The window's page is never smaller
than 800 × 600.
Phase 2, Starting out, is built and merged too. Its screens are drawn
([phase-2-starting-out.html](phase-2-starting-out.html), rendered as
`images/phase-2-starting-out-1.png` to `-8.png`) and agreed (decision 12), and its seven steps
(#926 to #932) are closed. New project asks for the space, from the Welcome screen too (screens 2,
3 and 7), the Welcome screen has its new tagline, lists Recent projects before Examples and has
the two new examples, Desk drawer and Battery tray, first among them (screens 1 and 6), File >
New from example lists the examples with a project open (screen 4), and the left panel has its
two tabs in Design, Outline and Library, with the Pocket library section turned into the Library
tab (screens 3, 5 and 8). The last step (#932) read the user guide against the built window,
rewrote the README's "What it does" for a planner of a whole space, and took its two screenshots
again from the Desk drawer example.
Phase 3, Print, is built. Its screens are drawn ([phase-3-print.html](phase-3-print.html),
rendered as `images/phase-3-print-1.png` to `-8.png`) and agreed (decision 13), and its six steps
are #943 to #948. The view that was called Preview says Print (#943). The printer is chosen at the
top of its panel and has left Preferences (#944, `PrinterSection.tsx`). A bin too big for the bed
is named under the printer, once, and split there (#945, `TooBig.tsx`), or along cuts placed by
hand in Design, which comes back to Print (#946, `usePlaceCuts`). File > Export works from Design
too (#947, `useRequestExport`). The last step (#948) read the guide's part on printing against the
built window and took the README's screenshot of it again. Next, in the order of
[Phases](#phases), is phase 4. The screens of phases 4 and 5 are not drawn.
Of the parts listed under [What is in good
shape](#what-is-in-good-shape), Mike has named two so far: the grid of squares for picking a size
went with #896 (decision 6), and the tools became a rail beside the outline that follows the
selection with #897 (decisions 7 and 8).

This plan follows the `unst:app-restructure` skill, which was written from a web app. Gridfinity
Studio is a desktop app, so four things differ:

- There are no pages, addresses, routes file or phone width. The review inventoried the window's
  areas instead, and walked the app at a large window (1600 × 1000) and the smallest it allows
  (800 × 600), plus its default (1280 × 800).
- "Who holds each address" became
  [what outside the app depends on its shape](#what-outside-the-app-depends-on-its-shape).
- `docs/` has no user stories. The [stories](#stories) below were written from the walk. The skill
  marks that as untried.
- The walk used the app's three built-in examples (Tool tray, Socket tray, Divided tray) and an
  empty project, on a Linux build of 1.36.1 under a virtual display. Mike has no working projects
  of his own (decision 2), so the examples are the test data. Not walked: macOS, a touch screen,
  dividers and hollow bins (no example has one, and the Divider tool is off until a bin is hollow).

## Intent

> "It started as a way to generate bins for gridfinity without having to worry about the gridfinity
> specifics but now it's a full spectrum designer with bins, templates, baseplates, stock
> libraries." (Mike, 2026-12-29)

> "I think of it more as here's the entire scope of an organization project including the
> baseplates and the bins and the stuff being organized, and the constraints like space available,
> etc" (Mike, 2026-12-29)

> "I don't really have any working projects, it's not been useful enough so far to be worth it."
> (Mike, 2026-12-29)

The window still describes the bin generator. A project opens as a list of bins and a list of
shapes. The space it has to fit and the baseplates it stands on are behind the seventh button of the
drawing tools, in a mode that swaps the sidebar and hides again when you leave (until #895). The
structure should show the project the way its owner thinks of it: a space, what stands in it, and
what goes in that, all in view at once. The measure is whether it becomes useful enough to plan a
real drawer with.

How the premise's nouns map to the app today:

| Mike's word               | In the app today                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Bins                      | Bins, with pockets (called "shapes" in half the window), patterns and groups                                              |
| Baseplates                | Baseplates, behind the Baseplate tool                                                                                     |
| The space available       | The drawer: one per project, with a width, a depth and a clearance. No height                                             |
| The stuff being organized | Only as pockets, named by hand, and the Pocket library's ten items (the Library tab since #931)                           |
| Templates                 | Reusable things like the library's, patterns among them (decision 3). Nothing a person makes can be saved for reuse today |
| Stock libraries           | The Pocket library, the Library tab since #931: ten items, four categories (decision 3)                                   |

## What the review found

### Structure

1. **Half of the project is hidden behind a tool.** The tools array ended with Baseplate, in the
   top bar (until #897, which moved the tools to the rail, where Baseplate is second: `TOOLS` in
   `src/shared/names.ts`). Picking it swapped the whole left sidebar
   (`BaseplateSidebar.tsx`; until #895, whose last part lists both sides in one panel), dims the
   bins and shows the hint "Esc back to bins". The drawer's
   size, its alignment and Fill drawer are only in that sidebar, and the drawer's outline is drawn
   only in that mode (until #895, whose first part draws it all the time). New project asks for a
   name, a base unit and a tolerance, and nothing about the space (until #927). A person planning a drawer has
   no reason to look for it among Rectangle, Ellipse and Polygon.
2. **The window introduces a bin maker.** The Welcome tagline is "Design Gridfinity bins and export
   them for printing." (`WelcomeScreen.tsx:27`, until #928). The README's "What it does" lists bins, pockets,
   the 3D preview, export, projects and examples, and no baseplates, drawer, library, patterns or
   dividers (until #932). None of the three examples has a baseplate, a pattern, a library pocket, a divider or
   a group (until #929, whose two examples have the first three between them, and a space).
3. **Printing is spread over six places** (until phase 3, #943 to #947). The printer is chosen in Edit > Preferences > Printer.
   Plates, Margin and Gap are in the Preview sidebar. A bin too big for the bed is reported in
   Preview ("Bin 1 is larger than the print bed. Split in Design") and fixed in Design, in the
   bin's properties. Export is a popover in the bar and also File > Export, which is disabled in
   Design with no reason shown. Auto-arrange has its own "Print bed" option. With no printer
   chosen, Plates shows the same 3D view and a line pointing at Preferences.
4. **Nothing a person makes can be kept for the next project, and what ships with the app is hard
   to get back to.** The Pocket library is fixed data (`lib/pocket-library.ts`). The examples are
   listed only on the Welcome screen (at the review `WelcomeScreen.tsx:45` was the only use of
   `EXAMPLE_PROJECTS`), and there is no command that closes a project, so once one is open the
   examples can't be reached without restarting the app (until #930, which lists them under
   File > New from example). The library is a collapsed section with
   one dropdown, with no room for more items or for anything a person saves.
5. **One flat list, two words.** The left sidebar lists Bins and then Shapes, with every pocket in
   the project in one list (until #895, whose third part lists each bin's pockets under its row). In
   Socket tray that is "Shapes (14)" with seven rows that all read "Small 12 mm Ellipse". A group's
   row reads "Group 1" and "2 pockets" under the heading "Shapes (14)", and its properties show
   "Items: 2 pockets" above "2 shapes selected".
6. **Commands are hard to find.** Nine commands exist only in the right-click menu: Add bin here,
   Paste here, Add bin beside, Move to bin, Take out of bin, Put in a bin, Export this bin…,
   Duplicate and Reset view. No tool has a key of its own: `setActiveTool` has 10 call sites, and
   the only one from a key is Esc leaving the Baseplate tool (`BaseplateToolLayer.tsx:44-51`). "Arrange" names a menu, a section of the properties, a right-click submenu and the
   Auto-arrange dialog.
7. **The frame is welded to what it holds.** `Navbar.tsx` (637 lines) holds the menus, the mode
   switch and the tools, and also mounts seven dialogs and owns the file keys, the close guard and
   the update state. `Sidebar.tsx` (637) and `PropertiesSidebar.tsx` (1,118) are each a panel shell
   and its contents in one file. These are the files that change most: of 132 commits in the last
   30 days, 23 touched `Sidebar.tsx`, 19 `Navbar.tsx`, 18 `EditContextMenu.tsx` and 17
   `PropertiesSidebar.tsx`. The tests are tied to the same shape: the specs call Playwright
   locators directly 1,285 times, against 14 in the shared helper `e2e/app.ts`.
8. **Small windows leave little canvas.** The window could be 800 wide and had no minimum height
   (`src/main/index.ts:88`). Since #898 its page is never smaller than 800 × 600, the outline can be
   hidden to give the canvas its room, and the properties scroll between their heading and Delete
   selected and end above History. As found, at 800 × 600 the two floating panels leave 264 px of
   clear canvas between them, the selected bin is half covered by its own properties, the bin's
   properties are 650 px of content in 457 px, and the History panel sits over the properties'
   Arrange buttons. The bar already hides names to fit, in four steps.

### Polish, fixable without the restructure

One list, workable at any time. Filed already:

- #862 unnamed controls in Preferences
- #858 focus lost after Escape
- #853 and #854 menu reasons
- #873 a fading menu takes keys
- #870 number fields
- #843 a group's X and Y (waits on Mike's answer)
- #920 a bin's properties show two "the pockets don't fit" reasons under Arrange before anything
  was tried. Done with phase 1 (#922): each dimmed control gives its own reason.

From the walk, not filed yet:

- Preferences > Gridfinity: the "mm" label is cut off behind the scrollbar, at both window sizes.
- An opened example is not fitted to the view: at 1600 × 1000 it sits small in the lower left.
  Since #930 it opens on the home view from the menu too, which is that same view.
- The user guide is 13,016 px of text in a 650 px pane (390 px at 800 × 600) with no contents list.
  About is 6,424 px in 222 px.
- "Divided tray" has no dividers: it is six rectangle pockets in a solid bin.
- File > Export is disabled in Design with no reason (may be what #853 and #854 cover). Phase 3
  answers it (decision 13).
- `setDebugColors` and `setWireframe` (`App.tsx:74-75`) are never called: two preferences with no
  control.
- The window had no minimum height. It is 600 since #898 (`src/main/window-size.ts`).
- Not checked, needs a Mac: the app builds no native menu, so macOS may show Electron's default
  menu in the system menu bar beside the in-window one.

### Stories

Written from the walk, not from a stories document. The first is the one the structure is built
around.

| Story                                          | Today                                                                                                                                                               | In the new structure                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Organize a drawer                              | New project, find the Baseplate tool, the sidebar swaps, Add drawer, type its size, Fill drawer, Esc, then lay out bins with the drawer's outline gone (until #895) | New project asks for the space. Its outline, the baseplates and the bins are on one canvas and in one outline       |
| Make a tray for a set of tools                 | New project, Add at Bins or the Bin tool, draw pockets with three tools, set sizes in the properties                                                                | Same steps, after the New project dialog when starting from the Welcome screen (decision 12). The space is optional |
| Fill a bin with batteries                      | Select the bin, open the collapsed Pocket library section, pick from the Item dropdown, choose One, Grid or Fill bin, Add pocket (until #931)                       | Library tab: the items are a list                                                                                   |
| Print it all, with one bin too big for the bed | Preferences > Printer, Preview, Plates, read "Split in Design", back to Design, the bin's properties, Split, Preview again, Plates, Export                          | Print: printer, plates, split and export are in one place                                                           |
| Look at an example again                       | Quit and restart the app (until #930)                                                                                                                               | File > New from example                                                                                             |
| Change one pocket among many                   | Scan a flat list of look-alike rows, or click on the canvas                                                                                                         | Outline: pockets are under their bin                                                                                |
| Change the magnet holes for the project        | Edit > Preferences > This project > Gridfinity                                                                                                                      | Unchanged                                                                                                           |
| Check the result in 3D                         | Preview                                                                                                                                                             | Print > Layout                                                                                                      |

### What is in good shape

The review found these sound. That is a statement about how they work, not a decision to keep
them as they are. Mike has named two that bother him so far, the grid of squares for picking a
size (decision 6; gone with #896) and the tools (decisions 7 and 8), and is still to say
about the rest.

- Drawing, moving, resizing and selecting on the canvas, and stepping into a group or pattern.
- The properties' fields, including editing several items at once.
- The 3D view, its list of what is ready and what is wrong, and the export formats.
- Packing onto print plates.
- Preferences' split into "App" and "This project".
- Undo and the History panel.
- The logic under the components: `lib/` has 103 files and 97 test files, and the layout engine
  sits behind its own interface.
- The project file: it stores nothing about the window, so no restructure needs a migration.
- The end-to-end suite: 160 tests in 33 files, driving the real app.

## Goals, Non-goals, Anti-goals

**Goals**

- A project is seen whole: its space, its baseplates, its bins and their pockets, in one outline
  and on one canvas.
- A project can start from the space it has to fit.
- Everything about printing is in one place.
- A pocket is found under its bin, and is called one thing.
- The library has a home of its own, sized for today's ten items and laid out so that saved
  pockets and patterns can join them later (decision 4).
- The examples can be reached at any time.
- Moving a panel or renaming an area changes one file in the app and one in the tests.

**Non-goals**

- New features. Saving your own reusable things is planned for under
  [Your own library, later](#your-own-library-later) and is not built by this plan. A list of the
  things being organized and a height for the space are not in the app and not in this plan.
- A change to the project file format.
- Native menus. The in-window menu bar stays (see [Constraints](#constraints)).
- Redrawing the canvas or the 3D view.

**Anti-goals**

- A second app built beside the first and switched over at the end.
- Baseplates, or any other part of a project, given a place of their own apart from the rest
  (decision 1).
- The quick job buried: a new project to a first bin must stay as short as it is now. Decision 12
  adds one step from the Welcome screen, the New project dialog, which Enter passes with nothing
  typed.
- A shortcut or menu path that the guide teaches and that stops working without a replacement.
- A release that ships half a frame.
- A home screen of numbers nobody acts on.

## The structure

![The proposed window: one outline for the whole project, Print, the library and New project](images/app-structure-frame.png)

Names and sizes in the drawing are the Tool tray example's. Made up for it: the drawer's size and
clearance, Baseplate 1 and the chosen printer. Amber marks what the app does not have. Blue
headings mark fields the app has, in a new place. The drawing predates decision 10: where it says
"drawer", read "space".

### Areas

| Area        | What is in it                                                                                                                                         | Today                                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Design      | One canvas with the drawer's outline, the baseplates and the bins. The outline of the whole project, the Library tab, the properties. All seven tools | Design, with the Baseplate tool's sidebar folded into the outline and the properties                                                           |
| Print       | The 3D view; printer, Layout and Plates, what is ready, problems; Export                                                                              | Preview, plus the printer from Preferences, and Split, which a bin's properties keep too                                                       |
| Welcome     | New project, which asks for the space; Open project…; recent projects; examples                                                                       | The Welcome screen, with a new tagline. Until #927 its New project made a project at once, and until #928 examples came before recent projects |
| Preferences | App: General, Colors. This project: Units, Gridfinity                                                                                                 | Unchanged except that Printer moves to Print                                                                                                   |
| Help        | User guide, About                                                                                                                                     | Unchanged                                                                                                                                      |

### The bar

Left to right: the mark, File, Edit, Arrange, Help, the Unsaved pill, then Design and Print, and
Export in Print. The tools are not in the bar (decision 8).

### The tool rail

The tools are a rail that floats over the canvas beside the outline, each an icon over its name.
Select is always first, and the rest follows the selection:

- **Nothing selected, and baseplates not being worked on:** all seven tools, in the order of the
  outline, outermost first: Select, Baseplate, Bin, Rectangle, Ellipse, Polygon, Divider.
- **While baseplates are worked on:** Select, Baseplate. That is while a baseplate or the drawer
  is selected, and after that selection empties, until working on baseplates ends
  ([Design](#design)).
- **A bin:** Select, the pocket tools (Rectangle, Ellipse, Polygon), Library, Divider. Divider
  follows the selected bin: it is dimmed until that bin is hollow. With no bin selected it follows
  the whole layout, as it did in the top bar (`dividerReason` in `lib/tool-rail.ts`). A hollow bin
  takes no pockets
  (`DrawingToolLayer.tsx:123-130`, `canHoldPockets`), so its rail holds Select and Divider.
- **A pocket:** Select, the pocket tools, Library, Pattern, Group. For a pocket in no bin, Library
  is dimmed with the section's own reason, "Select a bin."

Whenever the rail holds less than everything it ends with More. More lists the other tools, then
those of these commands that can run on the selection, in menu order and without the ones already
on the rail: Pattern…, Unlock pattern, Group, Ungroup, Arrange pockets in rows, Join bins,
Auto-arrange bins…. The clipboard commands and the align and distribute commands stay in the menus
and the properties.

Library, Pattern and Group are commands the app already has, and they stay where they are too.
Library is Add pocket from library…, until #897 only on a bin's right-click menu; it shows the
Library tab (until #931 it opened the Pocket library section), so it shows the outline first if
that is hidden. A tool on the rail that can't run yet is dimmed and gives its reason, as Divider,
Pattern… and Group do now. The rail changes
with what is selected, not when a tool is picked. With the outline hidden the rail moves under
its title: 12px under the card the panel folds to, 12px from the window's left (#898, built).

The picked tool follows the rail the other way round. When the selection changes, or the rail's
buttons do with the selection as it was (other buttons, or other ones dimmed), and the rail then
doesn't hold the picked tool, or dims it, the tool goes back to Select (`toolAfterChange` in
`lib/tool-rail.ts`, which `useToolRail` asks after every change). The rail's buttons change
without the selection when a selected bin is made hollow or solid, when Undo does the same with
nothing selected, and when work on baseplates starts or ends. What is pressed is then a button of
the rail that can run, and the next drag does what the rail shows. Without the rule, Bin stayed
picked with no button pressed once a bin was selected, and Divider was pressed and dimmed at once
over a solid bin while a drag in another, hollow bin still drew: the tool draws in the hollow bin
under the pointer, whatever is selected (`dividerBin` in `lib/draw-divider.ts`).

Picking a tool changes neither the selection nor the rail's buttons, so a pick never sends the
tool back. A tool picked from More has no button on the rail: More is drawn as the pressed button
and tells a screen reader which tool it stands for, and the tool stays picked until it is used, or
until the selection or the rail's buttons change. The app already sent a tool back to Select once
it had drawn, and when work on baseplates left it nothing to draw on.

The rail is one Tab stop and the arrow keys move within it. After a choice from More the keyboard
is back on More. A command of More that may open a dialog (Pattern…, Join bins, Auto-arrange
bins…) runs once the menu has closed: the keyboard is on More when nothing opens, as when Join
bins is refused, and comes back to More when the dialog has closed, unless a field has taken it.
When the button the keyboard is on leaves the rail, More included, Select takes the keyboard.

The end-to-end suite picks the Bin or the Baseplate tool about 25 times. With something selected
those are under More, so the tool helper in `e2e/app.ts` looks there too.

The model is Shapr3D: its main menu is on the left, floating over the canvas, and as you select
things it "predicts what tools you want to use next and makes them available at the left", with
More for "additional functions that are valid for your selections"
([Accessing tools](https://support.shapr3d.com/hc/en-us/articles/7378907587484-Accessing-tools),
[Adaptive user interface](https://support.shapr3d.com/hc/en-us/articles/7873882619548-Adaptive-user-interface),
read 2026-12-29).

### Design

**The outline** is the left panel, and it never swaps. Its sections follow the project's scope
from the outside in:

- **Space:** what the project has to fit in, with its size. With none set, a row that sets one.
- **Baseplates (n):** one row each, with Add.
- **Bins (n):** one row each, with Add. Each bin's pockets, patterns and groups are rows under it.
  Pockets in no bin are under their own heading.

Built with #895: `DesignSections` in `components/Sidebar.tsx` lists `SpaceSection`,
`BaseplatesSection`, `BinsSection`, `NotInABinSection` and, until #931, `PocketLibrarySection`, and reads
neither the tool nor which side is worked on. No row is dimmed while the other side is worked on.
A Shift, Cmd or Ctrl click on a row of the other side selects that row alone (`handleRowClick` in
`left-panel/useOutline.ts` gives `selectionAfterClick` only the clicked row's side, and
`shownOrder` in `lib/outline.ts` is that side's rows).

The sections are flat on purpose. A bin can stand on several baseplates or on none, so nesting
bins under a baseplate would show something the data doesn't hold.

**The properties** are the right panel, and show whatever row is selected. A baseplate's name,
size, padding and features were there already (`properties/BaseplateProperties.tsx`). What moved
in from the Baseplate tool's sidebar with the second half of #894:

- To a baseplate's properties, under "In the space": "Move contents with baseplate", and Pad to
  space with the alignment buttons, which act on the selected baseplates
  (`InTheDrawer` in `properties/BaseplateProperties.tsx`).
- To Space properties, a kind of its own (`properties/DrawerProperties.tsx`): the space's width,
  depth and clearance, the alignment that Fill space uses, and Fill space.

The alignment is one component (`properties/DrawerAlignment.tsx`) and one choice
(`useDrawerAlign`), in both.

**The canvas** shows the drawer's outline all the time, not only while baseplates are worked on
(built, as the first part of #895). The outline takes no clicks and nothing snaps to it
(`KonvaBaseplates.drawDrawer` in `layout-engine/konva-baseplates.ts`), so showing it changes
nothing else.

**Working on baseplates** (my calls, M5 and M8). Selecting a baseplate's or the drawer's row, or
picking the Baseplate tool, dims the bins and makes baseplates the things a click and a drag take,
as the Baseplate tool does now. It stays that way until a bin's or a pocket's row is selected, a
bin or pocket tool is picked, or Esc is pressed. It does not end just because the selection
empties, or every undo would end it. While it lasts, the Select tool selects, moves and resizes
baseplates and the Baseplate tool draws them, the same split as Select and Bin. This keeps the
rule the baseplates spec agreed on 2026-12-22 (baseplates "handled like artboards", so they never
get in the way of bins) and drops only the part that hid them: the swapped sidebar and the
vanishing outline.

**Library** is the outline's second tab: the Pocket library section as it was until #931, with
the Item dropdown turned into a list by category. The tabs are named Outline and Library. Each row
of the list gives the item's size, and the picked item's fields stay put under the list while it
scrolls.
Picking an item and adding it as One, Grid or Fill bin works as now, and the rail's Library tool
opens the tab. The list is built to take a section for what a person saves, described next, and
shows no empty "Your own" section until saving exists.

Built (#931): the tabs are under the project's name in Design, Outline first, and Preview's panel
has none. A project opens on Outline. The chosen tab holds through a switch to Preview and back,
every project put in place starts on Outline again (a new one, an opened one, an example), and it
is not kept between sessions. It says where a person is working in one project; whether the
outline is hidden is how the window is arranged, and that is the setting that is kept. The outline
stays mounted under the Library tab, so it comes back scrolled as it was left. A row of the
Library's list is always picked, the first until another is, as the Item dropdown always held an
item, so the fields under the list are never empty. The list is a list box with a group for each
category, not a tree as the outline's lists are: nothing in it nests or opens, and exactly one row
is picked. It is one Tab stop. Up, Down, Home and End move the pick, typing goes to a row by the
start of its name as it did in the dropdown, and the pick follows the keyboard, so there is no
step between moving to a row and picking it. The tabs work as tabs do: Left and Right choose as
they move, and a click leaves the keyboard on the tab, from where Tab goes into the list. The
rail's Library tool and Add pocket from library… end on the Library tab with the keyboard on the
picked row, and show the outline first if it is hidden. The chosen tab is the tab list's Tab
stop, also after a command chose it, so Shift+Tab from the list comes to the Library tab and
leaves it chosen. A command that selects while the Library tab is chosen leaves it chosen, as
selecting never shows a hidden outline, and the selected row is in view when Outline is chosen
again. That holds for what Add adds from the Library tab too. Rename chooses Outline, since the name is typed in a row.
The list is sections of entries that each have a kind (`lib/library-sections.ts`), and the tab has
the component that shows the fields of each kind. The stock kind is the only one so far.

Two things differ from the drawing. The lines from Largest size to Source are 18px apart, as they
were in the section, not the drawn 22px: the built toggle, fields and button are taller than
drawn, and the note over Add is not in the drawing. At 22px a note of two lines in Grid ("This bin
is hollow. Turn off Hollow to add pockets.") would make the list scroll at 1280 × 800. As built
the whole list shows there in One, Grid and Fill bin, with no note, with "Select a bin." and with
a note of two lines, which leaves 5px to spare, and Add is 16px higher than drawn. And the picked
row ends where the outline's rows end, 17px from the panel's edge, not 7px as drawn. In a shorter
window the list gives way and scrolls, and the fields keep their height: at 800 × 600 it is 222px
tall in Fill bin with no note, six rows whole with the title of Bits and 12px of the row under it
(the drawing has it end at that title), and 167px in Grid with a note of two lines, five rows
whole. The list keeps a title and three rows at the least, 108px, which that tallest state would
still leave it in a page 541px tall. The page is never under 600px. A panel shorter than that
scrolls the tab as a whole, so Add can still be reached.

### Your own library, later

Decision 4: saving custom reusable things is valuable, is not needed now, and is planned for. It
gets its own design before it is built. What this plan fixes now so that it fits later:

- **Where it shows.** A "Your own" section in the Library tab, above the stock categories. The
  tab's list is built so that a section can hold either kind of entry.
- **What an entry is.** A stock entry is an item: an outline (round, rectangle or hex), a depth, a
  clearance and its source (`lib/pocket-library.ts`). A saved entry is different: a pocket or a
  pattern as the project file already stores one, with its name. The list shows both as rows; the
  fields under the list depend on the kind.
- **How a thing gets there.** "Save to library" on a pocket or a pattern, in the right-click menu
  and the properties. Phase 4 leaves room for it in both.
- **Where it is kept.** On this computer, outside any project, so it is there for the next
  project. That needs a store the app does not have, and a way to carry it to another computer.

Left to that design: whether a whole bin can be saved, whether a saved entry stays linked to its
copies, and the file it is kept in.

### Print

The sidebar and 3D view that were called Preview, with the printer at the top of the panel, drawn in
[phase-3-print.html](phase-3-print.html) (decision 13). Built (#943 to #947).

- **Printer.** The first section of the panel: the list of printers and the bed's W and D. A size
  typed there makes it "Custom size". A printer that keeps a corner free says so under the sizes.
- **What is too big.** A checked bin or baseplate larger than the bed, or too large to clear the
  corner the printer keeps free, is named once in the panel, under the printer, in Layout and in
  Plates. A bin has its two buttons there, Split into N pieces that fit and Place cuts, and both
  stay in its properties too. A baseplate says "Make it smaller in Design."
- **Place cuts.** Opens Design with the cuts started on that bin, since cuts are drawn on the
  Design canvas. Splitting or canceling goes back to Print. Cuts started in Design stay there.
- **Plates.** With no printer it is dimmed, with "Choose a printer to see plates." under it.
- **Export.** The button in the bar, as now. File > Export can be chosen in Design too: a format
  goes to Print and saves the file once the model is built. If something is in the way, Export
  opens there and says what. Nothing is built outside Print (`hooks/useBinBaker.ts:23-24`), and
  Print is where progress and problems show.

What the screens leave open is settled in M12 to M16.

Room is left here for #601 step 5 (split baseplates for the print bed): the plates already take
parts by id and size, not bins.

### Settings

One rule: **what belongs to the project is in the outline or the properties, where you use it;
what belongs to the app on this computer is in Preferences.** The printer is the one setting that
moves. It is chosen for printing, so it is shown and changed in Print, and the Printer tab leaves
Preferences. Design goes on reading it for split cuts, the bed marks and Auto-arrange
(`hooks/usePrintBed.ts`), and the texts that point at Preferences
(`lib/print-plates.ts:269`, which three places show, and `AutoArrangeDialog.tsx:176`) each get
their own words: "Choose a printer to see plates." in Print, "Choose a printer to export a file per
plate." in Export, and "Choose a printer in Print." in Auto-arrange, which with one chosen says
"Prusa CORE One, 250 × 220 mm, from Print."; a custom size has no name there. It stays stored per
computer (`lib/print-bed.ts:83`).

### What is removed, and what is asked

Each is Mike's to confirm on the drawing of the phase that does it. He confirmed phase 1's with
its screens (decision 9), phase 2's with its screens (decision 12) and phase 3's with its screens
(decision 13).

- The Baseplate tool's own sidebar (phase 1). Everything in it moves to the outline or the
  properties.
- The Pocket library section of the sidebar (phase 2). It became the Library tab (#931).
- Preferences > Printer (phase 3). It moves to Print, without its last line about marks in the bin
  list. Plates loses its line with the printer's name and the bed's size, which the Printer
  section shows, and the link "Split in Design", whose place the two buttons take.
- New project asks one more thing, the space's size, and it can be left empty (phase 2).
- The Welcome screen's New project asks what File > New project asks (phase 2). Until #927 it
  made an untitled project at once.

### Starting out

New project asks for the name, the base unit and the tolerance, as now, and then for the space's
width and depth, which can be left empty, with a checkbox, "Fill with a baseplate". Those are the
space's own fields and Fill space, asked earlier, so the checkbox adds what Fill space adds: one
baseplate of as many whole cells as fit, placed by the alignment Fill space would use, which is
centered until another is chosen, and the dialog says which ("A 9×7 baseplate fits, centered in the
space." for 400 × 300 mm at 42 mm). With a size left empty the checkbox is dimmed with its reason
under it, and the project starts with "No size set", as one does today. The dialog's description
becomes "Set the grid and the space for this project." The project opens with nothing selected and
the view fitted to the space. The fit is new: today a project opens at the grid's origin at 64 px a
cell, whatever is in it.

The Welcome screen keeps New project and Open project…, with the tagline "Plan a space, lay out its
baseplates and bins, and export them for printing." Its New project opens the same dialog as
File > New project; until #927 it made an untitled project at once. Recent projects come before
Examples, since a person coming back wants their own work first. The examples get a
File > New from example submenu so they can be reached with a project open. They are starting
points, not the library: a template, in Mike's sense, is a reusable part and lives in the Library
tab. Two examples are added, and listed first, so that the examples show a space, a baseplate, a
pattern and a library pocket between them: Desk drawer (a space, its baseplate and five bins) and
Battery tray (AA and AAA pockets from the library, as patterns). Their names and contents are
settled when they are built. Built (#929): Desk drawer is a space of 220 × 180 mm, the 5×4
baseplate Fill space adds for it, and five bins on it named for what goes in them (Pens, Glue
stick, Tape, Clips and pins, and a hollow one for Sticky notes). Battery tray is a 2×2 bin of AA
pockets and a 1×2 bin of AAA pockets, each filled as Fill bin in the pocket library fills it: one
pocket and a pattern of it. Both are made by the functions New project and the library use
(`lib/example-projects.ts`), so they change with them. "Desk drawer" says a word decision 10 took
out of the window. There it named the space, which can be a shelf or a box as well; here it names
one thing the example is of, as the New project dialog's "a drawer, a shelf or a box" does. Both
word checks allow exactly that name, the project's name once the example is open included. Mike,
2027-01-02, asked whether the name should stay: "Desk drawer is fine as an example lol".

Built (#930): New from example is under New project in File and opens a submenu of the examples by
name alone, from the list the Welcome screen shows (`EXAMPLE_PROJECTS`), so an example added to
that list is in both. Picking one asks first when there is unsaved work, as New project, Open
project… and Open recent do (`replaceProject()`), and Cancel leaves the project as it was. The
example then opens as it does from the Welcome screen: under its name, with no file and nothing to
save, on the home view and with the Select tool. An example is built at the canvas origin, and
the view and the tool are the window's, not the project's, so without that one chosen after the
open project's view was moved could open out of sight, with a drawing tool still active. Any
other project still opens with the view where it is. The menu bar in the window is the only menu
the app builds. It builds no native one and leaves Electron's default menu as it is, so that is
the one place the submenu is.

### Words

| Word    | From now on                                                         | Renamed                                                                     |
| ------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Space   | What the project has to fit in: a drawer, a shelf or a box          | "Drawer" everywhere a person reads it (decision 10). In code it is `drawer` |
| Pocket  | A shape cut into a bin, everywhere a person reads it                | "Shape" in the list heading, the properties' title and the selection count  |
| Print   | The view for the 3D check, plates and export                        | "Preview" (decision 5)                                                      |
| Layout  | The Print view that shows bins where they stand                     | Unchanged in the window. In code `layout` means Design                      |
| Plate   | A print plate                                                       | Unchanged. "Baseplate" is never shortened to "plate"                        |
| Arrange | Align and distribute: the menu and the properties section           | Auto-arrange keeps its name; the right-click submenu matches the menu       |
| Library | The Library tab: the stock items now, and what a person saves later | "Pocket library". "Template" is not a separate word in the window (M7)      |
| Example | A whole project to start from, under Welcome and File               | Unchanged                                                                   |

### Panel rules

- The left panel is always the project. It does not change with the tool.
- A row in any list is one line: name, then kind or size, then state at the right.
- A panel never moves the canvas when it opens.
- Every command in a right-click menu is also in a menu in the bar.

## The list and table views

The app has one kind of list, used in five places: bins, shapes, baseplates, the export list and
the plates. The rules for all of them are under Panel rules. The one that changes shape is the
outline.

| Option                                                                               | Cost                                                     |                                                                                |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Keep the flat lists, rename "Shapes" to "Pockets", add Space and Baseplates sections | Small                                                    | Shows the whole project, but not the seven look-alike rows' bins               |
| Sections in scope order, with pockets nested under their bin                         | A tree row with keyboard support, which the UI kit lacks | **Pick.** Also gives #793 a place: a split bin's pieces are rows under the bin |
| One tree: space, then baseplates, then the bins on each, then pockets                | The same, plus rules for a bin on two baseplates or none | Reads well in the simple case and lies in the others                           |

The nested row leaves room for #721 (a fit hint at the right of a bin's row) and #722 (a color
swatch at its left).

The tree row with keyboard support is in the app (#895), after the tree view pattern
(https://www.w3.org/WAI/ARIA/apg/patterns/treeview/). The pockets are nested under their bin with
it, and a row with rows under it opens and closes (`keyToggles` and `rowForKey` in
`lib/tree-rows.ts`). The baseplates' and the drawer's lists use it as they are until the last part
of #895.

## What goes upstream

Parts that look general. The counts are files matching each pattern, from
`git grep -l -E '<pattern>' -- '*.tsx'` in each repo under `~/src/github.com/unstable-studios`,
run 2026-12-29 (the tree rows' count for this app is from 2026-12-30, tests included). The UI kit
(`@unstable-studios/ui`) has none of these today.

| Part                                   | Pattern                                            | Other apps that hand-roll it                                          | This app | Built in                   |
| -------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------- | -------- | -------------------------- |
| Tabs                                   | `role="tablist"\|TabsList\|<Tabs`                  | dashboard 3, spoolbook 1, worklog 1                                   | 2        | Phase 2 (Outline, Library) |
| Segmented switch                       | `ToggleGroup\|role="radiogroup"`                   | spoolbook 5, tabstash 1, worklog 1                                    | 14       | Already in the app         |
| Right-click menu                       | `ContextMenu\|onContextMenu`                       | dashboard 10, vtdb-editor 3                                           | 9        | Already in the app         |
| Number field                           | `type="number"\|NumericInput\|inputMode="decimal"` | spoolbook 12, relay 4, worklog 2, dashboard 1, tabstash 1, workshop 1 | 16       | Already in the app (#870)  |
| Tree rows                              | `role="tree"\|role="treeitem"`                     | none                                                                  | 3        | Already in the app (#895)  |
| Floating panel that does not trap keys | none to count                                      | none found                                                            | 2        | Already in the app         |

Tabs, the segmented switch and the number field have the widest use and are the candidates. Tree
rows and the floating panel have no second user yet and stay in the app. Mike picks what moves.

"Polished" means: every panel its phase names uses the part, its props did not change for a
phase, and it was checked by keyboard and in both themes at a large and a small window.

## What outside the app depends on its shape

| What                                                                                                                                         | Who holds it                                                                | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The project file (`docs/PROJECT_SCHEMA.md`)                                                                                                  | Everyone's saved projects                                                   | Nothing. It stores no window state, and the drawer and baseplates are already in it. Five lines of the schema doc said "shown in the sidebar" and were reworded with #895                                                                                                                                                                                                                                                                                                                                               |
| `docs/HELP.md`, shown in the app                                                                                                             | Readers                                                                     | 23 lines give a menu path, 10 say "sidebar", 3 "top bar", 12 "right-click". Each phase updates the lines it makes wrong, in the same PR                                                                                                                                                                                                                                                                                                                                                                                 |
| README                                                                                                                                       | Visitors to the repo                                                        | "What it does" and two screenshots (`docs/images/design.png`, `preview.png`) were redone in phase 2, as its last step (#932). The second is `print.png` since phase 3 (#948)                                                                                                                                                                                                                                                                                                                                            |
| Menu names File, Edit, Arrange, Help                                                                                                         | People's habits, and 198 `app.menu(` calls in the tests                     | Stay                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Keyboard shortcuts (`lib/file-keys.ts`, `lib/canvas-keys.ts`)                                                                                | People's hands                                                              | Every one stays. Tool keys are new                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The Welcome screen's "New project" button                                                                                                    | `tools/check-installers.mts:210` waits for it before a release is published | The label stays, and the check only waits for the button. From phase 2 the button opens the New project dialog (decision 12)                                                                                                                                                                                                                                                                                                                                                                                            |
| `specs/014-baseplates/spec.md`                                                                                                               | The baseplates work, agreed 2026-12-22                                      | Its "baseplate mode" stays as a rule about what a click takes. Its sidebar and its "drawer bounds shown in baseplate mode" are replaced by this plan, and the spec gets a line saying so                                                                                                                                                                                                                                                                                                                                |
| `specs/017-split-unit/spec.md`                                                                                                               | The split work                                                              | Expects a bin's pieces as rows under it in Preview: the same shape as the outline                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| What the window remembers (`gfstudio:appMode` in session storage; theme, print bed, plate spacing and new-project defaults in local storage) | Each installed copy                                                         | All stay. The mode still has two values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| The end-to-end tests                                                                                                                         | CI                                                                          | 68 lines in 23 files name the Design or Preview switch, 18 calls in 3 files pick the Baseplate tool, 31 lines in 12 files name the Properties panel. Design, the Baseplate tool and Properties keep their names; "Preview" becomes "Print" (decision 5). The baseplate specs change most, since they read the swapped sidebar. 138 calls in 38 files press the Welcome screen's New project and go straight on, with no helper in `e2e/app.ts`, so phase 2 starts by giving them one, before that button opens a dialog |

## Constraints

- Canvas keys are blocked while any open dialog, menu or listbox is on screen
  (`lib/canvas-keys.ts:13-29`). A panel built on a dialog, as the UI kit's Panel is, would silence
  them. Panels are plain regions.
- The left panel's element is read in four places outside itself: the engine's insets, the 3D
  camera's offset, where an imported SVG lands, and where focus falls back to. A new panel host
  must provide the same.
- The things `Navbar.tsx` mounts once (shortcuts, the close guard, update state, the export
  choice reset, the recent-projects load and seven dialogs) must stay mounted exactly once. The
  Welcome screen is rendered alone, without them (`App.tsx`), so for its New project to open the
  dialog (decision 12) the dialog is mounted there as well, and never both at once.
- Opening the properties never moves the canvas.
- "The Baseplate tool is active" and "baseplates are being worked on" were the same test, in ten
  places. Since phase 1's first step (#893) they are two facts: the engine owns whether baseplates
  are being worked on (`setBaseplateMode`, `getBaseplateMode`), everything that asks reads it
  through `useWorkingOnBaseplates` (`hooks/useBaseplateWork.ts`). Since the first half of #894
  one hook there, `useBaseplateWorkRules`, holds what the tools and Esc do to it: the Baseplate
  tool starts it, a tool for bins or pockets ends it, Select leaves it alone, Esc ends it, and
  the tool becomes Select when it would otherwise be one that has nothing to work on.
- `setBaseplateMode` clears the selection when it turns that state on or off
  (`layout-engine/konva-engine.ts`). Since the first half of #894 a caller does not switch first:
  `engine.select(ids)` starts the work for baseplates or the drawer and ends it for bins,
  pockets or patterns, before it selects, so the switch does not clear what was asked for. No
  ids, unknown ids and a mix change nothing, and neither do undo and redo. SVG import ends it
  that way, by selecting its outlines (`lib/import-svg.ts`). A project put in place of the open
  one ends it (`layout-engine/useProjectEngineSync.ts`), and the Design and Preview switch
  resets the tool (`Navbar.tsx`).
- Every way of adding a baseplate (drawing, a size, Fill space, paste, duplicate) ends with it
  selected and the Select tool active (`useSelectToolForNewBaseplates`). Since #895 a size is
  picked under Add at Baseplates, from either side of the project.
- With the Baseplate tool a press on the canvas only draws; Select selects, moves and resizes
  baseplates (M8). The Baseplate tool sets a draw handler on the `GestureRecognizer`, and while
  one is set a press is the tool's whole: nothing under it is hit, moved or resized.
- The drawer has no id in the file. In the selection it is `DRAWER_ID`
  (`src/shared/baseplates.ts`), a fixed id that the validator refuses in a project file (M9). The
  engine selects it alone, and Delete removes it. Its row in the left panel selects it
  (`left-panel/SpaceSection.tsx`), and so does Set size; its outline on the canvas still takes
  no clicks, so its right-click menu is on the row.
- Fill space adds one baseplate and moves the grid's origin (`lib/drawer.ts:213-222`). New
  project's checkbox does the same, from plain data, with no change to the file format. It places
  the baseplate by the alignment Fill space would use, and it is the one way of adding a baseplate
  that ends with nothing selected, since the project has only just opened.
- Two rules say what stands on a baseplate: the export lets a bin stand on several or none
  (`lib/export-items.ts:55-57`), and "Move contents" puts a bin on at most one
  (`layout-engine/containment.ts:84-99`).
- A bin that stands on a baseplate covers it, and a plain drag on empty canvas can't be both "draw
  a baseplate" and the rubber band. That is why baseplates are worked on with the bins dimmed, and
  why that rule stays (M5).
- Playwright cannot drive native menus, so the menu bar stays in the window.
- A PR's CI takes 16 to 21 minutes (the last six full runs on 2026-12-29), and the end-to-end
  tests run one at a time with a 60 s limit each.
- `refactor`, `feat`, `fix` and `docs` commits each put a change in the next release. A release
  goes out only when Mike merges its release PR. While a phase is half landed it stays unmerged
  (decision 5).
- `package.json` asks for the UI kit at `^2.3.0`; the kit is at 2.4.0.

## Approaches

|     | What it is                                                                                                                                      | Cost                                                                                                                                                          |                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| A   | Unweld only: split shells from contents and move the mount-once things out of the bar, with no visible change                                   | 5 to 7 PRs; tests barely change                                                                                                                               | Needed first either way                                         |
| B   | A, then the outline as the one left panel, with the drawer's and a baseplate's fields moved to the properties, and the other panels as they are | Not counted yet for this proposal. The mode switch and the tools keep their names, so fewer test files change than for the first proposal, where 23 of 33 did | **Pick, followed by one panel at a time**                       |
| C   | B, with every panel recomposed and relabeled in the same program                                                                                | 25 to 40 PRs; over 85% of tests touched                                                                                                                       | Too much to hold in review at once, and nothing ships for weeks |

The pick is A, then B, then the rest phase by phase, each from its own agreed drawing. The logic
under the panels stays. After phase 1 the left panel and the way in to the drawer and baseplates
are new. The properties of a bin and a pocket, the canvas and Preview look the same until their
own phases.

The estimates are from reading the code, not from doing it.

## Phases

Each phase ships alone. Each starts with its screens drawn at a large and a small window, and
Mike's yes.

| Phase           | What ships                                                                                                                                                                                                                                                                                                                                         | Answers                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| 0. Groundwork   | Nothing visible. Area helpers in `e2e/app.ts` (lists, properties, history, mode, row, field, menu item) in place of inline locators; one module of names for areas, tools and menu items, read by the components and the tests; shells split from contents                                                                                         | Finding 7                |
| 1. The outline  | One left panel for the whole project: Space, Baseplates, Bins with pockets under them. The drawer's and a baseplate's fields in the properties. The drawer's outline always drawn. "Space" for "drawer" in the window (#913, decision 10). The tools as a rail beside the outline that follows the selection. **First phase that redraws a panel** | Findings 1, 5, part of 8 |
| 2. Starting out | New project asks for the space, from the Welcome screen too. The Welcome tagline and recent projects before examples, File > New from example, the Library tab built to take saved entries later, examples that show a space, a baseplate, a pattern and a library pocket, README and guide                                                        | Findings 2, 4            |
| 3. Print        | "Preview" becomes "Print". Printer, plates, split and export in one place                                                                                                                                                                                                                                                                          | Finding 3                |
| 4. Commands     | Every right-click command in a menu, tool keys, "Arrange" meaning one thing                                                                                                                                                                                                                                                                        | Finding 6                |
| 5. Last         | The rest of the words table applied everywhere (Space is done in phase 1, Print in phase 3), then the shared parts move upstream                                                                                                                                                                                                                   |                          |

The polish list is separate and can be worked at any time. Saving to the library
([Your own library, later](#your-own-library-later)) comes after these phases, from its own
design.

## Decisions

### Mike, 2026-12-29, on the first drawing

It showed three workspaces in the bar: Bins, Baseplates and Print.

1. **Baseplates are not a workspace of their own.** "I don't necessarily agree with making the
   baseplates a separate workspace - I think of it more as here's the entire scope of an
   organization project including the baseplates and the bins and the stuff being organized, and
   the constraints like space available, etc"
2. **The examples are the test data.** "I don't really have any working projects, it's not been
   useful enough so far to be worth it. So the samples will have to be enough."

### Mike, 2026-12-29, on the second drawing and the open questions

The second drawing showed one Design view with the whole project in its outline, and Print. The
questions were what "templates", "stock libraries" and "the stuff being organized" mean, the
words, and how it ships.

3. **The stock library is the Pocket library, and templates are more of the same kind of thing,
   patterns included.** "The pocket library is what I meant for stock libraries and templates was
   more of the same, also patterning and stuff"
4. **Saving your own reusable things is planned for, not built now.** "I do think saving custom
   reusables is valuable, though not needed right now we should plan for it."
5. **The rest is agreed.** "Agreed on the rest". That covers the second drawing as the structure;
   the words Design, Print, Space and pocket; the stuff being organized staying as named pockets;
   and shipping phase by phase with the release PR left unmerged while a phase is half landed.

### Mike, 2026-12-29, while phase 1 was being drawn

6. **The grid of squares for picking a size goes.** "I also don't love the grid view picker for
   the bin sizing, we've grown beyond needing rhat". The grid of squares was in four places
   (until #896): Add at Bins, Add baseplate, a bin's properties and a baseplate's properties.
   Phase 1's drawing removes it from all four: Add asks for a width and a depth in number fields,
   and the properties keep their W and D fields. Taking it out of the two baseplate places as
   well was my reading of his words, and he confirmed it for the properties too (decision 9).

7. **The tools become a tool menu, not a chooser.** "The tool picker (select, bins, baseplate,
   etc) is also dated feeling- it looks like a chooser but it's serving as a tool menu. It should
   be more of a modern cad tool style tool menu". The tools were one joined control then, a radio
   group drawn like the Design and Preview switch beside it (`ToolBar` in `components/Navbar.tsx`,
   until #897, which built the rail of decision 8: `components/ToolRail.tsx`).
   He was shown three ways to make them separate buttons: a toolbar in the bar, a strip floating
   on the canvas, and a rail beside the outline.
8. **The tools are a rail beside the outline, and it follows the selection.** "C tool rail is best
   but it should be more context aware I think", then "Shapr3d is a good reference". Screen 8 of
   phase 1's drawing shows the rail for each kind of selection, and
   [The tool rail](#the-tool-rail) describes it. Which tools each selection gets, and that a tool
   that doesn't fit is under More and not dimmed in place, was my reading of his words, and he agreed
   to it as drawn (decision 9).
9. **Phase 1's eight screens are agreed, and the grid of squares goes from the properties too.**
   "Agreed but kill the grid picker there as well". He was asked whether the eight screens match
   what he wants, whether the rail swaps its tools with the selection or always holds all seven,
   whether Add asks for a size first or adds at once at the last size, and whether a baseplate's
   and a bin's properties keep the grid of squares. So: the screens as drawn, the rail swaps, Add
   asks for a width and a depth first, and the grid of squares goes from all four places, which
   left its component with no user, so #896 deleted it.

### Mike, 2026-12-30, on the built outline

10. **"Space" replaces "drawer" everywhere a person reads it.** "not sure about calling it
    "drawers" since there are other use cases for gridfinity. but i like the intent." He was shown
    what the rename touches and asked which word: "Space". So the section keeps its heading, and
    its row is "Size" with the size, or "No size set" and Set size. The properties are Space
    properties. Fill drawer, Pad to drawer and In the drawer become Fill space, Pad to space and In
    the space, and a baseplate's Drawer screw holes become Mounting screw holes. The project file
    and the code keep `drawer`, so no saved file is converted. It is its own step in phase 1
    (#913), after #896, and does not wait for the last phase's pass over the words. It is built:
    the window says "space", and so does this plan where it names a label of the built window.
11. **Number fields change by dragging, never by the wheel.** "the mousewheel thing - i kinda think
    that behavior is dumb in an app like this, but i do like how figma and similar will let you
    click and drag on the field to slide quickly left/right to change the value". So the wheel over
    a number field changes nothing and scrolls the panel if it scrolls, and a press on a field's
    value that moves left or right changes it, a step for each 4 px, as a drag on its label did
    already. A click on the value still opens it for typing, and the arrow keys still step it. The
    calls made with it: the label still drags; a drag starts after 3 px sideways, and less is a
    click; the pointer over a field that is not being typed in is the left-right arrow; Esc
    during a drag puts the value back and records nothing; and with several items of different
    values selected, each moves by the same amount. He read them and answered "perfect. agreed".
    It is its own step in phase 1 (#915), after #896. A drag is one undo step when it is let go,
    for a bin's size too, which until then recorded a step for every unit. A resize of a bin can
    move it, cut its dividers and let go of its pockets, so each step of a drag on its size starts
    again from the layout the drag began with: Esc, or a drag back to the number it began with,
    leaves that layout exactly and records nothing. A size the bin has no room for is not taken:
    the bin takes the nearest size that fits, looking from the size asked for back toward the one
    it began with, so a bin dragged wider stops at the widest it has room for, and the notice
    that names the bin in the way goes once the size asked for fits. A drag also ends, as if let
    go, when a key gives a command, the window loses the keyboard or the pointer comes up
    unheard, so the command is a step of its own. The four numbers in Preferences under
    Gridfinity are the browser's own number inputs and don't drag until #917; the wheel leaves
    them alone too.

### Mike, 2027-01-01, on phase 2's drawing

12. **Phase 2's eight screens are agreed.** "Looks good, approved". He was sent
    [phase-2-starting-out.html](phase-2-starting-out.html) and its eight pictures, with four calls
    marked "Your call" on it as his to overrule, and overruled none. The committed drawing tags
    them as new, moved or as now, and its header names them. So: the Welcome screen's New
    project opens the New project dialog; Recent projects come before Examples; the checkbox reads
    "Fill with a baseplate", since Fill space adds one; and the Library tab shows no empty "Your
    own" section until saving exists. The screens as drawn also settle the tagline, the tab names
    Outline and Library, File > New from example, and two new examples listed first. Made up in
    the drawing, and settled when each is built: the two new examples' names and contents, the
    recent projects' names and the counts on the Add buttons. Not drawn, and written with its
    step: the README's "What it does" and its two screenshots.

### Mike, 2027-01-02, on phase 3's drawing

13. **Phase 3's eight screens are agreed.** "Agreed, approved". He was sent the eight pictures of
    [phase-3-print.html](phase-3-print.html), with three calls marked "Your call" on them as his
    to overrule, and overruled none. The committed drawing tags them as new. So: Place cuts
    chosen in Print opens Design with the cuts started, and Split and Cancel go back to Print;
    File > Export in Design goes to Print and saves the file once the model is built, or opens
    Export there when something is in the way; and with no printer, Plates is dimmed with its
    reason under it. The screens as drawn also settle that the Printer tab leaves Preferences,
    that "Custom" reads "Custom size", and that what is too big for the bed is said once, under
    the printer. Made up for the drawing: Bin 1, a 6×3 bin beside the Desk drawer example. Not
    drawn, and settled when built: Esc while placing cuts started in Print goes back to Print, as
    Cancel does, and selecting something else ends the cuts and stays in Design, as now.

### Waiting on Mike

- What else bothers him about the parts under [What is in good shape](#what-is-in-good-shape).
- What first real drawer or job he would plan with the app.

### Mine, to overrule

- M1. Groundwork comes before any visible change.
- M2. The menu bar stays in the window.
- M3. Panels are plain regions, not dialogs.
- M4. Tree rows and the floating panel stay in the app until a second app needs them.
- M5. Baseplates and the drawer are worked on with the bins dimmed, as the Baseplate tool does
  now. Not everything selectable at once. Selecting their rows starts it, and it lasts until a
  bin or pocket is chosen or Esc is pressed.
- M6. The outline's sections are flat, in scope order. Bins are not nested under baseplates.
- M7. "Template" is not used as a word in the window. Decision 3 makes templates the same kind of
  thing as library entries, so one word, Library, covers both. The examples keep the word
  "example".
- M8. While baseplates are worked on, Select selects and moves them and the Baseplate tool draws
  them. Today the Baseplate tool does both.
- M9. The drawer is selected like any other item, so Delete, Esc, the right-click menu and undo
  treat it the same way.
- M10. File > Export in Design goes to Print, and nothing is built in Design. It was to arrive
  with Export open. Decision 13 has it save once the model is built, and open Export only when
  something is in the way.
- M11. After Mike's yes, a review of the rail against the code changed three things about screen
  8 without changing what the rail is. More lists only the commands that can run on the
  selection; it was drawn with Join bins and Group dimmed in it, and those two give no reason in
  the menus today. A hollow bin's rail holds Select and Divider, since a hollow bin takes no
  pockets. And while baseplates are worked on the rail stays theirs when the selection empties.

- M12. The Printer section shows in an empty project too. Setting the printer to None while Plates
  shows goes to Layout.
- M13. What is too big, where the screens show one plain case. Each bin gets its own line and
  buttons, and the panel scrolls. A bin with no split that fits gets Place cuts alone, and one that
  can't be cut gets no button. Export's popover names what is on no plate without buttons, since
  they are in the panel beside it. A part that fits the bed only at an angle or off center goes on
  no plate: that is still said in Plates, as is one that fits with a smaller margin, and a bin has
  Place cuts there. A bin too large to build still points at Design.
- M14. A visit to Design for Place cuts keeps what is checked in Print. A split's pieces start
  checked. Only a split that is made goes back to Print: one refused keeps its cuts where they are.
- M15. File > Export saves everything from Design, and what is checked from Print, as now. Either
  way it is saved as Print was last set: one file, one per item, or one per plate. Too big for
  the bed is not in the way of an export, as now. In the way are: nothing to export, something
  that can't be built, File per plate with no printer, and nothing that fits a plate. It is
  judged from a build of the layout as it is, never from a result left from before an edit.
- M16. An export that waits for the model is one request. Export's button shows that it waits.
  Leaving Print, another project, an edit, or a change to what is checked drops it, as does a change
  to the printer or the margin for a file per plate. A second format replaces it. File >
  Export does the same in Print as in Design. While a file is being saved it is dimmed with
  "Exporting…".

M5, M8 and M9 are drawn on phase 1's screens 2 and 3, which Mike agreed to (decision 9).

## Left to the builder

- What the panels do in a small window: dock, collapse to a rail, or overlap as now. Drawn with
  the outline, and built in #898: they float as now, the outline hides to one line, the rail
  goes under it, the properties scroll between their heading and Delete selected, and the hint
  keeps to the room between them.
- Whether a minimum height is set, and what it is. Settled in #898: 600, and like the 800 of
  the width it is of the window's page, whatever frame the platform draws around it. A window
  saved smaller opens at 800 × 600.
- The keys for the tools.
- Where pockets in no bin sit in the outline, and where a group's row goes: a group of pockets
  can have members in a bin and loose (`layout-engine/item-groups.ts:173-185`), and bins can be
  grouped too.
- How the outline shows which bins stand on the selected baseplate, if at all.
- What the rail holds for the selections screen 8 doesn't draw. Made in #897 (`RAILS` and
  `railKind` in `lib/tool-rail.ts`), by the rule given here: the tools that fit the kind of thing
  selected, then More.
  - Several pockets get a pocket's rail and several bins a bin's. Group is on a pocket's rail,
    and Join bins is under More when the selected bins can be joined.
  - Bins get a hollow bin's rail (Select, Divider) only when every one of them is hollow: one
    solid bin among them still takes pockets.
  - A pattern's row is a pocket. A group's row selects its members, so it gets their kind's rail.
  - A divider gets a hollow bin's rail, Select and Divider, since it is in one.
  - Things of more than one kind (a bin and a pocket, a pocket and a divider) get Select alone,
    then More.
  - The picked tool goes back to Select when a change of the selection, or of the rail's buttons,
    leaves it off the rail or dimmed on it ([The tool rail](#the-tool-rail)).
- Whether New project's drawer fields are remembered by "Use for new projects".
