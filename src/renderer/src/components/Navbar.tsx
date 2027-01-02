import { Fragment, useLayoutEffect, useRef, useState } from 'react'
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
import { ReasonedButton } from '@/components/ui/reasoned-button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useProject } from '@/hooks/useProject'
import { useEditCommands } from '@/hooks/useEditCommands'
import { useArrangeCommands } from '@/hooks/useArrangeShortcuts'
import { usePocketRows } from '@/hooks/usePocketRows'
import { canRun } from '@/lib/arrange-commands'
import { GROUP_KEY, useGroupCommands } from '@/hooks/useGroupCommands'
import { JOIN_KEY, useJoinCommand } from '@/hooks/useJoinBins'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { useAppMode } from '@/hooks/useAppMode'
import { useAutoArrangeCommand } from '@/hooks/useAutoArrange'
import { showAppDialog } from '@/hooks/useAppDialogs'
import { newProject, openProject } from '@/hooks/useFileShortcuts'
import { GITHUB_REPO } from '@/lib/app-links'
import { MOD_KEY } from '@/lib/platform'
import { updateActions, useAppUpdate } from '@/hooks/useAppUpdate'
import type { UpdateState } from '../../../shared/types/updates'
import { updateMenuItems, type UpdateAction } from '@/lib/update-menu'
import { cn } from '@/lib/utils'
import { EXPORTING_TEXT, useExporting, useRequestExport } from '@/hooks/useExport'
import { useImportSvg } from '@/hooks/useImportSvg'
import ExportMenu, { ExportPlace } from './ExportMenu'
import NewFromExampleMenu from './NewFromExampleMenu'
import ReasonedMenuItem from './ReasonedMenuItem'
import { COMMAND_NAMES, MENU_NAMES, MODE_NAMES } from '../../../shared/names'
import { SquareDashedIcon, PrinterIcon } from 'lucide-react'

/** What the top bar hides when it has no room, in this order, as attributes on the bar. */
const HIDES = ['data-hide-app-name', 'data-hide-mode-names']

/**
 * Keeps the top bar inside the window whatever the font's width: hides names one kind at a time
 * (`HIDES`) until it fits, and shows them again once there is room. Returns whether Design's and
 * Print's names are hidden, for the buttons to say them another way.
 */
function useBarFit(
  bar: React.RefObject<HTMLElement | null>,
  menus: React.RefObject<HTMLElement | null>
): boolean {
  const [modeNamesHidden, setModeNamesHidden] = useState(false)
  useLayoutEffect(() => {
    const header = bar.current
    if (!header || !menus.current) return
    // Measured from all names showing, and settled before anything is drawn.
    const fit = (): void => {
      for (const name of HIDES) header.removeAttribute(name)
      for (const name of HIDES) {
        if (header.scrollWidth <= header.clientWidth) break
        header.setAttribute(name, '')
      }
      // The same value again draws nothing, and a new one changes no width.
      setModeNamesHidden(header.hasAttribute('data-hide-mode-names'))
    }
    // Observing starts with a call for the sizes as they are. The menus' width changes with the
    // font and with "Unsaved", and is never changed by `fit`, so this can't loop.
    const sizes = new ResizeObserver(fit)
    sizes.observe(header)
    sizes.observe(menus.current)
    return () => sizes.disconnect()
  }, [bar, menus])
  return modeNamesHidden
}

/**
 * The top bar: the menus, Design and Print, and Export in Print. The tools are not in it:
 * they are the rail beside the left panel (`ToolRail.tsx`). It fits every window from the 800px
 * minimum up, so the page never scrolls, and at that width Design and Print keep their names.
 * With a wider font the app's name goes first, then Design's and Print's, each when the bar no
 * longer fits with it (`useBarFit`). Their icons stay, and each shows its name when it is pointed
 * at or has the keyboard.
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
  const modeNamesHidden = useBarFit(bar, menus)

  return (
    <NavbarRoot
      ref={bar}
      brand={<Logo />}
      // The UI package's bar is 56px tall by default, sized for a website.
      height="h-10"
      className="group/bar relative z-50 max-w-none [&>div]:max-w-none py-1.5 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
    >
      {/* The menus keep their width: shrunk, they would run under the switch and look like they fit. */}
      <NavbarContent ref={menus} className="shrink-0 gap-1">
        <AppMenubar />
        {isModified && (
          <ReasonedButton
            plain
            // It reads what is so, and says what a press does when it is pointed at.
            name={COMMAND_NAMES.save}
            shortcut={`${MOD_KEY}+S`}
            side="bottom"
            onClick={() => void saveProject()}
            className="ml-2 px-2 py-0.5 text-[10px] font-medium rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 hover:bg-amber-200 dark:hover:bg-amber-800/50 transition"
          >
            Unsaved
          </ReasonedButton>
        )}
      </NavbarContent>
      <NavbarActions className="ml-auto gap-2">
        <ViewModeToggle namesHidden={modeNamesHidden} />
        <PrintActions />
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
  const outlineHidden = useOutlineHidden((s) => s.hidden)
  const setOutlineHidden = useOutlineHidden((s) => s.setHidden)
  const { mode } = useAppMode()
  const edit = useEditCommands()
  const arrange = useArrangeCommands()
  const pocketRows = usePocketRows()
  const joinCommand = useJoinCommand()
  const grouping = useGroupCommands()
  const autoArrange = useAutoArrangeCommand()
  const updateState = useAppUpdate()

  const exporting = useExporting()
  const requestExport = useRequestExport()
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
          <NewFromExampleMenu />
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
          {exporting ? (
            <ReasonedMenuItem
              as={MenubarItem}
              label={COMMAND_NAMES.export}
              disabled
              reason={EXPORTING_TEXT}
              onSelect={() => undefined}
            />
          ) : (
            <MenubarSub>
              <MenubarSubTrigger>{COMMAND_NAMES.export}</MenubarSubTrigger>
              <MenubarSubContent>
                <MenubarItem onSelect={() => requestExport('stl')}>
                  {COMMAND_NAMES.exportStl}
                </MenubarItem>
                <MenubarItem onSelect={() => requestExport('3mf')}>
                  {COMMAND_NAMES.export3mf}
                </MenubarItem>
              </MenubarSubContent>
            </MenubarSub>
          )}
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
          {/* In Print too: the same panel lists the export there. */}
          <MenubarItem onSelect={() => setOutlineHidden(!outlineHidden)}>
            {outlineHidden ? COMMAND_NAMES.showOutline : COMMAND_NAMES.hideOutline}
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
          <MenubarItem disabled={!autoArrange.canArrange} onSelect={autoArrange.open}>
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

const MODES = [
  { value: 'layout', Icon: SquareDashedIcon },
  { value: 'review', Icon: PrinterIcon }
] as const

function ViewModeToggle({ namesHidden }: { namesHidden: boolean }) {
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
      {MODES.map(({ value, Icon }) => (
        <ToggleGroupItem key={value} value={value} className="gap-1.5" asChild>
          {/* With its name hidden it is an icon, and shows the name as an icon button does. */}
          <ReasonedButton plain name={MODE_NAMES[value]} iconOnly={namesHidden} side="bottom">
            <Icon className="size-3.5" />
            <span className="group-data-hide-mode-names/bar:sr-only">{MODE_NAMES[value]}</span>
          </ReasonedButton>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** Export, in Print. In Design its place is kept empty, so the mode switch does not move. */
function PrintActions() {
  const { mode } = useAppMode()
  return mode === 'review' ? <ExportMenu /> : <ExportPlace />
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
