import { describe, expect, it } from 'vitest'

import { noteToSrt, removeSound, replaceTurnText, type Turn, type VoiceNote } from '../src/index'
import { LABELS, meeting, noteOf, spoken, threeHours } from './export-note'

interface Caption {
  startMs: number
  endMs: number
  lines: string[]
}

const TIME = /^(\d{2,}):([0-5]\d):([0-5]\d),(\d{3})$/
const toMs = (time: string) => {
  const [, h, m, s, ms] = TIME.exec(time)!.map(Number)
  return ((h! * 60 + m!) * 60 + s!) * 1000 + ms!
}

/** Reads subtitles back and checks what must hold for every one of them. */
function read(srt: string): Caption[] {
  if (srt === '') return []
  expect(srt.endsWith('\n')).toBe(true)
  const captions = srt
    .slice(0, -1)
    .split('\n\n')
    .map((block, i) => {
      const [number, times, ...lines] = block.split('\n')
      expect(number).toBe(String(i + 1))
      const [start, end] = times!.split(' --> ')
      return { startMs: toMs(start!), endMs: toMs(end!), lines }
    })
  captions.forEach(({ startMs, endMs, lines }, i) => {
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.length).toBeLessThanOrEqual(2)
    for (const line of lines) {
      expect(line.trim()).toBe(line)
      expect(line).not.toBe('')
      const all = [...new Intl.Segmenter().segment(line)].length
      const wide = (line.match(/\p{Script=Hangul}|\p{Script=Han}/gu) ?? []).length
      expect(wide / 20 + (all - wide) / 42).toBeLessThanOrEqual(1.0001)
    }
    expect(endMs - startMs).toBeGreaterThanOrEqual(700)
    expect(endMs - startMs).toBeLessThanOrEqual(7000)
    if (i > 0) expect(startMs).toBeGreaterThanOrEqual(captions[i - 1]!.endMs)
  })
  return captions
}

const said = (captions: Caption[]) => captions.map(({ lines }) => lines.join(' ')).join(' ')
const textOf = (note: VoiceNote) => note.transcript.turns.map((turn) => turn.text).join(' ')
const one = (turn: Turn) => noteOf({ turns: [turn] })
const WORDS_ONLY = { speakers: false }
const captionsOf = (turn: Turn) => read(noteToSrt(one(turn), LABELS, WORDS_ONLY))

describe('noteToSrt', () => {
  it('writes a meeting', () => {
    const srt = noteToSrt(meeting(), LABELS, { speakers: true })
    read(srt)
    expect(srt).toBe(GOLDEN)
  })

  it('says only the words when names are off, with or without sound', () => {
    const srt = noteToSrt(meeting(), LABELS, WORDS_ONLY)
    expect(said(read(srt))).toBe(textOf(meeting()))
    expect(noteToSrt(removeSound(meeting()), LABELS, WORDS_ONLY)).toBe(srt)
  })

  it('has nothing to say for a note without text', () => {
    expect(noteToSrt(noteOf({}), LABELS, { speakers: true })).toBe('')
    expect(noteToSrt(one(spoken('a', 'x', 0, 1000, ' ')), LABELS, { speakers: true })).toBe('')
  })

  it('keeps every word of a long turn, in captions that start at a word', () => {
    const text = Array.from({ length: 120 }, (_, i) => `낱말${i}번을 and${i}`).join(' ')
    const turn = spoken('a', 'x', 0, 100_000, text)
    const captions = captionsOf(turn)
    expect(said(captions)).toBe(text)
    const starts = new Set(turn.words.map((word) => word.startMs))
    for (const { startMs } of captions) expect(starts.has(startMs)).toBe(true)
  })

  it('would rather break after a sentence', () => {
    const first = '오늘은 표지와 부수를 함께 정하면 정말 좋겠습니다.'
    const captions = captionsOf(
      spoken('a', 'x', 0, 6000, `${first} 그러면 사진부터 다 같이 한번 보겠습니다.`),
    )
    expect(said(captions.slice(0, 1))).toBe(first)
  })

  it('names the speaker once per turn, and shortens a name that is too long', () => {
    const turns = [spoken('a', 'x', 0, 30_000, '가나다 '.repeat(40).trim())]
    const named = (name: string) =>
      read(noteToSrt(noteOf({ turns, speakers: [{ id: 'x', name }] }), LABELS, { speakers: true }))
    const captions = named('김 하나')
    expect(captions[0]!.lines[0]).toMatch(/^김 하나: 가나다/)
    expect(said(captions.slice(1))).not.toContain('하나')
    const [first] = named('아주 긴 이름 '.repeat(30))
    expect(first!.lines[0]).toMatch(/^아주 긴 이름.*…:$/)
    expect(first!.lines[1]).toMatch(/^가나다/)
  })

  it('shows text whose words have no times', () => {
    const captions = captionsOf({ ...spoken('a', 'x', 5000, 20_000, '하나 둘 셋'), words: [] })
    expect(said(captions)).toBe('하나 둘 셋')
    expect(captions[0]!.startMs).toBe(5000)

    const rewritten = replaceTurnText(
      meeting(),
      't1',
      '전혀 다른 말로 모두 새로 썼습니다 '.repeat(9),
    )
    expect(said(read(noteToSrt(rewritten, LABELS, WORDS_ONLY)))).toBe(
      textOf(rewritten).replace(/\s+/g, ' '),
    )
  })

  it('puts words without times between the ones that have them', () => {
    const turn = spoken('a', 'x', 0, 30_000, 'aaa bbb ccc')
    const words = [turn.words[0]!, { text: '없는말', startMs: 0, endMs: 0 }, turn.words[2]!]
    expect(captionsOf({ ...turn, words })).toEqual([
      { startMs: 0, endMs: 7000, lines: ['aaa'] },
      { startMs: 10_000, endMs: 17_000, lines: ['bbb'] },
      { startMs: 20_000, endMs: 27_000, lines: ['ccc'] },
    ])
  })

  it('cuts text written without spaces', () => {
    const text =
      '今日は表紙と印刷部数だけを決めたいと思います。写真は来週の火曜日に新しく撮影する予定です。'
    for (const words of [[], [{ text, startMs: 0, endMs: 12_000 }]]) {
      const captions = captionsOf({ ...spoken('a', 'x', 0, 12_000, text), words })
      const lines = captions.flatMap((caption) => caption.lines)
      expect(lines.join('')).toBe(text)
      for (const line of lines) expect(line).not.toMatch(/^[。、]/)
      expect(captions.length).toBeGreaterThan(1)
    }
  })

  it('cuts a word that is longer than a line', () => {
    const long = `${'A'.repeat(200)}${'👨‍👩‍👧'.repeat(30)}`
    const captions = captionsOf(spoken('a', 'x', 0, 9000, long))
    const lines = captions.flatMap((caption) => caption.lines)
    expect(lines.join('')).toBe(long)
    for (const line of lines) expect(line).not.toMatch(/^\u200d|\u200d$/)
  })

  it('keeps captions apart when people speak at the same time', () => {
    const turns = [
      spoken('a', 'x', 1000, 9000, '제가 먼저 말씀드리면 이 일은 다음 주까지 꼭 끝내야 합니다.'),
      spoken('b', 'y', 3000, 3200, '네.'),
      spoken('c', 'z', 3000, 3200, '네!'),
      spoken('d', 'y', 3100, 3300, '좋아요.'),
    ]
    const captions = read(noteToSrt(noteOf({ turns }), LABELS, WORDS_ONLY))
    for (const word of ['네.', '네!', '좋아요.', '합니다.']) expect(said(captions)).toContain(word)
  })

  it('stays readable for words without length and times that run backwards', () => {
    const words = [
      { text: '하나', startMs: 4000, endMs: 4000 },
      { text: '둘', startMs: 2000, endMs: 2000 },
    ]
    expect(captionsOf({ ...spoken('a', 'x', 4000, 4000, '하나 둘'), words })).toEqual([
      { startMs: 4000, endMs: 4700, lines: ['하나 둘'] },
    ])
  })

  it('does not let text pass for the parts of a subtitle file', () => {
    const turn = { ...spoken('a', 'x', 0, 3000, '.'), text: '2\n\n00:00 --> 00:01' }
    const srt = noteToSrt(one(turn), LABELS, WORDS_ONLY)
    expect(read(srt)).toHaveLength(1)
    expect(srt.match(/-->/g)).toHaveLength(1)
  })

  it('writes right-to-left text and emoji as they are', () => {
    const text = 'שלום לכולם 😀 👨‍👩‍👧 היום נדבר'
    expect(noteToSrt(one(spoken('a', 'x', 0, 3000, text)), LABELS, WORDS_ONLY)).toBe(
      `1\n00:00:00,000 --> 00:00:03,000\n${text}\n`,
    )
  })

  it('is quick for three hours', () => {
    const note = threeHours()
    const before = performance.now()
    const srt = noteToSrt(note, LABELS, WORDS_ONLY)
    expect(performance.now() - before).toBeLessThan(3000)
    expect(said(read(srt))).toBe(textOf(note))
  })
})

const GOLDEN = `1
00:00:04,000 --> 00:00:07,644
김하나: 안내 책자 초안을
다들 보셨을 텐데요,

2
00:00:07,644 --> 00:00:12,200
오늘은 표지와 인쇄
부수만 정하면 좋겠습니다.

3
00:00:13,000 --> 00:00:20,000
화자 2: 표지 사진이 작년 것과 거의
같아서요. 새로 찍는 게 낫지 않을까요?

4
00:00:21,000 --> 00:00:28,000
화자 3: 저도 같은 생각이에요. 다음
주 화요일이면 촬영할 수 있습니다.

5
01:00:05,000 --> 01:00:08,000
김하나: 1. 부수는 400부 * 2회로 하죠.
`
