/** Printing: one picture on one sheet, through the print layout all editors share. */
import { writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { BrowserWindow, app, dialog, ipcMain } from 'electron'
import { PDFDocument } from 'pdf-lib'
import { configuredDefaultSaveDir, showSaveDialogWithMemory } from '@genoffice/electron-utils'
import {
  LABEL_SPEC_FILE_NAME,
  ensurePrintLayoutIpc,
  imageSaveDialogSpec,
  registerPrintLayoutIpc,
  type PrintLayoutInvokeEvent,
} from '@genoffice/electron-utils/print-arranged'
import { uprightPageRules, uprightPaperPt } from '@genoffice/electron-utils/print-upright'
import { printHtmlDocument } from '@genoffice/electron-utils/print-window'
import { IMAGE_CHANNELS } from '../shared/ipc'
import type { ImagePrintJob } from '../shared/print-api'
import { printPageOf } from '../shared/print-page'
import { tm } from './i18n-main'

const PT = 72

function jobOf(value: unknown): ImagePrintJob {
  const job = value as Partial<ImagePrintJob> | null | undefined
  const sized = [job?.width, job?.height].every((v) => typeof v === 'number' && v >= 1)
  const known = job?.mime === 'image/jpeg' || job?.mime === 'image/png'
  if (!sized || !known || !(job?.bytes instanceof Uint8Array)) {
    throw new Error('image: nothing to print')
  }
  return job as ImagePrintJob
}

async function jobPdf(job: ImagePrintJob): Promise<Uint8Array> {
  const page = printPageOf(job)
  const pdf = await PDFDocument.create()
  pdf.setTitle(job.title)
  const picture =
    job.mime === 'image/jpeg' ? await pdf.embedJpg(job.bytes) : await pdf.embedPng(job.bytes)
  const { x, y, width, height } = page.picture
  pdf
    .addPage([page.width, page.height])
    .drawImage(picture, { x, y: page.height - y - height, width, height })
  return pdf.save()
}

/** `src` is the picture's address as the print window finds it. */
export function printHtml(job: ImagePrintJob, src: string): string {
  const page = printPageOf(job)
  const inches = (pt: number) => `${pt / PT}in`
  const { x, y, width, height } = page.picture
  const rules = uprightPageRules({
    page: 'photo',
    paper: '.paper',
    sheet: '.sheet',
    width: page.width / PT,
    height: page.height / PT,
    unit: 'in',
  })
  return [
    '<!doctype html><html><head><meta charset="utf-8"><style>',
    'html, body { margin: 0; background: #fff; color-scheme: light; }',
    ...rules,
    `img { position: absolute; left: ${inches(x)}; top: ${inches(y)}; width: ${inches(width)}; height: ${inches(height)}; }`,
    `</style></head><body><div class="paper"><div class="sheet"><img src="${src}"></div></div></body></html>`,
  ].join('\n')
}

function hiddenWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return win
}

export function registerPrintIpc(
  filePathOf: (webContentsId: number) => string | undefined,
  knows: (webContentsId: number) => boolean,
): void {
  ipcMain.handle(IMAGE_CHANNELS.print, (event, value: unknown) => {
    if (!knows(event.sender.id)) throw new Error('not an image tab')
    const job = jobOf(value)
    const base64 = Buffer.from(job.bytes).toString('base64')
    return printHtmlDocument({
      html: printHtml(job, `data:${job.mime};base64,${base64}`),
      window: hiddenWindow(),
      dirPrefix: 'genoffice-image-print-',
    })
  })

  ensurePrintLayoutIpc({
    ipcMain,
    labelSpecPath: () => join(app.getPath('userData'), LABEL_SPEC_FILE_NAME),
  })

  const askPath = async (
    event: PrintLayoutInvokeEvent,
    { defaultFileName, filters }: { defaultFileName: string; filters: Electron.FileFilter[] },
  ): Promise<string | null> => {
    const contents = event.sender as unknown as Electron.WebContents
    const file = filePathOf(contents.id)
    const win =
      BrowserWindow.fromWebContents(contents) ?? BrowserWindow.getFocusedWindow() ?? undefined
    const picked = await showSaveDialogWithMemory(dialog, win, {
      title: tm('dlgSaveTitle'),
      defaultPath: join(file ? dirname(file) : configuredDefaultSaveDir(app), defaultFileName),
      filters,
    })
    return picked.canceled || !picked.filePath ? null : picked.filePath
  }
  const nameOf = (job: ImagePrintJob) => basename(job.title, extname(job.title)) || tm('untitled')

  registerPrintLayoutIpc<ImagePrintJob>('image', {
    ipcMain,
    buildJobPdf: (_event, editor) => jobPdf(jobOf(editor)),
    writePlainPages: async (_event, editor, dir) => {
      const job = jobOf(editor)
      const name = job.mime === 'image/jpeg' ? 'picture.jpg' : 'picture.png'
      await writeFile(join(dir, name), job.bytes)
      const page = printPageOf(job)
      return {
        html: printHtml(job, name),
        ...uprightPaperPt({ width: page.width / PT, height: page.height / PT }, 'in'),
      }
    },
    createPrintWindow: hiddenWindow,
    pickSavePath: async (event, editor) => {
      const path = await askPath(event, {
        defaultFileName: `${nameOf(jobOf(editor))}.pdf`,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      })
      return path && (extname(path).toLowerCase() === '.pdf' ? path : `${path}.pdf`)
    },
    pickImageSavePath: (event, editor, image) =>
      askPath(event, imageSaveDialogSpec(nameOf(jobOf(editor)), image)),
  })
}
