/**
 * Research Talk: a plain white deck for presenting a study, with one navy accent.
 * A design of this project (no upstream), taken from a slide deck its owner made.
 * Unlike the other sheets its sizes were chosen for a projected deck, so the sheet
 * carries the presentation note itself and is handed to the model without lifting.
 * The samples below are laid out on the boxes of PAGE_GUIDE.
 */
import type { PageSpec, SpecElement, SpecRun } from '../page-spec'
import type { SlideTemplate } from './contract'
import { PRESENTATION_TYPE_NOTE_HEAD } from './type-scale'

const WHITE = '#FFFFFF'
const INK = '#1A1A1A'
const NAVY = '#1B3A5C'
const GRAY = '#6B7280'
const BAND = '#F3F4F6'
const FONT = 'Pretendard'

const STYLE_SHEET = `Backgrounds: cover, content, data and closing: plain ${WHITE}, no panels or color blocks.
Colors: headlines and main text ${INK}; primary accent ${NAVY} (title rule, dots, list numbers, key words, key figures, table header); secondary accent ${GRAY} (subtitle, supporting lines, captions, page numbers); card background ${BAND} (alternate table rows only); border none. ${NAVY} is the only hue.
Fonts: Korean title ${FONT} bold; Latin title ${FONT} bold; body ${FONT} regular. Cover title 44pt; headlines 36pt; subtitle 24pt; body 24pt; supporting lines, tables and references 20pt; captions and page numbers 14pt; one key figure 96pt. Line spacing 125%.
Layout library:
- cover: cover_title_rule (title, a short ${NAVY} rule under it, then subtitle and presenter line in ${GRAY}), cover_title_two_lines (same, longer title)
- content: key_points (3-4 one-sentence points), points_with_figure (points left, one large ${NAVY} number right), points_with_photo (points left, one supplied photo right), columns (2-4 parallel parts or steps), labeled_rows (short label left, sentence right), agenda_list
- data: table_with_takeaway (table, caption, one concluding sentence), bar_comparison (horizontal bars)
- closing: conclusion_points (3 points restating the argument, nothing new), references_list
Signature devices:
- Headline: one line that states the page's claim. When the given title is only a topic word, write "topic: claim" from the brief; agenda and references keep the topic word.
- Title rule: every page but the cover has a full-width 3px ${NAVY} rule at y 144 under the headline.
- Key word: in a point one word or short phrase is bold ${NAVY}, the rest ${INK}; three per page at most.
- Point dot: an 8px ${NAVY} ellipse left of a sentence, never above or beside a heading.
- Everything starts on one left edge, x 72, and ends by x 1208.
- The cover is type only: the large title and its rule are the visual anchor. No cards, icons or ornaments on any page.
Overall style: A quiet academic talk: one claim per slide as the headline, short evidence under it, wide white space.
${PRESENTATION_TYPE_NOTE_HEAD} these sizes are final. If the content does not fit, cut it or split the page; never shrink the type.`

const PAGE_GUIDE = `Exact boxes of this design as [x, y, w, h] in px. Use the one page type that fits the brief, do not mix two, and keep its boxes, so nothing moves from page to page. "navy", "ink" and "gray" are the style's colors. Text is left-aligned, top-anchored and at lineSpacingPct 125 unless stated; one line then needs 72px at 36pt, 48px at 24pt, 40px at 20pt, 28px at 14pt. A lower box gets stretched and pushes the page out of line.
Every page but the cover:
- headline [72, 60, 1136, 72], 36pt bold ink, valign bottom, one line (about 26 Korean or 50 Latin characters). The title you are given is often a bare topic word (Background, Results): write it as "topic: claim", the claim restating the brief. Only agenda and references keep the bare word.
- rule [72, 144, 1136, 3] navy
- page number [1148, 664, 60, 28], 14pt gray, align right
- content stays between y 184 and y 640. Short content sits in the middle of that height (around y 390), never crowded under the rule with the lower half empty. Only a key figure is larger than the headline.
Page types:
- cover: title [72, 165, 1136, 176] 44pt bold ink, valign bottom; rule [72, 357, 307, 3] navy; subtitle [72, 378, 1136, 48] 24pt gray; presenter and date [72, 430, 1136, 40] 20pt gray. No page number.
- agenda_list: rows from y 200, 84 apart (72 apart for 6). Number [72, y, 44, 48] 24pt bold navy; item [132, y, 1076, 48] 24pt ink. All rows alike; no row for the references.
- key_points: 2 points at y 272, 416; 3 at y 200, 344, 488; 4 at y 192, 304, 416, 528. Dot: ellipse [76, y+20, 8, 8] navy. Sentence [108, y, 1100, 48] 24pt ink. Below it, when the brief has a detail to add, a supporting line [108, y+48, 1100, 40] 20pt gray. Give every point of a page a supporting line or none. Points always take the dot; numbers are only for the agenda and for steps that follow each other in time.
- points_with_figure: 1 point at y 296, else the same y; 600 wide: one line (about 23 Korean or 40 Latin characters) with a supporting line [108, y+48, 600, 40], or two lines (h 96) without. Right: the figure [748, 264, 460, 160] bold navy, 96pt at lineSpacingPct 100, % at the same size, a unit word in the same line at 36pt; what it measures [748, 432, 460, 80] 20pt ink. The points do not repeat the figure.
- points_with_photo: the same points; photo [820, 200, 388, 341]; caption [820, 553, 388, 28] 14pt gray. Only with a supplied photo.
- columns: equal columns 40 apart. 2: x 72, 660, w 548. 3: x 72, 464, 856, w 352. 4: x 72, 366, 660, 954, w 254. Heading [x, 248, w, 48] 24pt bold ink; an ordered step has its number in navy and one space before it. Text [x, 308, w, 192] 24pt ink (20pt for 4 columns). A 1x252 gray line at 25% opacity in the middle of each gap, from y 248. The text adds to its heading instead of repeating it. No dots.
- labeled_rows: 3-4 equal rows between y 184 and y 616. Label [72, row y, 220, row h] 24pt bold ink; sentence [312, row y, 896, row h] 24pt ink; both valign middle. A 1136x1 gray line at 25% opacity between rows. No dots.
- table_with_takeaway: one table element at [72, 184, 1136]: header row 60 high, body rows 80 high (64 for 4-5 rows, 52 for more); first column 420 wide, the rest equal; padX 20; 20pt ink, left-aligned, valign middle; header fill navy with bold white text; bandFill the light band; rule gray at 25% opacity, 0.75pt, where bottom. Only the column that carries the result is bold navy. Caption 14 below the table, 14pt gray: "Table 1. ..." in the deck's language. Takeaway sentence 60 below the table, 24pt ink, one key word bold navy, drawn only from the figures shown.
- bar_comparison: rows 72 apart from y 208. Label [72, y, 240, 40] 20pt ink, valign middle; bar at x 332, y+4, 32 high, up to 720 wide, in proportion to the value from zero; the value 12 right of the bar, 20pt bold, valign middle. Result bars navy, baseline bars gray at 40% opacity. A takeaway sentence below, as under the table.
- conclusion_points: key_points with 3 points at 24pt; no oversized sentence.
- references_list: one box [72, 200, 1136, 430], 20pt ink, one paragraph per source, spaceAfterPt 10, journal and book titles italic.
Finish: never position text with spaces or break a sentence into paragraphs by hand; a number and its label are separate boxes; parallel items share size, weight, color and baseline; full sentences end with a period, labels and headings do not.`

type Runs = string | readonly (string | { key: string })[]
type Box = readonly [x: number, y: number, w: number, h: number]

interface TextStyle {
  sizePt: number
  color?: string
  bold?: boolean
  align?: 'right'
  valign?: 'middle' | 'bottom'
}

/** One text box; a `{ key }` part is a key word in bold navy. */
function text(lines: readonly Runs[], [x, y, w, h]: Box, style: TextStyle): SpecElement {
  const { sizePt, color = INK, bold, align, valign } = style
  const run = (part: string | { key: string }): SpecRun =>
    typeof part === 'string'
      ? { text: part, sizePt, ...(bold ? { bold } : {}), color, font: FONT }
      : { text: part.key, sizePt, bold: true, color: NAVY, font: FONT }
  return {
    type: 'text',
    x,
    y,
    w,
    h,
    ...(valign ? { valign } : {}),
    paragraphs: lines.map((line) => ({
      ...(align ? { align } : {}),
      lineSpacingPct: 125,
      runs: (typeof line === 'string' ? [line] : line).map(run),
    })),
  }
}

function block(shape: 'rect' | 'ellipse', [x, y, w, h]: Box, fill: string): SpecElement {
  return { type: 'shape', shape, x, y, w, h, fill }
}

/** The headline, the rule under it and the page number every page but the cover has. */
function frame(title: string, pageNumber: string): PageSpec['elements'] {
  return [
    text([title], [72, 60, 1136, 72], { sizePt: 36, bold: true, valign: 'bottom' }),
    block('rect', [72, 144, 1136, 3], NAVY),
    text([pageNumber], [1148, 664, 60, 28], { sizePt: 14, color: GRAY, align: 'right' }),
  ]
}

interface Copy {
  coverTitle: string
  coverLines: readonly [subtitle: string, presenter: string]
  bodyTitle: string
  points: readonly { point: Runs; detail: string }[]
  figure: string
  figureUnit: string
  figureLabel: string
  tableTitle: string
  table: readonly (readonly [string, string, string])[]
  caption: string
  takeaway: Runs
}

function cover(copy: Copy): PageSpec {
  return {
    background: WHITE,
    elements: [
      text([copy.coverTitle], [72, 165, 1136, 176], { sizePt: 44, bold: true, valign: 'bottom' }),
      block('rect', [72, 357, 307, 3], NAVY),
      text([copy.coverLines[0]], [72, 378, 1136, 48], { sizePt: 24, color: GRAY }),
      text([copy.coverLines[1]], [72, 430, 1136, 40], { sizePt: 20, color: GRAY }),
    ],
  }
}

/** points_with_figure */
function body(copy: Copy): PageSpec {
  return {
    background: WHITE,
    elements: [
      ...frame(copy.bodyTitle, '3'),
      ...copy.points.flatMap(({ point, detail }, i) => {
        const y = 200 + i * 144
        return [
          block('ellipse', [76, y + 20, 8, 8], NAVY),
          text([point], [108, y, 600, 48], { sizePt: 24 }),
          text([detail], [108, y + 48, 600, 40], { sizePt: 20, color: GRAY }),
        ]
      }),
      {
        ...text([copy.figure], [748, 264, 460, 160], { sizePt: 96, bold: true, color: NAVY }),
        paragraphs: [
          {
            lineSpacingPct: 100,
            runs: [
              { text: copy.figure, sizePt: 96, bold: true, color: NAVY, font: FONT },
              { text: copy.figureUnit, sizePt: 36, bold: true, color: NAVY, font: FONT },
            ],
          },
        ],
      } as SpecElement,
      text([copy.figureLabel], [748, 432, 460, 80], { sizePt: 20 }),
    ],
  }
}

const TABLE_Y = 184
const HEADER_H = 60
const ROW_H = 80

/** table_with_takeaway */
function table(copy: Copy): PageSpec {
  const rowHeights = copy.table.map((_, i) => (i === 0 ? HEADER_H : ROW_H))
  const height = rowHeights.reduce((sum, h) => sum + h, 0)
  const bottom = TABLE_Y + height
  return {
    background: WHITE,
    elements: [
      ...frame(copy.tableTitle, '5'),
      {
        type: 'table',
        x: 72,
        y: TABLE_Y,
        w: 1136,
        h: height,
        colWidths: [420, 358, 358],
        rowHeights,
        headerRow: true,
        rule: { color: `${GRAY}40`, widthPt: 0.75, where: 'bottom' },
        padX: 20,
        rows: copy.table.map((row, i) =>
          row.map((text, c) => {
            const look =
              i === 0
                ? { bold: true, color: WHITE }
                : c === 2
                  ? { bold: true, color: NAVY }
                  : { color: INK }
            const fill = i === 0 ? NAVY : i % 2 === 0 ? BAND : undefined
            return {
              paragraphs: [
                { lineSpacingPct: 125, runs: [{ text, sizePt: 20, font: FONT, ...look }] },
              ],
              ...(fill ? { fill } : {}),
              valign: 'middle' as const,
            }
          }),
        ),
      },
      text([copy.caption], [72, bottom + 14, 1136, 28], { sizePt: 14, color: GRAY }),
      text([copy.takeaway], [72, bottom + 60, 1136, 48], { sizePt: 24 }),
    ],
  }
}

const KO: Copy = {
  coverTitle: '짧은 산책과 오후의 집중력',
  coverLines: ['사무직 직장인 48명을 4주 동안 관찰한 결과', '가을 연구 발표회 · 2026년 10월 14일'],
  bodyTitle: '점심 산책 10분이 오후 집중을 살린다',
  points: [
    {
      point: ['산책한 날 ', { key: '더 오래' }, ' 집중했습니다.'],
      detail: '같은 사람의 산책한 날과 하지 않은 날을 비교',
    },
    {
      point: ['차이는 ', { key: '첫 주부터' }, ' 나타났습니다.'],
      detail: '4주 동안 매주 같은 방향으로 유지',
    },
    {
      point: '날씨와는 관계가 없었습니다.',
      detail: '비 오는 날에는 실내 복도를 걸음',
    },
  ],
  figure: '+14',
  figureUnit: '분',
  figureLabel: '한 번에 집중한 시간의 평균 차이',
  tableTitle: '산책한 날, 더 오래 집중하고 덜 지쳤다',
  table: [
    ['구분', '산책하지 않은 날', '산책한 날'],
    ['한 번에 집중한 시간', '38분', '52분'],
    ['오후에 쉰 횟수', '4회', '3회'],
    ['퇴근 무렵 피로도', '3.4점', '2.6점'],
  ],
  caption: '표 1. 오후 1시부터 5시까지의 평균. 피로도는 5점 만점',
  takeaway: ['쉬는 횟수가 줄었는데도 ', { key: '피로도는 더 낮았습니다' }, '.'],
}

const EN: Copy = {
  coverTitle: 'Short walks and afternoon focus',
  coverLines: [
    'What we saw in 48 office workers over four weeks',
    'Autumn Research Meeting · October 14, 2026',
  ],
  bodyTitle: 'A ten-minute walk restores focus',
  points: [
    {
      point: ['People focused ', { key: 'longer at a stretch' }, '.'],
      detail: 'Same people, walking and non-walking days',
    },
    {
      point: ['The gap showed ', { key: 'from week one' }, '.'],
      detail: 'It held in each of the four weeks',
    },
    {
      point: 'The weather made no difference.',
      detail: 'On rainy days they walked indoors',
    },
  ],
  figure: '+14',
  figureUnit: ' min',
  figureLabel: 'Average gain in one stretch of focus',
  tableTitle: 'Walkers focused longer and tired less',
  table: [
    ['Measure', 'Days without a walk', 'Days with a walk'],
    ['One stretch of focus', '38 min', '52 min'],
    ['Afternoon breaks', '4', '3'],
    ['Fatigue at day’s end', '3.4', '2.6'],
  ],
  caption: 'Table 1. Averages from 1 to 5 p.m. Fatigue is scored out of 5.',
  takeaway: ['They took fewer breaks and still felt ', { key: 'less tired' }, '.'],
}

export const researchTalk: SlideTemplate = {
  id: 'research-talk',
  name: 'Research Talk',
  scheme: 'light',
  description:
    'Plain white pages with a navy rule under each headline, bold navy key words and wide margins.',
  fonts: { title: FONT, body: FONT },
  palette: [WHITE, INK, NAVY, GRAY, BAND],
  styleSheet: STYLE_SHEET,
  pageGuide: PAGE_GUIDE,
  useCases: ['report', 'lesson', 'data'],
  sampleCover: { ko: cover(KO), en: cover(EN) },
  sampleBody: { ko: body(KO), en: body(EN) },
  sampleAnalysis: { kind: 'table', samples: { ko: table(KO), en: table(EN) } },
  source: { original: true },
}
