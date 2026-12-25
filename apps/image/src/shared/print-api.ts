import type { PrintDialogOutcome } from '@genoffice/electron-utils/print-window'
import type { PrintLayoutBridge } from '@genoffice/electron-utils/print-layout-bridge'

/** The picture as it stands, edits included, packed for the paper. */
export interface ImagePrintJob {
  title: string
  bytes: Uint8Array
  mime: 'image/jpeg' | 'image/png'
  /** in picture pixels; `bytes` may hold fewer */
  width: number
  height: number
}

export interface ImagePrintApi {
  /** the system's own print dialog, nothing arranged */
  plain(job: ImagePrintJob): Promise<PrintDialogOutcome>
  layout: PrintLayoutBridge<ImagePrintJob>
}
