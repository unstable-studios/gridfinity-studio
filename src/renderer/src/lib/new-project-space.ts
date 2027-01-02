/**
 * The space a new project starts with when New project is given its size, and the baseplate
 * "Fill with a baseplate" adds to it. Both are what the window makes later, asked for earlier:
 * the space Set size adds, at the size typed, and the one baseplate Fill space adds to it. So
 * they are planned with the functions those go by (`newDrawer`, `planFill`, `plainBaseplate`,
 * `gridOriginFor`), and with no engine: on the Welcome screen there is none yet, and a project
 * that starts with them has no undo step for them.
 */
import type { DrawerData } from '../../../shared/baseplates'
import { numberText } from '../../../shared/file-limits'
import type { LayoutSnapshotData } from '../../../shared/types/project'
import { plainBaseplate } from './baseplates'
import { gridOriginFor, newDrawer, planFill } from './drawer'
import type { DrawerAlign } from './drawer'
import type { NewBin } from './new-bin'

/** What New project was told about the space. */
export interface NewSpace {
  /** Its inside, in mm. */
  width: number
  depth: number
  /** Whether it starts with the baseplate Fill space would add. */
  fill: boolean
  /** Where that baseplate goes in it: the alignment Fill space goes by. */
  align: DrawerAlign
}

export interface SpacePlan {
  /** The space, as the project file holds it. */
  drawer: DrawerData
  /** The baseplate Fill space adds to it, or null when not one cell fits. */
  baseplate: NewBin | null
  /** The line under "Fill with a baseplate": what it adds, or what has to change first. */
  fillLine: string
}

/** The line under "Fill with a baseplate" while the space has no size. */
export const NO_SIZE_TO_FILL = 'Enter a width and a depth to fill it.'

/** That line while one side is typed, by the side that is still empty: the one thing to do. */
export const ONE_SIDE_TO_FILL = {
  width: 'Enter a width to fill it.',
  depth: 'Enter a depth to fill it.'
} as const

/** "centered in the space", "at the front left of the space", "at the back of the space". */
function placeText({ across, deep }: DrawerAlign): string {
  const side = [deep === 'middle' ? null : deep, across === 'center' ? null : across].filter(
    (word) => word !== null
  )
  return side.length === 0 ? 'centered in the space' : `at the ${side.join(' ')} of the space`
}

/**
 * A space of this size at the canvas origin, with what Fill space would add to it at this
 * alignment and base unit. The line says that and nothing else, so it is what is made.
 */
export function planSpace(
  size: { width: number; depth: number },
  align: DrawerAlign,
  unit: number
): SpacePlan {
  const drawer = newDrawer([], unit, size)
  const fill = planFill(drawer, align, unit)
  if ('problem' in fill) {
    return {
      drawer,
      baseplate: null,
      // Not `fill.problem`: it says to make the clearance smaller, and New project has no field
      // for that.
      fillLine: `No ${numberText(unit)} mm cell fits in the space. Make the space larger to fill it.`
    }
  }
  return {
    drawer,
    baseplate: fill,
    fillLine: `A ${fill.widthUnits}×${fill.depthUnits} baseplate fits, ${placeText(align)}.`
  }
}

/**
 * `layout` with the space New project was given and, when asked for and a cell fits, its
 * baseplate, with the grid in line with that as Fill space leaves it. The layout's grid is the
 * project's base unit by now.
 */
export function withSpace(layout: LayoutSnapshotData, space: NewSpace): LayoutSnapshotData {
  const { drawer, baseplate } = planSpace(space, space.align, layout.gridConfig.size)
  if (!space.fill || !baseplate) return { ...layout, drawer }
  const plate = plainBaseplate(baseplate, layout.baseplates)
  const origin = gridOriginFor(plate, layout.gridConfig)
  return {
    ...layout,
    baseplates: [...layout.baseplates, plate],
    drawer,
    gridConfig: origin ? { ...layout.gridConfig, origin } : layout.gridConfig
  }
}
