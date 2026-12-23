/**
 * Turns a baseplate, as laid out in the editor, into the parameters of the solid (spec 014).
 */
import type { LayoutBaseplate } from '@/layout-engine/types'
import { baseplateCuts, featureModule } from '../../../shared/baseplate-features'
import type { LeftOut } from '../../../shared/baseplate-features'
import type { CSGBaseplateParams } from '../../../shared/types/worker'
import { baseplateName } from './baseplates'

/** What the geometry worker needs to build a baseplate. `unit` is the size of a cell. */
export function buildBaseplateParams(plate: LayoutBaseplate, unit: number): CSGBaseplateParams {
  const { widthUnits, depthUnits, padding, features } = plate
  return { name: baseplateName(plate), widthUnits, depthUnits, baseUnit: unit, padding, features }
}

/** "Left out: too close to the magnet holes." */
export function leftOutText({ runsInto }: LeftOut): string {
  const why = runsInto
    ? `too close to the ${featureModule(runsInto).label.toLowerCase()}`
    : 'too large for a cell'
  return `Left out: ${why}.`
}

/** Warnings for the features whose holes are left out of a baseplate. */
export function baseplateWarnings(plate: CSGBaseplateParams): string[] {
  return baseplateCuts(plate.features, plate.baseUnit).leftOut.map((one) => {
    const label = featureModule(one.type).label
    return `${plate.name}: ${label}. ${leftOutText(one)} Make them smaller.`
  })
}
