import { useAppMode } from '@/hooks/useAppMode'
import PlatesPanel from './PlatesPanel'
import BaseplatesSection from './left-panel/BaseplatesSection'
import BinsSection from './left-panel/BinsSection'
import BuildWarnings from './left-panel/BuildWarnings'
import ExportLists from './left-panel/ExportLists'
import LeftPanel, { PanelList } from './left-panel/LeftPanel'
import LeftPanelTabs from './left-panel/LeftPanelTabs'
import LibraryTab from './left-panel/LibraryTab'
import NotInABinSection from './left-panel/NotInABinSection'
import PrinterSection from './left-panel/PrinterSection'
import SpaceSection from './left-panel/SpaceSection'
import { useOutline } from './left-panel/useOutline'

/**
 * The left panel and what it holds now: Print's sections, or Design's two tabs, Outline with
 * its sections and Library. This is the only place that knows which. The outline's sections are
 * the same whatever tool is active and whichever side of the project is worked on, the
 * baseplates or the bins (`useBaseplateWork`). A section (`left-panel/`) takes what it shows from
 * hooks and props and never asks the mode, the tool or whether baseplates are being worked on.
 * Print's use `useExport`, which has plates only in Print.
 */
export default function Sidebar(): React.JSX.Element {
  const { mode } = useAppMode()

  // One panel whatever it holds: its element is read from outside (see LeftPanel).
  return (
    <LeftPanel>
      {mode === 'review' ? (
        <PanelList>
          <PrintSections />
        </PanelList>
      ) : (
        <LeftPanelTabs outline={<DesignSections />} library={<LibraryTab />} />
      )}
    </LeftPanel>
  )
}

/**
 * The outline of the project: the drawer, the baseplates, the bins, each with what is in it, and
 * then what is in no bin.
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
    </>
  )
}

function PrintSections(): React.JSX.Element {
  return (
    <>
      <PrinterSection />
      <PlatesPanel />
      <ExportLists />
      <BuildWarnings />
    </>
  )
}
