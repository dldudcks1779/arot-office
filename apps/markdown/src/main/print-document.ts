import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import type { PrintLayoutWindow } from '@genoffice/electron-utils/print-arranged'
import {
  MARKDOWN_PRINT_OPTIONS,
  type MarkdownPageRange,
  type MarkdownPrintOptions,
} from '../shared/print-options'
import type { MarkdownPrintDocumentResult } from '../shared/ipc'

/** The dialog's 1-based range as `webContents.print` takes it: Electron counts pages from 0. */
export const printerPageRange = (pages: MarkdownPageRange): { from: number; to: number } => ({
  from: pages.from - 1,
  to: pages.to - 1,
})

/**
 * The hidden window an in-app printer job sends the note from: scripts off, so there is no
 * readiness probe to run (Chromium refuses one there); the load waits for the pictures.
 */
export function plainPrintWindow(): PrintLayoutWindow {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, javascript: false },
  })
  return {
    loadFile: (path) => win.loadFile(path),
    webContents: {
      executeJavaScript: async () => undefined,
      print: (options, callback) => win.webContents.print(options, callback),
    },
    show: () => win.show(),
    focus: () => win.focus(),
    isDestroyed: () => win.isDestroyed(),
    destroy: () => win.destroy(),
  }
}

/**
 * Print the same self-contained HTML the preview drew, in a throwaway window
 * with scripts off. The options are the preview's: A4, 0.6 in margins, no
 * header or footer, one range when the dialog chose one.
 */
export async function printMarkdownDocument(
  html: string,
  pages: MarkdownPageRange | null,
  options: MarkdownPrintOptions = MARKDOWN_PRINT_OPTIONS,
): Promise<MarkdownPrintDocumentResult> {
  const workDir = await mkdtemp(join(tmpdir(), 'genoffice-md-print-'))
  let win: BrowserWindow | undefined
  try {
    win = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, javascript: false },
    })
    const htmlPath = join(workDir, 'print.html')
    await writeFile(htmlPath, html, 'utf8')
    await win.loadFile(htmlPath)
    const margin = options.marginIn
    // Windows attaches the native dialog to the printed window, so it must be visible.
    if (process.platform === 'win32') {
      win.show()
      win.focus()
    }
    const target = win
    return await new Promise<MarkdownPrintDocumentResult>((resolve) => {
      target.webContents.print(
        {
          silent: false,
          printBackground: options.printBackground,
          pageSize: options.pageSize,
          landscape: options.landscape,
          margins: {
            marginType: 'custom',
            top: margin,
            bottom: margin,
            left: margin,
            right: margin,
          },
          header: '',
          footer: '',
          ...(pages === null ? {} : { pageRanges: [printerPageRange(pages)] }),
        },
        (success, reason) => {
          if (success) resolve({ ok: true })
          else if (/cancel/i.test(reason)) resolve({ ok: true, canceled: true })
          else resolve({ ok: false, error: reason || 'print failed' })
        },
      )
    })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    win?.destroy()
    await rm(workDir, { recursive: true, force: true })
  }
}
