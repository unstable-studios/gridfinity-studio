/**
 * The Gridfinity settings a new project starts with. They are the app's own defaults until
 * the person saves a project's settings as their defaults, in Preferences. Kept on this
 * computer, not in any project file.
 */
import {
  DEFAULT_GRIDFINITY_CONFIG,
  createEmptyProject,
  newBinDefaults
} from '../../../shared/types/project'
import type { GridfinityConfig } from '../../../shared/types/project'
import { FILE_LIMITS, intoRange } from '../../../shared/file-limits'
import { validateProject } from '../../../shared/validation/project-validator'

const STORAGE_KEY = 'gfstudio:newProjectDefaults'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Whether a project could start with `config`: checked the way a project file is. */
export function canBeNewProjectDefault(config: GridfinityConfig): boolean {
  return validateProject({ ...createEmptyProject(), gridfinity: config }).valid
}

/** A setting brought within its limit: the settings took any number once. */
export interface LimitedDefault {
  name: string
  from: number
  to: number
}

/** `saved` with its lengths as near as a project can hold, and which of them that changed. */
function withinLimits(saved: GridfinityConfig): {
  config: GridfinityConfig
  limited: LimitedDefault[]
} {
  const config = { ...saved }
  const limited: LimitedDefault[] = []
  for (const [key, name] of [
    ['baseUnit', 'Base unit'],
    ['unitHeight', 'Unit height'],
    ['tolerance', 'Tolerance']
  ] as const) {
    const from = saved[key]
    // Never saved by the app: the entry is unsound, not past a limit.
    if (typeof from !== 'number' || (key !== 'tolerance' && from <= 0)) continue
    const to = intoRange(from, FILE_LIMITS[key])
    if (to === from) continue
    config[key] = to
    if (key === 'baseUnit') config.gridSpacing = to
    limited.push({ name, from, to })
  }
  return { config, limited }
}

/**
 * The saved defaults, or the app's own when none are saved or the saved ones are unsound. One
 * past its limit is brought within it. `store` is the browser's storage unless given.
 */
export function loadNewProjectDefaults(store?: Store): GridfinityConfig {
  try {
    // Inside the `try`: where there is no browser storage, naming it throws.
    const raw = (store ?? localStorage).getItem(STORAGE_KEY)
    if (raw) {
      const saved = withinLimits(JSON.parse(raw) as GridfinityConfig).config
      // A damaged entry must not start a broken project.
      if (canBeNewProjectDefault(saved)) return saved
    }
  } catch {
    // No storage, unreadable storage or bad JSON: fall through to the app's defaults.
  }
  return structuredClone(DEFAULT_GRIDFINITY_CONFIG)
}

/** Keep `config` as what new projects start with. Settings a project could not use are not kept. */
export function saveNewProjectDefaults(config: GridfinityConfig, store?: Store): boolean {
  if (!canBeNewProjectDefault(config)) return false
  ;(store ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(config))
  return true
}

/**
 * Store the saved defaults as `loadNewProjectDefaults` gives them. Returns what that changed, to
 * tell the person: nothing the next time.
 */
export function limitNewProjectDefaults(store?: Store): LimitedDefault[] {
  try {
    const raw = (store ?? localStorage).getItem(STORAGE_KEY)
    if (!raw) return []
    const { config, limited } = withinLimits(JSON.parse(raw) as GridfinityConfig)
    return limited.length > 0 && saveNewProjectDefaults(config, store) ? limited : []
  } catch {
    return []
  }
}

/** Whether `config` is what a new project would start with now. */
export function isNewProjectDefault(config: GridfinityConfig, store?: Store): boolean {
  const normal = (c: GridfinityConfig): string => {
    const newBin = newBinDefaults(c)
    return JSON.stringify({
      baseUnit: c.baseUnit,
      gridSpacing: c.gridSpacing,
      unitHeight: c.unitHeight,
      tolerance: c.tolerance,
      magnetHoles: [c.magnetHoles.enabled, c.magnetHoles.diameter, c.magnetHoles.depth],
      screwHoles: [c.screwHoles.enabled, c.screwHoles.diameter, c.screwHoles.depth],
      newBin: [newBin.heightUnits, newBin.hasLip]
    })
  }
  return normal(config) === normal(loadNewProjectDefaults(store))
}
