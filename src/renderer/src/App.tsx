import { useState, useEffect } from 'react'
import AppHost from '@/components/AppHost'
import Navbar from '@/components/Navbar'
import Sidebar from '@/components/Sidebar'
import ToolRail from '@/components/ToolRail'
import PropertiesSidebar from '@/components/PropertiesSidebar'
import Viewport from '@/components/Viewport'
import WelcomeScreen from '@/components/WelcomeScreen'
import { ThemeProvider, Toaster, useTheme } from '@unstable-studios/ui'
import { AppModeCtx, useAppMode } from '@/hooks/useAppMode'
import { useProject } from '@/hooks/useProject'
import { useBinBaker } from '@/hooks/useBinBaker'
import { ReviewPrefsCtx } from '@/hooks/useReviewPrefs'
import { LayoutEngineProvider } from '@/layout-engine'
import { watchKeyboardLayout } from '@/lib/canvas-keys'
import type { AppMode, ActiveTool } from '@/hooks/useAppMode'

/**
 * Inside LayoutEngineProvider so the bake loop has access to the engine.
 * Only bakes while the user is in Preview mode — saves CPU during editing.
 * Renders nothing.
 */
function BakeLoop(): null {
  const { mode } = useAppMode()
  useBinBaker(mode === 'review')
  return null
}

/** Where save, open and export outcomes appear; see lib/project-notices. */
function Notices(): React.JSX.Element {
  const { resolvedTheme } = useTheme()
  return <Toaster position="bottom-right" closeButton theme={resolvedTheme} />
}

function AppContent(): React.JSX.Element {
  const { project } = useProject()

  if (!project) {
    return <WelcomeScreen />
  }

  // Always mount the engine provider so state survives mode switches
  return (
    <LayoutEngineProvider>
      <BakeLoop />
      {/* The shortcuts, the close guard and the dialogs: once, whatever the bar shows */}
      <AppHost />
      {/* Navbar: solid bar at top */}
      <Navbar />
      {/* Canvas fills remaining space; the sidebar, the tool rail and the properties float above it */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <Viewport />
        <Sidebar />
        <ToolRail />
        <PropertiesSidebar />
      </div>
    </LayoutEngineProvider>
  )
}

const APP_MODE_KEY = 'gfstudio:appMode'
const DEBUG_COLORS_KEY = 'gfstudio:debugColors'
const WIREFRAME_KEY = 'gfstudio:wireframe'

function readBool(key: string, fallback: boolean): boolean {
  const v = sessionStorage.getItem(key)
  if (v === 'true') return true
  if (v === 'false') return false
  return fallback
}

export default function App(): React.JSX.Element {
  const [mode, setMode] = useState<AppMode>(() => {
    const stored = sessionStorage.getItem(APP_MODE_KEY)
    if (stored === 'layout' || stored === 'review') return stored
    return 'layout'
  })
  const [activeTool, setActiveTool] = useState<ActiveTool>('select')
  const [debugColors, setDebugColors] = useState(() => readBool(DEBUG_COLORS_KEY, false))
  const [wireframe, setWireframe] = useState(() => readBool(WIREFRAME_KEY, false))
  useEffect(() => {
    sessionStorage.setItem(APP_MODE_KEY, mode)
  }, [mode])
  useEffect(() => {
    sessionStorage.setItem(DEBUG_COLORS_KEY, String(debugColors))
  }, [debugColors])
  useEffect(() => {
    sessionStorage.setItem(WIREFRAME_KEY, String(wireframe))
  }, [wireframe])
  // Shortcuts read the keyboard layout to tell which letters it can type (see `layoutKey`).
  useEffect(() => watchKeyboardLayout(), [])

  return (
    <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
      <AppModeCtx.Provider value={{ mode, setMode, activeTool, setActiveTool }}>
        <ReviewPrefsCtx.Provider value={{ debugColors, setDebugColors, wireframe, setWireframe }}>
          <div className="flex h-screen flex-col bg-background text-foreground">
            <AppContent />
          </div>
          <Notices />
        </ReviewPrefsCtx.Provider>
      </AppModeCtx.Provider>
    </ThemeProvider>
  )
}
