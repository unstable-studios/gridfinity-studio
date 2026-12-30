import { useMemo } from 'react'
import { useRenaming } from '@/hooks/useEditCommands'
import { useProject } from '@/hooks/useProject'
import type { LayoutShape } from '@/layout-engine/types'
import { storedName } from '@/lib/item-name'
import { RENAME_ROW_CLASS, listRowClass } from '@/lib/list-row'
import { LOOSE_POCKET_TEXT, OUTSIDE_GROUPS_BIN_TEXT, isLoosePocket } from '@/lib/loose-pockets'
import { enginePatternWarnings } from '@/lib/pattern-edits'
import { patternCounts, patternLabel } from '@/lib/pattern-tree'
import { patternWarningText } from '@/lib/pattern-warnings'
import { shapeTypeLabel } from '@/lib/shape-labels'
import { shapeWallIssue, wallIssueText, type WallIssue } from '@/lib/wall-clearance'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import EditContextMenu from '../EditContextMenu'
import NameField from '../NameField'
import { SidebarSection } from '../SidebarSection'
import { listRows, sentence, treeIndent } from './item-rows'
import type { ItemLists } from './useItemLists'
import { SECTION_NAMES } from '../../../../shared/names'

/**
 * Shapes: a row for each shape, under the rows of the patterns on it and of the group it is in.
 * Nothing with no shapes.
 */
export default function ShapesSection({ lists }: { lists: ItemLists }): React.JSX.Element | null {
  const { engine, selectedIds, renamingId, groups, binGroups, shapes, patterns } = lists
  const { patternLevels, shapeSections, outside, handleRowClick, selectForMenu } = lists
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG

  // Patterns whose copies reach outside their bin or overlap. A warning, never a block.
  const patternIssues = useMemo(
    () => (engine ? enginePatternWarnings(engine) : new Map<string, never>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, shapes, groups, patterns]
  )

  // Shapes that come too close to their bin's wall. A warning, never a block.
  const wallIssues = useMemo(() => {
    const found = new Map<string, WallIssue>()
    for (const shape of shapes) {
      const bin = binGroups.find((group) => group.id === shape.groupId)
      const issue = bin && shapeWallIssue(bin, shape, gridfinity)
      if (issue) found.set(shape.id, issue)
    }
    return found
  }, [shapes, binGroups, gridfinity])

  const renameShape = (id: string, name: string): void => {
    const shape = engine?.getShape(id)
    if (shape) engine?.updateShape(id, { metadata: { ...shape.metadata, name } })
  }

  /** The rows of a shape and of the patterns on it, `depth` steps into the tree. */
  const shapeRows = (shape: LayoutShape, depth: number): React.JSX.Element[] => {
    const isSelected = selectedIds.includes(shape.id)
    const levels = patternLevels.get(shape.id) ?? []
    const wallIssue = wallIssues.get(shape.id)
    const warning = isLoosePocket(shape)
      ? outside.has(shape.id)
        ? OUTSIDE_GROUPS_BIN_TEXT
        : LOOSE_POCKET_TEXT
      : wallIssue && sentence(wallIssueText(wallIssue))
    if (renamingId === shape.id) {
      return [
        <NameField
          key={shape.id}
          autoFocus
          aria-label="Shape name"
          className={RENAME_ROW_CLASS}
          value={storedName(shape.metadata) ?? shapeTypeLabel(shape.type)}
          onRename={(name) => renameShape(shape.id, name)}
          onDone={() => useRenaming.setState({ id: null })}
        />
      ]
    }
    const row = (
      <button
        key={shape.id}
        type="button"
        data-row={shape.id}
        aria-pressed={isSelected}
        className={listRowClass(isSelected)}
        style={treeIndent(depth + levels.length)}
        onClick={(e) => handleRowClick(shape.id, e)}
        onDoubleClick={() => useRenaming.setState({ id: shape.id })}
        onContextMenu={() => selectForMenu(shape.id)}
      >
        <span className="font-medium">
          {storedName(shape.metadata) ?? shapeTypeLabel(shape.type)}
        </span>{' '}
        <span className="ml-1 opacity-60">{shapeTypeLabel(shape.type)}</span>
        {warning && (
          <span
            className={`float-right pl-2 ${isSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
            title={warning}
          >
            <span aria-hidden="true">⚠</span>
            <span className="sr-only">, {warning}</span>
          </span>
        )}
      </button>
    )
    // A pattern's levels, outermost first, then its source.
    return [
      ...levels.map((pattern, level) => {
        const patternSelected = selectedIds.includes(pattern.id)
        const issues = patternIssues.get(pattern.id)
        const issueText = issues?.map(patternWarningText).join(' ')
        return (
          <button
            key={pattern.id}
            type="button"
            data-row={pattern.id}
            aria-pressed={patternSelected}
            className={listRowClass(patternSelected)}
            style={treeIndent(depth + level)}
            onClick={(e) => handleRowClick(pattern.id, e)}
            onContextMenu={() => selectForMenu(pattern.id)}
          >
            <span className="font-medium">{patternLabel(pattern)}</span>{' '}
            <span className="ml-1 opacity-60">{patternCounts(pattern)}</span>
            {issueText && (
              <span
                className={`float-right pl-2 ${patternSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
                title={issueText}
              >
                <span aria-hidden="true">⚠</span>
                <span className="sr-only">, {issueText}</span>
              </span>
            )}
          </button>
        )
      }),
      row
    ]
  }

  if (shapes.length === 0) return null
  return (
    <SidebarSection title={`${SECTION_NAMES.shapes} (${shapes.length})`}>
      <EditContextMenu>
        <div className="space-y-0.5">{listRows(lists, shapeSections, shapeRows)}</div>
      </EditContextMenu>
    </SidebarSection>
  )
}
