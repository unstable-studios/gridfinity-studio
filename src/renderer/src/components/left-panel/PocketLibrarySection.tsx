import { usePocketLibrary } from '@/hooks/usePocketLibrary'
import { SidebarSection } from '../SidebarSection'
import PocketLibraryFields from './PocketLibraryFields'

/** Pocket library: its fields under a title that shows and hides them. */
export default function PocketLibrarySection(): React.JSX.Element {
  const open = usePocketLibrary((s) => s.open)

  return (
    <SidebarSection
      title="Pocket library"
      open={open}
      onOpenChange={(to) => usePocketLibrary.setState({ open: to })}
    >
      <PocketLibraryFields />
    </SidebarSection>
  )
}
