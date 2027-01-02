# Gridfinity Studio

A desktop app for planning [Gridfinity](https://gridfinity.xyz) storage for a whole space: a drawer, a shelf or a box. Set the size of the space, fit baseplates to it, lay out bins, draw the pockets your things need, check the result in 3D, and export it for printing.

Runs on macOS, Windows and Linux.

![Design: the Desk drawer example. The outline on the left lists its space, its baseplate and five bins with their pockets. The canvas shows them inside the space, and the selected bin's properties are on the right](docs/images/design.png)

![Print: the same project in 3D, with the five bins on the baseplate and their pockets cut. The panel on the left has the printer, Layout and Plates, and what to export](docs/images/print.png)

## What it does

- **A space.** Give a project the width and depth of what it has to fit in. The space is outlined on the canvas, behind everything planned in it.
- **Baseplates.** Fill the space with the largest baseplate that fits, or add baseplates by size. Pad them to the space, and add magnet and screw holes.
- **Bins on a grid.** Add bins by size or draw them on the canvas. Bins snap to the grid and can't overlap.
- **Pockets.** Draw rectangles, ellipses and polygons inside a bin, or import an SVG. Each one is cut into the bin to its own depth.
- **Patterns and dividers.** Repeat a pocket along X, Y or both. Split a hollow bin with dividers.
- **A library.** Pockets sized for batteries, bits, memory cards and plugs. Add one, a grid of them, or as many as fill the bin.
- **One outline.** The left panel lists the whole project: the space, the baseplates, and each bin with what is in it.
- **3D preview.** See the finished bins and baseplates, with the stacking lip, feet, and magnet and screw holes.
- **Print plates.** Choose a printer to see what you print laid out on its bed, on as many plates as it takes. Split a bin that is too big for the bed into pieces that fit, or along cuts you place.
- **Export.** Save 3MF or STL: every bin and baseplate or only the ones you check, in one file, one file per item, or one file per print plate.
- **Projects.** Work is saved as a `.gfstudio` file, with undo, redo, cut, copy and paste.
- **Examples.** Five example projects open from the welcome screen and from File > New from example: a desk drawer, a battery tray, a socket tray, a divided tray and a tool tray.

## Install

Download the latest version from [Releases](https://github.com/unstable-studios/gridfinity-studio/releases/latest).

| Platform | File                                    | Notes                                                  |
| -------- | --------------------------------------- | ------------------------------------------------------ |
| macOS    | `gridfinity-studio-<version>.dmg`       | Apple silicon. Signed and notarized.                   |
| Windows  | `gridfinity-studio-<version>-setup.exe` | Not code signed, so Windows may ask before running it. |
| Linux    | `.AppImage`, `.deb` or `.snap`          | x64.                                                   |

The app checks for updates when it starts and every hour, and offers to restart when one is ready. **Help > Check for updates** checks at once. The snap does not update itself: install a new one from Releases.

## Using it

[docs/HELP.md](docs/HELP.md) is the user guide. The app shows the same text under **Help > User guide**.

## Build from source

You need [pnpm](https://pnpm.io), which installs the right Node version for the project, and a GitHub token.

The UI library is published on GitHub Packages, which asks for a token even for public packages. Create a [personal access token (classic)](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#authenticating-to-github-packages) with the `read:packages` scope and add this line to `~/.npmrc`:

```ini
//npm.pkg.github.com/:_authToken=YOUR_TOKEN
```

Then:

```bash
pnpm install
```

```bash
pnpm dev
```

Before sending a change, run the full check. It runs the typecheck, lint and unit tests, then builds the app and drives it with Playwright.

```bash
pnpm verify
```

To package an installer for your platform, run `pnpm build:mac`, `pnpm build:win` or `pnpm build:linux`.

[CLAUDE.md](CLAUDE.md) describes the architecture, and [docs/PROJECT_SCHEMA.md](docs/PROJECT_SCHEMA.md) the project file format.

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org), checked in CI: `type(scope): subject`. [CONTRIBUTING.md](CONTRIBUTING.md) has the details. Open pull requests against `main`.

## License

[MIT](LICENSE)

**Help > About Gridfinity Studio** lists the open-source packages the app is built with and their licenses.

The app includes the [Inter](src/renderer/public/fonts/Inter-LICENSE.txt) and [JetBrains Mono](src/renderer/public/fonts/JetBrainsMono-LICENSE.txt) fonts, each under the SIL Open Font License 1.1.
