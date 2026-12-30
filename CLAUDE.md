# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Gridfinity Studio is a cross-platform Electron desktop application for designing Gridfinity modular storage systems. Users lay out bins on a 2D canvas (Konva), draw pocket shapes inside them, and preview the result as 3D meshes via a CSG pipeline. Built with React, TypeScript, and Electron.

## Commands

```bash
pnpm install          # Install dependencies
pnpm dev              # Start dev server with hot reload
pnpm build            # Typecheck + electron-vite build
pnpm typecheck        # Run type checking (separate node + web passes)
pnpm lint             # ESLint with cache
pnpm test             # Vitest unit and contract tests
pnpm test:e2e         # Build, then drive the real app with Playwright (e2e/)
pnpm verify           # typecheck + lint + test + test:e2e — run before calling work done
pnpm format           # Prettier formatting
pnpm bench:pattern-cut # Time cutting 100 to 10,000 pattern copies, and measure the solids (not in CI)
pnpm build:mac        # macOS build
pnpm build:linux      # Linux build
pnpm build:win        # Windows build
```

## Architecture

### Electron Multi-Process Model

The app follows Electron's strict process separation:

```
src/main/           → Main process (Node.js): window management, IPC handlers, file I/O
src/preload/        → Preload scripts: context bridge exposing window.api to renderer
src/renderer/       → React SPA: UI components, Three.js viewport, hooks
src/shared/         → Shared across all processes: types, validation
```

IPC communication flows through `window.api.project.*` methods (save, load, validate). All IPC handlers return `OperationResult<T>` (`src/shared/types/results.ts`). A failure carries the underlying `error` detail and, where it applies, a `reason`: `cancelled` (dialog dismissed, not an error), `invalid` (not a valid project file), `over-limits` (a sound project file whose patterns pass a limit: nested more than 4 deep, more than 10,000 copies in one pattern, or more than 50,000 pockets in the layout), or `too-new` / `too-old` (a project file from a version of the format this app does not read). The project store turns failures into notices (`lib/project-notices.ts`), so every save, open and export shows its outcome.

Closing a window, quitting, and **New project**, **Open project** and **Open recent** in the File menu ask first when there is unsaved work (`src/main/close-guard.ts`). `hasUnsavedWork` (`lib/unsaved-work.ts`) is the one check for that, and counts every kind of item in the layout. The renderer tells the main process whether there is any (`useCloseGuard`) and saves on request, since only it holds the project. It also says when a field is still changing (typed in, scrolled or scrubbed), so the main process has that value stored before it decides. `finishFields` (`lib/pending-commits.ts`) stores it, and every save runs it before writing. Anything that closes the windows without giving them a say, such as installing an update, calls `settleUnsavedWork()` first and goes ahead only if it resolves to true. Anything that puts another project in place of the open one goes through `replaceProject()` (`useCloseGuard.ts`). Every native dialog gets its window as parent, so the project can't be edited behind it.

### Key Data Flow

```
LayoutEngine (source of truth for 2D)
  ├─ LayoutShape[]  — pocket geometry (rect, circle, polygon, svgPath, meshImport) and dividers (divider)
  ├─ LayoutGroup[]  — bins with Gridfinity metadata (widthUnits, depthUnits, etc.)
  ├─ LayoutBaseplate[] — the grids bins stand on (spec 014)
  ├─ Selection, viewport, grid, undo/redo (snapshot-based)
  └─ Persisted as engine-agnostic LayoutSnapshot in .gfstudio files (schema v0.13.0)

Zustand (useProject)
  ├─ GlobalSettings, GridfinityConfig
  ├─ File operations (save/load via IPC)
  └─ Bake cache

CSG Pipeline (3D preview)
  ├─ LayoutShape[] → PocketSpec[] (converter)
  ├─ LayoutGroup metadata → CSGBinParams
  ├─ LayoutBaseplate → CSGBaseplateParams
  ├─ GeometryBuilds (lib/geometry-builds.ts): one bin or baseplate at a time, a new worker after a failed build
  ├─ geometry.worker.ts → bin-csg-builder.ts or baseplate-csg-builder.ts → mesh arrays
  └─ ReviewCanvas renders meshes via R3F
```

What Preview lists and the export writes is `ExportItem`s, bins and then baseplates (`lib/export-items.ts`), each with the baseplate it stands on and how high. What can be cut into a baseplate is one list of modules, `src/shared/baseplate-features.ts`: the validator, the properties and the builder all go by it. What is cut at the corners of a bin's cells for its magnets and screws is `binHoleParts` (`src/shared/hole-parts.ts`): the builder, **Auto** depth, a hollow bin's floor and every warning about holes take their height and width from it. Whether a hole setting cuts a hole at all is `cutsHole` there, not `enabled`: a file can hold a size of 0. The stepped ceiling that lets a wide hole under a narrow one print without support is there too, for bins and baseplates alike. Which cells a bin stands on, and where in them those holes are, is `src/shared/bin-cells.ts`, for the marks on the canvas as well.

Print plates (`lib/print-plates.ts`) lay the items checked for export out on the print bed with the packer Auto-arrange uses (`lib/pack.ts`). ReviewCanvas draws a plan, the sidebar lists it and the export writes it. Each component that calls `useExport` computes its own, and the same items, bed and spacing always give the same plan, so the plates shown are the plates exported. A plan is never stored in the layout. It takes parts by id and size, so it is not tied to bins. What is on a plate is always centered on the bed, since BambuStudio centers what it opens, and a bed's excluded corner is kept clear with that in mind. A plate's 3MF file has an object for each item, as BambuStudio checks the outline of each object against that corner.

The project schema (`src/shared/types/project.ts`, v0.13.0) stores a `layoutSnapshot` field containing all shapes, groups (the bins), patterns, item groups, baseplates and grid config. The validator (`src/shared/validation/project-validator.ts`) checks `settings`, `gridfinity` and the layout: ids are unique, every number is within `FILE_LIMITS` (`src/shared/file-limits.ts`, far past what any version's fields allow, so never lower one; `BIN_LIMITS` in `src/shared/bin-limits.ts` is the largest bin the app makes, and an older file past it opens with a notice; a bin past `BUILD_CELL_LIMIT` is not sent to the geometry worker), each shape has its type's fields, pattern spacing is one the app writes, and patterns stay within the nesting limits. Bins, shapes and patterns are put back in step on open (`repairLayout`), not refused. Patterns (spec 015) store only their source and axes; `src/shared/patterns.ts` works out their copies, for the canvas, the bake loop and the validator alike; the bake loop hands each copy to the geometry worker as a pocket of its own (`lib/pattern-pockets.ts`). The worker cuts 32 or more identical pockets that stand clear of everything else with one shared mesh (`lib/stamped-pockets.ts`), joins 32 or more that lie on each other as flat outlines first, and cuts the rest one by one. A pocket's chamfer or fillet is first limited to the room it has (`lib/fit-edges.ts`, which also writes the warnings), then cut as a band around the pocket's walls (`lib/edge-band.ts`). An imported SVG (File > Import SVG…) becomes `svgPath` shapes: `workers/svg-import.worker.ts` reads the untrusted file, and `lib/read-svg-in-worker.ts` ends it after 5 s or on Cancel; in it `lib/svg-drawing.ts` parses the XML with xmldom (a worker has no `DOMParser`) and reads its shapes within limits, `lib/join-lines.ts` joins loose lines into outlines, `lib/nest-outlines.ts` drops the ones drawn twice and finds the ones that are holes in others or white over their edge (both look things up in `lib/box-tree.ts`), and `src/shared/svg-path.ts` does the path math. Holes that overlap and notches are cut out by Manifold in that worker (`lib/cut-out.ts`), which leaves straight sides; any other outline keeps its curves, and `lib/pocket-vertices.ts` cuts them into segments when the pocket is cut. The pocket library is data (`lib/pocket-library.ts`): an item's size is the largest its standard or datasheet allows, with the address it was read at, never taken from another product. `lib/library-pockets.ts` plans where its pockets go and adds them as an ordinary pocket or pattern. `docs/PROJECT_SCHEMA.md` describes the file format.

**Changing the file format** needs a migration, so files people have already saved still open: raise `CURRENT_SCHEMA_VERSION`, add a step to `MIGRATIONS` in `src/shared/validation/migrations.ts` keyed by the version it converts from, and test it. Files older than 0.5.0 are not supported.

### Renderer Architecture

- **App.tsx** — Root layout: Navbar (top) + Sidebar (left: the outline of the project in Design, what is exported in Preview) + Viewport (main) + PropertiesSidebar (right: the selection's properties, arrange and delete)
- **AppHost.tsx** — What a window with a project open has exactly one of, in Design and in Preview: the keyboard shortcuts (`useEditShortcuts`, `useArrangeShortcuts`, `useJoinShortcut`, `useGroupShortcuts`, `useFileShortcuts`), the close guard, the update state (`useAppUpdateWatch`), the recent-projects load, the export choice reset, the window title, and every dialog the menus open. App.tsx mounts it once beside the Navbar; it draws nothing where it stands. Those shortcut hooks and the two subscriptions to the main process (the close guard and the update watch) are called there and nowhere else. The canvas and its tools still listen for their own keys (`Viewport.tsx`, the tool layers, `useEngineUndoRedo`)
- **Navbar.tsx** — Draws the top bar only: the menus, the mode switch, the tools and the update badge. Its menus read commands from the hooks that register nothing (`useEditCommands`, `useArrangeCommands`, `useGroupCommands`, `useJoinCommand`, `useAppUpdate`) and open dialogs through `showAppDialog` (`hooks/useAppDialogs.ts`)
- **Sidebar.tsx** — The left panel: picks what it lists (Design's sections or Preview's) and lists them inside the one panel shell, `left-panel/LeftPanel.tsx`. The shell's element is the one `sidebarRef` holds; the canvas insets, the 3D camera's offset, where an imported SVG lands and the properties' focus fallback read it, so it stays mounted whatever is listed. Each section is a component of its own in `components/left-panel/` (`PlatesPanel.tsx` is beside it, as the Export menu uses a part of it) and takes what it shows from hooks and props; none of them asks which mode or tool is active, or whether baseplates are being worked on. Preview's `ExportLists` and `BuildWarnings` use `useExport`, which has plates only in Preview, so those two belong there. In Design it lists the same whatever tool is active and whichever side of the project is worked on: Space (`SpaceSection.tsx`: the drawer's row, which selects it, or "No drawer" with Add drawer, which adds one, selects it and puts the keyboard on its row), Baseplates (always there, "Baseplates (0)" too, with Add at the right of its title, which shows and hides the sizes to add one from and is closed until clicked), Bins (always there, "Bins (0)" too, with Add at the right of its title, which shows and hides the sizes to add one from, `lib/add-bin-section.ts`), Not in a bin when a pocket is in none, and Pocket library. What is done with the drawer or in it is in the properties. Those rows are one outline: `lib/outline.ts` (`buildOutline`, pure) has the drawer's row and a row for each baseplate, and puts each bin's pockets, dividers, patterns and groups under the bin's row, and what is in no bin, or in a group with a pocket in none, under Not in a bin (a group's pockets are in one bin at most, `settleItemGroups`); it gives each row its depth, the row it is under and whether it is open, the rows that show, each title's count, and every row by its id (`byId`). It is worked out again when the layout or the closed rows change, not for a selection. `left-panel/useOutline.ts` reads the engine into it once for every section, with the one Shift+click anchor. The project has two sides, the baseplates with the drawer and the bins with all that is listed with them (`sideOfKind`), and the engine selects on one at a time, so a click is worked out on the clicked row's side alone: `shownOrder(outline, side)` is the order to reach along (the baseplates' rows, or Bins' rows as shown and then Not in a bin's), and only what is selected on that side is kept. So a Shift, Cmd or Ctrl click on a row of the other side selects that row alone, and selecting it starts or ends work on baseplates (`engine.select`). The drawer's row is in neither order and always selects the drawer alone. No row is dimmed while the other side is worked on. A Shift+click takes every shown row from the anchor to the clicked row except a row either of them is under (`shiftRange`), so the clicked row is always marked selected; an anchor under a closed row is stood for by that row (`shownRowOver`), and `left-panel/outline-rows.tsx` draws its rows. A side added to the outline is a section in `Outline` and in `sectionsOf`. `SidebarSection.tsx` is the titled part both panels use; with a `titleId` it is a `group` named by its title, and `action` is a control at the right of the title. Every list of the Design left panel is a tree view (https://www.w3.org/WAI/ARIA/apg/patterns/treeview/; Preview's lists, `ExportLists` and `PlatesPanel`, are not): `left-panel/OutlineTree.tsx` is the list, named by its section's title (`SidebarSection`'s `titleId`), and `left-panel/OutlineRow.tsx` is every row of every list, the drawer's included: one line with the name, cut with "…" when it is long, then the size or type and a warning mark. A row says its level, its place among the rows beside it and whether it is selected (`aria-level`, `aria-posinset`, `aria-setsize`, `aria-selected`), and a row with rows under it whether it is open (`aria-expanded`, true or false, and absent on a row with none). Such a row starts with a triangle (`data-row-toggle`, hidden from assistive tech and no Tab stop) that opens or closes it and selects nothing; a click on the rest of the row selects and does not toggle. Rows under a closed row are not drawn. Which rows are closed is `hooks/useOutlineOpen.ts`: a row is open unless its id is in there, what is selected, undo and redo, Save and Save as leave it alone, and `useEditShortcuts` empties it each time a project is put in place (`useProject`'s `loadId`: new, opened, opened again, an example). An id stays in it while its row is gone or has nothing under it, so a closed bin is closed again after delete and undo, and one that loses its last pocket is closed when it gets the next. A closed row with something selected under it, and not selected itself, is tinted and reads ", selection inside" (`closedOverSelection`, `listRowClass('holdsSelection')`). When the selection changes and the last press was not the panel's own (a click or a right-click in it, or Enter or Space there), the first row that is selected or holds the selection is scrolled into view, no further than it takes (`block: 'nearest'`), and the keyboard stays where it is (`left-panel/useShowSelectedRow.ts`); jsdom has no `scrollIntoView`, so a test that mounts the panel stubs it. Every row has the triangle's 14 px cell, empty on a row with nothing under it, and is indented 14 px a level (`rowIndent`). From four levels in, the size or type gives way before the name does (`rowKindClass`). A section builds its rows as a flat array of `OutlineRow`s keyed by id, so a row keeps its element, and the keyboard, when it moves under another. The tree holds the one Tab stop (the row with the keyboard, else the first selected row, else the first) and the keys that move between rows (`lib/tree-rows.ts`: Up, Down, Home, End; Right opens a closed row and on an open one goes to the first row under it; Left closes an open row and on a closed row, or one with none under it, goes to the row it is under), and puts the keyboard on the row that takes a removed row's place (`rowInPlaceOf`: the next row under the same row, else the one before it there, else the row they were under, so never a pocket of another bin) unless a command put it somewhere itself (`focusRow`, which first opens the rows a row is under, `useOutlineOpen`'s `reveal`). No row closes over the keyboard: a row closes by its own key or its triangle, and pressing the triangle puts the keyboard on its row first. Every way a rename starts goes through `startRenaming` (`hooks/useEditCommands.ts`), which opens the rows over the row first and lets go of a rename whose row is not drawn a frame later. Where the keyboard is, is asked of the page and never remembered: a row that goes away says so only if `document.activeElement` is that row as it leaves, so a row deleted on the canvas moves the keyboard nowhere. After Delete from a row's right-click menu the row in its place takes it too (`EditContextMenu`'s `onCloseAutoFocus`). While a row's name is typed the row stays a `treeitem` with the field in it and the field is the Tab stop; Enter and Esc leave the keyboard on the row (`NameField`'s `onDone({ byKey })`), a click elsewhere leaves it where the click put it. A row selects on a click, Enter or Space; `pressModifiers` (`lib/list-selection.ts`) reads all three, so Space adds or removes a row as Cmd/Ctrl+click does. Space is taken; Enter and every other key go on to the window, which is how Delete reaches the canvas from a row and Enter still ends a polygon being drawn. `lib/list-row.ts` holds the row's classes
- **PropertiesSidebar.tsx** — Opens when something is selected, floating over the canvas so the canvas never moves. It is the panel only: what is selected, where the keyboard goes, and Join, Arrange and Delete selected under the fields. It holds no field. `kindFields` in it has one line for each kind of selection, with the component that shows it
- **components/properties/** — The fields of each kind of selection, one component each: `PatternProperties` (one pattern), `DrawerProperties` (the drawer: its size and clearance, then Fill), `BaseplateProperties` (which ends with In the drawer), `ItemGroupProperties` (a whole item group, above its members' own), `BinProperties`, `ShapeProperties` (pockets and dividers) and `MixedProperties` (bins with shapes or patterns). `selection.ts` reads what is selected and which kind it is: a pattern first, then the drawer (`DRAWER_ID`, selected alone), then baseplates, then items. What kinds share is here too (`DrawerAlignment`, the Left/Center/Right and Front/Middle/Back toggles in both the drawer's and a baseplate's properties, on the one `useDrawerAlign` choice: with baseplates it lines them up and its groups are named "Align …", with none it only chooses for Fill drawer and they are named "Fill position …"; `BinFields`, `ShapeFields`, `PositionFields`, `DepthFields`, `EdgeFields`, `NameRow`, `FieldGroup`, `DeleteSelected`, `usePlaced`; `sentence`, which the left panel's warnings use too, is in `lib/sentence.ts`). To add a kind: read it in `readSelection`, add a component and a line in `kindFields`. A new kind gets Join and Arrange under its fields unless `isItems` in `PropertiesSidebar.tsx` leaves it out, as it does one pattern, the drawer and baseplates; every kind gets Delete selected. For several items the fields edit what they all have at once (`lib/selection-fields.ts`; the size, position and depth adjusters record each edit as one undo step) and show the rest disabled with a note
- **Viewport.tsx** — 2D canvas powered by the LayoutEngine (Konva)
- **LayoutEngineContext** — Provides the engine instance to the component tree
- **useEngineState()** — Reactive engine state via `useSyncExternalStore` with tick-based mutation tracking
- **Working on baseplates** (`hooks/useBaseplateWork.ts`) — Whether baseplates are being worked on (they take the clicks, the bins are dimmed, and the right-click menu, the hint and the edit commands are theirs; the left panel lists the same either way) is a state of its own, not "the Baseplate tool is active". The engine owns it: `engine.setBaseplateMode(on)` starts or ends it and clears the selection, `engine.getBaseplateMode()` reads it, and `baseplateModeChanged` says when it changed. What is selected decides it too: `engine.select(ids)` starts it for baseplates or the drawer and ends it for bins, pockets or patterns, switching before it selects (`baseplateModeChanged`, then `selectionChanged`), and changes nothing for no ids, unknown ids or a mix. So a row or a command only has to select. An emptied selection, undo and redo do not end it. React keeps no copy; every component and hook asks `useWorkingOnBaseplates()`, and `getHint` is handed its answer with the tool. Never compare `activeTool` with `'baseplate'` for this. The one place that ties it to the tools and to Esc is `useBaseplateWorkRules` (mounted by `Viewport.tsx`): the Baseplate tool starts it, a tool that draws a bin or a pocket ends it, and so does leaving Design; Select leaves it alone, since Select is what selects, moves and resizes baseplates; Esc ends it, after calling off a baseplate being drawn; and when it starts with a bin or pocket tool active, or ends with the Baseplate tool active, the tool becomes Select. An SVG import ends it by selecting its outlines (`lib/import-svg.ts`), and a project put in place of the open one ends it (`useProjectEngineSync`), which undo and redo do not go through. No tool, which is Preview's, reads as Select wherever Design asks (`ActiveTool` in `useAppMode.ts`). What is about the tool itself still reads the tool: the tools in the bar, and `DrawingToolLayer` mounting `BaseplateToolLayer`, which draws a new baseplate. Every way of adding one (drawing, a size, Fill drawer, Paste, Paste here, Duplicate) ends by calling `useSelectToolForNewBaseplates`, which picks Select. While something draws (`GestureRecognizer.setDrawHandler`), a press on the canvas is the drawing tool's whole: nothing under it is hit, moved or resized. A press taken whole, a pan included, is cancelled and stopped on its way down to the canvas, so the recognizer does itself what the browser and the page do for any other press (`takeWhole`). It takes the keyboard (`takeKeyboard`): a field being typed in enters its value first, and keys go to the canvas after. And it sends a copy of the press up from the container's parent (`passOn`), so what waits at the document for a press outside of it hears one: an open menu of the menu bar closes, as on a press with Select. The drawer is in the selection as `DRAWER_ID` (`src/shared/baseplates.ts`), alone, an id no file may use: Delete removes it (`lib/remove-items.ts`) and the other edit commands leave it. Its row in the left panel and Add drawer select it; its outline takes no clicks, and a right-click on the canvas clears the selection first, so its menu is on the row
- **useProject()** — Project metadata and file operations (Zustand)
- **UI components** — Shadcn/ui (Radix + Tailwind) in `src/renderer/src/components/ui/`
- **Names** — `src/shared/names.ts` holds what the window calls its tools (`TOOLS`), modes (`MODES`), Preview's views, panels (`PANELS`), the titled parts of the panels (`SECTIONS`, each with the panels that show it and whether its title carries a count), menus (`MENUS`) and commands (`COMMANDS`: id, name and the menus it is in). A command that is only a button is there with no menu: Add drawer (the button under Space), Add baseplate and Add bin (the Add buttons at Baseplates and at Bins, which read "Add" and are named by their commands), Arrange in rows and Delete selected in Properties, Export 3MF… and Export STL… under Export. A section that titles a group of fields and not a part of a panel is marked `fieldGroup` (Bins and Shapes in the properties of several items). Data only, with nothing imported. A component shows those names from there (`TOOL_NAMES.divider`, `SECTION_NAMES.bins`, `COMMAND_NAMES.undo`), in the menu bar, the right-click menu, a button or a title alike; `ActiveTool` and `AppMode` are its ids, so a tool or mode without a name does not compile. An icon, a shortcut and what a command does stay with whatever shows or runs it (`lib/arrange-commands.ts`, `lib/menu-actions.ts`). Everything reads the module, so `src/shared/__tests__/names.test.ts` writes every id and name out a second time: a rename changes the module and that table, and nothing else. Not in it: a sentence that mentions a name (hints, notices, a tooltip with more words), the names items get (`lib/shape-labels.ts`, "Bin 1"), field labels and options, dialogs and their buttons, the Welcome screen, "Close history", "Unsaved" and the lines about the version and updates (`lib/update-menu.ts`)

### Layout Engine (`src/renderer/src/layout-engine/`)

The `LayoutEngine` interface abstracts all 2D canvas operations. Konva is the only adapter; Fabric.js was removed after both passed the same contract and end-to-end tests.

| File | Purpose |
|------|---------|
| `interface.ts` | Abstract LayoutEngine interface |
| `types.ts` | LayoutShape, LayoutGroup, LayoutSnapshot, events |
| `konva-engine.ts` | Konva 10 adapter (imperative) |
| `konva-group-renderer.ts` | Konva bin rendering (centroid positioning, decorations) |
| `konva-pattern-renderer.ts` | Konva pattern drawing: copies of the source, one group per level (spec 015) |
| `item-groups.ts` | Item groups (spec 016): what can be grouped, who is in which group, and the one bin a group of pockets is in, worked out after each change and not stored. In code a `LayoutGroup` is a bin; a group of pockets or bins is an item group. Select what a click on an item takes with `engine.selectionFor(id)`, so no path takes one member by accident |
| `konva-baseplates.ts` | Konva baseplates (spec 014): their own layer under the bins, selected, moved and resized only in baseplate mode. It outlines the drawer they go in, too, at all times: in baseplate mode and outside it, where the outline is under the bins and looks the same. It never takes a click. The drawer can be selected alone (`DRAWER_ID`): its outline then takes the selection color, with no handles. The bins on a baseplate go along when it is dragged (`setMoveContents`). What a drag started from is in the engine's one record (`startGesture`), for `callOffDrag` to put back |
| `call-off-drag.ts` | Calls off a drag or resize before any key, or the wheel over a number field, runs a command, so none reads the layout half way. A command that starts any other way calls `engine.callOffDrag()` itself |
| `collision.ts` | AABB collision detection for drag/resize |
| `arrange.ts` | Align and distribute math on world-space bounding boxes |
| `arrange-target.ts` | What the current selection can be aligned to |
| `stacking.ts` | The order shapes are stacked in: largest at the bottom, so a click takes the smallest |
| `position-frame.ts` | Converts between stored positions and the ones shown in the UI (lower-left origin, Y up) |
| `bin-artwork.ts` | Generates bin decorations (grid lines, screw holes, magnet holes) |
| `useLayoutEngine.ts` | React hook — reactive engine state via useSyncExternalStore |
| `useProjectEngineSync.ts` | Syncs engine ↔ project store on save/load |
| `useBaseUnitGrid.ts` | Keeps the grid at the project's base unit |
| `useEngineUndoRedo.ts` | Snapshot-based undo/redo. Each step is named by `lib/describe-change.ts` from the layout before and after it, for the History panel |
| `LayoutEngineContext.tsx` | React context provider |

**Coordinate convention**: `LayoutGroup.x/y` is the **lower-left corner** (smallest x, largest y in screen coords). Engines use center-based coords internally and convert at the boundary.

**Positions shown to the person** always have the origin at the lower left, X increasing right and Y increasing up: the canvas origin, or a bin's lower-left corner. Stored positions have Y increasing down, and a shape in a bin is stored relative to the bin's center. `position-frame.ts` is the only place that converts; use it for any position that appears in the UI.

### Path Aliases

- `@/` and `@renderer/` both resolve to `src/renderer/src/`

## Commit Conventions

Conventional commits are **strictly enforced** by commitlint in CI and Husky pre-commit hooks.

```
<type>(<scope>): <subject>
```

- **Types**: feat, fix, docs, style, refactor, perf, test, build, chore, ci
- **Scopes**: core, ui, middleware, ci, test, docs, repo, infra, deps, release (scope is optional)
- Subject: imperative mood, lowercase, no period, max 72 chars

## Dependencies

`dependencies` holds only the packages the main and preload processes import (`electron-updater`, `electron-log`, `@electron-toolkit/*`). electron-builder packs everything listed there into the installers. Everything the renderer uses goes under `devDependencies`: electron-vite bundles it into `out/renderer`. `runtime-dependencies.test.ts` fails when the two lists drift.

Renovate keeps dependencies current (`renovate.json`): update PRs wait until a release is 3 days old, so they pass pnpm's release-age check (pnpm refuses a release under a day old, except our own packages). Security fixes open at once, so one for a release under a day old fails CI until the next day. The lockfile is refreshed weekly, which is what updates indirect dependencies. Dependabot alerts stay on as the list Renovate's security PRs come from. Dependabot opens no PRs. `overrides` in `pnpm-workspace.yaml` replaces packages with known security problems that electron-builder and electron-updater still ask for; before changing one, check that packaging works and that a packaged app finds an update.

Major updates come one PR per project. The ones that aren't ready wait in the Renovate Dashboard issue, each with a rule in `renovate.json` that gives the reason and a link: tick its box there to open the PR, and remove the rule once the update is in.

## App Name and Icon

The app is shown as "Gridfinity Studio" (`productName` in `electron-builder.yml`). That names the macOS app bundle, Windows shortcuts and the deb's folder under `/opt`. Installer and executable file names, the Windows install folder, the Linux window class and the data folder come from `name` in `package.json` and stay `gridfinity-studio`; do not add `productName` to `package.json`, which would move the data folder. On macOS the main process sets the app name for the menu and fixes the data folder in place first (`src/main/index.ts`); logs there go to `~/Library/Logs/Gridfinity Studio`.

Every icon is generated from `build/icon-source.svg` by `scripts/build-icons.sh`: `build/icon.icns` (macOS), `build/icon.ico` (Windows), `build/icons/` (Linux) and `resources/icon.png` (the Linux window icon). After changing the source, run the script and commit the results. The mark is the same as the in-app logo (`src/renderer/src/assets/StudioIcon.svg`).

## Help and About

`docs/HELP.md` is the user guide. The app imports that file and shows it under Help > User guide (`HelpDialog.tsx`), so a change to a user flow is documented there once. Its first line is the dialog's title.

Help > About lists the open-source packages the app is built with (`AboutDialog.tsx`). The list is collected when the app is built (`tools/third-party-licenses.ts`, served as `virtual:third-party-licenses`): every package the source imports, Electron, and what those depend on, with each license file. It follows what packages declare, so it can name one whose code the bundler dropped; it leaves out type declarations, optional dependencies and Unstable Studios' own packages. Nothing is kept by hand. Links in the guide must be full `https://` addresses: anything else shows as plain text in the app.

## Code Style

- Prettier: single quotes, no semicolons, 100 char width, no trailing commas
- ESLint: `@electron-toolkit` TypeScript strict config with react-three plugins
- No `any` types in TypeScript

## Tech Stack

- **Runtime**: Electron 45, Node v24 (pinned by `devEngines.runtime`; pnpm downloads it and runs scripts with it), pnpm
- **Frontend**: React 19, Tailwind CSS 4, Shadcn/ui
- **2D Canvas**: Konva 10 (imperative), behind the LayoutEngine interface
- **3D Preview**: Three.js via @react-three/fiber and @react-three/drei. Its standard materials take `withoutAmbientReflection` (`lib/preview-light.ts`), so ambient light brightens them evenly
- **CSG**: Manifold (WASM) for solid geometry
- **Build**: electron-vite, Vite 8, TypeScript 6
- **Release**: release-please for automated versioning and CHANGELOG. `feat`, `fix`, `perf`, `docs`, `refactor` and `build` commits appear in the changelog and trigger a release; `chore`, `ci`, `test` and `style` do not. A release PR may change only the version, the changelog and the manifest; CI's "Release changes only the version" check fails otherwise (`.github/scripts/release-guard.sh`), and then the PR must not be merged until Release Please rebuilds it. The check compares the release branch with the commit it was built on. A release is published before its installers exist, so Release Please leaves the Latest mark on the release before it (`mark-latest: false`), `build-release.yml` checks that it did and moves the mark once the new one's installers are attached, and the app shows "A new version is on its way" (and looks again in five minutes) if it meets a release with none
- **Installers**: `build-release.yml` builds them for a release, or by hand for any branch or commit (Actions > Build for Release > Run workflow), which only keeps them on the run for three days. Either way `tools/check-installers.mts` checks them before anything is published: the updater files match them, and the app in each one is the right version, starts and quits. A manual run started from `main` for a commit on `main` is signed and notarized like a release; any other is unsigned and says nothing about signing, notarizing or updating on macOS
- **CI gate**: `ci.yml`'s `ci-gate` job is the check the "CI gate" ruleset requires. On a release PR it passes when the release check and "Release changes only the version" passed; on any other PR when commitlint, workflow lint, lint, typecheck, test, end-to-end and build all passed
- **Project files**: `.gfstudio` (JSON, schema v0.13.0)

## Verifying Changes

`pnpm verify` is the definition of done. It ends with the end-to-end smoke suite in `e2e/`, which launches the built Electron app with Playwright and drives the core flow: new project → add bin → draw a pocket → save → undo/redo → 3D preview → export 3MF and STL → reopen.

- `e2e/app.ts` holds the helpers: launching with an isolated user-data directory, stubbing native file dialogs, tools, menus, and saving. It is also the place that knows where the window's areas are: the Design and Preview switch, the menu bar and the items of an open menu, the left panel with its lists and rows (`app.section('bins')` is a list's part of the panel, `app.sectionTitles()` is the titles of those parts from the top, as they read, and `app.rowToggle(name)`, `app.expectRowOpen(row, false)` and `app.expectRowHoldsSelection(row)` are a row's triangle, whether it is open, with `null` for a row that has nothing under it, and whether it says the selection is inside it), Properties with its fields and size grid, History, adding a bin or baseplate by size (`app.addBin` and `app.addBaseplate` open Add at Bins or at Baseplates when its sizes are hidden; `app.expectBinCount(0)` is "Bins (0)", and `app.expectNoBinList()` is a window with no list of bins, as in Preview), whether baseplates are what is worked on (`app.expectWorkingOnBaseplates(true)`, which reads the hint under the canvas, since the left panel lists the same either way; with the Baseplate tool active that hint is the tool's own, so `app.expectBaseplateToolWorksOnBaseplates()` reads it through Select; and `app.backToBins()`), and the drawer's row and the alignment in Properties (`app.drawerRow`, `app.drawerAlignment('Left')` in a baseplate's, `app.fillPosition('Left')` in the drawer's), and the newest steps in History (`app.expectLatestSteps('Delete drawer', 'Change drawer')`). A spec finds those through `StudioApp` (`app.switchTo('review')`, `app.row('Bin 1')`, `app.expectRowSelected(app.row('Bin 1'))`, `app.properties.getByRole(…)`, `app.menuItem('undo')`, `app.addBin(2, 2)`, `app.pickSize(3, 2)`), so moving an area changes `e2e/app.ts`. How a row is marked up is in there too: `app.rows`, `app.selectedRows`, `app.row(name)`, `app.expectRowSelected(row, false)` and `app.isRowSelected(row)` are the only places that know a row is a `treeitem` with `aria-selected`, so a spec never reads those. `app.expectShapeCount(n)` counts the rows of pockets and dividers wherever they are listed (`data-shape-row`), a pattern's pocket once; the rows under a closed row are not on the page. It reads `src/shared/names.ts`, and a spec names a tool, a mode, a view, a titled part of a panel, a menu or a command by its id there, never by what the window calls it: `app.selectTool('circle')` picks Ellipse, `app.menu('saveAs')` opens File and chooses Save as…, `app.menuItem('align-centerX', { target: 'binPockets' })` is "Center pockets horizontally", `app.commandButton('align-left')` is the button in Properties, `app.commandButton('exportAsStl')` the one Export opens, `app.sectionTitle('binProperties')` and `app.listTitle('bins', 2)` are titles (a list's title always carries its count, so `sectionTitle` does not take a list). Passing the visible text does not compile, and renaming something in `names.ts` changes no spec. `e2e/menus.spec.ts` opens the four menus of the menu bar and checks that each holds every command the module lists for it. `app.menuItem(id)` finds an item that reads as the command's name, then a measure or a shortcut if it has one; with `{ exact: true }` the item reads as the name alone. `app.menuItemNamed(…)` is for the items a project or the app's state names (a bin under Move to bin, "Put in 2 bins", the update lines), and `app.commandName(id)` for a spec that checks a name itself or looks for it its own way. Four lookups stay in specs and change with it: the Add test in `drawing.spec.ts` counts the size grids itself (`getByRole('button', { name: '1×1', exact: true })`), and `export.spec.ts` (once) and `delete-while-dragging.spec.ts` (twice) find the open menu as `[role="menu"]`, in code that runs inside the page and in CSS, where a Playwright locator can't be used.
- Tests find things on the canvas without test hooks: draw a shape, save, and derive the world→screen mapping from the saved geometry (`mappingFromDrawnRect`).
- A failed test leaves a trace, screenshots and the app's scratch directory (user data, saved projects, exports) in `e2e/.results/`, until the next run. A passing run leaves `preview.png` of the 3D view: look at it after visual changes.
- When a change adds or alters a user flow, extend the smoke suite in the same change.

## Development Principles

### Adapter-Based Modularity

Major subsystems must be decoupled from their implementation libraries through adapter interfaces. Application code consumes abstract interfaces; concrete library bindings live behind adapters that can be swapped, tested, or replaced independently.

- Define a TypeScript interface that captures the **capability**, not the library's API surface.
- Application components depend on the interface, never on library imports directly.
- Adapters convert between the interface's data model and the library's internals at the boundary (e.g., lower-left corner ↔ centroid coordinate conversion in the layout engine).
- Persisted data must be engine-agnostic — no library-specific artifacts in snapshots or project files.

**Established pattern**: The `LayoutEngine` interface with its Konva adapter (009/010); `create-engine.ts` is the only file that names the adapter. Future candidates include the CSG/geometry pipeline, 3D preview renderer, file format exporters, and input handling layer.

### Integration-First Development

**Every feature must be exercised end-to-end before it is considered done.** Building a component in isolation and marking it complete is not acceptable — it must be mounted in the component tree, connected to state, and verified to actually work when a user interacts with it.

Concretely:
- **Test user flows, not units in isolation.** If a pan/zoom handler updates state but the camera never reads that state, the feature is broken — and any test that only checks "state updated" misses the point entirely.
- **The deliverable is a working user flow, not a component.** A tool that creates entities is not done until: tool click → entity appears in the list → entity renders on canvas → entity is selectable → properties are editable in the sidebar.
- **Smoke-test interactively.** After implementing a UI feature, describe what a user would see and do. If you can't trace the interaction from click to visible result, something is disconnected.
- **Never mark a task done without verifying integration.** A component that compiles but isn't wired into the app is dead code, not a feature.

## Recent Changes
- 013-shape-drag-assignment: Shape-to-bin assignment via drag. Centroid-based group membership evaluation on drag end. Real-time bin highlighting during shape drag. Extracted `findContainingBinGroup` into shared `containment.ts`. New `shapeReassigned` event.
- 012-input-decoupling: GestureRecognizer + InputActionHandler interface. Engine-agnostic input processing for pan, zoom, rubber-band, click-select.
- 010-layout-engine-integration: LayoutEngine is now source of truth for all 2D state. Project schema v0.5.0 with `layoutSnapshot`. Old entity/bin system fully removed. Drag-to-resize with collision detection, bin artwork decorations, snapshot-based undo/redo.

## Spec Kit

Spec Kit 1.4 commands are skills: `/speckit-specify`, `/speckit-plan`, `/speckit-tasks`, ... (`/speckit-git-*` and `/speckit-github-taskstoissues` from the git and github extensions). `/speckit-specify` creates the feature branch and records the feature in `.specify/feature.json` (not committed). To resume a feature in a fresh clone or worktree, set it once: `SPECIFY_FEATURE_DIRECTORY=specs/<NNN-name>` before the first `/speckit-*` command. Upgrade with `specify integration upgrade claude`.
