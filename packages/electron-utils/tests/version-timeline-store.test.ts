import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VersionTimelineStore, docKeyFromPath } from '../src/version-timeline-store'

describe('VersionTimelineStore', () => {
  let tempDir: string
  let store: VersionTimelineStore

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'ieum-vt-test-'))
    store = new VersionTimelineStore({
      baseDir: tempDir,
      maxVersionsPerDoc: 3,
      maxTotalBytes: 2048,
      maxSingleSnapshotBytes: 1024,
    })
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('records ai/save/checkpoint/restore, deduplicates unchanged saves, and refuses encrypted documents', () => {
    const key = docKeyFromPath('/docs/report.html')

    // Encrypted PPTX must never touch disk
    const enc = store.record({
      docKey: key,
      editorKind: 'slides',
      source: 'ai',
      content: 'secret deck',
      ext: 'pptx',
      encrypted: true,
    })
    expect(enc).toEqual({ ok: false, skipped: true, reason: 'encrypted' })
    expect(store.list(key)).toEqual([])

    const r1 = store.record({
      docKey: key,
      editorKind: 'html',
      source: 'ai',
      content: '<h1>v1</h1>',
      ext: 'html',
      promptSummary: 'a'.repeat(400),
    })
    expect(r1.ok).toBe(true)
    if (r1.ok) {
      expect(r1.entry.promptSummary?.length).toBe(300)
      expect(store.readSnapshot(key, r1.entry.id, true)).toBe('<h1>v1</h1>')
    }

    // Identical Ctrl+S save is deduplicated
    const dup = store.record({
      docKey: key,
      editorKind: 'html',
      source: 'save',
      content: '<h1>v1</h1>',
      ext: 'html',
    })
    expect(dup.ok).toBe(false)
    if (!dup.ok) expect(dup.reason).toBe('unchanged')

    // Changed Ctrl+S save records a new entry
    const r2 = store.record({
      docKey: key,
      editorKind: 'html',
      source: 'save',
      content: '<h1>v2</h1>',
      ext: 'html',
    })
    expect(r2.ok).toBe(true)
    expect(store.list(key)).toHaveLength(2)
  })

  it('enforces per-doc max count, single snapshot size limit, delete, move, and clearAll', () => {
    const key = docKeyFromPath('/docs/deck.pptx')
    for (let i = 1; i <= 4; i++) {
      store.record({
        docKey: key,
        editorKind: 'slides',
        source: 'checkpoint',
        content: `v${i}`,
        ext: 'json',
        label: `cp-${i}`,
      })
    }
    const list = store.list(key)
    expect(list).toHaveLength(3)
    expect(list[0]?.label).toBe('cp-4')

    const tooBig = store.record({
      docKey: key,
      editorKind: 'slides',
      source: 'checkpoint',
      content: 'x'.repeat(2000),
      ext: 'json',
    })
    expect(tooBig).toEqual({ ok: false, skipped: true, reason: 'too-large' })

    expect(store.getStats().entryCount).toBe(3)
    const movedKey = docKeyFromPath('/docs/deck-renamed.pptx')
    expect(store.moveDocKey(key, movedKey)).toBe(true)
    expect(store.list(movedKey)).toHaveLength(3)

    expect(store.deleteEntry(movedKey, list[0]!.id)).toBe(true)
    expect(store.list(movedKey)).toHaveLength(2)

    store.clearAll()
    expect(store.getStats()).toEqual({ totalBytes: 0, docCount: 0, entryCount: 0 })
  })

  it('supports non-blocking async record, list, readSnapshot, deleteEntry, getStats, and clearAll', async () => {
    const key = docKeyFromPath('/docs/async-report.html')
    const res = await store.recordAsync({
      docKey: key,
      editorKind: 'html',
      source: 'save',
      content: '<h1>async</h1>',
      ext: 'html',
    })
    expect(res.ok).toBe(true)
    const list = await store.listAsync(key)
    expect(list).toHaveLength(1)
    expect(await store.readSnapshotAsync(key, list[0]!.id, true)).toBe('<h1>async</h1>')
    expect((await store.getStatsAsync()).entryCount).toBe(1)
    expect(await store.deleteEntryAsync(key, list[0]!.id)).toBe(true)
    expect(await store.listAsync(key)).toEqual([])
    expect(await store.clearAllAsync()).toBe(true)
  })

  describe('async operations issued without awaiting each other', () => {
    let roomy: VersionTimelineStore

    beforeEach(() => {
      roomy = new VersionTimelineStore({ baseDir: join(tempDir, 'roomy'), maxVersionsPerDoc: 50 })
    })

    const snapshotFiles = (key: string): string[] => {
      const dir = join(roomy.rootDir, key)
      return existsSync(dir) ? readdirSync(dir).filter((f) => f !== 'index.json') : []
    }

    it('keeps every version when records for one document overlap', async () => {
      const key = docKeyFromPath('/docs/burst.html')
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          roomy.recordAsync({
            docKey: key,
            editorKind: 'html',
            source: 'ai',
            content: `<p>v${i}</p>`,
            ext: 'html',
            label: `v${i}`,
          }),
        ),
      )
      expect(results.every((r) => r.ok)).toBe(true)

      const list = await roomy.listAsync(key)
      // Newest first, in the order the calls were made: nothing lost, nothing reordered.
      expect(list.map((e) => e.label)).toEqual(Array.from({ length: 20 }, (_, i) => `v${19 - i}`))
      // The index and the snapshot files describe the same set.
      expect(snapshotFiles(key).sort()).toEqual(list.map((e) => e.snapshotFile).sort())
      for (const entry of list) {
        expect(await roomy.readSnapshotAsync(key, entry.id, true)).toBe(`<p>${entry.label}</p>`)
      }
    })

    it('does not bring a deleted version back when a record overlaps the delete', async () => {
      const key = docKeyFromPath('/docs/delete-race.html')
      const first = await roomy.recordAsync({
        docKey: key,
        editorKind: 'html',
        source: 'ai',
        content: 'first',
        ext: 'html',
      })
      if (!first.ok) throw new Error('setup record failed')

      const [deleted, second] = await Promise.all([
        roomy.deleteEntryAsync(key, first.entry.id),
        roomy.recordAsync({
          docKey: key,
          editorKind: 'html',
          source: 'ai',
          content: 'second',
          ext: 'html',
        }),
      ])
      expect(deleted).toBe(true)
      if (!second.ok) throw new Error('overlapping record failed')

      const list = await roomy.listAsync(key)
      expect(list.map((e) => e.id)).toEqual([second.entry.id])
      expect(snapshotFiles(key)).toEqual([second.entry.snapshotFile])
      expect(await roomy.readSnapshotAsync(key, first.entry.id, true)).toBeNull()
    })

    it('applies record, clearAll, record in call order', async () => {
      const key = docKeyFromPath('/docs/clear-race.html')
      const record = (content: string) =>
        roomy.recordAsync({ docKey: key, editorKind: 'html', source: 'ai', content, ext: 'html' })

      const [before, cleared, after] = await Promise.all([
        record('before'),
        roomy.clearAllAsync(),
        record('after'),
      ])
      expect(before.ok).toBe(true)
      expect(cleared).toBe(true)
      if (!after.ok) throw new Error('record after clearAll failed')

      const list = await roomy.listAsync(key)
      expect(list.map((e) => e.id)).toEqual([after.entry.id])
      expect(snapshotFiles(key)).toEqual([after.entry.snapshotFile])
      expect(await roomy.getStatsAsync()).toMatchObject({ docCount: 1, entryCount: 1 })
    })

    it('answers a read with the writes that were issued before it', async () => {
      const key = docKeyFromPath('/docs/read-after-write.html')
      const pending = roomy.recordAsync({
        docKey: key,
        editorKind: 'html',
        source: 'save',
        content: 'saved',
        ext: 'html',
      })
      const list = await roomy.listAsync(key)
      const recorded = await pending
      if (!recorded.ok) throw new Error('record failed')
      expect(list.map((e) => e.id)).toEqual([recorded.entry.id])
    })

    it('enforces the total size cap across documents while records overlap', async () => {
      const capped = new VersionTimelineStore({
        baseDir: join(tempDir, 'capped'),
        maxVersionsPerDoc: 50,
        maxTotalBytes: 1000,
      })
      const keys = ['/docs/a.html', '/docs/b.html', '/docs/c.html'].map(docKeyFromPath)
      await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          capped.recordAsync({
            docKey: keys[i % keys.length]!,
            editorKind: 'html',
            source: 'ai',
            content: 'x'.repeat(200),
            ext: 'html',
          }),
        ),
      )
      const stats = await capped.getStatsAsync()
      // 200 bytes each under a 1000-byte cap leaves exactly the five newest.
      expect(stats.entryCount).toBe(5)
      let onDisk = 0
      for (const key of keys) {
        const dir = join(capped.rootDir, key)
        const files = existsSync(dir) ? readdirSync(dir).filter((f) => f !== 'index.json') : []
        expect(files.sort()).toEqual(
          (await capped.listAsync(key)).map((e) => e.snapshotFile).sort(),
        )
        onDisk += files.length
      }
      expect(onDisk).toBe(5)
    })

    it('keeps serving after an operation fails', async () => {
      const key = docKeyFromPath('/docs/after-failure.html')
      // A file where the store root should be makes the write fail.
      const blocked = new VersionTimelineStore({ baseDir: join(tempDir, 'blocked') })
      mkdirSync(join(tempDir, 'blocked'), { recursive: true })
      writeFileSync(blocked.rootDir, 'not a directory')
      const input = {
        docKey: key,
        editorKind: 'html' as const,
        source: 'ai' as const,
        content: 'x',
        ext: 'html',
      }
      await expect(blocked.recordAsync(input)).rejects.toThrow()

      rmSync(blocked.rootDir, { force: true })
      const retried = await blocked.recordAsync(input)
      expect(retried.ok).toBe(true)
      expect(await blocked.listAsync(key)).toHaveLength(1)
    })
  })
})
