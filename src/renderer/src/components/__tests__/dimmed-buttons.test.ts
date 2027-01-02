import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * A control that can be dimmed says what turns it back on, on itself or beside itself, and a
 * button stays where the keyboard reaches it (`unst:ui-copy`, Dimmed controls). `ReasonedButton`
 * (`components/ui/reasoned-button.tsx`) is the one part that does it for a button.
 *
 * This reads the source under `components/` and fails on:
 * - `disabled` or `aria-disabled` written on anything but a field (`FIELDS`),
 * - either of them written in an object, which is how they reach an element through a spread,
 * - a spread on a button (`BUTTONS`), which can carry anything,
 * - a `title` on a button, which never shows for the keyboard,
 * unless `ALLOWED` lists it, as many times as it is there. It can't see what a spread on any
 * other element carries, or what a component does with a prop of another name.
 */

const root = resolve(__dirname, '../../../../..')
const DIR = 'src/renderer/src/components'

/**
 * Fields and lists to pick from, the browser's and the app's own. A field keeps `disabled`, and
 * the help line is beside it where it is used.
 */
const FIELDS = ['input', 'textarea', 'select', 'option', 'Input', 'NumericInput', 'Switch']

/** The tags that draw a button. */
const BUTTONS = ['button', 'Button', 'ReasonedButton', 'ToggleGroupItem']

/** What `tag` is for `disabled` or `aria-disabled` written in an object, not on an element. */
const IN_OBJECT = '{}'
/** What `attribute` is for a spread. */
const SPREAD = '{...}'

interface Found {
  /** The file, from `components/`, with `/` between its parts. */
  file: string
  tag: string
  attribute: string
  line: number
}

interface Allowed {
  file: string
  tag: string
  attribute: string
  /** How many times the file has it. One more or one fewer fails. */
  count: number
  why: string
}

const FIELD_GROUP = 'a group of fields, which hands `disabled` on to them'
const MENU = 'menu items, which Radix dims. What they say about it is #853 and #854’s'
const MENU_REASON = 'menu items that give their reason (`ReasonedMenuItem`)'
const CHOICE =
  'one choice among a few, which is a field: it keeps `disabled`, with the help line beside it'

/** What stays as it is, each with how many and why. */
const ALLOWED: readonly Allowed[] = [
  {
    file: 'ui/reasoned-button.tsx',
    tag: IN_OBJECT,
    attribute: 'aria-disabled',
    count: 1,
    why: 'the part itself'
  },
  { file: 'ui/reasoned-button.tsx', tag: 'button', attribute: SPREAD, count: 1, why: 'the part itself' }, // prettier-ignore
  { file: 'ui/reasoned-button.tsx', tag: 'Button', attribute: SPREAD, count: 1, why: 'the part itself' }, // prettier-ignore
  {
    file: 'ui/numeric-input.tsx',
    tag: 'button',
    attribute: 'disabled',
    count: 1,
    why: 'a number field’s value, which is a button until it is typed in, so a field'
  },
  { file: 'properties/DrawerAlignment.tsx', tag: 'ToggleGroup', attribute: 'disabled', count: 1, why: CHOICE }, // prettier-ignore
  { file: 'properties/EdgeFields.tsx', tag: 'ToggleGroup', attribute: 'disabled', count: 1, why: CHOICE }, // prettier-ignore
  {
    file: 'properties/FieldGroup.tsx',
    tag: 'fieldset',
    attribute: 'disabled',
    count: 1,
    why: 'the fields of a kind the selection only partly is, with the note that says so above them'
  },
  { file: 'properties/BinProperties.tsx', tag: 'BinFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/MixedProperties.tsx', tag: 'BinFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/MixedProperties.tsx', tag: 'ShapeFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/ShapeProperties.tsx', tag: 'ShapeFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/ShapeFields.tsx', tag: 'PositionFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/ShapeFields.tsx', tag: 'ShapeSizeFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/ShapeFields.tsx', tag: 'DepthFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/ShapeFields.tsx', tag: 'EdgeFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  { file: 'properties/ShapeFields.tsx', tag: 'DividerFields', attribute: 'disabled', count: 1, why: FIELD_GROUP }, // prettier-ignore
  {
    file: 'ShapeSizeFields.tsx',
    tag: IN_OBJECT,
    attribute: 'disabled',
    count: 1,
    why: 'what the corner radius field is given, which is a field'
  },
  {
    file: 'settings/GridfinitySettings.tsx',
    tag: 'LimitedInput',
    attribute: 'disabled',
    count: 1,
    why: 'the base unit, a field, with its help line'
  },
  {
    file: 'settings/NewProjectDialog.tsx',
    tag: 'Checkbox',
    attribute: 'disabled',
    count: 1,
    why: 'Fill with a baseplate, a field: the line under it says what turns it back on'
  },
  {
    file: 'ExportMenu.tsx',
    tag: 'Button',
    attribute: 'disabled',
    count: 1,
    why: 'busy while an export runs, with its progress beside it: not dimmed, and no reason'
  },
  {
    file: 'PlatesPanel.tsx',
    tag: 'ToggleGroupItem',
    attribute: 'aria-disabled',
    count: 1,
    why: 'one side of a switch, which keeps its place for the keyboard, with its reason under it'
  },
  { file: 'Navbar.tsx', tag: 'MenubarItem', attribute: 'disabled', count: 18, why: MENU },
  { file: 'Navbar.tsx', tag: 'MenubarSubTrigger', attribute: 'disabled', count: 1, why: MENU },
  { file: 'Navbar.tsx', tag: 'ReasonedMenuItem', attribute: 'disabled', count: 3, why: MENU_REASON }, // prettier-ignore
  { file: 'EditContextMenu.tsx', tag: 'ContextMenuItem', attribute: 'disabled', count: 11, why: MENU }, // prettier-ignore
  { file: 'EditContextMenu.tsx', tag: 'ReasonedMenuItem', attribute: 'disabled', count: 5, why: MENU_REASON }, // prettier-ignore
  { file: 'ToolRail.tsx', tag: 'ReasonedMenuItem', attribute: 'disabled', count: 1, why: MENU_REASON }, // prettier-ignore
  { file: 'ReasonedMenuItem.tsx', tag: 'Item', attribute: 'disabled', count: 1, why: 'that part itself' }, // prettier-ignore
  { file: 'ReasonedMenuItem.tsx', tag: 'Item', attribute: 'aria-disabled', count: 1, why: 'that part itself' }, // prettier-ignore
  {
    file: 'EditContextMenu.tsx',
    tag: 'ContextMenuTrigger',
    attribute: 'disabled',
    count: 1,
    why: 'not a control: whether a right-click opens the menu at all'
  },
  {
    file: 'Viewport.tsx',
    tag: 'EditContextMenu',
    attribute: 'disabled',
    count: 1,
    why: 'not a control: right-clicks are left alone while a drawing tool is in use'
  }
]

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

const DIMS = ['disabled', 'aria-disabled']

/** Everything in a file's source that this test is about. */
function readSource(file: string, text: string): Found[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: Found[] = []
  const add = (node: ts.Node, tag: string, attribute: string): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
    found.push({ file, tag, attribute, line })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source)
      for (const property of node.attributes.properties) {
        if (ts.isJsxSpreadAttribute(property)) {
          if (BUTTONS.includes(tag)) add(property, tag, SPREAD)
          continue
        }
        const attribute = property.name.getText(source)
        if (DIMS.includes(attribute) && !FIELDS.includes(tag)) add(property, tag, attribute)
        if (attribute === 'title' && BUTTONS.includes(tag)) add(property, tag, attribute)
      }
    }
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const name = node.name
      const key = ts.isStringLiteral(name) ? name.text : name.getText(source)
      if (DIMS.includes(key)) add(node, IN_OBJECT, key)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

const keyOf = (one: { file: string; tag: string; attribute: string }): string =>
  `${one.file}  <${one.tag}>  ${one.attribute}`

const dir = join(root, DIR)
const found = sourceFiles(dir).flatMap((path) =>
  readSource(relative(dir, path).split(sep).join('/'), readFileSync(path, 'utf8'))
)

describe('the controls in the source', () => {
  it('are read with what they carry', () => {
    const source = `
      const a = <Button disabled={!ready} onClick={run}>Run</Button>
      const b = <button type="button" title="Close" aria-disabled={off ? true : undefined} />
      const c = <ToggleGroup disabled><ToggleGroupItem value="bed">Print bed</ToggleGroupItem></ToggleGroup>
      const d = <ReasonedButton name="Run" reason={why} title={why}>Run</ReasonedButton>
      const e = <fieldset disabled={locked}><SidebarSection title="Bins" /></fieldset>
      const f = <NumericInput disabled={locked} />
      const g = <Button {...rest} variant="outline">Run</Button>
      const h = { disabled: !ready, 'aria-disabled': true }
      const i = <div {...h} title="Box"><input disabled /><MenubarItem disabled>Save</MenubarItem></div>
      function J({ disabled }: { disabled: boolean }) { return <Fields disabled={disabled} /> }
      const k = { disabled }
    `
    expect(readSource('x.tsx', source).map(({ line, ...rest }) => [line - 1, keyOf(rest)])).toEqual([
      [1, 'x.tsx  <Button>  disabled'],
      [2, 'x.tsx  <button>  title'],
      [2, 'x.tsx  <button>  aria-disabled'],
      [3, 'x.tsx  <ToggleGroup>  disabled'],
      [4, 'x.tsx  <ReasonedButton>  title'],
      [5, 'x.tsx  <fieldset>  disabled'],
      [7, 'x.tsx  <Button>  {...}'],
      [8, 'x.tsx  <{}>  disabled'],
      [8, 'x.tsx  <{}>  aria-disabled'],
      [9, 'x.tsx  <MenubarItem>  disabled'],
      [10, 'x.tsx  <Fields>  disabled'],
      [11, 'x.tsx  <{}>  disabled']
    ]) // prettier-ignore
  })

  it('lists each thing that stays once, with why', () => {
    const keys = ALLOWED.map(keyOf)
    expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([])
    for (const { why, count } of ALLOWED) {
      expect(why).not.toBe('')
      expect(count).toBeGreaterThan(0)
    }
  })

  it('are dimmed by hand only where the list says, and as many times', () => {
    const lines = new Map<string, number[]>()
    for (const one of found) lines.set(keyOf(one), [...(lines.get(keyOf(one)) ?? []), one.line])
    const listed = new Map(ALLOWED.map((one) => [keyOf(one), one.count]))
    const wrong = [...new Set([...lines.keys(), ...listed.keys()])]
      .filter((key) => (lines.get(key)?.length ?? 0) !== (listed.get(key) ?? 0))
      .map((key) => `${key}  listed ${listed.get(key) ?? 0}, at lines ${lines.get(key)?.join(', ') ?? 'none'}`) // prettier-ignore
    expect(
      wrong,
      'Use `ReasonedButton` for a button that can be dimmed, or to show the name or keys of one. A field keeps `disabled`, with a help line. For anything else that has to stay, list it in ALLOWED with how many and why, and take off what has gone.'
    ).toEqual([])
  })
})
