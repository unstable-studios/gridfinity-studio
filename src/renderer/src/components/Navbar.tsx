import { Fragment, useLayoutEffect, useRef } from 'react'
import Logo from './Logo'
import {
  Navbar as NavbarRoot,
  NavbarContent,
  NavbarActions,
  ThemeToggle
} from '@unstable-studios/ui'
import {
  Menubar,
  MenubarMenu,
  MenubarTrigger,
  MenubarContent,
  MenubarItem,
  MenubarSeparator,
  MenubarSub,
  MenubarSubTrigger,
  MenubarSubContent,
  MenubarShortcut
} from '@/components/ui/menubar'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useProject } from '@/hooks/useProject'
import { useEditCommands } from '@/hooks/useEditCommands'
import { useArrangeCommands } from '@/hooks/useArrangeShortcuts'
import { usePocketRows } from '@/hooks/usePocketRows'
import { canRun } from '@/lib/arrange-commands'
import { GROUP_KEY, useGroupCommands } from '@/hooks/useGroupCommands'
import { JOIN_KEY, useJoinCommand } from '@/hooks/useJoinBins'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { useAppMode } from '@/hooks/useAppMode'
import { useWorkingOnBaseplates } from '@/hooks/useBaseplateWork'
import { showAppDialog } from '@/hooks/useAppDialogs'
import { newProject, openProject } from '@/hooks/useFileShortcuts'
import { isBinGroup, useEngineState, useLayoutEngine } from '@/layout-engine'
import { isHollowBin } from '@/layout-engine/bin-contents'
import { GITHUB_REPO } from '@/lib/app-links'
import { MOD_KEY } from '@/lib/platform'
import { updateActions, useAppUpdate } from '@/hooks/useAppUpdate'
import type { UpdateState } from '../../../shared/types/updates'
import { updateMenuItems, type UpdateAction } from '@/lib/update-menu'
import { cn } from '@/lib/utils'
import { useExport } from '@/hooks/useExport'
import { useImportSvg } from '@/hooks/useImportSvg'
import ExportMenu from './ExportMenu'
import ReasonedMenuItem from './ReasonedMenuItem'
import {
  COMMAND_NAMES,
  MENU_NAMES,
  MODE_NAMES,
  PANEL_NAMES,
  TOOLS,
  TOOL_NAMES
} from '../../../shared/names'
import type { ToolId } from '../../../shared/names'
import {
  SquareDashedIcon,
  BoxIcon,
  MousePointerIcon,
  Grid2x2PlusIcon,
  SquareIcon,
  CircleIcon,
  PentagonIcon,
  Columns2Icon,
  Grid3x3Icon
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

/** What the top bar hides when it has no room, in this order, as attributes on the bar. */
const HIDES = [
  'data-hide-baseplate-name',
  'data-hide-tool-names',
  'data-hide-app-name',
  'data-hide-mode-names'
]

/**
 * Keeps the top bar inside the window whatever the font's width: hides names one kind at a time
 * (`HIDES`) until it fits, and shows them again once there is room.
 */
function useBarFit(
  bar: React.RefObject<HTMLElement | null>,
  menus: React.RefObject<HTMLElement | null>
): void {
  useLayoutEffect(() => {
    const header = bar.current
    if (!header || !menus.current) return
    // Measured from all names showing, and settled before anything is drawn.
    const fit = (): void => {
      for (const name of HIDES) header.removeAttribute(name)
      for (const name of HIDES) {
        if (header.scrollWidth <= header.clientWidth) return
        header.setAttribute(name, '')
      }
    }
    // Observing starts with a call for the sizes as they are. The menus' width changes with the
    // font and with "Unsaved", and is never changed by `fit`, so this can't loop.
    const sizes = new ResizeObserver(fit)
    sizes.observe(header)
    sizes.observe(menus.current)
    return () => sizes.disconnect()
  }, [bar, menus])
}

/**
 * The top bar. It fits every window from the 800px minimum up, so the page never scrolls. As the
 * window narrows, the Baseplate tool's name goes first, so the default window has room for the
 * other tools' names; then those, then the app's name, then Design and Preview, each when the bar
 * no longer fits with it (`useBarFit`). Their icons stay, with the name as a tooltip.
 *
 * It draws the bar and nothing else. The keyboard shortcuts, the close guard, the update state,
 * the window title and every dialog are `AppHost`'s: the menus here read commands from hooks that
 * register nothing, and open dialogs through `showAppDialog`.
 */
export default function Navbar(): React.JSX.Element {
  const isModified = useProject((s) => s.isModified)
  const { saveProject } = useProject()

  const bar = useRef<HTMLElement>(null)
  const menus = useRef<HTMLElement>(null)
  useBarFit(bar, menus)

  return (
    <NavbarRoot
      ref={bar}
      brand={<Logo />}
      // The UI package's bar is 56px tall by default, sized for a website. 40px fits the tools.
      height="h-10"
      className="group/bar relative z-50 max-w-none [&>div]:max-w-none py-1.5 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
    >
      {/* The menus keep their width: shrunk, they would run under the tools and look like they fit. */}
      <NavbarContent ref={menus} className="shrink-0 gap-1">
        <AppMenubar />
        {isModified && (
          <button
            type="button"
            onClick={() => void saveProject()}
            className="ml-2 px-2 py-0.5 text-[10px] font-medium rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 hover:bg-amber-200 dark:hover:bg-amber-800/50 transition"
            title={`${COMMAND_NAMES.save} (${MOD_KEY}+S)`}
          >
            Unsaved
          </button>
        )}
      </NavbarContent>
      <NavbarActions className="ml-auto gap-2">
        <ViewModeToggle />
        {/* Export takes the tools' place in Preview, so the mode switch does not move. */}
        <div className="relative flex items-center">
          <ToolBar />
          <PreviewActions />
        </div>
        <ThemeToggle />
      </NavbarActions>
    </NavbarRoot>
  )
}

function AppMenubar() {
  const { project, saveProject, saveProjectAs, recentProjects } = useProject()
  // One value at a time: the store's history changes with every edit, which the menus do
  // not need to follow.
  const undo = useUndoRedo((s) => s.undo)
  const redo = useUndoRedo((s) => s.redo)
  const canUndo = useUndoRedo((s) => s.canUndo)
  const canRedo = useUndoRedo((s) => s.canRedo)
  const historyOpen = useUndoRedo((s) => s.historyOpen)
  const { mode } = useAppMode()
  const baseplates = useWorkingOnBaseplates()
  const edit = useEditCommands()
  const arrange = useArrangeCommands()
  const pocketRows = usePocketRows()
  const joinCommand = useJoinCommand()
  const grouping = useGroupCommands()
  const updateState = useAppUpdate()
  const engine = useLayoutEngine()
  const { tick } = useEngineState()
  void tick
  // Bins can't be moved while baseplates are worked on.
  const canAutoArrange =
    mode === 'layout' && !baseplates && engine !== null && engine.getAllGroups().some(isBinGroup)

  const { canExport, exportAs } = useExport()
  const { canImport, importFile } = useImportSvg()

  const hasProject = project !== null

  return (
    <Menubar>
      {/* ── File ── */}
      <MenubarMenu>
        <MenubarTrigger>{MENU_NAMES.file}</MenubarTrigger>
        <MenubarContent onCloseAutoFocus={(e) => e.preventDefault()}>
          <MenubarItem onSelect={() => void newProject()}>
            {COMMAND_NAMES.newProject}
            <MenubarShortcut>{MOD_KEY}+N</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onSelect={() => void openProject()}>
            {COMMAND_NAMES.openProject}
            <MenubarShortcut>{MOD_KEY}+O</MenubarShortcut>
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>{COMMAND_NAMES.openRecent}</MenubarSubTrigger>
            <MenubarSubContent>
              {recentProjects.length === 0 ? (
                <MenubarItem disabled>{COMMAND_NAMES.noRecentProjects}</MenubarItem>
              ) : (
                recentProjects.map((filePath) => (
                  <MenubarItem key={filePath} onSelect={() => void openProject(filePath)}>
                    {filePath.split(/[\\/]/).pop() ?? filePath}
                  </MenubarItem>
                ))
              )}
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarItem disabled={!hasProject} onSelect={() => void saveProject()}>
            {COMMAND_NAMES.save}
            <MenubarShortcut>{MOD_KEY}+S</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled={!hasProject} onSelect={() => void saveProjectAs()}>
            {COMMAND_NAMES.saveAs}
            <MenubarShortcut>{MOD_KEY}+Shift+S</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem disabled={!canImport} onSelect={() => void importFile()}>
            {COMMAND_NAMES.importSvg}
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger disabled={!canExport}>{COMMAND_NAMES.export}</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarItem onSelect={() => void exportAs('stl')}>
                {COMMAND_NAMES.exportStl}
              </MenubarItem>
              <MenubarItem onSelect={() => void exportAs('3mf')}>
                {COMMAND_NAMES.export3mf}
              </MenubarItem>
            </MenubarSubContent>
          </MenubarSub>
        </MenubarContent>
      </MenubarMenu>

      {/* ── Edit ── */}
      <MenubarMenu>
        <MenubarTrigger>{MENU_NAMES.edit}</MenubarTrigger>
        <MenubarContent onCloseAutoFocus={(e) => e.preventDefault()}>
          <MenubarItem disabled={!canUndo} onSelect={undo}>
            {COMMAND_NAMES.undo}
            <MenubarShortcut>{MOD_KEY}+Z</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled={!canRedo} onSelect={redo}>
            {COMMAND_NAMES.redo}
            <MenubarShortcut>{MOD_KEY}+Shift+Z</MenubarShortcut>
          </MenubarItem>
          <MenubarItem
            disabled={mode !== 'layout'}
            onSelect={() => useUndoRedo.setState({ historyOpen: !historyOpen })}
          >
            {historyOpen ? COMMAND_NAMES.hideHistory : COMMAND_NAMES.showHistory}
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem disabled={!edit.canCopy} onSelect={edit.cut}>
            {COMMAND_NAMES.cut}
            <MenubarShortcut>{MOD_KEY}+X</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled={!edit.canCopy} onSelect={edit.copy}>
            {COMMAND_NAMES.copy}
            <MenubarShortcut>{MOD_KEY}+C</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled={!edit.canPaste} onSelect={edit.paste}>
            {COMMAND_NAMES.paste}
            <MenubarShortcut>{MOD_KEY}+V</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled={!edit.canSelectAll} onSelect={edit.selectAll}>
            {COMMAND_NAMES.selectAll}
            <MenubarShortcut>{MOD_KEY}+A</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <ReasonedMenuItem
            as={MenubarItem}
            label={COMMAND_NAMES.pattern}
            disabled={!edit.canPattern}
            reason={edit.patternReason}
            onSelect={edit.pattern}
          />
          <ReasonedMenuItem
            as={MenubarItem}
            label={COMMAND_NAMES.unlockPattern}
            disabled={edit.unlockReason !== null}
            reason={edit.unlockReason}
            onSelect={edit.unlock}
          />
          <MenubarSeparator />
          <ReasonedMenuItem
            as={MenubarItem}
            label={COMMAND_NAMES.group}
            disabled={!grouping.canGroup}
            reason={grouping.groupReason}
            onSelect={grouping.group}
          >
            <MenubarShortcut>
              {MOD_KEY}+{GROUP_KEY.label}
            </MenubarShortcut>
          </ReasonedMenuItem>
          <MenubarItem disabled={!grouping.canUngroup} onSelect={grouping.ungroup}>
            {COMMAND_NAMES.ungroup}
            <MenubarShortcut>
              {MOD_KEY}+Shift+{GROUP_KEY.label}
            </MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onSelect={() => showAppDialog('preferences')}>
            {COMMAND_NAMES.preferences}
            <MenubarShortcut>{MOD_KEY}+,</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      {/* ── Arrange ── */}
      <MenubarMenu>
        <MenubarTrigger>{MENU_NAMES.arrange}</MenubarTrigger>
        <MenubarContent onCloseAutoFocus={(e) => e.preventDefault()}>
          {arrange.commands.map((command, place) => (
            <Fragment key={command.id}>
              {place > 0 && command.action.type !== arrange.commands[place - 1].action.type && (
                <MenubarSeparator />
              )}
              <MenubarItem disabled={!canRun(command)} onSelect={() => arrange.run(command.id)}>
                {command.label}
                <MenubarShortcut>
                  {MOD_KEY}+Shift+{command.keyLabel}
                </MenubarShortcut>
              </MenubarItem>
            </Fragment>
          ))}
          <MenubarSeparator />
          <MenubarItem disabled={!pocketRows.canArrange} onSelect={pocketRows.arrange}>
            {COMMAND_NAMES.arrangePocketRows}
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem disabled={!joinCommand.canJoin} onSelect={() => joinCommand.join()}>
            {COMMAND_NAMES.joinBins}
            <MenubarShortcut>
              {MOD_KEY}+{JOIN_KEY.label}
            </MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled={!canAutoArrange} onSelect={() => showAppDialog('autoArrange')}>
            {COMMAND_NAMES.autoArrange}
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      {/* ── Help ── */}
      <MenubarMenu>
        <MenubarTrigger className="relative">
          {MENU_NAMES.help}
          <UpdateBadge state={updateState} />
        </MenubarTrigger>
        <MenubarContent onCloseAutoFocus={(e) => e.preventDefault()}>
          <MenubarItem onSelect={() => showAppDialog('help')}>
            {COMMAND_NAMES.userGuide}
          </MenubarItem>
          <MenubarItem onSelect={() => window.open(GITHUB_REPO, '_blank')}>
            {COMMAND_NAMES.sourceCode}
          </MenubarItem>
          <MenubarItem onSelect={() => window.open(`${GITHUB_REPO}/issues/new`, '_blank')}>
            {COMMAND_NAMES.reportBug}
          </MenubarItem>
          <MenubarItem onSelect={() => showAppDialog('about')}>{COMMAND_NAMES.about}</MenubarItem>
          <MenubarSeparator />
          <MenubarItem disabled className="opacity-80 cursor-default">
            Version {__APP_VERSION__}
          </MenubarItem>
          <UpdateMenuItems state={updateState} actions={updateActions} />
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
  )
}

function ViewModeToggle() {
  const { mode, setMode, setActiveTool } = useAppMode()

  return (
    <ToggleGroup
      type="single"
      value={mode}
      onValueChange={(value) => {
        if (!value) return
        if (value === 'layout') {
          setMode('layout')
          setActiveTool('select')
        } else {
          setMode(value as 'review')
          setActiveTool(null)
        }
      }}
    >
      <ToggleGroupItem value="layout" title={MODE_NAMES.layout} className="gap-1.5">
        <SquareDashedIcon className="size-3.5" />
        <span className="group-data-hide-mode-names/bar:sr-only">{MODE_NAMES.layout}</span>
      </ToggleGroupItem>
      <ToggleGroupItem value="review" title={MODE_NAMES.review} className="gap-1.5">
        <BoxIcon className="size-3.5" />
        <span className="group-data-hide-mode-names/bar:sr-only">{MODE_NAMES.review}</span>
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

function PreviewActions() {
  const { mode } = useAppMode()
  if (mode !== 'review') return null
  return <ExportMenu className="absolute left-0" />
}

/** Whether the layout has a hollow bin to draw dividers in. Follows every change to it. */
function useHasHollowBin(): boolean {
  const engine = useLayoutEngine()
  // Read again on every change: a bin made hollow or solid changes no selection.
  useEngineState()
  return engine?.getAllGroups().some(isHollowBin) ?? false
}

/** Each tool's icon. Its name is in `TOOLS`. */
const TOOL_ICONS: Record<ToolId, LucideIcon> = {
  select: MousePointerIcon,
  bin: Grid2x2PlusIcon,
  rectangle: SquareIcon,
  circle: CircleIcon,
  polygon: PentagonIcon,
  divider: Columns2Icon,
  baseplate: Grid3x3Icon
}

function ToolBar() {
  const { mode, activeTool, setActiveTool } = useAppMode()
  const canDivide = useHasHollowBin()

  const hidden = mode !== 'layout'

  const tools = TOOLS.map((tool) => ({ ...tool, icon: TOOL_ICONS[tool.id] }))
  // Offered, and kept where the keyboard can reach it, with the reason it can't be used yet.
  const unavailable = (id: string): string | undefined =>
    id === 'divider' && !canDivide
      ? `${TOOL_NAMES.divider}. Make a bin hollow to add dividers to it.`
      : undefined

  return (
    <ToggleGroup
      type="single"
      aria-label={PANEL_NAMES.tools}
      // Hidden tools keep their width, so they must not take the keyboard either.
      inert={hidden}
      value={activeTool ?? ''}
      onValueChange={(value) => {
        if (value && !unavailable(value)) setActiveTool(value as typeof activeTool)
      }}
      className={`transition-opacity ${hidden ? 'opacity-0 pointer-events-none' : ''}`}
    >
      {tools.map((tool) => (
        <ToggleGroupItem
          key={tool.id}
          value={tool.id}
          aria-disabled={unavailable(tool.id) ? true : undefined}
          title={unavailable(tool.id) ?? tool.name}
          // Closer together than the mode switch, so the bar fits the default 1280px window.
          className="gap-1 px-1.5 aria-disabled:opacity-50 aria-disabled:cursor-not-allowed data-[state=on]:bg-blue-600 data-[state=on]:text-white dark:data-[state=on]:bg-blue-600 dark:data-[state=on]:text-white"
        >
          <tool.icon className="size-3.5" />
          <span
            className={cn(
              'group-data-hide-tool-names/bar:sr-only',
              tool.id === 'baseplate' && 'group-data-hide-baseplate-name/bar:sr-only'
            )}
          >
            {tool.name}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

// ─── Update status helpers ──────────────────────────────────────────────────

/**
 * Decorative dot on the Help menu trigger when an update is downloading,
 * ready, or errored. Hidden from screen readers — the actual textual status
 * lives inside the menu (UpdateMenuItems) and in an sr-only label here.
 */
function badgeStyle(state: UpdateState): { color: string; srLabel: string } | null {
  switch (state.kind) {
    case 'downloading':
      return { color: 'bg-blue-500', srLabel: 'Update downloading' }
    case 'downloaded':
      return { color: 'bg-green-500', srLabel: 'Update ready to install' }
    case 'error':
      return { color: 'bg-red-500', srLabel: 'Couldn’t update' }
    default:
      return null
  }
}

function UpdateBadge({ state }: { state: UpdateState }): React.JSX.Element | null {
  const style = badgeStyle(state)
  if (!style) return null
  return (
    <>
      <span
        aria-hidden="true"
        className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${style.color}`}
      />
      {/* The comma keeps it apart from "Help" when the two are read as one name. */}
      <span className="sr-only">, {style.srLabel}</span>
    </>
  )
}

/** The update lines of the Help menu: where things stand, and what can be done about it. */
function UpdateMenuItems({
  state,
  actions
}: {
  state: UpdateState
  actions: Record<UpdateAction, () => void>
}): React.JSX.Element {
  const tones = {
    good: 'text-green-700 dark:text-green-400 font-medium',
    // A line that only says something is disabled, and a disabled line is dimmed. This one
    // has to be read, so it is not.
    bad: 'text-red-700 dark:text-red-400 data-[disabled]:opacity-100'
  }
  return (
    <>
      {updateMenuItems(state).map(({ label, action, tone }, place) => (
        <MenubarItem
          // By place, not by label: the line stays the same element as its words change, so
          // the keyboard does not lose its place when a check starts.
          key={place}
          disabled={!action}
          className={cn('text-xs', tone && tones[tone])}
          onSelect={
            action
              ? (e) => {
                  // A check keeps the menu open, so its answer is seen where it was asked for.
                  if (action === 'check') e.preventDefault()
                  actions[action]()
                }
              : undefined
          }
        >
          {label}
        </MenubarItem>
      ))}
    </>
  )
}
