import { useId, useMemo } from 'react'
import { useProject } from '@/hooks/useProject'
import type { LayoutShape } from '@/layout-engine/types'
import { storedName } from '@/lib/item-name'
import { LOOSE_POCKET_TEXT, OUTSIDE_GROUPS_BIN_TEXT, isLoosePocket } from '@/lib/loose-pockets'
import { enginePatternWarnings } from '@/lib/pattern-edits'
import { patternCounts, patternLabel } from '@/lib/pattern-tree'
import { patternWarningText } from '@/lib/pattern-warnings'
import { sentence } from '@/lib/sentence'
import { shapeTypeLabel } from '@/lib/shape-labels'
import { shapeWallIssue, wallIssueText, type WallIssue } from '@/lib/wall-clearance'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { SidebarSection } from '../SidebarSection'
import OutlineRow from './OutlineRow'
import OutlineTree from './OutlineTree'
import { listRows, renamingProps } from './item-rows'
import type { RowElement } from './item-rows'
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
  const titleId = useId()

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
  const shapeRows = (shape: LayoutShape, depth: number): RowElement[] => {
    const levels = patternLevels.get(shape.id) ?? []
    const wallIssue = wallIssues.get(shape.id)
    const warning = isLoosePocket(shape)
      ? outside.has(shape.id)
        ? OUTSIDE_GROUPS_BIN_TEXT
        : LOOSE_POCKET_TEXT
      : wallIssue && sentence(wallIssueText(wallIssue))
    const name = storedName(shape.metadata) ?? shapeTypeLabel(shape.type)
    // A pattern's levels, outermost first, then its source.
    return [
      ...levels.map((pattern, level) => (
        <OutlineRow
          key={pattern.id}
          id={pattern.id}
          depth={depth + level}
          name={patternLabel(pattern)}
          kind={patternCounts(pattern)}
          selected={selectedIds.includes(pattern.id)}
          warning={patternIssues.get(pattern.id)?.map(patternWarningText).join(' ') || undefined}
          onClick={(e) => handleRowClick(pattern.id, e)}
          onContextMenu={() => selectForMenu(pattern.id)}
        />
      )),
      <OutlineRow
        key={shape.id}
        id={shape.id}
        depth={depth + levels.length}
        name={name}
        kind={shapeTypeLabel(shape.type)}
        selected={selectedIds.includes(shape.id)}
        warning={warning || undefined}
        {...renamingProps(renamingId, shape.id, 'Shape name', name, (next) =>
          renameShape(shape.id, next)
        )}
        onClick={(e) => handleRowClick(shape.id, e)}
        onContextMenu={() => selectForMenu(shape.id)}
      />
    ]
  }

  if (shapes.length === 0) return null
  return (
    <SidebarSection title={`${SECTION_NAMES.shapes} (${shapes.length})`} titleId={titleId}>
      <OutlineTree labelledBy={titleId} multiselectable>
        {listRows(lists, shapeSections, shapeRows)}
      </OutlineTree>
    </SidebarSection>
  )
}
