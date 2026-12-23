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

In a prototype, pockets cut this way matched today's split, and the pattern copies that today's
split loses were there ([details](#what-the-prototype-showed)).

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

### File format: 0.8.0 to 0.9.0

Today's app would accept the new field, since it checks only that `metadata` is an object
(`src/shared/validation/project-validator.ts:334`), and then export one uncut bin. So the version
has to rise, and older apps then refuse the file and say to update.

- **Files saved today** open unchanged. The migration step changes only the version.
- **Bins already split** are separate bins with nothing linking them, and stay so.
- **On open**, cuts that are off the grid, outside the bin or repeated are dropped.

## How everything else behaves

| Area                 | With an unreleased split                                                                                       | Work needed                                                                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Patterns**         | Stay whole. Copies are worked out for the whole bin (`lib/pattern-pockets.ts:31`), then cut                    | None on the canvas. Patterns of bins don't exist yet (`lib/pattern-settings.ts:166`); each copy would be split the same way                                                |
| **Dividers, hollow** | A divider across a cut stays one. Each piece has four walls, as today                                          | None: the builder trims dividers to the walls (`lib/bin-csg-builder.ts:438`). See question 6                                                                               |
| **Labels**           | Bins have no text labels, only names. Pieces are "Bin 1 (1 of 3)", and can't be renamed until released         | Reuse `pieceNames` (`lib/split-bin.ts:194`)                                                                                                                                |
| **Undo**             | Each cut change is a step, and so is a release. Undoing a release brings back the one bin                      | Only step names: a cut change would now read "Change Bin 1"                                                                                                                |
| **Copy, paste**      | The copy is split too                                                                                          | None (`lib/clipboard.ts:85`). Patterns still aren't copied (`hooks/useEditCommands.ts:110`), a separate gap                                                                |
| **Resize**           | Cuts stay where they are on the canvas, as pockets do. See question 3                                          | Drop cuts left outside, in `lib/bin-update.ts:20` and the handle drag (`layout-engine/konva-engine.ts:894`), which must also shift them when the left or bottom edge moves |
| **Turn**             | Cuts turn with the bin                                                                                         | `layout-engine/konva-engine.ts:1074` turns the size but would leave the cuts                                                                                               |
| **Join**             | See question 5                                                                                                 | Left alone, the Join dialog asks about "cuts" and shows raw JSON (`lib/join-bins.ts:101`)                                                                                  |
| **Arrange**          | Moves as one block. See question 4                                                                             | None                                                                                                                                                                       |
| **Export**           | **File per bin** writes a file per piece. **One file** has the pieces side by side with a small gap, as today  | The largest part: results are stored per bin (`hooks/useBinBaker.ts:70`, `hooks/useExport.ts:105`) and must be stored per piece                                            |
| **Wall warnings**    | A pocket across a cut gives no warning at the cut, where it is meant to be open. One that stops too close does | Today both parts of a cut pocket are warned about                                                                                                                          |

## Release split

Release makes the same bins and pocket parts as Split does now, with the same code, in one undo
step. A release that would pass the pocket limit is refused, as now (`lib/split-bin.ts:388`). Two
things are new:

- **Patterns are kept or broken up, never lost.** A pattern whose copies all lie in one piece moves
  there whole. Any other becomes separate pockets, which are then split, and a notice says so.
- The pieces drop `cuts`, which they would otherwise copy from the bin (`lib/split-bin.ts:263`).

## What #676 becomes

Splitting stops touching patterns, so most of #676 goes away. What is left is the pattern rule for
Release above, built in step 4, which closes #676. Breaking up a pattern is also what #101 needs,
so the two should share code. If #683 is not built, #676 needs the same rule in Split.

## What the prototype showed

The riskiest claim is that pieces cut at build time match the ones Split makes. A throwaway branch
gave each piece the whole bin's pockets, built both versions, and measured where they differ.

| Case                                                                 | Difference per piece                                            |
| -------------------------------------------------------------------- | --------------------------------------------------------------- |
| Rectangle, turned rectangle, U shape, ellipse over two crossing cuts | 0.0001 mm³ or less                                              |
| Pattern of 5 pockets over a cut                                      | Today's split loses 23,612 mm³ of pockets from the second piece |
| The same pattern, broken up and then split, as Release would         | None                                                            |
| 1.2 mm dividers across a cut                                         | 0.04 mm³                                                        |
| 5 mm divider lying along a cut                                       | 1,127 mm³: today's split removes the divider (question 6)       |

- **No outline has to be cut.** Subtracting the whole pocket from the smaller solid cuts it.
- **Pockets must be sorted into pieces first.** Otherwise pockets in the other pieces give false
  thin-wall warnings. Sorting also saves time: with 1,000 pockets, three pieces took 1.4 s sorted,
  2.0 s unsorted, and the whole bin 1.9 s (one run on a laptop).
- **Turn, join and release mishandle the field today**, as listed above. Paste and widening to the
  right already work.

Not tried: the canvas, Preview, export files, and resizing by the left or bottom handle.

## Build steps

One issue each, in this order, shipped in one release.

1. **Store cuts on a bin.** The field, format 0.9.0, checks and repair; resize, turn and join.
   Nothing visible. Updates `docs/PROJECT_SCHEMA.md`.
2. **Build and export pieces.** Results per piece, Preview rows, names, files, wall warnings.
3. **Split keeps one bin.** Split and Place cuts write the cuts; lines, dragging, the cut list, the
   bed mark and undo names. Removes the split mode. Updates `docs/HELP.md`.
4. **Release split.** The command, and patterns kept or broken up. Closes #676.

Steps 2 to 4 each extend the end-to-end tests. Baseplates (#601) can share the cut code.

## Questions for Mike

1. **Does Split always keep one bin?** Recommended: yes, with Release as a separate click. Asking
   at split time adds a question to every split.
2. **What happens on release to a pattern that spans pieces?** Recommended: it becomes separate
   pockets, and a notice says so. The alternative is to refuse until it is broken up by hand.
3. **Does a cut move when the bin is resized?** Recommended: no. It stays on its grid line, and
   goes if that is now outside the bin. The baseplate spec drops it too
   (`specs/014-baseplates/spec.md:152`).
4. **How does auto-arrange fit a split bin into the print bed?** Recommended: as one block, so one
   larger than the bed is left where it is. Release first to pack the pieces separately.
5. **What happens to cuts when bins are joined?** Recommended: they go, and a notice says so. The
   joined bin is a new size, so its cuts most likely need placing again.
6. **What about a thick divider lying along a cut?** Recommended: keep it, as thicker walls on both
   sides: about 1 mm more on each piece for a 5 mm divider. Today it is removed without a notice
   (#685). Release would have to match.
