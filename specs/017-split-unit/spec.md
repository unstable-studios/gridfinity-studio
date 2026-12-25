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

### File format: 0.12.0 to 0.13.0

SVG import (#702) took the format from 0.8.0 to 0.9.0, pocket edges (#502) to 0.10.0 and baseplates
(#601) to 0.12.0, so this takes the next version, 0.13.0. An app that reads 0.12.0 would accept the
new field, since only `metadata` being an object is checked
(`src/shared/validation/project-validator.ts`), and then export one uncut bin. So the version has to
rise. Every file saved after that is 0.13.0, whether or not it has a split bin.

- **Files saved before this** open unchanged. The migration step changes only the version.
- **Bins already split** are separate bins with nothing linking them, and stay so.
- **Older apps**, from 1.17.1 up to and including the release with baseplates, refuse a 0.13.0 file
  and say to update. 1.17.0 and earlier only log a warning, so they would open a split bin as one
  uncut bin (from reading their code).
- **On open**, cuts that are off the grid, outside the bin or repeated are dropped.

## How everything else behaves

| Area                           | With an unreleased split                                                                                                                                     | Work needed                                                                                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Patterns**                   | Stay whole. Copies are worked out for the whole bin (`lib/pattern-pockets.ts:31`), then cut                                                                  | None on the canvas. Patterns of bins don't exist yet (`lib/pattern-settings.ts:166`); each copy would be split the same way                                                                                                                  |
| **Imported paths with holes**  | A path across a cut stays one pocket, and its holes stay standing. A piece that lies wholly inside a hole gets no pocket                                     | The cut must handle several outlines and both fill rules. #702 taught Split this, and pieces should use the same code                                                                                                                        |
| **Dividers, hollow**           | A divider across a cut stays one on the canvas. Each piece has four walls, as today, so one on or near a cut is partly hidden in them                        | A rule for what each piece keeps, shared by build and Release: see [Dividers near a cut](#dividers-near-a-cut) and question 6                                                                                                                |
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
release that would pass the pocket limit is refused, as now (`lib/split-bin.ts:388`). Three
things are new:

- **Patterns are kept or unlocked, never lost.** A pattern whose copies all lie in one piece moves
  there whole. Any other is unlocked into separate pockets, which are then split, and a notice says
  so. For a pattern of patterns, only the levels that span pieces are unlocked.
- **Dividers near a cut** keep the part that shows in each piece, by the rule below.
- The pieces drop `cuts`, which they would otherwise copy from the bin (`lib/split-bin.ts:263`).

### Dividers near a cut

Split goes by a divider's center line, so a thick one on or near a cut loses the part that shows in
the next piece, or disappears. The rule goes by its thickness instead. One function works out each
piece's dividers, for Preview, export and Release, so all three agree:

- A piece that the center line runs through for 2 mm or more keeps that stretch at full thickness.
- Any other piece that the divider's straight sides reach into gets a thicker wall there, as deep as
  the divider reaches past the wall's inner face (the average, for one at an angle). Under 0.4 mm is
  left out, since the thinnest divider is 0.8 mm and half of it is hidden in the wall.
- Rounded ends don't count, so a divider that stops at a cut adds nothing to the next piece.

The thicker wall is stored as a divider whose line lies on the wall's inner face, twice as thick as
the depth that shows. The engine moves a line inside the walls (`fitDivider`,
`layout-engine/konva-engine.ts:2254`), and leaves one there alone. If a divider keeps no part in any
piece, a notice names it (#708).

## What #676 becomes

The pattern rule above fixes #676, and today's Split can have it first, since Release will run the
same code. That is build step 1, and it is worth doing even if the rest of #683 is not. The unlock
itself is already written on branch `feat/pattern-break` (#699, for #101).

## What the prototype showed

The riskiest claim is that pieces cut at build time match the ones Split makes. If they don't, a
bin prints differently before and after Release. A throwaway branch, run on `main` and on the SVG
import branch (#702), built both versions and measured where they differ.

| Case, before and after Release                                                       | Difference per piece                                                |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Rectangle, turned rectangle, U shape, ellipse, and a triangle near two crossing cuts | 0.0001 mm³ or less                                                  |
| Pocket ending 0.1 mm short of a cut, or right on it, with 1 mm clearance             | None                                                                |
| Path with a hole across a cut, both fill rules                                       | 0.03 mm³ or less                                                    |
| Path with a whole piece inside its hole                                              | None                                                                |
| Pattern of 5 pockets over a cut                                                      | Today's split loses 23,612 mm³ of pockets from the second piece     |
| The same pattern, unlocked and then split, as Release would                          | None                                                                |
| 5 mm or 10 mm divider on a cut                                                       | None with the rule above. Today's split removes 1,127 or 4,131 mm³  |
| 10 mm divider 3 mm from a cut                                                        | None with the rule. Today's split takes 574 mm³ from the next piece |
| 5 mm divider 1 mm from a cut                                                         | None with the rule. Today's split takes 2,306 and 50 mm³            |
| 15 other divider cases: thin, short, angled, crossing cuts, and joined to another    | None with the rule                                                  |

- **Each pocket's outline must be cut at the cut before its clearance is added**, as Split does
  (`lib/split-bin.ts:348`), so both should share that code. Two shortcuts failed. Giving every piece
  the whole pocket cut 154 mm³ too much from the neighbor of a pocket ending 0.1 mm short. Leaving
  out pieces the outline doesn't reach fixed that, but still cut 139 mm³ too much where a hole or a
  notch has an edge 0.1 mm short of the cut. Both need a clearance larger than the tolerance: at the
  default clearance the solids matched.
- **Dividers match, to under 0.01 mm³, because both sides use the same rule.** The released ones were
  read back from the engine, after it had fitted them to the walls.
  The rule can still differ from the drawing: the 50 mm³ above is a 0.05 mm sliver it leaves out,
  and a 10 mm divider crossing a cut at 5° loses a 1,779 mm³ wedge from each piece, as it does today.
- **Turn, join and release mishandle the field today**, as listed above. Paste and widening to the
  right already work.

Not tried: the canvas, Preview, export files, and resizing by the left or bottom handle.

## Build steps

One issue each, in this order. Every step can be released on its own: Split makes separate bins until
step 4 replaces it, and no file can hold a cut before then.

1. **Split keeps patterns and dividers.** The pattern rule, using the unlock from
   `feat/pattern-break`, and the divider rule. It can start once questions 2 and 6 are answered.
   Closes #676.
2. **Handle cuts on a bin.** The field, with checks and repair on open; resize, turn and join.
   Nothing visible, and the format stays 0.12.0, so this build refuses a later file with cuts instead
   of exporting one uncut bin.
3. **Build and export pieces.** Outlines and dividers cut with the code Split uses, results per
   piece, Preview rows, checkboxes and picking (also with one split bin), names, files, **Export this
   bin…**, and the wall check for pieces.
4. **Split keeps one bin, and Release split makes separate bins.** Both in one change, with format
   0.13.0 and its migration. Cut lines, dragging, the cut list, lip guides, the bed mark, wall
   warnings in Design and undo names. Removes the split mode. Updates `docs/HELP.md` and
   `docs/PROJECT_SCHEMA.md`.

Steps 1, 3 and 4 extend the end-to-end tests. Baseplates (#601) can share the cut code.

## Questions for Mike

Worded as on #683. "Yes" is the recommended answer to all six.

1. **Should Split always keep the bin as one, with a separate Release split button for separate
   bins?** If no, every split asks which you want.
2. **When you release a split, a pattern that runs across pieces can't stay a pattern. Turn it into
   separate pockets and tell you?** If no, you have to unlock the pattern yourself before you can
   release.
3. **When you resize a split bin, should the cuts stay where they are, like the pockets do?** Any
   that end up outside are dropped, as in the baseplate spec (`specs/014-baseplates/spec.md:152`). If
   no, the cuts move with the bin and may run through different pockets.
4. **Should auto-arrange treat a split bin as one block?** One bigger than the bed stays put until
   you release it. If no, one bin has to be drawn in several places.
5. **When you join a split bin to another bin, should its cuts go?** A notice says so. If no, the old
   cuts carry over to a bin of a different size.
6. **When a thick divider lies on or close to a cut, should each piece keep the part that shows
   inside it, as a thicker wall?** That is about 1 mm more on each piece for a 5 mm divider right on
   the cut. Parts under 0.4 mm are left out. If no, that part disappears from the print, as it does
   today, and needs a notice.
