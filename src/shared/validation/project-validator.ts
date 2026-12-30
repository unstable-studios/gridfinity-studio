import type {
  LayoutPatternData,
  LayoutShapeData,
  LayoutSnapshotData,
  ProjectData
} from '../types/project'
import { FILE_LIMITS, inRange, rangeProblem, type NumberRange } from '../file-limits'
import {
  MAX_DIVIDER_THICKNESS,
  MIN_DIVIDER_LENGTH,
  MIN_DIVIDER_THICKNESS,
  clipToInside,
  dividerEnds,
  dividerFromEnds
} from '../dividers'
import {
  livePatterns,
  settledChains,
  patternLimitBreaches,
  type PatternLimitBreach
} from '../patterns'
import { parsePath } from '../svg-path'
import { DRAWER_ID, validateBaseplate, validateDrawer } from '../baseplates'
import { binStands, straightenBins } from '../turned-bins'
import { settleItemGroups } from '../item-groups'

export interface ValidationError {
  field: string
  message: string
  value?: unknown
  /** Set when the file is sound but holds more than a pattern limit allows. */
  overLimit?: true
}

export interface ValidationResult {
  valid: boolean
  errors: ValidationError[]
}

export class ProjectValidator {
  static validate(data: unknown): ValidationResult {
    const errors: ValidationError[] = []

    if (!data || typeof data !== 'object') {
      return {
        valid: false,
        errors: [{ field: 'root', message: 'Project data must be an object' }]
      }
    }

    const project = data as Partial<ProjectData>

    this.validateRequired(project, errors)
    this.validateSchemaVersion(project, errors)

    // A field that is present is checked even when it holds nothing: `null` is not settings.
    if ('settings' in project) this.validateSettings(project.settings, errors)
    if ('gridfinity' in project) this.validateGridfinity(project.gridfinity, errors)
    if ('baseplates' in project) this.validateBaseplateSettings(project.baseplates, errors)
    if ('layoutSnapshot' in project) validateLayout(project.layoutSnapshot, errors)

    return { valid: errors.length === 0, errors }
  }

  private static validateRequired(project: Partial<ProjectData>, errors: ValidationError[]): void {
    const required = ['schemaVersion', 'settings', 'gridfinity', 'baseplates', 'layoutSnapshot']

    for (const field of required) {
      if (!(field in project)) {
        errors.push({ field, message: `Missing required field: ${field}` })
      }
    }
  }

  private static validateSchemaVersion(
    project: Partial<ProjectData>,
    errors: ValidationError[]
  ): void {
    // The version decides how a file is read, so one with none cannot be trusted: it would
    // skip every conversion.
    const version = project.schemaVersion
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
      errors.push({
        field: 'schemaVersion',
        message: 'Schema version must be three numbers, such as "0.5.0"',
        ...(typeof version === 'string' || typeof version === 'number' ? { value: version } : {})
      })
    }
  }

  private static validateSettings(settings: unknown, errors: ValidationError[]): void {
    if (typeof settings !== 'object' || !settings) {
      errors.push({ field: 'settings', message: 'Settings must be an object', value: settings })
      return
    }

    const s = settings as Record<string, unknown>

    if (!s.name || typeof s.name !== 'string' || s.name.length === 0) {
      errors.push({
        field: 'settings.name',
        message: 'Project name is required and must be a non-empty string',
        value: s.name
      })
    }

    if (!s.createdAt || typeof s.createdAt !== 'string') {
      errors.push({
        field: 'settings.createdAt',
        message: 'Created date is required and must be an ISO 8601 string',
        value: s.createdAt
      })
    }

    if (!s.modifiedAt || typeof s.modifiedAt !== 'string') {
      errors.push({
        field: 'settings.modifiedAt',
        message: 'Modified date is required and must be an ISO 8601 string',
        value: s.modifiedAt
      })
    }

    if (!s.units || !['mm', 'cm', 'in'].includes(s.units as string)) {
      errors.push({
        field: 'settings.units',
        message: 'Units must be one of: mm, cm, in',
        value: s.units
      })
    }
  }

  private static validateGridfinity(config: unknown, errors: ValidationError[]): void {
    if (typeof config !== 'object' || !config) {
      errors.push({
        field: 'gridfinity',
        message: 'Gridfinity config must be an object',
        value: config
      })
      return
    }

    const c = config as Record<string, unknown>

    const numericFields = [
      ['baseUnit', 'Base unit', FILE_LIMITS.baseUnit],
      ['gridSpacing', 'Grid spacing', FILE_LIMITS.baseUnit],
      ['unitHeight', 'Unit height', FILE_LIMITS.unitHeight],
      ['tolerance', 'Tolerance', FILE_LIMITS.tolerance]
    ] as const
    for (const [field, label, range] of numericFields) {
      checkRange(`gridfinity.${field}`, label, c[field], range, errors)
    }

    this.validateHolesConfig(c.magnetHoles, 'magnetHoles', errors)
    this.validateHolesConfig(c.screwHoles, 'screwHoles', errors)
    // Optional: files from before bins had defaults do not have it.
    if (c.newBin !== undefined) this.validateNewBin(c.newBin, errors)
  }

  private static validateBaseplateSettings(settings: unknown, errors: ValidationError[]): void {
    if (!isRecord(settings)) {
      errors.push({
        field: 'baseplates',
        message: 'Baseplate settings must be an object',
        value: settings
      })
    } else if (typeof settings.moveContents !== 'boolean') {
      errors.push({
        field: 'baseplates.moveContents',
        message: 'moveContents must be a boolean',
        value: settings.moveContents
      })
    }
  }

  private static validateNewBin(newBin: unknown, errors: ValidationError[]): void {
    if (!newBin || typeof newBin !== 'object') {
      errors.push({
        field: 'gridfinity.newBin',
        message: 'newBin must be an object',
        value: newBin
      })
      return
    }
    const b = newBin as Record<string, unknown>
    if (
      typeof b.heightUnits !== 'number' ||
      !Number.isInteger(b.heightUnits) ||
      b.heightUnits < 1
    ) {
      errors.push({
        field: 'gridfinity.newBin.heightUnits',
        message: 'heightUnits must be a whole number of at least 1',
        value: b.heightUnits
      })
    } else {
      const field = 'gridfinity.newBin.heightUnits'
      checkRange(field, 'heightUnits', b.heightUnits, FILE_LIMITS.number, errors)
    }
    if (typeof b.hasLip !== 'boolean') {
      errors.push({
        field: 'gridfinity.newBin.hasLip',
        message: 'hasLip must be a boolean',
        value: b.hasLip
      })
    }
  }

  private static validateHolesConfig(
    config: unknown,
    fieldName: string,
    errors: ValidationError[]
  ): void {
    if (!config || typeof config !== 'object') {
      errors.push({
        field: `gridfinity.${fieldName}`,
        message: `${fieldName} must be an object`,
        value: config
      })
      return
    }

    const c = config as Record<string, unknown>

    if (typeof c.enabled !== 'boolean') {
      errors.push({
        field: `gridfinity.${fieldName}.enabled`,
        message: 'enabled must be a boolean',
        value: c.enabled
      })
    }

    const hole = fieldName === 'magnetHoles' ? 'Magnet hole' : 'Screw hole'
    for (const name of ['diameter', 'depth']) {
      const field = `gridfinity.${fieldName}.${name}`
      checkRange(field, `${hole} ${name}`, c[name], FILE_LIMITS.hole, errors)
    }
  }
}

/** Check that a value is a number, and within how far a file's numbers can go. */
function checkRange(
  field: string,
  label: string,
  value: unknown,
  range: NumberRange,
  errors: ValidationError[]
): void {
  if (typeof value !== 'number') {
    errors.push({ field, message: `${label} must be a number`, value })
  } else if (!inRange(value, range)) {
    errors.push({ field, message: rangeProblem(label, value, range), value })
  }
}

// ─── Layout ─────────────────────────────────────────────────────────

/** At most this many problems are reported for a layout. A broken file can have thousands. */
const MAX_LAYOUT_ERRORS = 20

/** The fields each kind of shape must have, beyond the ones every shape has. */
const SHAPE_FIELDS: Record<string, { numbers?: string[]; text?: string[] }> = {
  rect: { numbers: ['width', 'height'] },
  circle: { numbers: ['radiusX', 'radiusY'] },
  polygon: {},
  svgPath: { text: ['pathData'] },
  meshImport: { text: ['meshRef'] },
  divider: { numbers: ['length', 'thickness'] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A number that can be drawn and cut: not NaN, and not infinite. */
function isLength(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Check the layout: the bins, the shapes, and that they point at each other.
 *
 * This is what the canvas and the 3D model rely on. It does not check that bins and shapes
 * agree about which shape is in which bin: `repairLayout` puts that right when a file is
 * opened, so drift never stops a project from being saved or opened.
 */
function validateLayout(layout: unknown, all: ValidationError[]): void {
  const errors: ValidationError[] = []
  const add = (field: string, message: string, value?: unknown): void => {
    // A whole list or shape is no help in a message, and can be very large.
    const short =
      value === null || ['number', 'boolean'].includes(typeof value)
        ? value
        : typeof value === 'string'
          ? value.slice(0, 60)
          : undefined
    errors.push({
      field: `layoutSnapshot.${field}`,
      message,
      ...(short !== undefined && { value: short })
    })
  }

  if (!isRecord(layout)) {
    all.push({ field: 'layoutSnapshot', message: 'Layout must be an object', value: layout })
    return
  }
  if (typeof layout.version !== 'string') add('version', 'version must be text', layout.version)

  const grid = layout.gridConfig
  if (!isRecord(grid)) {
    add('gridConfig', 'gridConfig must be an object', grid)
  } else {
    checkNumber('gridConfig', grid, 'size', FILE_LIMITS.baseUnit, add)
    for (const flag of ['enabled', 'visible']) {
      if (typeof grid[flag] !== 'boolean') {
        add(`gridConfig.${flag}`, `${flag} must be true or false`, grid[flag])
      }
    }
    const origin = grid.origin
    if (!isRecord(origin) || typeof origin.x !== 'number' || typeof origin.y !== 'number') {
      add('gridConfig.origin', 'origin must be { x, y } numbers', origin)
    } else {
      checkFar('gridConfig.origin', origin, ['x', 'y'], FILE_LIMITS.length, add)
    }
  }

  const shapes = Array.isArray(layout.shapes) ? layout.shapes : null
  const groups = Array.isArray(layout.groups) ? layout.groups : null
  const patterns = Array.isArray(layout.patterns) ? layout.patterns : null
  if (!shapes) add('shapes', 'shapes must be a list', layout.shapes)
  if (!groups) add('groups', 'groups must be a list', layout.groups)
  if (!patterns) add('patterns', 'patterns must be a list', layout.patterns)
  if (!Array.isArray(layout.itemGroups)) {
    add('itemGroups', 'itemGroups must be a list', layout.itemGroups)
  }
  if (!Array.isArray(layout.baseplates)) {
    add('baseplates', 'baseplates must be a list', layout.baseplates)
  }

  // Bins, shapes, patterns, item groups and baseplates share one set of ids: the canvas looks
  // them up by id.
  const seen = new Set<string>()
  const checkId = (field: string, id: unknown): id is string => {
    if (typeof id !== 'string' || id === '') {
      add(`${field}.id`, 'id must be text and not empty', id)
      return false
    }
    // The drawer has this id in the selection, so nothing in a file may.
    if (id === DRAWER_ID) add(`${field}.id`, `Reserved id: ${id}`, id)
    if (seen.has(id)) add(`${field}.id`, `Duplicate id: ${id}`, id)
    seen.add(id)
    return true
  }
  const checkNumbers = (
    field: string,
    item: Record<string, unknown>,
    names: string[],
    range: NumberRange = FILE_LIMITS.length
  ): void => {
    for (const name of names) checkNumber(field, item, name, range, add)
  }

  groups?.forEach((group, i) => {
    const field = `groups[${i}]`
    if (!isRecord(group)) return add(field, 'A group must be an object', group)
    checkId(field, group.id)
    // A size that is no number makes this no bin, as before. One that is must not run away.
    const size = isRecord(group.metadata) ? group.metadata : {}
    checkFar(`${field}.metadata`, size, ['widthUnits', 'depthUnits'], FILE_LIMITS.binSide, add)
    if (typeof size.heightUnits === 'number') {
      checkNumbers(`${field}.metadata`, size, ['heightUnits'], FILE_LIMITS.number)
    }
    checkNumbers(field, group, ['x', 'y', 'width', 'height'])
    checkNumbers(field, group, ['rotation'], FILE_LIMITS.number)
    // No version of the app made any other angle, and the bin would not be built at it. One
    // upside down is put right by `repairLayout`.
    const { rotation } = group
    if (
      typeof rotation === 'number' &&
      inRange(rotation, FILE_LIMITS.number) &&
      binStands(rotation) === null
    ) {
      add(
        `${field}.rotation`,
        `A bin can't be turned. Set its rotation to 0, not ${rotation}`,
        rotation
      )
    }
    checkItemGroupId(field, group, add)
    if (!Array.isArray(group.childIds) || group.childIds.some((id) => typeof id !== 'string')) {
      add(`${field}.childIds`, 'childIds must be a list of ids', group.childIds)
    }
    if (!isRecord(group.style)) add(`${field}.style`, 'style must be an object', group.style)
    else checkFar(`${field}.style`, group.style, ['strokeWidth', 'cornerRadius'], FILE_LIMITS.length, add) // prettier-ignore
    if (group.metadata !== undefined && !isRecord(group.metadata)) {
      add(`${field}.metadata`, 'metadata must be an object', group.metadata)
    }
    const hollow = isRecord(group.metadata) ? group.metadata.hollow : undefined
    if (hollow !== undefined && typeof hollow !== 'boolean') {
      add(`${field}.metadata.hollow`, 'hollow must be true or false', hollow)
    }
  })

  shapes?.forEach((shape, i) => {
    const field = `shapes[${i}]`
    if (!isRecord(shape)) return add(field, 'A shape must be an object', shape)
    checkId(field, shape.id)
    checkNumbers(field, shape, ['x', 'y', 'strokeWidth'])
    checkNumbers(field, shape, ['rotation'], FILE_LIMITS.number)
    checkFar(field, shape, ['cornerRadius'], FILE_LIMITS.length, add)
    for (const name of ['fill', 'stroke']) {
      if (typeof shape[name] !== 'string')
        add(`${field}.${name}`, `${name} must be text`, shape[name])
    }
    if (shape.metadata !== undefined && !isRecord(shape.metadata)) {
      add(`${field}.metadata`, 'metadata must be an object', shape.metadata)
    }
    const pocket = isRecord(shape.metadata) ? shape.metadata.pocket : undefined
    if (isRecord(pocket)) {
      checkFar(`${field}.metadata.pocket`, pocket, ['depth', 'clearance'], FILE_LIMITS.length, add)
    }
    const edge = isRecord(pocket) ? pocket.edge : undefined
    if (edge !== undefined) {
      const known = isRecord(edge) && (edge.style === 'chamfer' || edge.style === 'fillet')
      if (!known || !isLength(edge.size) || edge.size <= 0) {
        add(`${field}.metadata.pocket.edge`, 'edge must be a chamfer or fillet with a size', edge)
      } else {
        checkFar(`${field}.metadata.pocket.edge`, edge, ['size'], FILE_LIMITS.edge, add)
      }
    }

    const fields = typeof shape.type === 'string' ? SHAPE_FIELDS[shape.type] : undefined
    if (!fields || !Object.hasOwn(SHAPE_FIELDS, shape.type as string)) {
      add(
        `${field}.type`,
        `type must be one of: ${Object.keys(SHAPE_FIELDS).join(', ')}`,
        shape.type
      )
    } else {
      checkNumbers(field, shape, fields.numbers ?? [])
      for (const name of fields.text ?? []) {
        if (typeof shape[name] !== 'string')
          add(`${field}.${name}`, `${name} must be text`, shape[name])
      }
      if (shape.type === 'polygon') {
        const points = shape.points
        const valid =
          Array.isArray(points) &&
          points.every((point) => isRecord(point) && isLength(point.x) && isLength(point.y))
        if (!valid) add(`${field}.points`, 'points must be a list of { x, y } numbers', points)
        else points.forEach((point, j) => checkFar(`${field}.points[${j}]`, point, ['x', 'y'], FILE_LIMITS.length, add)) // prettier-ignore
      }
      if (shape.type === 'svgPath') {
        const { pathData, fillRule } = shape
        if (typeof pathData === 'string' && parsePath(pathData) === null) {
          add(`${field}.pathData`, 'pathData must be SVG path data', pathData)
        }
        if (fillRule !== undefined && fillRule !== 'nonzero' && fillRule !== 'evenodd') {
          add(`${field}.fillRule`, 'fillRule must be nonzero or evenodd', fillRule)
        }
        for (const name of ['scaleX', 'scaleY']) {
          if (shape[name] !== undefined) checkNumbers(field, shape, [name], FILE_LIMITS.number)
        }
      }
    }

    // A `groupId` that names no bin is put right by `repairLayout`, like a drifted list.
    if (shape.groupId !== null && typeof shape.groupId !== 'string') {
      add(`${field}.groupId`, 'groupId must be an id or null', shape.groupId)
    }
    checkItemGroupId(field, shape, add)
  })

  patterns?.forEach((pattern, i) => {
    const field = `patterns[${i}]`
    if (!isRecord(pattern)) return add(field, 'A pattern must be an object', pattern)
    checkId(field, pattern.id)
    validatePattern(field, pattern, add)
  })

  if (Array.isArray(layout.itemGroups)) {
    layout.itemGroups.forEach((group: unknown, i) => {
      const field = `itemGroups[${i}]`
      if (!isRecord(group)) return add(field, 'An item group must be an object', group)
      checkId(field, group.id)
      if (group.name !== undefined && typeof group.name !== 'string') {
        add(`${field}.name`, 'name must be text', group.name)
      }
      if (group.kind !== 'pockets' && group.kind !== 'bins') {
        add(`${field}.kind`, 'kind must be "pockets" or "bins"', group.kind)
      }
      if (group.parentId !== null && typeof group.parentId !== 'string') {
        add(`${field}.parentId`, 'parentId must be an id or null', group.parentId)
      }
    })
  }

  if (Array.isArray(layout.baseplates)) {
    layout.baseplates.forEach((plate: unknown, i) => {
      const field = `baseplates[${i}]`
      if (!isRecord(plate)) return add(field, 'A baseplate must be an object', plate)
      checkId(field, plate.id)
      validateBaseplate(field, plate, add)
    })
  }
  if (layout.drawer !== undefined) validateDrawer('drawer', layout.drawer, add)

  // The limits are counted over the whole layout, so only once every part of it can be read.
  if (errors.length === 0 && shapes && groups && patterns) {
    const position = new Map((patterns as LayoutPatternData[]).map(({ id }, i) => [id, i]))
    for (const breach of patternLimitBreaches(layout as unknown as LayoutSnapshotData)) {
      const at = breach.limit === 'layout' ? -1 : (position.get(breach.patternId) ?? -1)
      const field = at < 0 ? 'patterns' : `patterns[${at}]`
      add(field, LIMIT_MESSAGES[breach.limit](breach.value, breach.max), breach.value)
      errors[errors.length - 1].overLimit = true
    }
  }

  const extra = errors.length - MAX_LAYOUT_ERRORS
  all.push(...errors.slice(0, MAX_LAYOUT_ERRORS))
  if (extra > 0) {
    // Problems left unlisted that are all over a limit still leave the file sound.
    const overLimit = errors.slice(MAX_LAYOUT_ERRORS).every((e) => e.overLimit)
    all.push({
      field: 'layoutSnapshot',
      message: `and ${extra} more problems`,
      ...(overLimit && { overLimit })
    })
  }
}

/** A count as people read it: 50,000. */
const count = (value: number): string => value.toLocaleString('en-US')

const LIMIT_MESSAGES: Record<PatternLimitBreach['limit'], (value: number, max: number) => string> =
  {
    depth: (value, max) => `A pattern is nested ${count(value)} deep. The most is ${count(max)}.`,
    instances: (value, max) => `A pattern holds ${count(value)} copies. The most is ${count(max)}.`,
    layout: (value, max) => `The layout holds ${count(value)} pockets. The most is ${count(max)}.`
  }

type AddError = (field: string, message: string, value?: unknown) => void

/** Report an item group that is no id. Whether it names one is put right on open. */
function checkItemGroupId(field: string, item: Record<string, unknown>, add: AddError): void {
  const { itemGroupId } = item
  if (itemGroupId !== undefined && itemGroupId !== null && typeof itemGroupId !== 'string') {
    add(`${field}.itemGroupId`, 'itemGroupId must be an id or null', itemGroupId)
  }
}

/** Report a field that is no number, or goes too far. */
function checkNumber(
  field: string,
  item: Record<string, unknown>,
  name: string,
  range: NumberRange,
  add: AddError
): void {
  const value = item[name]
  if (typeof value !== 'number') add(`${field}.${name}`, `${name} must be a number`, value)
  else checkFar(field, item, [name], range, add)
}

/** Report those of an item's numbers that go too far. One that isn't a number is left alone. */
function checkFar(
  field: string,
  item: Record<string, unknown>,
  names: readonly string[],
  range: NumberRange,
  add: AddError
): void {
  for (const name of names) {
    const value = item[name]
    if (typeof value === 'number' && !inRange(value, range)) {
      add(`${field}.${name}`, rangeProblem(name, value, range), value)
    }
  }
}

/**
 * What is wrong with one pattern's own fields, as `validateProject` reports it: one message
 * per problem, empty when there is none. Its source and bin are not checked.
 */
export function patternFieldErrors(pattern: unknown): string[] {
  if (!isRecord(pattern)) return ['A pattern must be an object']
  const errors: string[] = []
  validatePattern('pattern', pattern, (field, message) => errors.push(`${field}: ${message}`))
  return errors
}

/**
 * Check one pattern's own fields. Whether its source exists, and its bin, are put right on
 * open (`repairLayout`). Spacing the app never writes is refused: no value below 0, a center
 * pitch and every offset after the source above 0. `values[0]` is the source, which repair
 * sets to 0: it must be a number, but its sign is not checked.
 */
function validatePattern(field: string, pattern: Record<string, unknown>, add: AddError): void {
  if (pattern.name !== undefined && typeof pattern.name !== 'string') {
    add(`${field}.name`, 'name must be text', pattern.name)
  }
  if (typeof pattern.sourceId !== 'string' || pattern.sourceId === '') {
    add(`${field}.sourceId`, 'sourceId must be an id', pattern.sourceId)
  }
  if (pattern.groupId !== null && typeof pattern.groupId !== 'string') {
    add(`${field}.groupId`, 'groupId must be an id or null', pattern.groupId)
  }
  checkItemGroupId(field, pattern, add)
  if (!Array.isArray(pattern.axes) || pattern.axes.length === 0) {
    add(`${field}.axes`, 'axes must be a list with at least one axis', pattern.axes)
    return
  }
  pattern.axes.forEach((axis, j) => validateAxis(`${field}.axes[${j}]`, axis, add))
}

function validateAxis(field: string, axis: unknown, add: AddError): void {
  if (!isRecord(axis)) return add(field, 'An axis must be an object', axis)
  const direction = axis.direction
  if (
    !isRecord(direction) ||
    !isLength(direction.x) ||
    !isLength(direction.y) ||
    (direction.x === 0 && direction.y === 0)
  ) {
    add(`${field}.direction`, 'direction must be { x, y } numbers, not both 0', direction)
  } else {
    checkFar(`${field}.direction`, direction, ['x', 'y'], FILE_LIMITS.number, add)
  }
  if (typeof axis.count !== 'number' || !Number.isInteger(axis.count) || axis.count < 1) {
    add(`${field}.count`, 'count must be a whole number of at least 1', axis.count)
  }
  const spacing = axis.spacing
  if (!isRecord(spacing)) return add(`${field}.spacing`, 'spacing must be an object', spacing)
  if (spacing.mode === 'pitch') {
    if (spacing.measure !== 'center' && spacing.measure !== 'gap') {
      add(`${field}.spacing.measure`, 'measure must be "center" or "gap"', spacing.measure)
    }
    const value = spacing.value
    if (!isLength(value)) {
      add(`${field}.spacing.value`, 'value must be a number', value)
    } else if (spacing.measure === 'center' ? value <= 0 : value < 0) {
      add(
        `${field}.spacing.value`,
        spacing.measure === 'center'
          ? 'A center-to-center pitch must be greater than 0'
          : 'A gap must not be below 0',
        value
      )
    } else {
      checkFar(`${field}.spacing`, spacing, ['value'], FILE_LIMITS.number, add)
    }
  } else if (spacing.mode === 'array') {
    if (spacing.measure !== 'offset' && spacing.measure !== 'gap') {
      add(`${field}.spacing.measure`, 'measure must be "offset" or "gap"', spacing.measure)
    }
    const values = spacing.values
    if (!Array.isArray(values) || values.length === 0 || !values.every(isLength)) {
      add(`${field}.spacing.values`, 'values must be a list of at least one number', undefined)
      return
    }
    values.forEach((value, k) => {
      if (k === 0) return
      if (spacing.measure === 'offset' ? value <= 0 : value < 0) {
        add(
          `${field}.spacing.values[${k}]`,
          spacing.measure === 'offset'
            ? 'An offset after the source must be greater than 0'
            : 'A gap must not be below 0',
          value
        )
      } else if (!inRange(value, FILE_LIMITS.number)) {
        add(
          `${field}.spacing.values[${k}]`,
          rangeProblem('A value', value, FILE_LIMITS.number),
          value
        )
      }
    })
  } else {
    add(`${field}.spacing.mode`, 'mode must be "pitch" or "array"', spacing.mode)
  }
}

/**
 * Put a layout's bins, shapes, patterns and item groups back in step. A shape's `groupId` is
 * what the canvas goes by, so drift is put right, not refused:
 * - A shape whose `groupId` names no bin is in no bin.
 * - A divider goes in a hollow bin. One in no bin, or in a bin with pockets, is removed. One
 *   that reaches past its bin's edge is cut back to it, and one entirely outside it is
 *   removed.
 * - Each bin's `childIds` lists the shapes that say they are in it. A bin keeps the order
 *   it had, with shapes it did not list added at the end.
 * - A hollow bin holds no pockets. One with pockets in it is made solid, so the pockets
 *   are kept. A solid bin holding only dividers is made hollow, so the dividers are kept.
 * - Patterns are then put right by `repairPatterns`, and item groups by `settleItemGroups`.
 * - Last, a bin saved upside down is set upright, with what is in it where the canvas showed
 *   it (`straightenBins`).
 *
 * Returns the same layout when nothing needed repair.
 */
export function repairLayout(layout: LayoutSnapshotData): LayoutSnapshotData {
  const groupsById = new Map(layout.groups.map((group) => [group.id, group]))
  let changed = false
  const placed = layout.shapes.map((shape) => {
    if (shape.groupId === null || groupsById.has(shape.groupId)) return shape
    changed = true
    return { ...shape, groupId: null }
  })

  const withPockets = new Set(
    placed.flatMap((shape) => (shape.groupId && shape.type !== 'divider' ? [shape.groupId] : []))
  )
  const shapes = placed.flatMap((shape): LayoutShapeData[] => {
    if (shape.type !== 'divider') return [shape]
    const bin = shape.groupId ? groupsById.get(shape.groupId) : undefined
    const kept = bin && !withPockets.has(bin.id) ? withinBin(shape, bin) : null
    if (kept !== shape) changed = true
    return kept ? [kept] : []
  })

  const members = new Map<string, string[]>()
  for (const shape of shapes) {
    if (shape.groupId === null) continue
    members.set(shape.groupId, [...(members.get(shape.groupId) ?? []), shape.id])
  }
  const groups = layout.groups.map((group) => {
    const mine = members.get(group.id) ?? []
    const kept = group.childIds.filter((id, i, ids) => mine.includes(id) && ids.indexOf(id) === i)
    const childIds = [...kept, ...mine.filter((id) => !kept.includes(id))]
    const same =
      childIds.length === group.childIds.length &&
      childIds.every((id, i) => id === group.childIds[i])
    const hollow = group.metadata?.hollow === true
    const solid = hollow && withPockets.has(group.id)
    const divided = !hollow && childIds.length > 0 && !withPockets.has(group.id)
    if (same && !solid && !divided) return group
    changed = true
    return {
      ...group,
      childIds,
      ...(solid && { metadata: { ...group.metadata, hollow: false } }),
      ...(divided && { metadata: { ...group.metadata, hollow: true } })
    }
  })
  const repaired = changed ? { ...layout, shapes, groups } : layout
  const patterns = repairPatterns(repaired)
  const patterned = patterns === layout.patterns ? repaired : { ...repaired, patterns }
  return straightenBins(repairItemGroups(patterned))
}

/** The layout with its item groups as `settleItemGroups` says, the same one when they were. */
function repairItemGroups(layout: LayoutSnapshotData): LayoutSnapshotData {
  const { itemGroups, changed } = settleItemGroups(layout)
  if (changed.size === 0 && itemGroups === layout.itemGroups) return layout
  const settled = <T extends { id: string }>(items: T[]): T[] =>
    items.map((item) =>
      changed.has(item.id) ? { ...item, itemGroupId: changed.get(item.id) } : item
    )
  return {
    ...layout,
    shapes: settled(layout.shapes),
    groups: settled(layout.groups),
    patterns: settled(layout.patterns),
    itemGroups
  }
}

/**
 * Put a layout's patterns back in step with its shapes and bins (spec 015), in this order:
 * 1. Of two patterns that repeat the same item, the first is kept.
 * 2. A pattern whose source chain loops, or ends at a divider or at an id that names no shape
 *    or bin, is dropped, along with every pattern that repeats it.
 * 3. Every pattern is in its root source's bin: the shape's `groupId`, or null for a bin.
 * 4. An array axis's `count` is its number of values, and its first value, the source, is 0.
 * 5. A pattern of bins is spaced in whole grid units: values are rounded, and kept at 1 or
 *    more where they must be above 0 (a center pitch, an offset after the source).
 * Each step only removes patterns or sets fields from what the steps before it settled, so a
 * second pass changes nothing. Expects shapes' `groupId` to be repaired already.
 *
 * Returns the same list when nothing needed repair.
 */
function repairPatterns(layout: LayoutSnapshotData): LayoutPatternData[] {
  // Steps 1 and 2.
  const patterns = livePatterns(layout).map((pattern) => structuredClone(pattern))
  const working = { ...layout, patterns }
  const shapeBin = new Map(layout.shapes.map((shape) => [shape.id, shape.groupId]))
  const chains = settledChains(working)

  for (const pattern of patterns) {
    const root = chains.get(pattern.id)?.root
    // Step 3. Every kept pattern has a root.
    pattern.groupId = root?.kind === 'shape' ? (shapeBin.get(root.id) ?? null) : null

    for (const axis of pattern.axes) {
      // Step 4.
      if (axis.spacing.mode === 'array') {
        axis.count = axis.spacing.values.length
        axis.spacing.values[0] = 0
      }
      // Step 5.
      if (root?.kind === 'bin') {
        const spacing = axis.spacing
        if (spacing.mode === 'pitch') {
          const least = spacing.measure === 'center' ? 1 : 0
          spacing.value = Math.max(least, Math.round(spacing.value))
        } else {
          const least = spacing.measure === 'offset' ? 1 : 0
          spacing.values = spacing.values.map((value, i) =>
            i === 0 ? 0 : Math.max(least, Math.round(value))
          )
        }
      }
    }
  }

  const same =
    patterns.length === layout.patterns.length &&
    patterns.every((pattern, i) => JSON.stringify(pattern) === JSON.stringify(layout.patterns[i]))
  return same ? layout.patterns : patterns
}

/**
 * A divider cut back to the edge of its bin, the same divider when it is inside, or null when
 * too little of it is. Its position is from the bin's center. A thickness a printer can't
 * make, or more than a divider can have, is brought to the nearest one it can, and a negative
 * length is made positive, turning the divider half a turn so it is the same line.
 */
function withinBin(
  given: LayoutShapeData,
  bin: LayoutSnapshotData['groups'][number]
): LayoutShapeData | null {
  const thickness =
    typeof given.thickness === 'number'
      ? Math.min(MAX_DIVIDER_THICKNESS, Math.max(MIN_DIVIDER_THICKNESS, given.thickness))
      : given.thickness
  const divider = thickness === given.thickness ? given : { ...given, thickness }
  const length = divider.length
  if (typeof length !== 'number') return divider
  const inside = { halfWidth: bin.width / 2, halfDepth: bin.height / 2 }
  const [a, b] = dividerEnds({ ...divider, length })
  const clipped = clipToInside(a, b, inside)
  if (!clipped) return null
  const line = dividerFromEnds(...clipped)
  if (line.length < MIN_DIVIDER_LENGTH) return null
  const near = 1e-9
  const moved = [a, b].some(
    (end, i) => Math.abs(end.x - clipped[i].x) > near || Math.abs(end.y - clipped[i].y) > near
  )
  // A negative length is the same line the other way round: it is stored the way its ends run.
  if (length < 0) return { ...divider, ...line }
  // The part kept runs the same way, so the angle is the one it had.
  return moved ? { ...divider, x: line.x, y: line.y, length: line.length } : divider
}

export function validateProject(data: unknown): ValidationResult {
  return ProjectValidator.validate(data)
}

/**
 * A project just read from a file, with its bins and shapes put back in step. Returns the
 * same project when nothing needed repair.
 */
export function repairProject(project: ProjectData): ProjectData {
  const layoutSnapshot = repairLayout(project.layoutSnapshot)
  return layoutSnapshot === project.layoutSnapshot ? project : { ...project, layoutSnapshot }
}

export function formatValidationErrors(errors: ValidationError[]): string {
  if (errors.length === 0) return ''

  const lines = ['Project validation failed:']
  for (const error of errors) {
    lines.push(`  \u2022 ${error.field}: ${error.message}`)
    if (error.value !== undefined) {
      lines.push(`    Got: ${JSON.stringify(error.value)}`)
    }
  }

  return lines.join('\n')
}
