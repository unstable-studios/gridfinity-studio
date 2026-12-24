import { ElectronAPI } from '@electron-toolkit/preload'
import type { ProjectData } from '../shared/types/project'
import type { UpdateState } from '../shared/types/updates'
import type { OperationResult } from '../shared/types/results'
import type { SvgFile } from '../shared/types/import'
import type { BatchExport, BatchExportFile, ExportFormat } from '../shared/types/export'

interface UpdatesAPI {
  getState: () => Promise<UpdateState>
  onStateChange: (handler: (state: UpdateState) => void) => () => void
  installNow: () => Promise<void>
  check: () => Promise<void>
}

interface CloseGuardAPI {
  mayReplaceProject: () => Promise<boolean>
  setUnsaved: (unsaved: boolean) => void
  setTyping: (typing: boolean) => void
  onFinishTyping: (finish: () => boolean) => () => void
  onSaveRequested: (save: () => Promise<boolean>) => () => void
}

interface ProjectAPI {
  save: (
    projectData: ProjectData,
    filePath?: string,
    suggestedPath?: string
  ) => Promise<OperationResult<string>>
  load: (filePath?: string) => Promise<OperationResult<{ project: ProjectData; filePath: string }>>
  validate: (projectData: unknown) => Promise<OperationResult>
  new: () => Promise<OperationResult<ProjectData>>
  getRecent: () => Promise<OperationResult<string[]>>
}

interface ImportAPI {
  /** Ask for an SVG file and read it. */
  svg: () => Promise<OperationResult<SvgFile>>
}

interface ExportAPI {
  stl: (stlData: ArrayBuffer, suggestedName?: string) => Promise<OperationResult<string>>
  threemf: (data: ArrayBuffer, suggestedName?: string) => Promise<OperationResult<string>>
  batch: (files: BatchExportFile[], format: ExportFormat) => Promise<OperationResult<BatchExport>>
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      project: ProjectAPI
      import: ImportAPI
      export: ExportAPI
      updates: UpdatesAPI
      closeGuard: CloseGuardAPI
    }
  }
}
