/**
 * Centralized theme color configuration for canvas and viewport elements.
 *
 * All hex values are stored in localStorage and editable via Preferences.
 * The design canvas reads them when it starts or the theme changes, so Preferences tells the
 * person to restart the app to apply a change.
 */

const STORAGE_KEY = 'gfstudio:themeColors'

export interface CanvasThemeColors {
  /** Design canvas background */
  layoutBg: string
  /** Design grid line color */
  layoutGrid: string
  /** Preview canvas background */
  reviewBg: string
  /** Preview floor plane color */
  reviewFloor: string
  /** Preview fog color (should match reviewBg for seamless fade) */
  reviewFog: string
  /** Bin mesh color in preview mode */
  meshColor: string
  /** Baseplate mesh color in preview mode */
  baseplateColor: string
  /** Empty state wireframe color */
  emptyState: string
}

export interface ThemeConfig {
  dark: CanvasThemeColors
  light: CanvasThemeColors
}

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  dark: {
    layoutBg: '#111318',
    layoutGrid: '#3a3f55',
    reviewBg: '#0a0c12',
    reviewFloor: '#0c0f17',
    reviewFog: '#0a0c12',
    meshColor: '#4f9ef8',
    baseplateColor: '#2dd4bf',
    emptyState: '#2a2d3a'
  },
  light: {
    layoutBg: '#f0f1f3',
    layoutGrid: '#c8ccd6',
    reviewBg: '#e8eaed',
    reviewFloor: '#d4d7dd',
    reviewFog: '#e8eaed',
    meshColor: '#3b82f6',
    baseplateColor: '#14b8a6',
    emptyState: '#c8cad0'
  }
}

export function loadThemeConfig(): ThemeConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_THEME_CONFIG
    const saved = JSON.parse(raw) as Partial<ThemeConfig>
    return {
      dark: { ...DEFAULT_THEME_CONFIG.dark, ...saved.dark },
      light: { ...DEFAULT_THEME_CONFIG.light, ...saved.light }
    }
  } catch {
    return DEFAULT_THEME_CONFIG
  }
}

export function saveThemeConfig(config: ThemeConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
}

/**
 * Resolve the active color set based on the current theme.
 * It reads the saved colors each time it is called.
 */
export function resolveColors(resolvedTheme: string | undefined): CanvasThemeColors {
  const config = loadThemeConfig()
  return resolvedTheme === 'light' ? config.light : config.dark
}
