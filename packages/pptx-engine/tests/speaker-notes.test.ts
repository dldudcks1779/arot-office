/**
 * Speaker notes tests (Task 3):
 *  1. Read notes (pptx that has a notesSlide)
 *  2. Write new notes (blank deck, no notesSlide → part auto-created)
 *  3. Write to a real pptx fixture → save+reopen roundtrip
 *  4. Iron rule: notesSlide bytes of slides without written notes stay unchanged
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  createBlankPptx,
  getSlideNotes,
  openPptx,
  savePptx,
  setSlideNotes,
  insertBlankSlide,
} from '../src/index'

const here = dirname(fileURLToPath(import.meta.url))
const fx = (name: string) => readFileSync(join(here, 'fixtures', name))

describe('speaker notes', () => {
  it('getSlideNotes returns empty string on a fresh deck without notes', async () => {
    const opened = await openPptx(await createBlankPptx())
    expect(getSlideNotes(opened.archive, opened.deck.slides[0]!.path)).toBe('')
  })

  it('getSlideNotes reads back immediately after setSlideNotes', async () => {
    const opened = await openPptx(await createBlankPptx())
    expect(setSlideNotes(opened, 0, 'first line\nsecond line')).toBe(true)
    expect(getSlideNotes(opened.archive, opened.deck.slides[0]!.path)).toBe(
      'first line\nsecond line',
    )
  })

  it('skips self-closing text runs when reading attributed text', async () => {
    const opened = await openPptx(await createBlankPptx())
    setSlideNotes(opened, 0, 'placeholder')
    const slidePath = opened.deck.slides[0]!.path
    const notesRel = [...opened.archive.readRels(slidePath).values()].find((rel) =>
      rel.type.endsWith('/notesSlide'),
    )!
    const notesPath = `ppt/${notesRel.target.replace(/^\.\.\//, '')}`
    const xml = opened.archive.readText(notesPath)!
    opened.archive.entries.set(
      notesPath,
      Buffer.from(
        xml.replace(
          /<a:p>[\s\S]*?<\/a:p>/,
          '<a:p><a:r><a:rPr/><a:t/></a:r><a:r><a:rPr/><a:t xml:space="preserve">Hello world </a:t></a:r></a:p>',
        ),
      ),
    )
    expect(getSlideNotes(opened.archive, slidePath)).toBe('Hello world ')
  })
  it('replaces an empty notes-master list instead of duplicating it', async () => {
    const opened = await openPptx(await createBlankPptx())
    const presentationPath = 'ppt/presentation.xml'
    const presentation = opened.archive.readText(presentationPath)!
    opened.archive.entries.set(
      presentationPath,
      Buffer.from(
        presentation.replace('</p:sldMasterIdLst>', '</p:sldMasterIdLst><p:notesMasterIdLst/>'),
      ),
    )
    setSlideNotes(opened, 0, 'note')
    const updated = opened.archive.readText(presentationPath)!
    expect(updated.match(/<p:notesMasterIdLst\b/g)).toHaveLength(1)
    expect(updated).toMatch(
      /<p:notesMasterIdLst><p:notesMasterId r:id="rId\d+"\/><\/p:notesMasterIdLst>/,
    )
  })

  it('save → reopen persists notes (notesSlide part auto-created)', async () => {
    const opened = await openPptx(await createBlankPptx())
    setSlideNotes(opened, 0, 'Introduce yourself first & special chars <test>')
    const reopened = await openPptx(await savePptx(opened))
    expect(getSlideNotes(reopened.archive, reopened.deck.slides[0]!.path)).toBe(
      'Introduce yourself first & special chars <test>',
    )
    // notesSlide part is registered in [Content_Types].xml
    expect(reopened.archive.readText('[Content_Types].xml')).toContain('notesSlide+xml')
    // notesMaster has been created
    expect(reopened.archive.has('ppt/notesMasters/notesMaster1.xml')).toBe(true)
  })

  it('real pptx fixture → write notes → save+reopen correct', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    setSlideNotes(opened, 0, 'Speaker notes for the first slide')
    const reopened = await openPptx(await savePptx(opened))
    expect(getSlideNotes(reopened.archive, reopened.deck.slides[0]!.path)).toBe(
      'Speaker notes for the first slide',
    )
    // Other slides' notes unmodified (no notesSlide, or original note bytes unchanged)
    if (opened.deck.slides.length > 1) {
      const slide1Before = getSlideNotes(opened.archive, opened.deck.slides[1]!.path)
      const slide1After = getSlideNotes(reopened.archive, reopened.deck.slides[1]!.path)
      expect(slide1After).toBe(slide1Before)
    }
  })

  it('a new notes master gets its own theme part and the PowerPoint placeholders', async () => {
    // PowerPoint (mobile) refused decks whose new notes master shared the slide
    // master's theme and had an empty shape tree.
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const themesBefore = [...opened.archive.entries.keys()].filter((p) =>
      /^ppt\/theme\/theme\d+\.xml$/.test(p),
    )
    setSlideNotes(opened, 0, 'Speaker notes')
    const reopened = await openPptx(await savePptx(opened))
    const { archive } = reopened
    const masterRels = archive.readText('ppt/notesMasters/_rels/notesMaster1.xml.rels') ?? ''
    const themeTarget = /Target="\.\.\/theme\/(theme\d+\.xml)"/.exec(masterRels)?.[1]
    expect(themeTarget).toBeDefined()
    expect(themesBefore).not.toContain(`ppt/theme/${themeTarget}`)
    expect(archive.has(`ppt/theme/${themeTarget}`)).toBe(true)
    const slideMasterRels = archive.readText('ppt/slideMasters/_rels/slideMaster1.xml.rels') ?? ''
    expect(slideMasterRels).not.toContain(themeTarget)
    expect(archive.readText('[Content_Types].xml')).toContain(
      `PartName="/ppt/theme/${themeTarget}" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"`,
    )
    const master = archive.readText('ppt/notesMasters/notesMaster1.xml') ?? ''
    for (const type of ['hdr', 'dt', 'sldImg', 'body', 'ftr', 'sldNum']) {
      expect(master).toContain(`<p:ph type="${type}"`)
    }
    expect(master).toContain('<p:notesStyle>')
  })

  it('clearing notes then saving: reopen returns empty string', async () => {
    const opened = await openPptx(await createBlankPptx())
    setSlideNotes(opened, 0, 'temporary note')
    setSlideNotes(opened, 0, '')
    expect(getSlideNotes(opened.archive, opened.deck.slides[0]!.path)).toBe('')
    const reopened = await openPptx(await savePptx(opened))
    expect(getSlideNotes(reopened.archive, reopened.deck.slides[0]!.path)).toBe('')
  })

  it('iron rule: slides without written notes gain no notesSlide, existing notesSlide bytes unchanged', async () => {
    const opened = await openPptx(fx('01_standard_business.pptx'))
    const deck = opened.deck
    const _slidePath = deck.slides[0]!.path

    // If the fixture already has notesSlides, record the original bytes
    const notesPathBefore: string[] = []
    for (const s of deck.slides) {
      for (const rel of opened.archive.readRels(s.path).values()) {
        if (rel.type.endsWith('/notesSlide')) {
          const p = `ppt/${rel.target.replace(/^\.\.\//, '')}`
          notesPathBefore.push(p)
        }
      }
    }

    // Write notes only on page 0; leave other slides untouched
    setSlideNotes(opened, 0, 'only slide 0 changed')
    const saved = await savePptx(opened)
    const reopened = await openPptx(saved)

    // Multi-slide pptx: from slide 1 on, slides without written notes keep notesSlide bytes unchanged (or still absent)
    if (deck.slides.length > 1) {
      for (let i = 1; i < deck.slides.length; i++) {
        const sl = deck.slides[i]!
        let origNotes: string | null = null
        for (const rel of opened.archive.readRels(sl.path).values()) {
          if (rel.type.endsWith('/notesSlide')) {
            origNotes = opened.archive.readText(`ppt/${rel.target.replace(/^\.\.\//, '')}`)
          }
        }
        let afterNotes: string | null = null
        for (const rel of reopened.archive.readRels(reopened.deck.slides[i]!.path).values()) {
          if (rel.type.endsWith('/notesSlide')) {
            afterNotes = reopened.archive.readText(`ppt/${rel.target.replace(/^\.\.\//, '')}`)
          }
        }
        expect(afterNotes).toBe(origNotes)
      }
    }

    // Slide 0 notes were written correctly
    expect(getSlideNotes(reopened.archive, reopened.deck.slides[0]!.path)).toBe(
      'only slide 0 changed',
    )
  })

  it('multiple slides: per-slide notes do not interfere', async () => {
    const opened = await openPptx(await createBlankPptx())
    // Insert a second slide
    insertBlankSlide(opened, 0)
    setSlideNotes(opened, 0, 'slide 0 notes')
    setSlideNotes(opened, 1, 'slide 1 notes')

    const reopened = await openPptx(await savePptx(opened))
    expect(getSlideNotes(reopened.archive, reopened.deck.slides[0]!.path)).toBe('slide 0 notes')
    expect(getSlideNotes(reopened.archive, reopened.deck.slides[1]!.path)).toBe('slide 1 notes')
  })
})

/**
 * The body placeholder was matched with type="body" only, so a deck that
 * single-quotes its attributes read as having no notes at all and gained a
 * second body shape on the next write.
 */
describe('notes body placeholder matching', () => {
  const notesPathOf = (opened: Awaited<ReturnType<typeof openPptx>>): string =>
    [...opened.archive.entries.keys()].find((p) =>
      /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(p),
    )!

  it('reads and rewrites a single-quoted body placeholder without adding a shape', async () => {
    const opened = await openPptx(await createBlankPptx())
    const slidePath = opened.deck.slides[0]!.path
    setSlideNotes(opened, 0, 'first')
    const notesPath = notesPathOf(opened)

    const original = opened.archive.readText(notesPath)!
    const singleQuoted = original.replace(
      '<p:ph type="body" idx="1"/>',
      `<p:ph type='body' idx='1'/>`,
    )
    expect(singleQuoted).not.toBe(original)
    opened.archive.entries.set(notesPath, Buffer.from(singleQuoted))

    // the existing placeholder is found, so the notes are not reported empty
    expect(getSlideNotes(opened.archive, slidePath)).toBe('first')
    expect(setSlideNotes(opened, 0, 'second')).toBe(true)
    // and the write patched that placeholder instead of appending a second one
    expect(opened.archive.readText(notesPath)!.match(/type=["']body["']/g)).toHaveLength(1)
    expect(getSlideNotes(opened.archive, slidePath)).toBe('second')
  })

  it('adds a body shape only when the notesSlide has no placeholder at all', async () => {
    const opened = await openPptx(await createBlankPptx())
    const slidePath = opened.deck.slides[0]!.path
    setSlideNotes(opened, 0, 'first')
    const notesPath = notesPathOf(opened)

    const stripped = opened.archive.readText(notesPath)!.replace(/<p:ph\b[^>]*\/>/g, '')
    opened.archive.entries.set(notesPath, Buffer.from(stripped))
    expect(getSlideNotes(opened.archive, slidePath)).toBe('')

    expect(setSlideNotes(opened, 0, 'added')).toBe(true)
    expect(opened.archive.readText(notesPath)!.match(/type=["']body["']/g)).toHaveLength(1)
    expect(getSlideNotes(opened.archive, slidePath)).toBe('added')
  })
})

describe('speaker notes format preservation and attributed paragraphs (Decision 0194 #2)', () => {
  const noteFx = (name: string) => readFileSync(join(here, 'fixtures', 'notes', name))

  it('reads attributed <a:p ...> paragraphs and preserves untouched paragraphs and rich formatting', async () => {
    const opened = await openPptx(noteFx('01-formatted-notes.pptx'))
    const slide0 = opened.deck.slides[0]!.path
    const slide1 = opened.deck.slides[1]!.path
    const origNotes1 = opened.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    const origNotes2 = opened.archive.readText('ppt/notesSlides/notesSlide2.xml')!

    // Reads all 3 paragraphs including <a:p xmlns:a="...">
    expect(getSlideNotes(opened.archive, slide0)).toBe('인사말\n핵심 수치: 42%\n질의응답 5분')

    // Edit only P1 ("42%" -> "45%"); P0 and P2 stay untouched
    expect(setSlideNotes(opened, 0, '인사말\n핵심 수치: 45%\n질의응답 5분')).toBe(true)

    const reopened = await openPptx(await savePptx(opened))
    expect(getSlideNotes(reopened.archive, slide0)).toBe('인사말\n핵심 수치: 45%\n질의응답 5분')

    const afterNotes1 = reopened.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    const afterNotes2 = reopened.archive.readText('ppt/notesSlides/notesSlide2.xml')!

    // Untouched slide 2 notesSlide is byte-identical
    expect(afterNotes2).toBe(origNotes2)
    expect(getSlideNotes(reopened.archive, slide1)).toBe('두 번째 슬라이드 원문')
    // bodyPr and lstStyle preserved verbatim
    expect(afterNotes1).toContain('<a:bodyPr wrap="square"/>')
    expect(afterNotes1).toContain(
      '<a:lstStyle><a:lvl1pPr marL="228600" indent="-228600"/></a:lstStyle>',
    )
    // Untouched P0 (bold red C00000 + Malgun Gothic) preserved byte-for-byte
    const p0Orig = /<a:p><a:pPr algn="l"[\s\S]*?<\/a:p>/.exec(origNotes1)![0]
    expect(afterNotes1).toContain(p0Orig)
    // Untouched P2 (attributed <a:p xmlns:a="...">) preserved byte-for-byte
    const p2Orig =
      /<a:p xmlns:a="http:\/\/schemas\.openxmlformats\.org\/drawingml\/2006\/main"[\s\S]*?<\/a:p>/.exec(
        origNotes1,
      )![0]
    expect(afterNotes1).toContain(p2Orig)
    // Edited P1 keeps its bullet pPr, first run, and bold second run with "45%" without invalid xml:space
    expect(afterNotes1).toContain('<a:pPr lvl="1"><a:buChar char="•"/></a:pPr>')
    expect(afterNotes1).toContain('<a:t>핵심 수치: </a:t>')
    expect(afterNotes1).toContain('<a:rPr lang="ko-KR" sz="1200" b="1"/><a:t>45%</a:t>')
    expect(afterNotes1).not.toContain('xml:space')
    expect(afterNotes1).not.toContain('zh-CN')
  })

  it('reads self-closing <a:p/>, preserves <a:br> in untouched paragraphs, and inherits font on appended lines', async () => {
    const opened = await openPptx(noteFx('02-empty-br-notes.pptx'))
    const slide0 = opened.deck.slides[0]!.path
    const origNotes1 = opened.archive.readText('ppt/notesSlides/notesSlide1.xml')!

    // <a:p/> reads as a blank line; a line break (<a:br>) reads as \n
    expect(getSlideNotes(opened.archive, slide0)).toBe(
      '  들여쓰기 첫 줄\n\n줄바꿈 앞\n줄바꿈 뒤\n마지막 문단',
    )

    // Append a new paragraph; existing 4 paragraphs stay untouched
    expect(
      setSlideNotes(
        opened,
        0,
        '  들여쓰기 첫 줄\n\n줄바꿈 앞\n줄바꿈 뒤\n마지막 문단\n새로 붙인 줄',
      ),
    ).toBe(true)

    const reopened = await openPptx(await savePptx(opened))
    expect(getSlideNotes(reopened.archive, slide0)).toBe(
      '  들여쓰기 첫 줄\n\n줄바꿈 앞\n줄바꿈 뒤\n마지막 문단\n새로 붙인 줄',
    )

    const afterNotes1 = reopened.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    // <a:p/> preserved verbatim
    expect(afterNotes1).toContain('<a:p/>')
    // Untouched <a:br> paragraph preserved byte-for-byte
    const brParaOrig = /<a:p>[\s\S]*?<a:br[\s\S]*?<\/a:p>/.exec(origNotes1)![0]
    expect(afterNotes1).toContain(brParaOrig)
    // Leading-space paragraph preserved byte-for-byte with plain <a:t>
    expect(afterNotes1).toContain('<a:t>  들여쓰기 첫 줄</a:t>')
    expect(afterNotes1).not.toContain('xml:space')
    // Appended paragraph inherits ko-KR and East Asian font from preceding paragraph
    expect(afterNotes1).toContain('<a:ea typeface="함초롬바탕"/></a:rPr><a:t>새로 붙인 줄</a:t>')
    expect(afterNotes1).not.toContain('zh-CN')
  })

  it('keeps a paragraph with line breaks byte-identical when a line is inserted before it', async () => {
    const opened = await openPptx(noteFx('02-empty-br-notes.pptx'))
    const slide0 = opened.deck.slides[0]!.path
    const origNotes1 = opened.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    // just the one paragraph that holds the line break
    const brParaOrig = /<a:p>(?:(?!<\/a:p>)[\s\S])*?<a:br[\s\S]*?<\/a:p>/.exec(origNotes1)![0]

    expect(
      setSlideNotes(
        opened,
        0,
        '  들여쓰기 첫 줄\n\n앞에 넣은 줄\n줄바꿈 앞\n줄바꿈 뒤\n마지막 문단',
      ),
    ).toBe(true)
    const after = opened.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    expect(after).toContain(brParaOrig)
    expect(after.match(/<a:br\b/g)).toHaveLength(1)
    expect(getSlideNotes(opened.archive, slide0)).toBe(
      '  들여쓰기 첫 줄\n\n앞에 넣은 줄\n줄바꿈 앞\n줄바꿈 뒤\n마지막 문단',
    )
  })

  it('leaves notesSlide byte-identical on no-op write and avoids creating parts when setting empty notes on a slide without notes', async () => {
    const withNotes = await openPptx(noteFx('01-formatted-notes.pptx'))
    const origXml = withNotes.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    expect(setSlideNotes(withNotes, 0, '인사말\n핵심 수치: 42%\n질의응답 5분')).toBe(true)
    expect(withNotes.archive.readText('ppt/notesSlides/notesSlide1.xml')).toBe(origXml)

    const noNotes = await openPptx(noteFx('03-no-notes-deck.pptx'))
    const entriesBefore = [...noNotes.archive.entries.keys()].sort()
    expect(setSlideNotes(noNotes, 0, '')).toBe(true)
    expect(setSlideNotes(noNotes, 0, '\n\n')).toBe(true)
    expect([...noNotes.archive.entries.keys()].sort()).toEqual(entriesBefore)
    expect(noNotes.archive.has('ppt/notesMasters/notesMaster1.xml')).toBe(false)
  })

  it('infers deck/slide lang for newly created notes and omits lang when none can be inferred (no hardcoded zh-CN)', async () => {
    // Korean deck: slide 1 has no notesSlide yet -> infers ko-KR
    const koDeck = await openPptx(noteFx('02-empty-br-notes.pptx'))
    expect(setSlideNotes(koDeck, 1, '두 번째 슬라이드 새 발표자 노트')).toBe(true)
    const koNotes2 = koDeck.archive.readText('ppt/notesSlides/notesSlide2.xml')!
    expect(koNotes2).toContain('lang="ko-KR"')
    expect(koNotes2).not.toContain('zh-CN')

    // English deck without notesMaster -> infers en-US
    const enDeck = await openPptx(noteFx('03-no-notes-deck.pptx'))
    expect(setSlideNotes(enDeck, 0, 'Welcome everyone\nKey point & <summary>')).toBe(true)
    const enNotes1 = enDeck.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    expect(enNotes1).toContain('lang="en-US"')
    expect(enNotes1).not.toContain('zh-CN')

    // Deck with presentation defaultTextStyle lang -> infers from defaultTextStyle first
    const defDeck = await openPptx(await createBlankPptx())
    const presXml = defDeck.archive.readText('ppt/presentation.xml')!
    defDeck.archive.entries.set(
      'ppt/presentation.xml',
      Buffer.from(
        presXml.replace(
          '</p:presentation>',
          '<p:defaultTextStyle><a:defPPr><a:defRPr lang="ja-JP"/></a:defPPr></p:defaultTextStyle></p:presentation>',
        ),
        'utf8',
      ),
    )
    expect(setSlideNotes(defDeck, 0, '発表メモ')).toBe(true)
    expect(defDeck.archive.readText('ppt/notesSlides/notesSlide1.xml')).toContain('lang="ja-JP"')

    // Deck with no lang attribute anywhere -> omits lang attribute completely, keeps whitespace without xml:space
    const bare = await openPptx(await createBlankPptx())
    for (const path of [...bare.archive.entries.keys()]) {
      if (path.endsWith('.xml')) {
        bare.archive.entries.set(
          path,
          Buffer.from(bare.archive.readText(path)!.replace(/\s+lang=["'][^"']*["']/g, ''), 'utf8'),
        )
      }
    }
    expect(setSlideNotes(bare, 0, 'Neutral line\n  spaced  ')).toBe(true)
    const bareNotes = bare.archive.readText('ppt/notesSlides/notesSlide1.xml')!
    expect(bareNotes).not.toContain('lang=')
    expect(bareNotes).toContain('<a:t>  spaced  </a:t>')
    expect(bareNotes).not.toContain('xml:space')
    expect(getSlideNotes(bare.archive, bare.deck.slides[0]!.path)).toBe('Neutral line\n  spaced  ')
  })

  it('handles attributed <p:sp ...>, strips hyperlinks on newly cloned paragraphs, and keeps plain <a:t> on spaced text', async () => {
    const opened = await openPptx(noteFx('01-formatted-notes.pptx'))
    const notesPath = 'ppt/notesSlides/notesSlide1.xml'
    const xml = opened.archive
      .readText(notesPath)!
      .replace('<p:sp><p:nvSpPr><p:cNvPr id="3"', '<p:sp useBgFill="0"><p:nvSpPr><p:cNvPr id="3"')
      .replace(
        '<a:rPr lang="ko-KR" i="1"/>',
        '<a:rPr lang="ko-KR" i="1"><a:hlinkClick r:id="rId9"/></a:rPr>',
      )
    opened.archive.entries.set(notesPath, Buffer.from(xml, 'utf8'))

    expect(getSlideNotes(opened.archive, opened.deck.slides[0]!.path)).toBe(
      '인사말\n핵심 수치: 42%\n질의응답 5분',
    )
    expect(setSlideNotes(opened, 0, '인사말\n핵심 수치: 42%\n질의응답 5분\n  후속 메모 $&')).toBe(
      true,
    )

    const updated = opened.archive.readText(notesPath)!
    expect(updated).toContain('<p:sp useBgFill="0">')
    // Original linked paragraph stays untouched with its hyperlink
    expect(updated).toContain('<a:hlinkClick r:id="rId9"/></a:rPr><a:t>질의응답 5분</a:t>')
    // Newly appended paragraph does not inherit the hyperlink and preserves leading space and $& without xml:space
    expect(updated).toContain('<a:t>  후속 메모 $&amp;</a:t>')
    expect(updated).not.toContain('xml:space')
    const appendedPara = updated.slice(updated.lastIndexOf('<a:p'))
    expect(appendedPara).not.toContain('hlinkClick')
  })

  it('preserves <a:br> and run formatting when editing a paragraph with line breaks', async () => {
    const opened = await openPptx(await createBlankPptx())
    const slidePath = opened.deck.slides[0]!.path
    setSlideNotes(opened, 0, 'seed')
    const notesPath = 'ppt/notesSlides/notesSlide1.xml'
    const base = opened.archive.readText(notesPath)!
    const brTx =
      '<p:txBody><a:bodyPr/><a:lstStyle/>' +
      '<a:p>' +
      '<a:r><a:rPr lang="ko-KR" b="1"/><a:t>A</a:t></a:r>' +
      '<a:br><a:rPr lang="ko-KR"/></a:br>' +
      '<a:r><a:rPr lang="ko-KR"/><a:t>B</a:t></a:r>' +
      '</a:p></p:txBody>'
    opened.archive.entries.set(
      notesPath,
      Buffer.from(
        base.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/, () => brTx),
        'utf8',
      ),
    )

    // The line break reads as \n
    expect(getSlideNotes(opened.archive, slidePath)).toBe('A\nB')

    // Append "x" to "[bold A]<a:br>[B]" -> A stays bold, <a:br> survives, B and x stay non-bold
    expect(setSlideNotes(opened, 0, 'A\nBx')).toBe(true)
    const afterAppend = opened.archive.readText(notesPath)!
    expect(afterAppend).toContain('<a:r><a:rPr lang="ko-KR" b="1"/><a:t>A</a:t></a:r>')
    expect(afterAppend).toContain('<a:br><a:rPr lang="ko-KR"/></a:br>')
    expect(afterAppend).toContain('<a:r><a:rPr lang="ko-KR"/><a:t>B</a:t></a:r>')
    expect(afterAppend).toContain('<a:r><a:rPr lang="ko-KR"/><a:t>x</a:t></a:r>')
    expect(afterAppend.match(/b="1"/g)).toHaveLength(1)
    expect(afterAppend.match(/<a:p\b/g)).toHaveLength(1)
    expect(getSlideNotes(opened.archive, slidePath)).toBe('A\nBx')

    // Editing both lines keeps them in the one paragraph, joined by the line break
    expect(setSlideNotes(opened, 0, 'A2\nBx')).toBe(true)
    const afterBoth = opened.archive.readText(notesPath)!
    expect(afterBoth.match(/<a:p\b/g)).toHaveLength(1)
    expect(afterBoth).toContain('<a:br><a:rPr lang="ko-KR"/></a:br>')
    expect(getSlideNotes(opened.archive, slidePath)).toBe('A2\nBx')

    // Removing the line break removes the <a:br>
    expect(setSlideNotes(opened, 0, 'ZZ')).toBe(true)
    const afterRewrite = opened.archive.readText(notesPath)!
    expect(afterRewrite).not.toMatch(/<a:br\b/)
    expect(getSlideNotes(opened.archive, slidePath)).toBe('ZZ')
  })

  it('preserves <a:fld> fields when editing text around them', async () => {
    const opened = await openPptx(await createBlankPptx())
    const slidePath = opened.deck.slides[0]!.path
    setSlideNotes(opened, 0, 'seed')
    const notesPath = 'ppt/notesSlides/notesSlide1.xml'
    const base = opened.archive.readText(notesPath)!
    const fldXml =
      '<a:fld id="{11111111-1111-1111-1111-111111111111}" type="slidenum"><a:rPr lang="ko-KR"/><a:t>3</a:t></a:fld>'
    const fldTx =
      '<p:txBody><a:bodyPr/><a:lstStyle/>' +
      `<a:p>${fldXml}<a:r><a:rPr lang="ko-KR"/><a:t> page</a:t></a:r></a:p>` +
      `<a:p><a:r><a:rPr lang="ko-KR" b="1"/><a:t>Page </a:t></a:r>${fldXml}<a:r><a:rPr lang="ko-KR"/><a:t> of 10</a:t></a:r></a:p>` +
      '</p:txBody>'
    opened.archive.entries.set(
      notesPath,
      Buffer.from(
        base.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/, () => fldTx),
        'utf8',
      ),
    )

    // Edit trailing run after field, and edit both sides around field on paragraph 2
    expect(setSlideNotes(opened, 0, '3 pages\nSlide 3 of 12')).toBe(true)
    const after = opened.archive.readText(notesPath)!
    expect(after.match(/<a:fld\b[^>]*type="slidenum"/g)).toHaveLength(2)
    expect(after).toContain(fldXml)
    expect(after).toContain('<a:r><a:rPr lang="ko-KR" b="1"/><a:t>Slide </a:t></a:r>')
    expect(after).toContain('<a:r><a:rPr lang="ko-KR"/><a:t> of 12</a:t></a:r>')
    expect(getSlideNotes(opened.archive, slidePath)).toBe('3 pages\nSlide 3 of 12')

    // Explicitly overwriting the field value falls back cleanly so readback matches
    expect(setSlideNotes(opened, 0, '4 pages\nSlide 3 of 12')).toBe(true)
    expect(getSlideNotes(opened.archive, slidePath)).toBe('4 pages\nSlide 3 of 12')
  })

  it('inserts missing txBody in CT_Shape schema order, replaces self-closing <p:txBody/>, and adds missing <a:bodyPr/>', async () => {
    // 1) Missing txBody with shape-level <p:extLst> (and nvPr <p:extLst>) + <p:style>
    const d1 = await openPptx(await createBlankPptx())
    setSlideNotes(d1, 0, 'seed')
    const notesPath = 'ppt/notesSlides/notesSlide1.xml'
    const base = d1.archive.readText(notesPath)!
    const spNoTx =
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder"/>' +
      '<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>' +
      '<p:nvPr><p:ph type="body" idx="1"/><p:extLst><p:ext uri="{11111111-1111-1111-1111-111111111111}"/></p:extLst></p:nvPr></p:nvSpPr>' +
      '<p:spPr/>' +
      '<p:style><a:lnRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:lnRef><a:fillRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:fillRef><a:effectRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="tx1"/></a:fontRef></p:style>' +
      '<p:extLst><p:ext uri="{22222222-2222-2222-2222-222222222222}"/></p:extLst></p:sp>'
    d1.archive.entries.set(
      notesPath,
      Buffer.from(
        base.replace(/<p:sp><p:nvSpPr><p:cNvPr id="3"[\s\S]*?<\/p:sp>/, () => spNoTx),
        'utf8',
      ),
    )
    expect(setSlideNotes(d1, 0, 'inserted in order')).toBe(true)
    const out1 = d1.archive.readText(notesPath)!
    expect(out1).toMatch(/<\/p:style><p:txBody>[\s\S]*?<\/p:txBody><p:extLst>/)
    expect(getSlideNotes(d1.archive, d1.deck.slides[0]!.path)).toBe('inserted in order')

    // 2) Self-closing <p:txBody/> is replaced instead of duplicated
    const d2 = await openPptx(await createBlankPptx())
    setSlideNotes(d2, 0, 'seed')
    const base2 = d2.archive.readText(notesPath)!
    d2.archive.entries.set(
      notesPath,
      Buffer.from(base2.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/, '<p:txBody/>'), 'utf8'),
    )
    expect(setSlideNotes(d2, 0, 'replaced self closing')).toBe(true)
    const out2 = d2.archive.readText(notesPath)!
    expect(out2.match(/<p:txBody\b/g)).toHaveLength(1)
    expect(getSlideNotes(d2.archive, d2.deck.slides[0]!.path)).toBe('replaced self closing')

    // 3) Empty <p:txBody><a:lstStyle/></p:txBody> with no paragraphs and no bodyPr gets <a:bodyPr/>
    const d3 = await openPptx(await createBlankPptx())
    setSlideNotes(d3, 0, 'seed')
    const base3 = d3.archive.readText(notesPath)!
    d3.archive.entries.set(
      notesPath,
      Buffer.from(
        base3.replace(/<p:txBody>[\s\S]*?<\/p:txBody>/, '<p:txBody><a:lstStyle/></p:txBody>'),
        'utf8',
      ),
    )
    expect(setSlideNotes(d3, 0, 'added bodyPr')).toBe(true)
    const out3 = d3.archive.readText(notesPath)!
    expect(out3).toContain('<p:txBody><a:bodyPr/><a:lstStyle/><a:p>')
    expect(getSlideNotes(d3.archive, d3.deck.slides[0]!.path)).toBe('added bodyPr')
  })
})
