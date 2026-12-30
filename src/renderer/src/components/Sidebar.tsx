import { useAppMode } from '@/hooks/useAppMode'
import PlatesPanel from './PlatesPanel'
import BaseplatesSection from './left-panel/BaseplatesSection'
import BinsSection from './left-panel/BinsSection'
import BuildWarnings from './left-panel/BuildWarnings'
import ExportLists from './left-panel/ExportLists'
import LeftPanel from './left-panel/LeftPanel'
import NotInABinSection from './left-panel/NotInABinSection'
import PocketLibrarySection from './left-panel/PocketLibrarySection'
import SpaceSection from './left-panel/SpaceSection'
import { useOutline } from './left-panel/useOutline'

/**
 * The left panel and what it lists now: Preview's sections or Design's. This is the only place
 * that knows which. Design's are the same whatever tool is active and whichever side of the
 * project is worked on, the baseplates or the bins (`useBaseplateWork`). A section
 * (`left-panel/`) takes what it shows from hooks and props and never asks the mode, the tool or
 * whether baseplates are being worked on. Preview's two use `useExport`, which has plates only
 * in Preview.
 */
export default function Sidebar(): React.JSX.Element {
  const { mode } = useAppMode()

  // One panel whatever it lists: its element is read from outside (see LeftPanel).
  return <LeftPanel>{mode === 'review' ? <PreviewSections /> : <DesignSections />}</LeftPanel>
}

/**
 * The outline of the project: the drawer, the baseplates, the bins, each with what is in it, then
 * what is in no bin, and the pocket library last.
 */
function DesignSections(): React.JSX.Element {
  // The sections that list rows select as one list, so they share what a click on a row goes by.
  const outline = useOutline()

  return (
    <>
      <SpaceSection outline={outline} />
      <BaseplatesSection outline={outline} />
      <BinsSection outline={outline} />
      <NotInABinSection outline={outline} />
      <PocketLibrarySection />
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
