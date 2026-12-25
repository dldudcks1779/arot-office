import { describe, expect, it, vi } from 'vitest'
import {
  addPhotoToScanDraft,
  addSessionPagesToScanDraft,
  adoptScanDraftSession,
  batchUpdateScanDraftPages,
  closeScanDraft,
  createTempScanDraft,
  deleteAllScanDrafts,
  deleteScanDraft,
  deleteScanDraftPages,
  getScanDraftStorageUsage,
  ingestScanDraftIncoming,
  isScanDraftAlreadyOpenError,
  isScanDraftBusyError,
  isScanDraftCorruptError,
  isScanDraftInUseError,
  isScanDraftUnsupportedVersionError,
  listScanDrafts,
  listScanRecentNames,
  markScanDraftExported,
  openScanDraft,
  prepareScanDraftIncoming,
  readScanDraftOcr,
  readScanDraftSource,
  recognizeScanDraftPage,
  recordScanRecentName,
  renameScanDraft,
  renderScanDraftPage,
  reorderScanDraftPages,
  stageScanDraftJpegOutput,
  thumbnailScanDraftPage,
  updateScanDraftPageSettings,
  updateScanDraftSourceSettings,
  writeScanDraftOcr,
} from '../src/scan'
import { MobileCommandError, createMobileClient, type MobileTransport } from '../src/transport'

function fakeClient(impl: (command: string, args?: Record<string, unknown>) => Promise<unknown>) {
  const invoke = vi.fn(impl)
  const transport: MobileTransport = {
    invoke: invoke as unknown as MobileTransport['invoke'],
    listen: async () => () => {},
  }
  return { client: createMobileClient(transport), invoke }
}

const SAMPLE_DETAIL = {
  id: 'd-1',
  formatVersion: 1,
  name: 'Scan 1',
  createdAt: 100,
  updatedAt: 200,
  hidden: false,
  sources: [],
  pages: [],
  hasDamagedPages: false,
  damagedPageIds: [],
}

describe('mobile-bridge scan draft commands', () => {
  it('lists, opens, closes, and creates temporary scan drafts with exact command names', async () => {
    const { client, invoke } = fakeClient(async (cmd) => {
      if (cmd === 'mobile_scan_draft_list') return []
      if (cmd === 'mobile_scan_draft_open' || cmd === 'mobile_scan_draft_create_temp') {
        return { lockToken: 'tok-1', draft: SAMPLE_DETAIL, ingestedFromIncoming: 0 }
      }
      return { ok: true }
    })

    await listScanDrafts(client)
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_list', undefined)

    await openScanDraft(client, 'd-1', { ownerId: 'screen-1' })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_open', {
      draftId: 'd-1',
      ownerId: 'screen-1',
    })

    await closeScanDraft(client, 'd-1', { lockToken: 'tok-1' })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_close', {
      draftId: 'd-1',
      lockToken: 'tok-1',
    })

    await createTempScanDraft(client, { defaultName: 'Insert', ownerId: 'pdf-insert' })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_create_temp', {
      defaultName: 'Insert',
      ownerId: 'pdf-insert',
    })
  })

  it('adds sources from session, photo bytes, and incoming drop-zone', async () => {
    const { client, invoke } = fakeClient(async (cmd) => {
      if (cmd === 'mobile_scan_draft_prepare_incoming') {
        return { draftId: 'd-2', incomingDir: '/data/scan-drafts/d-2/incoming' }
      }
      if (cmd === 'mobile_scan_draft_ingest_incoming') {
        return {
          draft: SAMPLE_DETAIL,
          ingestedSources: 1,
          discardedIncomplete: 0,
          addedPageIds: ['p-1'],
        }
      }
      return { draft: SAMPLE_DETAIL, addedSourceIds: ['s-1'], addedPageIds: ['p-1'] }
    })

    await addSessionPagesToScanDraft(client, {
      sessionId: 'sess-1',
      pageIds: ['page-001.jpg'],
      defaultName: 'Receipt',
      hidden: false,
    })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_add_from_session', {
      sessionId: 'sess-1',
      pageIds: ['page-001.jpg'],
      defaultName: 'Receipt',
      hidden: false,
    })

    await addPhotoToScanDraft(client, {
      draftId: 'd-1',
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      detectQuad: true,
    })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_add_photo', {
      draftId: 'd-1',
      bytesBase64: '/9j/2Q==',
      detectQuad: true,
    })

    const target = await prepareScanDraftIncoming(client)
    expect(target.draftId).toBe('d-2')
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_prepare_incoming', {})

    await ingestScanDraftIncoming(client, 'd-2', { defaultName: 'Book 1', hidden: false })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_ingest_incoming', {
      draftId: 'd-2',
      defaultName: 'Book 1',
      hidden: false,
    })
  })

  it('renames, edits source/page settings, batch-updates, reorders, and deletes pages', async () => {
    const { client, invoke } = fakeClient(async () => SAMPLE_DETAIL)

    await renameScanDraft(client, 'd-1', 'Math Notes')
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_rename', {
      draftId: 'd-1',
      name: 'Math Notes',
    })

    const sourceSettings = {
      formatVersion: 1,
      kind: 'book' as const,
      layout: 'spread' as const,
      split: { topX: 0.5, bottomX: 0.5 },
      finger: true,
      order: 'left-first' as const,
    }
    await updateScanDraftSourceSettings(client, 'd-1', 'src-1', sourceSettings)
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_update_source_settings', {
      draftId: 'd-1',
      sourceId: 'src-1',
      settings: sourceSettings,
    })

    await updateScanDraftPageSettings(client, 'd-1', 'p-1', {
      quad: null,
      fineRotation: 1.5,
      rotation90: 90,
      look: 'clear',
    })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_update_page_settings', {
      draftId: 'd-1',
      pageId: 'p-1',
      patch: { quad: null, fineRotation: 1.5, rotation90: 90, look: 'clear' },
    })

    await batchUpdateScanDraftPages(client, 'd-1', ['p-1', 'p-2'], { kind: 'rotateCw90' })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_batch_update_pages', {
      draftId: 'd-1',
      pageIds: ['p-1', 'p-2'],
      op: { kind: 'rotateCw90' },
    })

    await reorderScanDraftPages(client, 'd-1', ['p-2', 'p-1'])
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_reorder_pages', {
      draftId: 'd-1',
      pageIds: ['p-2', 'p-1'],
    })

    await deleteScanDraftPages(client, 'd-1', ['p-2'])
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_delete_pages', {
      draftId: 'd-1',
      pageIds: ['p-2'],
    })
  })

  it('renders pages, reads untouched sources, fetches thumbnails, and manages OCR cache', async () => {
    const { client, invoke } = fakeClient(async (cmd) => {
      if (cmd === 'mobile_scan_draft_render_page') {
        return {
          bytesBase64: '/9j/2Q==',
          cacheKey: 'abc',
          diagnostics: {
            dewarpFailed: false,
            splitFailed: false,
            fingerOverText: false,
            possibleDuplicate: false,
            passthrough: true,
            width: 100,
            height: 200,
          },
          flags: [],
        }
      }
      if (cmd === 'mobile_scan_draft_read_source') {
        return { bytesBase64: '/9j/2Q==', mime: 'image/jpeg', width: 100, height: 200 }
      }
      if (cmd === 'mobile_scan_draft_thumbnail') {
        return {
          bytesBase64: 'AQID',
          width: 80,
          height: 160,
          diagnostics: {
            dewarpFailed: true,
            splitFailed: false,
            fingerOverText: false,
            possibleDuplicate: false,
            passthrough: false,
            width: 80,
            height: 160,
          },
          flags: ['dewarpFailed'],
        }
      }
      if (cmd === 'mobile_scan_draft_read_ocr') {
        return { cacheKey: 'k1', hit: true, lines: [] }
      }
      if (cmd === 'mobile_scan_draft_write_ocr') {
        return { cacheKey: 'k1', ok: true }
      }
      return { cacheKey: 'k1', cached: false, lines: [] }
    })

    const rendered = await renderScanDraftPage(client, 'd-1', 'p-1', 'balanced')
    expect(rendered.bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))
    expect(rendered.flags).toEqual([])
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_render_page', {
      draftId: 'd-1',
      pageId: 'p-1',
      quality: 'balanced',
    })

    const src = await readScanDraftSource(client, 'd-1', 'src-1')
    expect(src.bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_read_source', {
      draftId: 'd-1',
      sourceId: 'src-1',
    })

    const thumb = await thumbnailScanDraftPage(client, 'd-1', 'p-1', 256)
    expect(thumb.width).toBe(80)
    expect(thumb.diagnostics?.dewarpFailed).toBe(true)
    expect(thumb.flags).toEqual(['dewarpFailed'])
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_thumbnail', {
      draftId: 'd-1',
      pageId: 'p-1',
      maxLongSide: 256,
    })

    const ocrRead = await readScanDraftOcr(client, 'd-1', 'p-1')
    expect(ocrRead.hit).toBe(true)
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_read_ocr', {
      draftId: 'd-1',
      pageId: 'p-1',
    })

    await writeScanDraftOcr(client, 'd-1', 'p-1', [])
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_write_ocr', {
      draftId: 'd-1',
      pageId: 'p-1',
      lines: [],
    })

    await recognizeScanDraftPage(client, 'd-1', 'p-1', ['ko-KR', 'en-US'])
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_recognize_page', {
      draftId: 'd-1',
      pageId: 'p-1',
      preferredLangs: ['ko-KR', 'en-US'],
    })
  })

  it('marks exported, manages recent names, deletes drafts, and reads storage usage', async () => {
    const { client, invoke } = fakeClient(async (cmd) => {
      if (cmd === 'mobile_scan_draft_mark_exported') return { ...SAMPLE_DETAIL, exportedAt: 999 }
      if (
        cmd === 'mobile_scan_draft_recent_names' ||
        cmd === 'mobile_scan_draft_record_recent_name'
      ) {
        return { names: ['Quiz 1'] }
      }
      if (cmd === 'mobile_scan_draft_delete') return { ok: true }
      if (cmd === 'mobile_scan_draft_delete_all') {
        return { deletedCount: 2, freedBytes: 4096, skippedCount: 1 }
      }
      return { draftCount: 2, totalBytes: 4096 }
    })

    const exp = await markScanDraftExported(client, 'd-1', 'Quiz 1')
    expect(exp.exportedAt).toBe(999)
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_mark_exported', {
      draftId: 'd-1',
      exportedName: 'Quiz 1',
    })

    expect(await listScanRecentNames(client)).toEqual(['Quiz 1'])
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_recent_names', undefined)

    expect(await recordScanRecentName(client, 'Quiz 1')).toEqual(['Quiz 1'])
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_record_recent_name', { name: 'Quiz 1' })

    expect(await deleteScanDraft(client, 'd-1')).toEqual({ ok: true })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_delete', { draftId: 'd-1' })

    expect(await deleteAllScanDrafts(client)).toEqual({
      deletedCount: 2,
      freedBytes: 4096,
      skippedCount: 1,
    })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_delete_all', undefined)

    expect(await getScanDraftStorageUsage(client)).toEqual({ draftCount: 2, totalBytes: 4096 })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_draft_storage_usage', undefined)
  })

  it('identifies structured draft error helpers', () => {
    const alreadyOpen = new MobileCommandError({
      code: 'INVALID_ARGUMENT',
      messageKey: 'mobile.scan.draftAlreadyOpen',
    })
    const busy = new MobileCommandError({
      code: 'INVALID_ARGUMENT',
      messageKey: 'mobile.scan.draftBusy',
    })
    const unsupported = new MobileCommandError({
      code: 'INVALID_ARGUMENT',
      messageKey: 'mobile.scan.draftUnsupportedVersion',
    })
    const corrupt = new MobileCommandError({
      code: 'CORRUPT_CONTAINER',
      messageKey: 'mobile.scan.draftCorrupt',
    })
    const damaged = new MobileCommandError({
      code: 'CORRUPT_CONTAINER',
      messageKey: 'mobile.scan.pageDamaged',
    })

    expect(isScanDraftAlreadyOpenError(alreadyOpen)).toBe(true)
    expect(isScanDraftAlreadyOpenError(unsupported)).toBe(false)
    expect(isScanDraftBusyError(busy)).toBe(true)
    expect(isScanDraftBusyError(alreadyOpen)).toBe(false)
    expect(isScanDraftInUseError(alreadyOpen)).toBe(true)
    expect(isScanDraftInUseError(busy)).toBe(true)
    expect(isScanDraftInUseError(unsupported)).toBe(false)
    expect(isScanDraftUnsupportedVersionError(unsupported)).toBe(true)
    expect(isScanDraftCorruptError(corrupt)).toBe(true)
    expect(isScanDraftCorruptError(damaged)).toBe(true)
    expect(isScanDraftCorruptError(alreadyOpen)).toBe(false)
  })

  it('adopts renderer session nonce, forwards sessionNonce on open/close/temp, and stages draft JPEG output', async () => {
    const { client, invoke } = fakeClient(async (cmd) => {
      if (cmd === 'mobile_scan_draft_adopt_session') return { releasedCount: 2 }
      if (cmd === 'mobile_scan_draft_open' || cmd === 'mobile_scan_draft_create_temp') {
        return { lockToken: 'tok-9', draft: SAMPLE_DETAIL, ingestedFromIncoming: 0 }
      }
      if (cmd === 'mobile_scan_draft_delete_pages') {
        return { ...SAMPLE_DETAIL, draftDeleted: true }
      }
      if (cmd === 'mobile_scan_draft_stage_jpeg_output') {
        return {
          sessionId: 'sess-exp',
          pageId: 'out-1.jpg',
          sizeBytes: 2048,
          cacheKey: 'rk-1',
          diagnostics: {
            dewarpFailed: false,
            splitFailed: false,
            fingerOverText: false,
            possibleDuplicate: false,
            passthrough: false,
            width: 1200,
            height: 1600,
          },
          flags: [],
        }
      }
      return { ok: true }
    })

    const adopted = await adoptScanDraftSession(client, 'nonce-abc')
    expect(adopted).toEqual({ releasedCount: 2 })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_adopt_session', {
      sessionNonce: 'nonce-abc',
    })

    await openScanDraft(client, 'd-1', { ownerId: 'screen-1', sessionNonce: 'nonce-abc' })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_open', {
      draftId: 'd-1',
      ownerId: 'screen-1',
      sessionNonce: 'nonce-abc',
    })

    await closeScanDraft(client, 'd-1', { lockToken: 'tok-9', sessionNonce: 'nonce-abc' })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_close', {
      draftId: 'd-1',
      lockToken: 'tok-9',
      sessionNonce: 'nonce-abc',
    })

    await createTempScanDraft(client, {
      defaultName: 'Insert',
      ownerId: 'pdf-insert',
      sessionNonce: 'nonce-abc',
    })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_create_temp', {
      defaultName: 'Insert',
      ownerId: 'pdf-insert',
      sessionNonce: 'nonce-abc',
    })

    const delRes = await deleteScanDraftPages(client, 'd-1', ['p-1'])
    expect(delRes.draftDeleted).toBe(true)

    const staged = await stageScanDraftJpegOutput(client, {
      draftId: 'd-1',
      pageId: 'p-1',
      quality: 'balanced',
      sessionId: 'sess-exp',
    })
    expect(staged.sessionId).toBe('sess-exp')
    expect(staged.pageId).toBe('out-1.jpg')
    expect(staged.sizeBytes).toBe(2048)
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_stage_jpeg_output', {
      draftId: 'd-1',
      pageId: 'p-1',
      quality: 'balanced',
      sessionId: 'sess-exp',
    })
  })
})
