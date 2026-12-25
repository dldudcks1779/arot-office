import { readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PiiSession } from '../src/main/pdf-tools/pii-session'

/**
 * The PDF tools window's PII session: what the review table may see, which ids it
 * may hand back, and the marker table that never leaves memory until asked.
 *
 * Every value here is invented: the session's job is to keep real values out of the
 * renderer, so the fixtures must look like something a person would never be.
 */

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

interface Seed {
  kind?:
    | 'rrn'
    | 'phone'
    | 'email'
    | 'card'
    | 'account'
    | 'bizno'
    | 'name'
    | 'address'
    | 'other_id'
    | 'custom'
  pageIndex?: number
  start?: number
  end?: number
  value: string
  weak?: boolean
  occurrences?: number
}

/** One found candidate, in the shape `findPii` returns (fileId/id get re-stamped). */
function candidate(seed: Seed, index: number) {
  const start = seed.start ?? index * 20
  return {
    id: `raw:${index}`,
    fileId: '',
    kind: seed.kind ?? 'phone',
    pageIndex: seed.pageIndex ?? 0,
    start,
    end: start + seed.value.length,
    value: seed.value,
    rects: [[1, 2, 3, 4] as [number, number, number, number]],
    context: '앞 글자 열두 자 뒤 글자 열두 자',
    weak: seed.weak ?? false,
    occurrences: seed.occurrences ?? 1,
  }
}

function found(candidates: Seed[], pageCount = 3) {
  return {
    pageCount,
    candidates: candidates.map(candidate),
    pageNotes: [],
  }
}

function sessionWith(seeds: Seed[], inputId = 'input-1', name = 'fixture-a.pdf'): PiiSession {
  const session = new PiiSession({ id: 'session-fixed' })
  const fileId = session.addFile({ inputId, name })
  session.setFound(fileId, found(seeds))
  return session
}

describe('PiiSession state', () => {
  it('hands the review table rows without paths, rectangles, offsets or values', () => {
    const session = sessionWith([
      { kind: 'phone', value: '010-0000-0000', start: 7, end: 20 },
      { kind: 'name', value: '가짜이름', weak: true, pageIndex: 2, occurrences: 4 },
    ])
    const state = session.state()
    const row = state.files[0]!.candidates[0]!
    expect(Object.keys(row).sort()).toEqual(
      [
        'context',
        'fileId',
        'group',
        'id',
        'kind',
        'occurrences',
        'page',
        'picked',
        'shown',
        'weak',
      ].sort(),
    )
    expect(row.page).toBe(1)
    expect(row.shown).not.toBe('010-0000-0000')
    expect(row.weak).toBe(false)
    expect(state.files[0]!.candidates[1]!.weak).toBe(true)

    const json = JSON.stringify(state)
    expect(json).not.toContain('010-0000-0000')
    expect(json).not.toContain('가짜이름')
    expect(json).not.toContain('"start"')
    expect(json).not.toContain('"end"')
    expect(json).not.toContain('"value"')
    expect(json).not.toContain('"rects"')
    expect(json).not.toContain('"rect')
    expect(json).not.toContain('C:')
    expect(json).not.toContain('/home/')
  })

  it('has no page-text field anywhere in the public state', () => {
    const session = sessionWith([{ kind: 'email', value: 'fixture@example.invalid' }])
    const state = session.state()
    expect(Object.keys(state).sort()).toEqual(['files', 'sessionId', 'settings'])
    expect(Object.keys(state.files[0]!).sort()).toEqual(
      ['candidates', 'fileId', 'inputId', 'name', 'noTextPages', 'pageCount', 'status'].sort(),
    )
    expect(JSON.stringify(state)).not.toContain('texts')
  })
})

describe('PiiSession ids', () => {
  it('refuses unknown ids and ids from another session', () => {
    const mine = sessionWith([{ kind: 'phone', value: '011-0000-0000' }])
    const other = sessionWith([{ kind: 'phone', value: '011-0000-0000' }], 'input-x', 'other.pdf')
    const otherId = other.state().files[0]!.candidates[0]!.id

    expect(mine.reveal(['pii:nope'])).toEqual({ ok: false })
    expect(mine.reveal([otherId])).toEqual({ ok: false })
    expect(mine.reveal([mine.state().files[0]!.candidates[0]!.id]).ok).toBe(true)
  })

  it('refuses a picked id that belongs to a file not named in the call', () => {
    const session = new PiiSession({ id: 'session-two-files' })
    const first = session.addFile({ inputId: 'input-1', name: 'first.pdf' })
    const second = session.addFile({ inputId: 'input-2', name: 'second.pdf' })
    session.setFound(first, found([{ kind: 'phone', value: '010-0000-0001' }]))
    session.setFound(second, found([{ kind: 'phone', value: '010-0000-0002' }]))
    const secondId = session.state().files[1]!.candidates[0]!.id

    expect(session.setPicked([secondId], ['input-1'])).toBe(false)
    expect(session.setPicked([secondId, 'pii:made-up'], ['input-1'])).toBe(false)
    expect(session.setPicked([secondId], ['input-2'])).toBe(true)
  })
})

describe('PiiSession hand-drawn regions', () => {
  it('adds one direct candidate when the page is inside the file', () => {
    const session = sessionWith([{ kind: 'phone', value: '010-0000-0000' }])
    const fileId = session.state().files[0]!.fileId
    const before = session.state().files[0]!.candidates.map((c) => c.id)

    const added = session.addRegion(fileId, {
      pageIndex: 2,
      start: 4,
      end: 8,
      value: '가짜값',
    })
    expect(added.ok).toBe(true)
    const rows = session.state().files[0]!.candidates
    const row = rows[rows.length - 1]!
    expect(row.direct).toBe(true)
    expect(row.picked).toBe(true)
    expect(row.kind).toBe('custom')
    expect(row.page).toBe(3)
    expect(before).not.toContain(row.id)
  })

  it('keeps a region inside the file and with characters', () => {
    const session = sessionWith([{ kind: 'phone', value: '010-0000-0000' }], 'input-1', 'three.pdf')
    const fileId = session.state().files[0]!.fileId
    expect(session.addRegion(fileId, { pageIndex: 3, start: 0, end: 3, value: '가짜값' })).toEqual({
      ok: false,
      reason: 'range',
    })
    expect(session.addRegion(fileId, { pageIndex: -1, start: 0, end: 3, value: '가짜값' })).toEqual(
      {
        ok: false,
        reason: 'range',
      },
    )
    expect(session.addRegion(fileId, { pageIndex: 0, start: 2, end: 5, value: '   ' })).toEqual({
      ok: false,
      reason: 'no-text',
    })
    expect(
      session.addRegion('no-such-file', { pageIndex: 0, start: 0, end: 1, value: '값' }),
    ).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })

  it('keeps a rectangle with no text under it as a PDF-only row', () => {
    const session = sessionWith([{ kind: 'phone', value: '010-0000-0000' }])
    const fileId = session.state().files[0]!.fileId
    const added = session.addRegion(fileId, {
      pageIndex: 1,
      start: -1,
      end: -1,
      value: '',
      rect: [10, 20, 30, 40],
    })
    expect(added.ok).toBe(true)
    const rows = session.state().files[0]!.candidates
    const row = rows[rows.length - 1]!
    expect(row.rectOnly).toBe(true)
    expect(row.direct).toBe(true)
    // No value, so nothing to show, nothing to group and nothing in the text result.
    expect(row.shown).toBe('')
    expect(row.group).toBe(row.id)
    expect(session.valuesForPicked(['input-1'])).toEqual(['010-0000-0000'])
    const candidates = session.candidatesForPicked(['input-1'])
    const drawn = candidates[candidates.length - 1]!
    expect(drawn.start).toBe(-1)
    expect(drawn.rect).toEqual([10, 20, 30, 40])
  })

  it('keeps the drawn area on a row that also has text under it', () => {
    const session = sessionWith([{ kind: 'phone', value: '010-0000-0000' }])
    const fileId = session.state().files[0]!.fileId
    const added = session.addRegion(fileId, {
      pageIndex: 1,
      start: 7,
      end: 10,
      value: '사진값',
      rect: [5, 6, 40, 50],
    })
    expect(added.ok).toBe(true)
    const row = session.state().files[0]!.candidates.at(-1)!
    // A scanned page puts its text layer over the picture: the characters give the
    // marker and the drawn rectangle gives the ink that must go with it.
    expect(row.rectOnly).toBeUndefined()
    const drawn = session.candidatesForPicked(['input-1']).at(-1)!
    expect(drawn.value).toBe('사진값')
    expect(drawn.rect).toEqual([5, 6, 40, 50])
  })

  it('refuses a rectangle that overlaps a found row in any way', () => {
    const session = sessionWith([{ kind: 'name', value: '홍길동', start: 3, end: 6 }])
    const fileId = session.state().files[0]!.fileId
    // Ends inside the found span, starts inside it, or covers it: all would cut the
    // value in two and leave the rest of it in the text result.
    expect(session.addRegion(fileId, { pageIndex: 0, start: 0, end: 5, value: '앞 홍길' })).toEqual(
      { ok: false, reason: 'overlap' },
    )
    expect(session.addRegion(fileId, { pageIndex: 0, start: 4, end: 9, value: '길동 뒤' })).toEqual(
      { ok: false, reason: 'overlap' },
    )
    expect(session.addRegion(fileId, { pageIndex: 0, start: 3, end: 6, value: '홍길동' })).toEqual({
      ok: false,
      reason: 'overlap',
    })
    // A rectangle that only touches the end is not an overlap.
    expect(session.addRegion(fileId, { pageIndex: 0, start: 6, end: 9, value: '뒤값' }).ok).toBe(
      true,
    )
    // The same span on another page is a different place.
    expect(session.addRegion(fileId, { pageIndex: 1, start: 0, end: 5, value: '앞 홍길' }).ok).toBe(
      true,
    )
  })
})

describe('PiiSession picked rows', () => {
  it('keeps only checked rows in the mask inputs and the value list', () => {
    const session = sessionWith([
      { kind: 'phone', value: '010-0000-0000', pageIndex: 0 },
      { kind: 'phone', value: '010-0000-0000', pageIndex: 1 },
      { kind: 'email', value: 'fixture@example.invalid', pageIndex: 2 },
    ])
    const rows = session.state().files[0]!.candidates
    const [first, , third] = rows
    expect(rows.every((row) => row.picked)).toBe(true)

    expect(session.setPicked([first!.id, third!.id], ['input-1'])).toBe(true)
    expect(session.valuesForPicked(['input-1'])).toEqual([
      '010-0000-0000',
      'fixture@example.invalid',
    ])
    expect(session.candidatesForPicked(['input-1']).map((c) => c.id)).toEqual([
      first!.id,
      third!.id,
    ])
    expect(session.state().files[0]!.candidates[1]!.picked).toBe(false)

    // a value still held by a kept row stays in the list
    expect(session.state().files[0]!.candidates[0]!.picked).toBe(true)

    // the other row that holds it is unchecked, so the value goes too
    expect(session.setPicked([third!.id], ['input-1'])).toBe(true)
    expect(session.valuesForPicked(['input-1'])).toEqual(['fixture@example.invalid'])
    expect(session.candidatesForPicked(['input-1'])).toHaveLength(1)
    expect(session.state().files[0]!.candidates[0]!.picked).toBe(false)
  })
})

describe('PiiSession files', () => {
  it('keeps files separate and a refusal does not disturb the others', () => {
    const session = new PiiSession({ id: 'session-three' })
    const one = session.addFile({ inputId: 'input-1', name: 'one.pdf' })
    const two = session.addFile({ inputId: 'input-2', name: 'two.pdf' })
    const three = session.addFile({ inputId: 'input-3', name: 'three.pdf' })
    session.setFound(one, found([{ kind: 'phone', value: '010-0000-0001' }]))
    session.setFound(two, found([{ kind: 'phone', value: '010-0000-0002' }]))
    session.setFound(three, found([{ kind: 'phone', value: '010-0000-0003' }]))
    expect(session.setRefused(two, 'form')).toBe(true)

    const state = session.state()
    expect(state.files.map((f) => f.status)).toEqual(['found', 'rejected', 'found'])
    expect(state.files[1]!.reason).toBe('form')
    expect(state.files[1]!.candidates).toEqual([])
    expect(state.files[0]!.candidates).toHaveLength(1)
    expect(state.files[2]!.candidates).toHaveLength(1)

    const thirdId = state.files[2]!.candidates[0]!.id
    expect(session.setPicked([thirdId], ['input-3'])).toBe(true)
    const after = session.state()
    expect(after.files[0]!.candidates[0]!.picked).toBe(true)
    expect(after.files[2]!.candidates[0]!.picked).toBe(true)

    expect(session.setPicked([], ['input-3'])).toBe(true)
    expect(session.state().files[2]!.candidates[0]!.picked).toBe(false)
    expect(session.state().files[0]!.candidates[0]!.picked).toBe(true)
  })

  it('adds a file once per input id', () => {
    const session = new PiiSession()
    const first = session.addFile({ inputId: 'input-1', name: 'one.pdf' })
    const again = session.addFile({ inputId: 'input-1', name: 'one.pdf' })
    expect(again).toBe(first)
    expect(session.state().files).toHaveLength(1)
    expect(session.fileIdForInput('input-1')).toBe(first)
    expect(session.fileIdForInput('input-9')).toBeNull()
  })
})

describe('PiiSession settings', () => {
  it('keeps the roster and class numbers across files and drops them on clear', () => {
    const session = new PiiSession({ id: 'session-settings' })
    session.setSettings({
      kinds: ['name', 'classNo'],
      strict: true,
      names: [' 가짜이름 '],
      classNo: true,
    })
    const one = session.addFile({ inputId: 'input-1', name: 'one.pdf' })
    session.setFound(one, found([{ kind: 'name', value: '가짜이름' }]))
    const two = session.addFile({ inputId: 'input-2', name: 'two.pdf' })
    session.setFound(two, found([{ kind: 'name', value: '가짜이름' }]))

    expect(session.state().settings).toEqual({
      kinds: ['name', 'classNo'],
      strict: true,
      names: ['가짜이름'],
      classNo: true,
    })

    session.clear()
    expect(session.state().files).toEqual([])
    expect(session.state().settings.strict).toBe(false)
    expect(session.state().settings.names).toEqual([])
    expect(session.state().settings.classNo).toBe(false)
  })
})

describe('PiiSession markers', () => {
  it('gives one value one marker across files and undoes it from the table', () => {
    const session = new PiiSession({ id: 'session-markers' })
    const one = session.addFile({ inputId: 'input-1', name: 'one.pdf' })
    session.setFound(one, found([{ kind: 'name', value: '가짜이름' }]))

    const first = session.vault.register('name', '가짜이름')
    session.noteMapping([{ marker: first.marker, value: '가짜이름' }])

    const two = session.addFile({ inputId: 'input-2', name: 'two.pdf' })
    session.setFound(two, found([{ kind: 'name', value: '가짜이름' }]))
    const second = session.vault.register('name', '가짜이름')
    session.noteMapping([{ marker: second.marker, value: '가짜이름' }])

    expect(second.marker).toBe(first.marker)
    expect(session.mappingEntries()).toEqual([{ marker: first.marker, value: '가짜이름' }])

    const back = session.unmask(`이름은 ${first.marker}이고 모르는 표식은 {{학급9}}이다`)
    expect(back.ok).toBe(true)
    if (!back.ok) return
    expect(back.text).toBe('이름은 가짜이름이고 모르는 표식은 {{학급9}}이다')
    expect(back.unknown).toBe(1)
  })

  it('clears the table and fails after clear', () => {
    const session = sessionWith([{ kind: 'phone', value: '010-0000-0000' }])
    session.noteMapping([{ marker: '{{전화번호1}}', value: '010-0000-0000' }])
    expect(session.unmask('{{전화번호1}}').ok).toBe(true)
    session.clear()
    expect(session.unmask('{{전화번호1}}')).toEqual({ ok: false })
    expect(session.mappingEntries()).toEqual([])
    expect(session.state().files).toEqual([])
    expect(session.state().sessionId).toBe('session-fixed')
  })

  it('never writes the table to disk', () => {
    const before = {
      tmp: new Set(readdirSync(tmpdir())),
      cwd: new Set(readdirSync(process.cwd())),
    }
    const session = new PiiSession({ id: 'session-disk' })
    const fileId = session.addFile({ inputId: 'input-1', name: 'one.pdf' })
    session.setFound(fileId, found([{ kind: 'phone', value: '010-0000-0000' }]))
    session.noteMapping([{ marker: '{{전화번호1}}', value: '010-0000-0000' }])
    session.unmask('{{전화번호1}}')
    session.mappingEntries()

    const grown = (dir: string, seen: Set<string>) =>
      readdirSync(dir).filter((name) => !seen.has(name) && /가명|대응|pii|mapping|mask/i.test(name))
    expect(grown(process.cwd(), before.cwd)).toEqual([])
    expect(grown(tmpdir(), before.tmp)).toEqual([])
  })
})

describe('PiiSession groups', () => {
  it('gives one value the same opaque group in every file, and another value its own', () => {
    const session = new PiiSession({ id: 'session-groups' })
    const one = session.addFile({ inputId: 'input-1', name: 'one.pdf' })
    const two = session.addFile({ inputId: 'input-2', name: 'two.pdf' })
    session.setFound(one, found([{ kind: 'name', value: '가짜이름' }]))
    session.setFound(
      two,
      found([
        { kind: 'name', value: '가짜이름' },
        { kind: 'name', value: '다른이름' },
      ]),
    )

    const state = session.state()
    const first = state.files[0]!.candidates[0]!
    const [sameInTwo, otherInTwo] = state.files[1]!.candidates
    expect(sameInTwo!.group).toBe(first.group)
    expect(otherInTwo!.group).not.toBe(first.group)
    // the group names the value for the table, never the value itself
    expect(JSON.stringify(state)).not.toContain('가짜이름')
    expect(JSON.stringify(state)).not.toContain('다른이름')
  })

  it('finds the rows of one file that hold a value, optionally on one page', () => {
    const session = sessionWith(
      [
        { kind: 'name', value: '가짜이름', pageIndex: 0 },
        { kind: 'name', value: '가짜이름', pageIndex: 2 },
        { kind: 'name', value: '다른이름', pageIndex: 0 },
      ],
      'input-1',
    )
    const all = session.idsForValues('input-1', ['가짜이름'])
    expect(all).toHaveLength(2)
    const firstPage = session.idsForValues('input-1', ['가짜이름'], 1)
    expect(firstPage).toHaveLength(1)
    expect(all).toContain(firstPage[0]!)
    expect(session.idsForValues('input-1', ['없는값'])).toEqual([])
    expect(session.idsForValues('input-2', ['가짜이름'])).toEqual([])
  })
})

describe('PiiSession roster names', () => {
  it('waits for a tick on a doubtful name, and groups a broken name with the whole one', () => {
    const session = new PiiSession({ id: 'session-fixed' })
    const fileId = session.addFile({ inputId: 'input-1', name: 'fixture-a.pdf' })
    const base = found([
      { kind: 'custom', value: '김가짜', start: 0, end: 3 },
      { kind: 'custom', value: '김가\r\n짜', start: 10, end: 15, weak: true },
      { kind: 'custom', value: '가짜', start: 20, end: 22, weak: true },
    ])
    session.setFound(fileId, {
      ...base,
      candidates: base.candidates.map((candidate, index) => ({
        ...candidate,
        ...(index === 1 ? { term: '김가짜' } : {}),
        ...(index === 2 ? { givenName: true, doubtful: true } : {}),
      })),
    })
    const rows = session.state().files[0]!.candidates
    expect(rows.map((row) => row.picked)).toEqual([true, true, false])
    expect(rows[1]!.group).toBe(rows[0]!.group)
    expect(rows[2]!.group).not.toBe(rows[0]!.group)
    expect(rows[2]).toMatchObject({ givenName: true, doubtful: true })
    expect(JSON.stringify(rows)).not.toContain('가짜')
    expect(session.candidatesForPicked(['input-1']).map((c) => c.term ?? c.value)).toEqual([
      '김가짜',
      '김가짜',
    ])
    expect(session.candidatesLeftOut(['input-1']).map((c) => c.value)).toEqual(['가짜'])
    expect(session.idsForValues('input-1', ['김가짜'])).toEqual([rows[0]!.id, rows[1]!.id])
  })
})

describe('PII wiring source', () => {
  it('preload calls all six channels and carries no rectangle or value type', () => {
    const preload = source('../src/preload/pdf-tools.ts')
    for (const name of [
      'piiFind',
      'piiReveal',
      'piiAddRegion',
      'piiRun',
      'piiUnmask',
      'piiSaveMapping',
    ]) {
      expect(preload).toContain(`PDF_TOOLS_CHANNELS.${name}`)
    }
    const typeImport =
      /import type \{([^}]*)\} from '\.\.\/shared\/pdf-tools-api'/.exec(preload)?.[1] ?? ''
    expect(typeImport).not.toBe('')
    expect(typeImport).not.toMatch(/rect/i)
    expect(typeImport).not.toMatch(/value/i)
  })

  it('the window registers the six channels, runs piiFind as a job and drops the session', () => {
    const win = source('../src/main/pdf-tools/pdf-tools-window.ts')
    for (const name of [
      'piiFind',
      'piiReveal',
      'piiAddRegion',
      'piiRun',
      'piiUnmask',
      'piiSaveMapping',
    ]) {
      expect(win).toMatch(new RegExp(`ipcMain\\.handle\\(\\s*PDF_TOOLS_CHANNELS\\.${name}\\b`))
    }
    expect(win).toContain("op: 'piiFind'")
    expect(win).toMatch(/piiSession\s*=\s*null/)
  })
})
