// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearTemplateCoverCache,
  loadTemplateCover,
  loadTemplatePreview,
} from '../src/renderer/ai/template-cover'

afterEach(() => {
  clearTemplateCoverCache()
  vi.unstubAllGlobals()
})

describe('template preview loader', () => {
  it('requests only the requested role and shares results by template, language, and role', async () => {
    const renderTemplateCover = vi.fn(async () => ({ nodes: [] }))
    const renderTemplatePreview = vi.fn(async () => ({ nodes: [] }))
    vi.stubGlobal('window', { slidesApi: { renderTemplateCover, renderTemplatePreview } })

    expect(renderTemplatePreview).not.toHaveBeenCalled()
    const first = loadTemplatePreview('first', 'en', 'body')
    expect(loadTemplatePreview('first', 'en', 'body')).toBe(first)
    expect(renderTemplatePreview).toHaveBeenCalledExactlyOnceWith('first', 'en', 'body')
    expect(await first).toBe(await renderTemplatePreview.mock.results[0]!.value)

    const analysis = await loadTemplatePreview('first', 'en', 'analysis')
    const korean = await loadTemplatePreview('first', 'ko', 'body')
    const other = await loadTemplatePreview('other', 'en', 'body')
    expect(new Set([await first, analysis, korean, other]).size).toBe(4)
    expect(renderTemplatePreview).toHaveBeenCalledTimes(4)

    const cover = await loadTemplateCover('first', 'en')
    expect(await loadTemplatePreview('first', 'en', 'cover')).toBe(cover)
    expect(renderTemplateCover).toHaveBeenCalledExactlyOnceWith('first', 'en')
    expect(renderTemplatePreview).toHaveBeenCalledTimes(4)
  })

  it('returns null for failed or unusable replies and retries without touching other roles', async () => {
    const good = { nodes: [] }
    const renderTemplatePreview = vi
      .fn()
      .mockRejectedValueOnce(new Error('preview failed'))
      .mockResolvedValueOnce({ nodes: null })
      .mockResolvedValueOnce(good)
    vi.stubGlobal('window', { slidesApi: { renderTemplatePreview } })

    await expect(loadTemplatePreview('first', 'en', 'analysis')).resolves.toBeNull()
    await expect(loadTemplatePreview('first', 'en', 'analysis')).resolves.toBeNull()
    await expect(loadTemplatePreview('first', 'en', 'analysis')).resolves.toBe(good)
    await expect(loadTemplatePreview('first', 'en', 'analysis')).resolves.toBe(good)
    expect(renderTemplatePreview.mock.calls).toEqual(Array(3).fill(['first', 'en', 'analysis']))
  })

  it('can retry a role requested before its preload API was available', async () => {
    const renderTemplateCover = vi.fn(async () => ({ nodes: [] }))
    vi.stubGlobal('window', { slidesApi: { renderTemplateCover } })

    await expect(loadTemplatePreview('first', 'ko', 'analysis')).resolves.toBeNull()
    await expect(loadTemplateCover('first', 'ko')).resolves.not.toBeNull()
    const good = { nodes: [] }
    const renderTemplatePreview = vi.fn(async () => good)
    vi.stubGlobal('window', { slidesApi: { renderTemplateCover, renderTemplatePreview } })

    await expect(loadTemplatePreview('first', 'ko', 'analysis')).resolves.toBe(good)
    expect(renderTemplatePreview).toHaveBeenCalledExactlyOnceWith('first', 'ko', 'analysis')
  })
})
