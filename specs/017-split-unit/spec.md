# Feature Specification: A split bin stays one bin until it is released

**Created**: 2026-12-22
**Status**: Draft, for a decision on #683. Everything here is a proposal. The six choices to make
are under [Questions for Mike](#questions-for-mike).
**Related**: #676 (split drops patterns), #97 (patterns), #94 (groups), #601 (baseplates)

File and line references are to commit `dfdead3` (1.32.0). Paths are under `src/renderer/src/`
unless they start with `src/` or `specs/`.

## Recommendation

Store the cuts on the bin, and cut the pieces only when Preview and export build them. The bin,
its pockets and its patterns stay whole on the canvas. A **Release split** command does what Split
does today.

In a prototype, pockets cut this way matched today's split in every case tried, imported paths with
holes included, and the pattern copies that today's split loses were there ([details](#what-the-prototype-showed)).

## What the person sees

| Step               | Today                                       | Proposed                                                                               |
| ------------------ | ------------------------------------------- | -------------------------------------------------------------------------------------- |
| Split a bin        | The bin is replaced with separate bins      | Same button. The bin stays, with dashed cut lines on it                                |
| Place cuts by hand | A mode that ends in **Split** or **Cancel** | No mode: the first cut is added at once, and the properties list the cuts              |
| Change a cut       | Undo, or join the pieces and start again    | Drag the line or type its place. Each change is one undo step                          |
| Edit a pocket      | Each part is a pocket of its own            | A pocket across a cut is one pocket                                                    |
| Preview, export    | A bin per piece                             | The bin's row has its pieces under it, each with a checkbox. One can be exported alone |
| Get separate bins  | Always                                      | **Release split**, in the properties and the right-click menu                          |
| Remove the split   | Undo                                        | Remove the last cut                                                                    |

Cut lines always show, and can be dragged when the bin is selected. Pieces are picked in Preview,
not in Design. The "larger than the print bed" mark shows only when a piece is too large. Cuts run
the full width or depth, as now: to cut one piece again, release first.

## Data model

- **A. Cuts on the bin (recommended).** The bin is still one `LayoutGroup`, so moving, collision,
  pockets, patterns and undo keep working. The cost is in Preview and export, which now assume one
  solid per bin.
- **B. A split group holding piece bins.** Export stays as it is, but a pocket belongs to one bin
  (`groupId`), so a pocket across a cut has no home, and every canvas operation must treat the
  pieces as one. Groups (#94) also let members be edited separately, which a split must not allow.

For A, a bin's `metadata` gains one optional field, in the shape Split already uses
(`lib/split-bin.ts:30`) and the baseplate spec proposes (`specs/014-baseplates/spec.md:172`):

```ts
/** Grid units from the bin's left (x) and bottom (y) edge. Absent: not split. */
cuts?: { x: number[]; y: number[] }
```

### File format: 0.9.0 to 0.10.0

SVG import (#702, in review) takes the format from 0.8.0 to 0.9.0, so this takes the next version,
0.10.0. An app that reads 0.9.0 would accept the new field, since only `metadata` being an object is
checked (`src/shared/validation/project-validator.ts:334`), and then export one uncut bin. So the
version has to rise. Every file saved after that is 0.10.0, whether or not it has a split bin.

- **Files saved before this** open unchanged. The migration step changes only the version.
- **Bins already split** are separate bins with nothing linking them, and stay so.
- **Older apps**, from 1.17.1 up to and including the release with SVG import, refuse a 0.10.0 file
  and say to update. 1.17.0 and earlier only log a warning, so they would open a split bin as one
  uncut bin (from reading their code).
- **On open**, cuts that are off the grid, outside the bin or repeated are dropped.

## How everything else behaves

| Area                           | With an unreleased split                                                                                                                                     | Work needed                                                                                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Patterns**                   | Stay whole. Copies are worked out for the whole bin (`lib/pattern-pockets.ts:31`), then cut                                                                  | None on the canvas. Patterns of bins don't exist yet (`lib/pattern-settings.ts:166`); each copy would be split the same way                                                                                                                  |
| **Imported paths with holes**  | A path across a cut stays one pocket, and its holes stay standing. A piece that lies wholly inside a hole gets no pocket                                     | The cut must handle several outlines and both fill rules. #702 teaches Split this, and pieces should use the same code                                                                                                                       |
| **Dividers, hollow**           | A divider across a cut stays one. Each piece has four walls, as today                                                                                        | None: the builder trims dividers to the walls (`lib/bin-csg-builder.ts:438`). See question 6                                                                                                                                                 |
| **Labels**                     | Bins have no text labels, only names. Pieces are "Bin 1 (1 of 3)", and can't be renamed until released                                                       | Reuse `pieceNames` (`lib/split-bin.ts:194`)                                                                                                                                                                                                  |
| **Undo**                       | Each cut change is a step, and so is a release. Undoing a release brings back the one bin                                                                    | Only step names: a cut change would now read "Change Bin 1"                                                                                                                                                                                  |
| **Copy, paste**                | The copy is split too                                                                                                                                        | None (`lib/clipboard.ts:85`). Patterns still aren't copied (`hooks/useEditCommands.ts:110`), a separate gap                                                                                                                                  |
| **Resize**                     | Cuts stay where they are on the canvas, as pockets do. See question 3                                                                                        | Drop cuts left outside, in `lib/bin-update.ts:20` and the handle drag (`layout-engine/konva-engine.ts:894`), which must also shift them when the left or bottom edge moves                                                                   |
| **Turn**                       | Cuts turn with the bin                                                                                                                                       | `layout-engine/konva-engine.ts:1074` turns the size but would leave the cuts                                                                                                                                                                 |
| **Join**                       | See question 5                                                                                                                                               | Left alone, the Join dialog asks about "cuts" and shows raw JSON (`lib/join-bins.ts:101`)                                                                                                                                                    |
| **Arrange**                    | Moves as one block. See question 4                                                                                                                           | None                                                                                                                                                                                                                                         |
| **Preview, export**            | **File per bin** writes a file per piece. **One file** has the pieces side by side with a small gap, as today. **Export this bin…** checks all of its pieces | The largest part: results are stored per bin (`hooks/useBinBaker.ts:70`, `hooks/useExport.ts:105`) and must be stored per piece. **Export this bin…** passes one id (`components/EditContextMenu.tsx:279`)                                   |
| **One split bin and no other** | Its pieces can be checked, picked and exported one by one, as with several bins                                                                              | These controls appear only with more than one bin, and must count pieces: `hooks/useExport.ts:86` and `:89`, `components/Sidebar.tsx:368` and `:395`, `components/review/ReviewCanvas.tsx:458`                                               |
| **Lip guide**                  | Each piece shows its own dashed lip line in Design, since each is printed with a lip                                                                         | One line is drawn for the whole bin (`layout-engine/useBinArtwork.ts:56`)                                                                                                                                                                    |
| **Wall warnings**              | A pocket across a cut gives no warning at the cut, where it is meant to be open. One that stops too close to it does                                         | New logic: check a pocket against each piece it reaches, ignoring only the cuts it crosses. It is needed when pieces are built and in Design, which works out its own (`components/Sidebar.tsx:109`, `components/PropertiesSidebar.tsx:653`) |

## Release split

Release runs the code Split runs now, in one undo step, and makes the same bins and pocket parts. A
release that would pass the pocket limit is refused, as now (`lib/split-bin.ts:388`). Two things
are new:

- **Patterns are kept or unlocked, never lost.** A pattern whose copies all lie in one piece moves
  there whole. Any other is unlocked into separate pockets, which are then split, and a notice says
  so. For a pattern of patterns, only the levels that span pieces are unlocked.
- The pieces drop `cuts`, which they would otherwise copy from the bin (`lib/split-bin.ts:263`).

## What #676 becomes

The pattern rule above fixes #676, and today's Split can have it first, since Release will run the
same code. That is build step 1, and it is worth doing even if the rest of #683 is not. The unlock
itself is already written on branch `feat/pattern-break` (#699, for #101).

## What the prototype showed

The riskiest claim is that pieces cut at build time match the ones Split makes. If they don't, a
bin prints differently before and after Release. A throwaway branch, run on `main` and on the SVG
import branch (#702), built both versions and measured where they differ.

| Case                                                                                 | Difference per piece                                            |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Rectangle, turned rectangle, U shape, ellipse, and a triangle near two crossing cuts | 0.0001 mm³ or less                                              |
| Pocket ending 0.1 mm short of a cut, or right on it, with 1 mm clearance             | None                                                            |
| Path with a hole across a cut, both fill rules                                       | 0.03 mm³ or less                                                |
| Path with a whole piece inside its hole                                              | None                                                            |
| Pattern of 5 pockets over a cut                                                      | Today's split loses 23,612 mm³ of pockets from the second piece |
| The same pattern, unlocked and then split, as Release would                          | None                                                            |
| 1.2 mm dividers across a cut                                                         | 0.04 mm³                                                        |
| 5 mm divider lying along a cut                                                       | 1,127 mm³: today's split removes the divider (question 6)       |

- **Each pocket's outline must be cut at the cut before its clearance is added**, as Split does
  (`lib/split-bin.ts:348`), so both should share that code. Two shortcuts failed. Giving every piece
  the whole pocket cut 154 mm³ too much from the neighbor of a pocket ending 0.1 mm short. Leaving
  out pieces the outline doesn't reach fixed that, but still cut 139 mm³ too much where a hole or a
  notch has an edge 0.1 mm short of the cut. Both need a clearance larger than the tolerance: at the
  default clearance the solids matched.
- **Turn, join and release mishandle the field today**, as listed above. Paste and widening to the
  right already work.

Not tried: the canvas, Preview, export files, and resizing by the left or bottom handle.

## Build steps

One issue each, in this order. Nothing is lost along the way: Split makes separate bins until step
4 replaces it. Step 1 can be released on its own, and steps 2 to 4 together, so the file format
doesn't change before there is a reason to.

1. **Split keeps patterns and dividers.** The pattern rule, using the unlock from
   `feat/pattern-break`, and a divider along a cut kept as question 6 decides. Closes #676.
2. **Store cuts on a bin.** The field, format 0.10.0, checks and repair; resize, turn and join.
   Nothing visible. Updates `docs/PROJECT_SCHEMA.md`.
3. **Build and export pieces.** Outlines cut with Split's own code, results per piece, Preview rows,
   checkboxes and picking (also with one split bin), names, files, **Export this bin…**, and the wall
   check for pieces.
4. **Split keeps one bin, and Release split makes separate bins.** Both in one change. Cut lines,
   dragging, the cut list, lip guides, the bed mark, wall warnings in Design and undo names.
   Removes the split mode. Updates `docs/HELP.md`.

Steps 1, 3 and 4 extend the end-to-end tests. Baseplates (#601) can share the cut code.

## Questions for Mike

1. **Does Split always keep one bin?** Recommended: yes, with Release as a separate click. Asking
   at split time adds a question to every split.
2. **What happens on release to a pattern that spans pieces?** Recommended: it is unlocked into
   separate pockets, and a notice says so. The alternative is to refuse until it is unlocked by hand.
3. **Does a cut move when the bin is resized?** Recommended: no. It stays on its grid line, and
   goes if that is now outside the bin. The baseplate spec drops it too
   (`specs/014-baseplates/spec.md:152`).
4. **How does auto-arrange fit a split bin into the print bed?** Recommended: as one block, so one
   larger than the bed is left where it is. Release first to pack the pieces separately.
5. **What happens to cuts when bins are joined?** Recommended: they go, and a notice says so. The
   joined bin is a new size, so its cuts most likely need placing again.
6. **What about a thick divider lying along a cut?** Recommended: keep it, as thicker walls on both
   sides: about 1 mm more on each piece for a 5 mm divider. Today it is removed without a notice
   (#685). Split and Release must then keep it too (step 1), or a bin would print differently after
   Release.
