import { usePocketLibrary } from '@/hooks/usePocketLibrary'
import { SidebarSection } from '../SidebarSection'
import PocketLibraryFields from './PocketLibraryFields'
import { SECTION_NAMES } from '../../../../shared/names'

/** Pocket library: its fields under a title that shows and hides them. */
export default function PocketLibrarySection(): React.JSX.Element {
  const open = usePocketLibrary((s) => s.open)

  return (
    <SidebarSection
      title={SECTION_NAMES.pocketLibrary}
      open={open}
      onOpenChange={(to) => usePocketLibrary.setState({ open: to })}
    >
      <PocketLibraryFields />
    </SidebarSection>
  )
}
