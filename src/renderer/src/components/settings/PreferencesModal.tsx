import { useId, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { binFloorWarnings } from '@/lib/pocket-floor'
import { useProject } from '@/hooks/useProject'
import { isBinGroup, useEngineState, useLayoutEngine } from '@/layout-engine'
import { useTheme } from '@unstable-studios/ui'
import { Button } from '@unstable-studios/ui'
import ColorPicker from '@/components/ui/color-picker'
import { ReasonedButton } from '@/components/ui/reasoned-button'
import GridfinitySettings from './GridfinitySettings'
import {
  canBeNewProjectDefault,
  isNewProjectDefault,
  saveNewProjectDefaults
} from '@/lib/new-project-defaults'
import { cn } from '@/lib/utils'
import {
  loadThemeConfig,
  saveThemeConfig,
  DEFAULT_THEME_CONFIG,
  type ThemeConfig,
  type CanvasThemeColors
} from '@/lib/theme-config'
import type { DisplayUnit } from '../../../../shared/types/units'
import type { GridfinityConfig } from '../../../../shared/types/project'

interface PreferencesModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function PreferencesModal({
  open,
  onOpenChange
}: PreferencesModalProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Preferences</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="general" orientation="vertical">
          <div className="flex gap-4 h-[420px]">
            {/* Grouped by where a setting is kept: on this computer, or in the project file. */}
            <TabsList className="w-32 shrink-0 border-r border-zinc-200 dark:border-zinc-800 pr-4">
              <TabGroupLabel>App</TabGroupLabel>
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="colors">Colors</TabsTrigger>
              <TabGroupLabel className="mt-3">This project</TabGroupLabel>
              <TabsTrigger value="units">Units</TabsTrigger>
              <TabsTrigger value="gridfinity">Gridfinity</TabsTrigger>
            </TabsList>
            <div className="flex-1 min-w-0 overflow-y-auto">
              <TabsContent value="general">
                <GeneralTab />
              </TabsContent>
              <TabsContent value="units">
                <UnitsTab />
              </TabsContent>
              <TabsContent value="gridfinity">
                <GridfinityTab />
              </TabsContent>
              <TabsContent value="colors">
                <ColorsTab />
              </TabsContent>
            </div>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

function TabGroupLabel({
  className,
  children
}: {
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    // Headings for the eye only: a tab list may hold nothing but tabs.
    <p
      aria-hidden="true"
      className={cn(
        'px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400',
        className
      )}
    >
      {children}
    </p>
  )
}

function GeneralTab(): React.JSX.Element {
  const { theme, setTheme } = useTheme()

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Theme
        </label>
        <ToggleGroup
          type="single"
          value={theme}
          onValueChange={(value) => {
            if (value) setTheme(value as 'system' | 'light' | 'dark')
          }}
        >
          <ToggleGroupItem value="system">System</ToggleGroupItem>
          <ToggleGroupItem value="light">Light</ToggleGroupItem>
          <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  )
}

function UnitsTab(): React.JSX.Element {
  const { project, updateSettings } = useProject()
  const currentUnit = (project?.settings.units ?? 'mm') as DisplayUnit

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Display unit
        </label>
        <ToggleGroup
          type="single"
          value={currentUnit}
          onValueChange={(value) => {
            if (value) updateSettings({ units: value as DisplayUnit })
          }}
        >
          <ToggleGroupItem value="mm">mm</ToggleGroupItem>
          <ToggleGroupItem value="cm">cm</ToggleGroupItem>
          <ToggleGroupItem value="in">in</ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  )
}

function GridfinityTab(): React.JSX.Element {
  const { project, updateGridfinity } = useProject()
  const engine = useLayoutEngine()
  // Re-read the engine whenever it changes so the lock follows the canvas.
  useEngineState()
  const bins = (engine?.getAllGroups() ?? []).filter(isBinGroup)
  const baseUnitLocked = bins.length > 0 || (engine?.getAllBaseplates() ?? []).length > 0

  if (!project) {
    return (
      <p className="text-sm text-muted-foreground">
        Open a project to change its Gridfinity settings.
      </p>
    )
  }

  // Those the bins' own properties show, which Preferences covers.
  const depthWarnings = bins.flatMap((bin) => {
    const shapes = bin.childIds.flatMap((id) => engine?.getShape(id) ?? [])
    return binFloorWarnings(bin, shapes, project.gridfinity, true)
  })

  const handleChange = (config: GridfinityConfig): void => {
    updateGridfinity(config)
  }

  return (
    <div className="space-y-4">
      <GridfinitySettings
        config={project.gridfinity}
        onChange={handleChange}
        baseUnitLocked={baseUnitLocked}
        depthWarnings={depthWarnings}
      />
      <NewProjectDefaults config={project.gridfinity} />
    </div>
  )
}

/** Keep this project's settings as what new projects start with. */
function NewProjectDefaults({ config }: { config: GridfinityConfig }): React.JSX.Element {
  // The saved defaults are not React state, so a save has to ask for a new render.
  const [, setSaves] = useState(0)
  const isDefault = isNewProjectDefault(config)
  const usable = canBeNewProjectDefault(config)
  const noteId = useId()

  return (
    <div className="space-y-1.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
      <ReasonedButton
        variant="outline"
        size="sm"
        className="w-full"
        // Dimmed, it is the line under it that says why: these are the settings new projects
        // start with already, or a project can't start with them.
        reasonId={isDefault || !usable ? noteId : null}
        onClick={() => {
          saveNewProjectDefaults(config)
          setSaves((count) => count + 1)
        }}
      >
        Use for new projects
      </ReasonedButton>
      <p id={noteId} className="text-xs text-zinc-500 dark:text-zinc-400">
        {isDefault
          ? 'New projects start with these settings.'
          : usable
            ? 'New projects start with different settings.'
            : 'A project can’t start with these settings. Check the base unit, unit height and tolerance.'}
      </p>
    </div>
  )
}

const COLOR_LABELS: Record<keyof CanvasThemeColors, string> = {
  layoutBg: 'Design background',
  layoutGrid: 'Design grid',
  reviewBg: 'Print background',
  reviewFloor: 'Print floor',
  reviewFog: 'Print fog',
  meshColor: 'Model color',
  baseplateColor: 'Baseplate color',
  emptyState: 'Empty Print view'
}

function ColorSection({
  mode,
  colors,
  onUpdate
}: {
  mode: 'dark' | 'light'
  colors: CanvasThemeColors
  onUpdate: (mode: 'dark' | 'light', key: keyof CanvasThemeColors, value: string) => void
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {mode === 'dark' ? 'Dark' : 'Light'}
      </h4>
      {(Object.keys(COLOR_LABELS) as Array<keyof CanvasThemeColors>).map((key) => (
        <ColorPicker
          key={key}
          value={colors[key]}
          onChange={(value) => onUpdate(mode, key, value)}
          label={COLOR_LABELS[key]}
        />
      ))}
    </div>
  )
}

function ColorsTab(): React.JSX.Element {
  const [config, setConfig] = useState<ThemeConfig>(loadThemeConfig)

  const updateColor = (
    mode: 'dark' | 'light',
    key: keyof CanvasThemeColors,
    value: string
  ): void => {
    const updated = {
      ...config,
      [mode]: { ...config[mode], [key]: value }
    }
    setConfig(updated)
    saveThemeConfig(updated)
  }

  const resetToDefaults = (): void => {
    setConfig(DEFAULT_THEME_CONFIG)
    saveThemeConfig(DEFAULT_THEME_CONFIG)
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Canvas colors for each theme. Restart the app to apply.
      </p>
      <div className="grid grid-cols-2 gap-6">
        <ColorSection mode="dark" colors={config.dark} onUpdate={updateColor} />
        <ColorSection mode="light" colors={config.light} onUpdate={updateColor} />
      </div>
      <Button variant="outline" size="sm" onClick={resetToDefaults}>
        Reset to defaults
      </Button>
    </div>
  )
}
