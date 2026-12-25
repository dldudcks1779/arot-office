/**
 * What the tools screens take from their surroundings: which formats an
 * editor of this app opens, and how the engine is made. Both have app
 * defaults; tests hand in their own through PdfToolsEnvProvider.
 */
import type { ScanCapability } from '@genoffice/mobile-bridge/scan'
import type { PdfToolOptions } from '@genoffice/pdf-ops/tool-ids'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import type { TextInsertInput } from '../../../../pdf/src/shared/ipc'
import type { NormalizedOcrLine } from '../../../../pdf/src/shared/ocr-bake'
import { EDITOR_KINDS } from '../editors/registry'
import type { HomeHost } from '../home/homeHost'
import type { PdfToolsEngine, ToolFile, ToolRunOutcome } from './engine/types'

/** Test / preview dependency injection hooks for the Scan PDF OCR tool. */
export interface PdfToolsOcrEnv {
  readonly checkCapability?: (host: HomeHost) => Promise<ScanCapability>
  readonly importImage?: (
    host: HomeHost,
    payload: {
      readonly sessionId?: string
      readonly bytes: Uint8Array
      readonly width: number
      readonly height: number
      readonly thumbBase64: string
    },
  ) => Promise<{ readonly sessionId: string; readonly page: { readonly pageId: string } }>
  readonly recognizePage?: (
    host: HomeHost,
    sessionId: string,
    pageId: string,
    preferredLangs?: readonly string[],
  ) => Promise<readonly NormalizedOcrLine[]>
  readonly discardSession?: (host: HomeHost, sessionId: string) => Promise<{ ok: boolean }>
  readonly bakePdfText?: (pdfBytes: Uint8Array, inserts: TextInsertInput[]) => Promise<Uint8Array>
  readonly runOcr?: (
    engine: PdfToolsEngine,
    file: ToolFile,
    options: PdfToolOptions,
    onProgress: (done: number, total: number) => void,
    signal: AbortSignal,
  ) => Promise<ToolRunOutcome>
}

export interface PdfToolsEnv {
  /** Whether an editor kind of this app opens files ending in `ext` ('pdf', 'txt') */
  readonly editorOpens?: (ext: string) => boolean
  /** The engine of one tools screen; by default the bundled worker engine */
  readonly createEngine?: () => PdfToolsEngine
  /** Optional OCR overrides for tests and previews */
  readonly ocr?: PdfToolsOcrEnv
}

/** Whether a registered editor kind opens `ext` */
export function registryOpens(ext: string): boolean {
  return EDITOR_KINDS.some((kind) => kind.openExtensions.includes(ext))
}

const PdfToolsEnvContext = createContext<PdfToolsEnv>({})

export function PdfToolsEnvProvider({
  value,
  children,
}: {
  readonly value: PdfToolsEnv
  readonly children?: ReactNode
}) {
  return createElement(PdfToolsEnvContext.Provider, { value }, children)
}

export function usePdfToolsEnv(): PdfToolsEnv {
  return useContext(PdfToolsEnvContext)
}

/** `editorOpens` of the env, or the registry's answer */
export function useEditorOpens(): (ext: string) => boolean {
  return usePdfToolsEnv().editorOpens ?? registryOpens
}
