import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * The window says "space" for what the project has to fit in (decision 10 of
 * `docs/design/app-structure.md`), and the code and the project file say `drawer`. So the word
 * may be in the source as a name and never as words for a person: this reads every text the
 * source holds and fails on one that says "drawer" in words.
 *
 * The view of what will be printed is "Print", and was "Preview" before (decision 13). No text may
 * call it that, nor may the user guide or the page on the project file.
 */

const root = resolve(__dirname, '../../..')

/** Where the texts a person can meet are written: the window, what all processes share, and main. */
const DIRS = ['src/renderer/src', 'src/shared', 'src/main']

/**
 * Texts that say "drawer" in words and stay, each with why. `text` is all of the text, and
 * `file` is where it is.
 */
const ALLOWED: ReadonlyArray<{ file: string; text: string; why: string }> = [
  {
    file: 'src/shared/baseplates.ts',
    text: 'drawer must be an object',
    why: 'the validator names the wrong field of the project file, which is `drawer`'
  },
  {
    file: 'src/renderer/src/components/settings/NewProjectDialog.tsx',
    text: 'What the bins have to fit in: a drawer, a shelf or a box.',
    why: 'New project says what a space is by its examples, as the plan’s Words table has it'
  },
  {
    file: 'src/renderer/src/lib/example-projects.ts',
    text: 'Desk drawer',
    why: 'the example’s name, as phase 2 draws it: it names the thing, and its inside is the space'
  }
]

/** The same, for texts that say "preview" in words. */
const PREVIEW_ALLOWED: typeof ALLOWED = [
  {
    file: 'src/renderer/src/components/AboutDialog.tsx',
    text: 'Design Gridfinity bins with custom pockets, preview them in 3D, and export them for printing.',
    why: 'a verb, and not the name of the view'
  }
]

/** What a person reads that is not in the source, and calls the view by its name. */
const PAGES = ['docs/HELP.md', 'docs/PROJECT_SCHEMA.md']

interface SourceText {
  /** The file, from the root of the repository, with `/` between its parts. */
  file: string
  line: number
  text: string
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !/\.(d|test)\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/**
 * Every string, template string and text between JSX tags in a file. A template string is one
 * text, with `${…}` where a value goes, so that it is read as the sentence it makes. Comments
 * are not texts.
 */
function textsIn(path: string): SourceText[] {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  const file = relative(root, path).split(sep).join('/')
  const found: SourceText[] = []
  const add = (node: ts.Node, text: string): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
    found.push({ file, line, text: text.trim() })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      add(node, node.text)
    } else if (ts.isTemplateExpression(node)) {
      add(
        node,
        node.head.text + node.templateSpans.map((span) => `\${…}${span.literal.text}`).join('')
      )
    } else if (ts.isJsxText(node) && !node.containsOnlyTriviaWhiteSpaces) {
      add(node, node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/**
 * Whether a text that has "drawer" in it says it in words: it has a space, or the word on its
 * own with a capital, as a label has ("Drawer"). A name does neither: `drawer`,
 * `drawerScrewHoles`, `__drawer__`, `drawerChanged`, `./DrawerProperties`.
 */
function saysDrawerInWords(text: string): boolean {
  return /drawer/i.test(text) && (/\s/.test(text) || /\bDrawers?\b/.test(text))
}

/** The same rule for "preview": `@/lib/preview-pick` is a name, "Empty preview" is words. */
function saysPreviewInWords(text: string): boolean {
  return /preview/i.test(text) && (/\s/.test(text) || /\bPreviews?\b/.test(text))
}

const texts = DIRS.flatMap((dir) => sourceFiles(join(root, dir))).flatMap(textsIn)
const isIn = (allowed: typeof ALLOWED, one: SourceText): boolean =>
  // A text between tags can run over lines.
  allowed.some(({ file, text }) => file === one.file && text === one.text.replace(/\s+/g, ' '))

describe('the words in the source', () => {
  it('are read from strings, template strings and JSX text', () => {
    const has = (file: string, text: string): boolean =>
      texts.some((one) => one.file === file && one.text === text)

    expect(has('src/shared/names.ts', 'Space properties')).toBe(true)
    expect(has('src/renderer/src/components/left-panel/SpaceSection.tsx', 'No size set')).toBe(true)
    expect(
      has(
        'src/renderer/src/lib/drawer.ts',
        'No ${…} mm cell fits in the space. Make the space larger or its clearance smaller.'
      )
    ).toBe(true)
    // The names the code keeps are read too, and pass by the rule.
    expect(has('src/shared/baseplate-features.ts', 'drawerScrewHoles')).toBe(true)
  })

  it('tells a name from words', () => {
    const names = ['drawer', 'drawerScrewHoles', '__drawer__', 'drawerChanged', '@/lib/drawer']
    const paths = ['./properties/DrawerProperties', '../hooks/useDrawerAlign']
    expect([...names, ...paths].filter(saysDrawerInWords)).toEqual([])

    const words = ['Drawer', 'Drawers', 'Fill drawer', 'Drawer:', 'in the ${…} drawer', 'No drawer']
    expect(words.filter((text) => !saysDrawerInWords(text))).toEqual([])
  })

  it('tells the name of a module from “preview” in words', () => {
    const names = ['@/lib/preview-pick', 'divider-preview', './PreviewPick']
    expect(names.filter(saysPreviewInWords)).toEqual([])

    const words = ['Preview', 'Previews', 'Empty preview', '3D preview', '2 more in Preview.']
    expect(words.filter((text) => !saysPreviewInWords(text))).toEqual([])
  })

  it('say “drawer” nowhere a person reads it', () => {
    const said = texts
      .filter((one) => saysDrawerInWords(one.text) && !isIn(ALLOWED, one))
      .map(({ file, line, text }) => `${file}:${line}: ${text}`)

    expect(said).toEqual([])
  })

  it('call the view of what will be printed Print, and nowhere Preview', () => {
    const said = texts
      .filter((one) => saysPreviewInWords(one.text) && !isIn(PREVIEW_ALLOWED, one))
      .map(({ file, line, text }) => `${file}:${line}: ${text}`)
    const pages = PAGES.filter((page) =>
      /\bPreview\b|#preview/.test(readFileSync(join(root, page), 'utf8'))
    )

    expect(said).toEqual([])
    expect(pages).toEqual([])
  })

  it('still have each text that is allowed to say it', () => {
    const gone = [...ALLOWED, ...PREVIEW_ALLOWED].filter(
      (allowed) => !texts.some((one) => isIn([allowed], one))
    )

    expect(gone).toEqual([])
  })
})
