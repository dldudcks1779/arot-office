// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { noteToMarkdown, noteToPlainText, noteToTextFile } from '../src/index'
import { LABELS, item, meeting, noteOf, spoken } from './export-note'

const ALL = { speakers: true, times: true, items: true }
const TEXT_ONLY = { speakers: false, times: false, items: false }

/** What Markdown or HTML reads as signs, and a person only said or typed. */
const SAID = [
  '1. 첫째 안건',
  '12) 열두 번째',
  '2026. 3. 2.(월) 회의',
  '3.',
  'Q. 언제 시작했나요?',
  'A. 작년 봄입니다.',
  'No. 아니요, 그건 아닙니다.',
  'OK. 다음으로 넘어가죠.',
  'Mr. Kim이 말했습니다.',
  'Mild. 순한 맛이요.',
  'IV. 네 번째',
  'a) 첫째',
  'xii) 열둘째',
  'So.',
  '# 제목 #',
  '###### 여섯',
  '- 항목',
  '+ 더하기',
  '* 별',
  '-',
  '---',
  '- - -',
  '===',
  '=',
  '***',
  '> 인용',
  '>인용',
  '```js',
  '~~~',
  '`코드` 와 ``코드``',
  '**굵게** __굵게__ *기울임* _기울임_',
  '~~취소~~ 14:00~16:00, 3~4명',
  '==강조== a == b == c',
  '[링크](https://example.com) ![그림](a.png)',
  '[참조]: https://example.com',
  '[[노트]] ![[노트]] [^1]',
  '[^1]: 각주',
  '[ ] 할 일',
  '- [x] 한 일',
  '| 가 | 나 |',
  '|---|---|',
  '---|---',
  ':---:',
  ':::callout {type="info"}',
  ':::',
  '<b>굵게</b> <script>alert(1)</script> <!-- 주석 -->',
  '<div>',
  '<span data-redaction data-label="x">가림</span>',
  '<br> <img src=x>',
  '&lt;b&gt; &amp; &#35; &copy; R&D',
  '5 < 6 && 7 > 6',
  '역슬래시 \\ \\* \\\\ \\',
  '$5와 $10, $x^2$ $$y$$',
  'https://example.com/a_b_c?x=1&y=2 www.example.com http://a.b',
  '메일은 hong_gil@example.com 입니다',
  '{{비밀}} {#id} ^블록',
  '참고!',
  '😀 이모지 👨‍👩‍👧',
  'שלום 1. עולם *כוכב*',
  '안녕\u0000하세요\u0007',
]

interface Json {
  type: string
  text?: string
  marks?: { type: string }[]
  content?: Json[]
}

/** The parser the app opens Markdown with and makes Word and HWP documents from. */
let parse: (markdown: string) => Json[]
let close = () => {}

// Named through a cast so that this package is not type-checked together with the editor.
beforeAll(async () => {
  const { Editor } = await import('@tiptap/core' as string)
  const { buildExtensions } = await import(
    '../../../apps/markdown/src/renderer/editor/extensions' as string
  )
  const { parseMarkdownToNodes } = await import(
    '../../../apps/markdown/src/renderer/editor/ops' as string
  )
  const editor = new Editor({
    extensions: buildExtensions({ slashController: {}, slashItems: () => [] }),
    content: '',
  })
  parse = (markdown) =>
    parseMarkdownToNodes(editor, markdown).map((node: { toJSON(): Json }) => node.toJSON())
  close = () => editor.destroy()
}, 180_000)
afterAll(() => close())

const plain = (node: Json): string =>
  node.type === 'hardBreak' ? '\n' : (node.text ?? (node.content ?? []).map(plain).join(''))

describe('noteToMarkdown', () => {
  it('writes a meeting with everything', () => {
    expect(noteToMarkdown(meeting(), LABELS, ALL)).toBe(
      [
        '# 안내 책자 회의',
        '',
        '**김하나** 00:04  ',
        '안내 책자 초안을 다들 보셨을 텐데요, 오늘은 표지와 인쇄 부수만 정하면 좋겠습니다.',
        '',
        '**화자 2** 00:13  ',
        '표지 사진이 작년 것과 거의 같아서요. 새로 찍는 게 낫지 않을까요?',
        '',
        '**화자 3** 00:21  ',
        '저도 같은 생각이에요. 다음 주 화요일이면 촬영할 수 있습니다.',
        '',
        '*3분 끊김(전화)*',
        '',
        '**김하나** 1:00:05  ',
        '1\\. 부수는 400부 \\* 2회로 하죠.',
        '',
        '## 표시와 메모',
        '',
        '- 00:16 표지 사진은 새로 찍기로',
        '- 00:24 표시',
        '- 1:00:05 부수는 다음 주에 다시',
        '',
      ].join('\n'),
    )
  })

  it.each([
    [{ speakers: true, times: false, items: false }, '**김하나**  \n안내'],
    [{ speakers: false, times: true, items: false }, '00:04  \n안내'],
    [TEXT_ONLY, '회의\n\n안내'],
  ])('follows the choice %o', (choice, start) => {
    const markdown = noteToMarkdown(meeting(), LABELS, choice)
    expect(markdown).toContain(start)
    expect(markdown).toContain('*3분 끊김(전화)*')
    expect(markdown).not.toContain('표시와 메모')
    expect(markdown).not.toContain('찍기로')
  })

  it('numbers speakers nobody named', () => {
    const note = noteOf({
      turns: [spoken('a', 'x', 0, 1000, '네.'), spoken('b', 'y', 1000, 2000, '네.')],
    })
    expect(noteToMarkdown(note, LABELS, ALL)).toBe(
      '# 안내 책자 회의\n\n**화자 1** 00:00  \n네.\n\n**화자 2** 00:01  \n네.\n',
    )
  })

  it('writes what there is of a note without text', () => {
    const marks = noteOf({ items: [item('i', 'mark', 0, '')] })
    expect(noteToMarkdown(marks, LABELS, ALL)).toBe(
      '# 안내 책자 회의\n\n## 표시와 메모\n\n- 00:00 표시\n',
    )
    expect(noteToMarkdown(marks, LABELS, TEXT_ONLY)).toBe('# 안내 책자 회의\n')
    expect(noteToMarkdown(noteOf({}), { ...LABELS, title: ' ' }, ALL)).toBe('')
  })

  it('shows a break at the start, at the end and after a turn that runs across it', () => {
    const gap = (atMs: number, lengthMs: number) => ({ atMs, lengthMs, reason: 'pause' as const })
    const note = noteOf({
      turns: [spoken('a', 'x', 0, 4000, '하나'), spoken('b', 'x', 4000, 5000, '둘')],
      gaps: [gap(0, 60_000), gap(2000, 120_000), gap(5000, 180_000)],
    })
    expect(noteToMarkdown(note, { ...LABELS, title: '' }, TEXT_ONLY)).toBe(
      '*1분 끊김*\n\n하나\n\n*2분 끊김*\n\n둘\n\n*3분 끊김*\n',
    )
  })

  it.each(SAID)('keeps what was said as characters: %s', (said) => {
    // Control characters cannot be in a Word document and are left out.
    const text = [...said].filter((character) => character >= ' ').join('')
    const note = noteOf({
      speakers: [{ id: 'x', name: said }],
      turns: [spoken('a', 'x', 0, 1000, said), spoken('b', 'x', 1000, 2000, `말 ${said}\n${said}`)],
      items: [item('i', 'memo', 0, said)],
      gaps: [{ atMs: 1000, lengthMs: 0, reason: 'pause' }],
    })
    const labels = { ...LABELS, title: said, itemsHeading: said, gap: () => said }
    for (const choice of [ALL, TEXT_ONLY, { ...ALL, speakers: false }]) {
      const blocks = parse(noteToMarkdown(note, labels, choice))
      const who = choice.speakers ? `${text} ` : ''
      const head = (time: string) => (choice.times ? `${who}${time}\n` : '')
      expect(blocks.map(plain)).toEqual([
        text,
        `${head('00:00')}${text}`,
        text,
        `${head('00:01')}말 ${text} ${text}`,
        ...(choice.items ? [text, `00:00 ${text}`] : []),
      ])
      expect(blocks.map((block) => block.type)).toEqual([
        'heading',
        'paragraph',
        'paragraph',
        'paragraph',
        ...(choice.items ? ['heading', 'bulletList'] : []),
      ])
      const found = new Set<string>()
      const look = (node: Json) => {
        found.add(node.type)
        node.marks?.forEach((mark) => found.add(mark.type))
        node.content?.forEach(look)
      }
      blocks.forEach(look)
      const ours = ['heading', 'paragraph', 'text', 'bold', 'italic', 'hardBreak', 'bulletList']
      expect([...found].filter((type) => ![...ours, 'listItem'].includes(type))).toEqual([])
    }
  })

  // Only at its very start can a paragraph lose a word: into the number of a list.
  it('keeps the first word of every paragraph, whatever letters it has', () => {
    const letters = [...'abcdefghijklmnopqrstuvwxyz']
    const starts = [
      ...letters,
      ...letters.flatMap((a) => letters.map((b) => a + b)),
      ...['iii', 'mix', 'did', 'civic', 'vivid', 'mmxxvi', 'the', 'yes'],
    ].flatMap((word) => [word, word.toUpperCase(), word[0]!.toUpperCase() + word.slice(1)])
    const said = starts.flatMap((word) => [`${word}. 말`, `${word}) 말`])
    const turns = said.map((text, i) => spoken(`t${i}`, 'x', i, i, text))
    const blocks = parse(noteToMarkdown(noteOf({ turns }), { ...LABELS, title: '' }, TEXT_ONLY))
    expect(blocks.map(plain)).toEqual(said)
    expect(new Set(blocks.map((block) => block.type))).toEqual(new Set(['paragraph']))
  })

  it('keeps any mixture of signs as characters', () => {
    const more = ['  ', 'http://', 'www.', '&lt;', '1. ', 'a@b.co', 'mailto:', 'ftp://a.b']
    const signs = [...'\\`*_~[]()<>|$&=#+-.:;!@{}^"\'/1aX가 ', ...more]
    let seed = 7
    const next = (below: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      return (seed >>> 8) % below
    }
    const said = Array.from({ length: 2000 }, () =>
      Array.from({ length: 1 + next(12) }, () => signs[next(signs.length)]).join(''),
    ).filter((text) => text.trim() !== '')
    const turns = said.map((text, i) => ({ ...spoken(`t${i}`, 'x', i, i, '.'), text }))
    const blocks = parse(
      noteToMarkdown(noteOf({ turns }), { ...LABELS, title: '' }, { ...TEXT_ONLY, times: true }),
    )
    expect(blocks.map((block) => plain(block).split('\n')[1])).toEqual(
      said.map((text) => text.replace(/\s+/g, ' ').trim()),
    )
    expect(blocks.flatMap((block) => block.content!.flatMap((node) => node.marks ?? []))).toEqual(
      [],
    )
  })
})

describe('noteToPlainText', () => {
  it('writes a meeting as it is read', () => {
    expect(noteToPlainText(meeting(), LABELS, ALL)).toBe(
      [
        '김하나 00:04',
        '안내 책자 초안을 다들 보셨을 텐데요, 오늘은 표지와 인쇄 부수만 정하면 좋겠습니다.',
        '',
        '화자 2 00:13',
        '표지 사진이 작년 것과 거의 같아서요. 새로 찍는 게 낫지 않을까요?',
        '',
        '화자 3 00:21',
        '저도 같은 생각이에요. 다음 주 화요일이면 촬영할 수 있습니다.',
        '',
        '[3분 끊김(전화)]',
        '',
        '김하나 1:00:05',
        '1. 부수는 400부 * 2회로 하죠.',
        '',
        '표시와 메모',
        '00:16 표지 사진은 새로 찍기로',
        '00:24 표시',
        '1:00:05 부수는 다음 주에 다시',
      ].join('\n'),
    )
  })

  it('writes only the words when nothing else is wanted', () => {
    const note = noteOf({
      turns: [spoken('a', 'x', 0, 900, 'שלום 😀'), spoken('b', 'y', 900, 1000, '네')],
    })
    expect(noteToPlainText(note, LABELS, TEXT_ONLY)).toBe('שלום 😀\n\n네')
    expect(noteToPlainText(noteOf({}), LABELS, ALL)).toBe('')
  })

  it('has the title above it in a file', () => {
    const note = noteOf({ turns: [spoken('a', 'x', 0, 900, '네')] })
    expect(noteToTextFile(note, { ...LABELS, title: ' 주간\n회의 ' }, TEXT_ONLY)).toBe(
      '주간 회의\n\n네\n',
    )
    expect(noteToTextFile(note, { ...LABELS, title: '' }, TEXT_ONLY)).toBe('네\n')
    expect(noteToTextFile(noteOf({}), { ...LABELS, title: '' }, ALL)).toBe('')
  })
})
