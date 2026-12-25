/**
 * Owned by mobile v2 track V1 (mindmap).
 *
 * Wraps the mind map export Tauri commands (`mobile_mindmap_save_export`,
 * `mobile_mindmap_share_export`) using `invokeMobileCommand` on `client.transport`
 * without widening `MobileClient`.
 */
import { invokeMobileCommand, type MobileClient } from '../transport'

export const MINDMAP_EXPORT_MIME = {
  png: 'image/png',
  svg: 'image/svg+xml',
  md: 'text/markdown',
} as const

export type MindmapExportMime = (typeof MINDMAP_EXPORT_MIME)[keyof typeof MINDMAP_EXPORT_MIME]

export interface MindmapSaveExportResult {
  readonly name: string
}

/** Saves an exported mind map artifact (PNG, SVG, or Markdown) via the system save dialog. */
export function saveMindmapExport(
  client: Pick<MobileClient, 'transport'>,
  params: {
    readonly suggestedName: string
    readonly mime: MindmapExportMime
    readonly bytesBase64: string
  },
): Promise<MindmapSaveExportResult> {
  return invokeMobileCommand<MindmapSaveExportResult>(
    client.transport,
    'mobile_mindmap_save_export',
    {
      suggestedName: params.suggestedName,
      mime: params.mime,
      bytesBase64: params.bytesBase64,
    },
  )
}

/** Hands an exported mind map artifact (PNG, SVG, or Markdown) to the OS share sheet. */
export function shareMindmapExport(
  client: Pick<MobileClient, 'transport'>,
  params: {
    readonly suggestedName: string
    readonly mime: MindmapExportMime
    readonly bytesBase64: string
  },
): Promise<{ readonly ok: boolean }> {
  return invokeMobileCommand<{ readonly ok: boolean }>(
    client.transport,
    'mobile_mindmap_share_export',
    {
      suggestedName: params.suggestedName,
      mime: params.mime,
      bytesBase64: params.bytesBase64,
    },
  )
}
