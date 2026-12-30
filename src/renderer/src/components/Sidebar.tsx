import { useAppMode } from '@/hooks/useAppMode'
import { useWorkingOnBaseplates } from '@/hooks/useBaseplateWork'
import PlatesPanel from './PlatesPanel'
import AddBaseplateSection from './left-panel/AddBaseplateSection'
import AddBinSection from './left-panel/AddBinSection'
import BaseplatesSection from './left-panel/BaseplatesSection'
import BinsSection from './left-panel/BinsSection'
import BuildWarnings from './left-panel/BuildWarnings'
import DrawerSection from './left-panel/DrawerSection'
import ExportLists from './left-panel/ExportLists'
import LeftPanel from './left-panel/LeftPanel'
import PocketLibrarySection from './left-panel/PocketLibrarySection'
import ShapesSection from './left-panel/ShapesSection'
import { useItemLists } from './left-panel/useItemLists'

/**
 * The left panel and what it lists now: Preview's sections, the ones for work on baseplates
 * (spec 014), or Design's. This is the only place that knows which. A section (`left-panel/`)
 * takes what it shows from hooks and props and never asks the mode, the tool or whether
 * baseplates are being worked on. Preview's two use `useExport`, which has plates only in
 * Preview.
 */
export default function Sidebar(): React.JSX.Element {
  const { mode } = useAppMode()
  const baseplates = useWorkingOnBaseplates()

  // One panel whatever it lists: its element is read from outside (see LeftPanel).
  return (
    <LeftPanel>
      {mode === 'review' ? (
        <PreviewSections />
      ) : baseplates ? (
        <BaseplateToolSections />
      ) : (
        <DesignSections />
      )}
    </LeftPanel>
  )
}

function DesignSections(): React.JSX.Element {
  // The two lists select as one, so they share what a click on a row goes by.
  const lists = useItemLists()

  return (
    <>
      <AddBinSection />
      <PocketLibrarySection />
      <BinsSection lists={lists} />
      <ShapesSection lists={lists} />
    </>
  )
}

/** The baseplates in place of the bins and shapes. */
function BaseplateToolSections(): React.JSX.Element {
  return (
    <>
      <AddBaseplateSection />
      <DrawerSection />
      <BaseplatesSection />
    </>
  )
}

function PreviewSections(): React.JSX.Element {
  return (
    <>
      <PlatesPanel />
      <ExportLists />
      <BuildWarnings />
    </>
  )
}
