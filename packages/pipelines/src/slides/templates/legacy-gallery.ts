import type { PageSpec, SpecParagraph, SpecShape, SpecText } from '../page-spec'
import { blockFrame } from './block-frame'
import { blueProfessional } from './blue-professional'
import type { SlideTemplate, SlideTemplateAnalysisKind, SlideTemplateUseCase } from './contract'
import { coral } from './coral'
import { editorialTriTone } from './editorial-tri-tone'
import { emeraldEditorial } from './emerald-editorial'
import { grove } from './grove'
import { monochrome } from './monochrome'
import { neoGridBold } from './neo-grid-bold'
import { rawGrid } from './raw-grid'
import { signal } from './signal'
import { studio } from './studio'
import { vellum } from './vellum'

type LegacyGalleryDetails = Required<
  Pick<SlideTemplate, 'useCases' | 'sampleBody' | 'sampleAnalysis'>
>

type Box = readonly [x: number, y: number, w: number, h: number]
type Align = 'left' | 'center' | 'right'

const copy = {
  ko: {
    title: '도서관 운영 시간',
    subtitle: '토요일에 두 시간 더 엽니다',
    bodyLabel: '운영안',
    pilotPeriod: '주간 시범 운영',
    analysisLabel: '운영 시간 비교',
    blocks: [
      { title: '이용 수요', text: ['주말 방문이 늘고', '있습니다.'] },
      { title: '운영 조정', text: ['토요일 마감 시간을', '오후 6시로 늦춥니다.'] },
      { title: '시범 운영', text: ['4주간 방문자 수를', '기록합니다.'] },
    ],
    days: ['평일', '토요일', '일요일'],
    phases: ['현재', '시범'],
    unit: '시간',
  },
  en: {
    title: 'Library hours',
    subtitle: 'Two extra hours on Saturdays',
    bodyLabel: 'OPERATING PLAN',
    pilotPeriod: 'WEEK PILOT',
    analysisLabel: 'OPENING HOURS',
    blocks: [
      { title: 'Demand', text: ['Weekend visits', 'are increasing.'] },
      { title: 'Change', text: ['Close at 6 p.m.', 'on Saturdays.'] },
      { title: 'Pilot', text: ['Count visits over', 'four weeks.'] },
    ],
    days: ['Weekdays', 'Saturday', 'Sunday'],
    phases: ['CURRENT', 'PILOT'],
    unit: 'h',
  },
} as const

const hours = [
  [8, 8],
  [4, 6],
  [0, 0],
] as const

function rect(
  [x, y, w, h]: Box,
  fill?: string,
  options?: {
    shape?: string
    stroke?: { color: string; widthPt: number }
  },
): SpecShape {
  return {
    type: 'shape',
    shape: options?.shape ?? 'rect',
    x,
    y,
    w,
    h,
    fill,
    stroke: options?.stroke,
  }
}

function page(background: string, elements: PageSpec['elements']): PageSpec {
  return { background, elements }
}

function slideCopy(template: SlideTemplate, language: keyof typeof copy) {
  const words = copy[language]
  const titleFont =
    language === 'ko' ? template.fonts.title : (template.fonts.latinTitle ?? template.fonts.title)
  const figureFont = template.fonts.latinTitle ?? template.fonts.title

  function text(
    value: string | readonly string[],
    [x, y, w, h]: Box,
    color: string,
    sizePt: number,
    options?: { role?: 'title' | 'figure'; align?: Align; bold?: true; italic?: true },
  ): SpecText {
    const font =
      options?.role === 'title'
        ? titleFont
        : options?.role === 'figure'
          ? figureFont
          : template.fonts.body
    const paragraphs: SpecParagraph[] = (typeof value === 'string' ? [value] : value).map(
      (line) => ({
        ...(options?.align ? { align: options.align } : {}),
        runs: [
          {
            text: line,
            sizePt,
            color,
            font,
            ...(options?.bold ? { bold: true } : {}),
            ...(options?.italic ? { italic: true } : {}),
          },
        ],
      }),
    )
    return { type: 'text', x, y, w, h, paragraphs }
  }

  function title(
    box: Box,
    color: string,
    settings?: {
      size?: number
      align?: Align
      heavy?: true
      italic?: true
      poster?: true
    },
  ): SpecText {
    return text(
      settings?.poster ? words.title.toUpperCase() : words.title,
      box,
      color,
      settings?.size ?? 42,
      {
        role: 'title',
        align: settings?.align,
        bold: settings?.heavy,
        italic: settings?.italic,
      },
    )
  }

  function note(
    index: number,
    x: number,
    y: number,
    width: number,
    colors: readonly [heading: string, body: string],
    align?: Align,
  ): SpecText[] {
    const block = words.blocks[index]!
    return [
      text(block.title, [x, y, width, 36], colors[0], 20, { role: 'title', align }),
      text(block.text, [x, y + 48, width, 65], colors[1], 14, { align }),
    ]
  }

  return { words, title, text, note }
}

type SlideCopy = ReturnType<typeof slideCopy>
type Layout = (content: SlideCopy) => PageSpec

function details(
  template: SlideTemplate,
  useCases: readonly SlideTemplateUseCase[],
  kind: SlideTemplateAnalysisKind,
  body: Layout,
  analysis: Layout,
): LegacyGalleryDetails {
  const ko = slideCopy(template, 'ko')
  const en = slideCopy(template, 'en')
  return {
    useCases,
    sampleBody: { ko: body(ko), en: body(en) },
    sampleAnalysis: { kind, samples: { ko: analysis(ko), en: analysis(en) } },
  }
}

function analysisHeading(
  c: SlideCopy,
  x: number,
  y: number,
  width: number,
  ink: string,
  accent: string,
) {
  return [
    c.text(c.words.analysisLabel, [x, y, width, 26], accent, 12, { bold: true }),
    c.title([x, y + 34, width, 68], ink),
  ]
}

function comparisonTable(
  c: SlideCopy,
  {
    x,
    y,
    widths,
    rowHeight,
    ink,
    rule,
    headerFill,
    trialFill,
    columnRules,
  }: {
    x: number
    y: number
    widths: readonly [number, number, number]
    rowHeight: number
    ink: string
    rule: string
    headerFill?: string
    trialFill?: string
    columnRules?: true
  },
): PageSpec['elements'] {
  const [labelWidth, baseWidth, trialWidth] = widths
  const baseX = x + labelWidth
  const trialX = baseX + baseWidth
  const total = labelWidth + baseWidth + trialWidth
  const header = headerFill ? [rect([x, y, total, rowHeight], headerFill)] : []
  const trial = trialFill
    ? [rect([trialX, y + rowHeight, trialWidth, rowHeight * 3], trialFill)]
    : []
  const grid = Array.from({ length: 5 }, (_, row) => rect([x, y + row * rowHeight, total, 2], rule))
  const columns = columnRules
    ? [x, baseX, trialX, x + total].map((edge) => rect([edge, y, 2, 4 * rowHeight], rule))
    : []
  return [
    ...header,
    ...trial,
    ...grid,
    ...columns,
    c.text(c.words.phases[0], [baseX + 16, y + 14, baseWidth - 32, 30], ink, 13, { bold: true }),
    c.text(c.words.phases[1], [trialX + 16, y + 14, trialWidth - 32, 30], ink, 13, { bold: true }),
    ...hours.flatMap(([base, next], index) => {
      const rowY = y + (index + 1) * rowHeight + 14
      return [
        c.text(c.words.days[index]!, [x + 16, rowY, labelWidth - 32, 32], ink, 16),
        c.text(String(base) + ' ' + c.words.unit, [baseX + 16, rowY, baseWidth - 32, 34], ink, 16, {
          role: 'figure',
        }),
        c.text(
          String(next) + ' ' + c.words.unit,
          [trialX + 16, rowY, trialWidth - 32, 34],
          ink,
          16,
          { role: 'figure' },
        ),
      ]
    }),
  ]
}

function weekendBars(
  c: SlideCopy,
  {
    x,
    y,
    width,
    gap,
    ink,
    colors,
    track,
  }: {
    x: number
    y: number
    width: number
    gap: number
    ink: string
    colors: readonly [string, string]
    track?: string
  },
): PageSpec['elements'] {
  const labelWidth = 106
  const valueWidth = 90
  const graphWidth = width - labelWidth - valueWidth - 20
  return hours[1].flatMap((value, index) => {
    const rowY = y + index * gap
    const barX = x + labelWidth
    const valueX = barX + graphWidth + 16
    return [
      c.text(c.words.phases[index]!, [x, rowY + 8, labelWidth - 12, 28], ink, 12, { bold: true }),
      ...(track ? [rect([barX, rowY, graphWidth, 34], track)] : []),
      rect([barX, rowY, Math.round((graphWidth * value) / 8), 34], colors[index]),
      c.text(String(value) + ' ' + c.words.unit, [valueX, rowY + 5, valueWidth, 34], ink, 16, {
        role: 'figure',
      }),
    ]
  })
}

function weekendColumns(
  c: SlideCopy,
  [x, y, width, height]: Box,
  ink: string,
  colors: readonly [string, string],
): PageSpec['elements'] {
  const baseline = y + height - 40
  const columnWidth = Math.floor(width / 2)
  return [
    rect([x, baseline, width, 2], ink),
    ...hours[1].flatMap((value, index) => {
      const columnX = x + index * columnWidth
      const barHeight = Math.round(((height - 100) * value) / 8)
      const barTop = baseline - barHeight
      return [
        rect([columnX + 84, barTop, columnWidth - 168, barHeight], colors[index]),
        c.text(
          String(value) + ' ' + c.words.unit,
          [columnX, barTop - 46, columnWidth, 35],
          ink,
          18,
          { role: 'figure', align: 'center' },
        ),
        c.text(c.words.phases[index]!, [columnX, baseline + 11, columnWidth, 28], ink, 12, {
          bold: true,
          align: 'center',
        }),
      ]
    }),
  ]
}

export const LEGACY_SLIDE_GALLERY: Readonly<Record<string, LegacyGalleryDetails>> = {
  coral: details(
    coral,
    ['report', 'intro'],
    'diagram',
    (c) =>
      page('#F5F0E8', [
        rect([0, 0, 1280, 180], '#E85D5D'),
        rect([1006, 0, 274, 720], '#1A1A1A'),
        c.text(c.words.bodyLabel, [72, 40, 780, 26], '#1A1A1A', 12, { bold: true }),
        c.title([72, 82, 880, 75], '#1A1A1A', { poster: true }),
        c.text(c.words.subtitle, [72, 219, 868, 43], '#1A1A1A', 20),
        rect([72, 278, 80, 4], '#E85D5D'),
        ...[72, 374, 676].flatMap((x, i) => [
          rect([x, 322, 282, 264], '#FFFFFF'),
          rect([x, 322, 282, 5], '#E85D5D'),
          ...c.note(i, x + 24, 388, 234, ['#1A1A1A', '#6B6B6B']),
        ]),
        c.text('4', [1052, 300, 180, 154], '#F5F0E8', 78, { role: 'figure', align: 'center' }),
        c.text(c.words.pilotPeriod, [1052, 456, 180, 34], '#E85D5D', 16, { align: 'center' }),
      ]),
    (c) =>
      page('#F5F0E8', [
        ...analysisHeading(c, 72, 68, 855, '#1A1A1A', '#D44A4A'),
        rect([72, 240, 744, 318], '#FFFFFF'),
        rect([72, 240, 744, 5], '#E85D5D'),
        ...weekendBars(c, {
          x: 102,
          y: 328,
          width: 672,
          gap: 96,
          ink: '#1A1A1A',
          colors: ['#D44A4A', '#E85D5D'],
        }),
        rect([856, 240, 352, 318], '#1A1A1A'),
        c.text('+2', [890, 294, 278, 123], '#E85D5D', 68, { role: 'figure' }),
        c.text(c.words.subtitle, [890, 447, 280, 64], '#F5F0E8', 17),
      ]),
  ),
  'blue-professional': details(
    blueProfessional,
    ['report', 'data'],
    'diagram',
    (c) =>
      page('#FDFAE7', [
        c.text(c.words.bodyLabel, [82, 69, 700, 28], '#1E2BFA', 13, { bold: true }),
        rect([978, 62, 220, 39], '#1E2BFA14', { shape: 'roundRect' }),
        c.text(c.words.blocks[2].title, [986, 68, 204, 27], '#1E2BFA', 12, {
          bold: true,
          align: 'center',
        }),
        c.title([82, 112, 1116, 71], '#111111', { heavy: true }),
        c.text(c.words.subtitle, [82, 202, 1050, 43], '#6B6B6B', 20),
        rect([150, 332, 972, 2], '#1E2BFA33'),
        ...[82, 464, 846].flatMap((x, i) => [
          rect([x + 18, 304, 56, 56], '#1E2BFA', { shape: 'ellipse' }),
          c.text(String(i + 1), [x + 18, 311, 56, 43], '#FDFAE7', 22, {
            role: 'figure',
            align: 'center',
          }),
          rect([x, 394, 346, 206], '#1E2BFA0A', {
            shape: 'roundRect',
            stroke: { color: '#1E2BFA33', widthPt: 1 },
          }),
          ...c.note(i, x + 24, 438, 298, ['#111111', '#6B6B6B']),
        ]),
        rect([0, 714, 448, 6], '#1E2BFA'),
      ]),
    (c) =>
      page('#FDFAE7', [
        ...analysisHeading(c, 82, 76, 790, '#111111', '#1E2BFA'),
        rect([82, 244, 746, 340], '#1E2BFA0A', {
          shape: 'roundRect',
          stroke: { color: '#1E2BFA33', widthPt: 1 },
        }),
        ...weekendBars(c, {
          x: 117,
          y: 340,
          width: 678,
          gap: 100,
          ink: '#111111',
          colors: ['#1E2BFA66', '#1E2BFA'],
          track: '#1E2BFA26',
        }),
        rect([866, 244, 332, 340], '#1E2BFA0A', {
          shape: 'roundRect',
          stroke: { color: '#1E2BFA33', widthPt: 1 },
        }),
        c.text('+2', [899, 313, 266, 118], '#1E2BFA', 60, { role: 'figure' }),
        c.text(c.words.subtitle, [899, 461, 265, 72], '#111111', 16),
        rect([0, 714, 704, 6], '#1E2BFA'),
      ]),
  ),
  monochrome: details(
    monochrome,
    ['report', 'lesson'],
    'table',
    (c) =>
      page('#FAFADF', [
        c.text(c.words.bodyLabel, [112, 103, 850, 27], '#5E5E54', 12),
        rect([112, 145, 1056, 1], '#1A1A16'),
        c.title([112, 181, 700, 65], '#1A1A16'),
        rect([112, 269, 36, 1], '#1A1A16'),
        c.text(c.words.subtitle, [112, 307, 475, 78], '#5E5E54', 22, {
          italic: true,
          role: 'title',
        }),
        rect([618, 296, 1, 248], '#1A1A16'),
        ...c.note(0, 656, 298, 490, ['#1A1A16', '#5E5E54']),
        ...c.note(2, 656, 423, 490, ['#1A1A16', '#5E5E54']),
        rect([112, 584, 1056, 1], '#1A1A16'),
        c.text('02', [1056, 597, 112, 26], '#5E5E54', 12, { align: 'right' }),
      ]),
    (c) =>
      page('#FAFADF', [
        ...analysisHeading(c, 116, 101, 1048, '#1A1A16', '#5E5E54'),
        rect([116, 221, 36, 1], '#1A1A16'),
        ...comparisonTable(c, {
          x: 116,
          y: 267,
          widths: [436, 292, 320],
          rowHeight: 66,
          ink: '#1A1A16',
          rule: '#8A8A80',
        }),
        rect([116, 583, 1048, 1], '#1A1A16'),
      ]),
  ),
  'neo-grid-bold': details(
    neoGridBold,
    ['report', 'intro', 'data'],
    'diagram',
    (c) =>
      page('#ECECE8', [
        rect([26, 24, 816, 162], '#0A0A0A'),
        rect([850, 24, 404, 162], '#E6FF3D'),
        c.text(c.words.bodyLabel, [58, 46, 748, 27], '#8A8A85', 13, { bold: true }),
        c.title([58, 96, 748, 65], '#F5F4EF', { poster: true, size: 39 }),
        c.text('4', [879, 51, 128, 111], '#0A0A0A', 64, { role: 'figure', bold: true }),
        c.text(c.words.pilotPeriod, [1008, 125, 224, 29], '#0A0A0A', 12, { bold: true }),
        ...[26, 438, 850].flatMap((x, i) => [
          rect([x, 194, 404, 332], i === 1 ? '#0A0A0A' : '#F5F4EF'),
          ...c.note(i, x + 34, 283, 330, i === 1 ? ['#E6FF3D', '#F5F4EF'] : ['#0A0A0A', '#0A0A0A']),
        ]),
        rect([26, 534, 1228, 162], '#F5F4EF'),
        rect([60, 600, 20, 20], '#0A0A0A'),
        rect([80, 620, 20, 20], '#0A0A0A'),
        c.text(c.words.subtitle, [122, 596, 1040, 53], '#0A0A0A', 22, { bold: true }),
      ]),
    (c) =>
      page('#ECECE8', [
        rect([26, 24, 1228, 162], '#F5F4EF'),
        ...analysisHeading(c, 59, 49, 1150, '#0A0A0A', '#0A0A0A'),
        rect([26, 194, 816, 417], '#F5F4EF'),
        rect([850, 194, 404, 247], '#0A0A0A'),
        rect([850, 449, 404, 162], '#E6FF3D'),
        ...weekendColumns(c, [92, 253, 684, 306], '#0A0A0A', ['#0A0A0A', '#E6FF3D']),
        c.text(c.words.days[1], [883, 245, 337, 39], '#F5F4EF', 20, { role: 'title' }),
        c.text(c.words.subtitle, [883, 310, 337, 79], '#F5F4EF', 18),
        c.text('+2', [883, 468, 337, 119], '#0A0A0A', 66, { role: 'figure', bold: true }),
      ]),
  ),
  'block-frame': details(
    blockFrame,
    ['lesson', 'intro'],
    'diagram',
    (c) =>
      page('#FFFDF5', [
        rect([70, 60, 250, 40], '#000000'),
        rect([66, 56, 250, 40], '#FE90E8', { stroke: { color: '#000000', widthPt: 2 } }),
        c.text(c.words.bodyLabel, [79, 62, 221, 27], '#000000', 12, { bold: true }),
        c.title([66, 127, 1060, 76], '#000000', { poster: true }),
        rect([1167, 117, 50, 50], '#F7CB46', {
          shape: 'star5',
          stroke: { color: '#000000', widthPt: 2 },
        }),
        ...[66, 456, 846].flatMap((x, i) => [
          rect([x + 8, 272, 352, 310], '#000000'),
          rect([x, 264, 352, 310], '#FFFFFF', { stroke: { color: '#000000', widthPt: 3 } }),
          rect([x + 26, 291, 56, 56], ['#C0F7FE', '#FE90E8', '#99E885'][i], {
            stroke: { color: '#000000', widthPt: 2 },
          }),
          c.text(String.fromCharCode(65 + i), [x + 26, 301, 56, 37], '#000000', 20, {
            role: 'figure',
            align: 'center',
          }),
          ...c.note(i, x + 26, 382, 300, ['#000000', '#000000']),
        ]),
      ]),
    (c) =>
      page('#C0F7FE', [
        ...analysisHeading(c, 66, 65, 900, '#000000', '#000000'),
        rect([74, 241, 770, 346], '#000000'),
        rect([66, 233, 770, 346], '#FFFFFF', { stroke: { color: '#000000', widthPt: 3 } }),
        ...weekendBars(c, {
          x: 105,
          y: 319,
          width: 686,
          gap: 100,
          ink: '#000000',
          colors: ['#FE90E8', '#99E885'],
        }),
        rect([888, 276, 318, 294], '#000000'),
        rect([880, 268, 318, 294], '#F7CB46', { stroke: { color: '#000000', widthPt: 3 } }),
        c.text('+2', [914, 314, 248, 133], '#000000', 71, { role: 'figure', align: 'center' }),
        c.text(c.words.subtitle, [907, 468, 264, 72], '#000000', 17, { align: 'center' }),
      ]),
  ),
  'raw-grid': details(
    rawGrid,
    ['lesson', 'intro'],
    'table',
    (c) =>
      page('#FFFFFF', [
        rect([66, 61, 1148, 51], '#0A0A0A'),
        c.text(c.words.bodyLabel, [91, 71, 1090, 35], '#FFFFFF', 15, { bold: true }),
        c.title([66, 156, 1138, 74], '#0A0A0A', { poster: true }),
        rect([66, 248, 60, 4], '#0A0A0A'),
        rect([66, 292, 586, 345], '#F5F5F5'),
        rect([652, 292, 562, 174], '#F2D4CF'),
        rect([652, 466, 562, 171], '#E5EDD6'),
        ...[
          [66, 292, 1148, 3],
          [66, 637, 1148, 3],
          [66, 292, 3, 345],
          [652, 292, 3, 345],
          [1211, 292, 3, 345],
          [652, 466, 562, 3],
        ].map(([x, y, w, h]) => rect([x!, y!, w!, h!], '#0A0A0A')),
        ...c.note(0, 109, 402, 484, ['#0A0A0A', '#333333']),
        ...c.note(1, 683, 314, 485, ['#0A0A0A', '#333333']),
        ...c.note(2, 683, 496, 485, ['#0A0A0A', '#333333']),
      ]),
    (c) =>
      page('#FFFFFF', [
        ...analysisHeading(c, 66, 65, 1148, '#0A0A0A', '#333333'),
        rect([66, 178, 60, 4], '#0A0A0A'),
        ...comparisonTable(c, {
          x: 66,
          y: 235,
          widths: [376, 382, 388],
          rowHeight: 83,
          ink: '#0A0A0A',
          rule: '#0A0A0A',
          headerFill: '#F2D4CF',
          trialFill: '#E5EDD6',
          columnRules: true,
        }),
        c.text(c.words.subtitle, [82, 606, 1060, 45], '#333333', 16),
      ]),
  ),
  studio: details(
    studio,
    ['intro', 'data'],
    'diagram',
    (c) =>
      page('#1C1C1C', [
        c.text(c.words.bodyLabel, [65, 54, 1147, 29], '#F5D200', 12, { bold: true }),
        rect([65, 106, 1150, 1], '#615613'),
        c.title([65, 150, 1120, 82], '#F5D200', { poster: true, size: 48 }),
        rect([65, 318, 437, 2], '#F5D200'),
        rect([551, 318, 664, 2], '#F5D200'),
        c.text('4', [65, 345, 437, 160], '#F5D200', 79, { role: 'figure' }),
        c.text(c.words.pilotPeriod, [70, 527, 429, 36], '#F5D200', 20),
        c.text(c.words.subtitle, [553, 351, 648, 48], '#F5D200', 22),
        c.text(c.words.blocks[1].text, [553, 438, 640, 72], '#F5D200', 16),
      ]),
    (c) =>
      page('#1C1C1C', [
        c.text(c.words.analysisLabel, [65, 53, 1136, 27], '#F5D200', 12),
        rect([65, 104, 1150, 1], '#615613'),
        c.title([65, 150, 1148, 80], '#F5D200', { poster: true, size: 48 }),
        c.text(c.words.days[1], [65, 247, 1060, 32], '#F5D200', 15),
        ...weekendColumns(c, [172, 285, 936, 294], '#F5D200', ['#615613', '#F5D200']),
      ]),
  ),
  signal: details(
    signal,
    ['report', 'lesson', 'data'],
    'table',
    (c) =>
      page('#F0ECE3', [
        c.text(c.words.bodyLabel, [96, 61, 1088, 26], '#5A6270', 12, { bold: true }),
        rect([96, 105, 1088, 1], '#CAC4B4'),
        rect([96, 153, 36, 1], '#C8A870'),
        c.title([96, 175, 942, 72], '#1A2030'),
        ...[284, 393, 502].flatMap((y, i) => [
          rect([96, y, 1088, 1], '#CAC4B4'),
          c.text('0' + (i + 1), [96, y + 25, 64, 42], '#1A2030', 20, { role: 'figure' }),
          c.text(c.words.blocks[i]!.title, [187, y + 23, 306, 42], '#1A2030', 20, {
            role: 'title',
          }),
          c.text(c.words.blocks[i]!.text, [527, y + 18, 628, 73], '#5A6270', 15),
        ]),
        rect([96, 626, 1088, 1], '#CAC4B4'),
      ]),
    (c) =>
      page('#F0ECE3', [
        c.text(c.words.analysisLabel, [96, 59, 976, 27], '#5A6270', 12, { bold: true }),
        rect([96, 102, 1088, 1], '#CAC4B4'),
        c.title([96, 147, 1088, 77], '#1A2030'),
        ...comparisonTable(c, {
          x: 96,
          y: 269,
          widths: [466, 305, 317],
          rowHeight: 73,
          ink: '#1A2030',
          rule: '#CAC4B4',
          trialFill: '#E6E0D4',
        }),
        rect([96, 620, 1088, 1], '#CAC4B4'),
        c.text(c.words.subtitle, [96, 632, 1088, 35], '#5A6270', 13),
      ]),
  ),
  grove: details(
    grove,
    ['report', 'lesson'],
    'diagram',
    (c) =>
      page('#192B1B', [
        c.text(c.words.bodyLabel, [90, 64, 1100, 27], '#C8524A', 12),
        rect([90, 111, 1100, 1], '#D4CFBF1F'),
        rect([90, 153, 36, 1], '#C8524A'),
        c.title([90, 178, 1060, 75], '#D4CFBF'),
        c.text(c.words.subtitle, [90, 281, 700, 44], '#D4CFBF', 20, {
          role: 'title',
          italic: true,
        }),
        rect([90, 380, 508, 1], '#D4CFBF1F'),
        rect([638, 380, 552, 1], '#D4CFBF1F'),
        ...c.note(0, 90, 414, 480, ['#D4CFBF', '#D4CFBF']),
        ...c.note(1, 638, 414, 510, ['#D4CFBF', '#D4CFBF']),
        rect([90, 621, 1100, 1], '#D4CFBF1F'),
        c.text('02', [1050, 637, 140, 30], '#898D7D', 12, { align: 'right' }),
      ]),
    (c) =>
      page('#192B1B', [
        ...analysisHeading(c, 90, 70, 1100, '#D4CFBF', '#C8524A'),
        rect([90, 220, 1100, 1], '#D4CFBF1F'),
        ...weekendBars(c, {
          x: 102,
          y: 322,
          width: 712,
          gap: 111,
          ink: '#D4CFBF',
          colors: ['#898D7D', '#C8524A'],
        }),
        rect([853, 312, 1, 221], '#D4CFBF1F'),
        c.text('+2', [894, 333, 291, 107], '#C8524A', 59, { role: 'figure', italic: true }),
        c.text(c.words.subtitle, [894, 470, 289, 67], '#D4CFBF', 16),
        rect([90, 607, 1100, 1], '#D4CFBF1F'),
      ]),
  ),
  'editorial-tri-tone': details(
    editorialTriTone,
    ['report', 'intro'],
    'diagram',
    (c) =>
      page('#F2B6C6', [
        c.text('§ 02', [76, 59, 86, 33], '#7A1F35', 12, { bold: true }),
        rect([174, 54, 253, 42], '#7A1F35', { shape: 'roundRect' }),
        c.text(c.words.bodyLabel, [186, 62, 229, 28], '#F2B6C6', 12, {
          align: 'center',
          bold: true,
        }),
        c.title([76, 131, 1130, 83], '#7A1F35', { heavy: true }),
        ...[76, 458, 840].flatMap((x, i) => {
          const ink = i === 1 ? '#7A1F35' : '#F2D86A'
          return [
            rect([x, 266, 356, 310], i === 1 ? '#F2D86A' : '#7A1F35', { shape: 'roundRect' }),
            ...c.note(i, x + 27, 351, 302, [ink, ink]),
          ]
        }),
        rect([76, 641, 1120, 2], '#7A1F35'),
      ]),
    (c) =>
      page('#7A1F35', [
        ...analysisHeading(c, 76, 66, 1116, '#F2D86A', '#F2B6C6'),
        rect([76, 244, 1120, 327], '#F2D86A', { shape: 'roundRect' }),
        ...weekendBars(c, {
          x: 117,
          y: 331,
          width: 758,
          gap: 104,
          ink: '#7A1F35',
          colors: ['#F2B6C6', '#7A1F35'],
        }),
        c.text('+2', [925, 327, 220, 100], '#7A1F35', 52, { role: 'figure', bold: true }),
        c.text(c.words.subtitle, [925, 448, 233, 68], '#7A1F35', 15),
        rect([76, 642, 1120, 2], '#F2D86A4D'),
      ]),
  ),
  'emerald-editorial': details(
    emeraldEditorial,
    ['report', 'intro', 'data'],
    'diagram',
    (c) =>
      page('#3CD896', [
        rect([0, 0, 460, 720], '#0F1A5C'),
        c.text('4', [77, 191, 315, 185], '#3CD896', 86, { role: 'figure', bold: true }),
        c.text(c.words.pilotPeriod, [77, 414, 315, 39], '#3CD896', 22, { role: 'title' }),
        c.text(c.words.bodyLabel, [515, 68, 706, 29], '#0F1A5C', 13, { bold: true }),
        rect([515, 113, 706, 4], '#0F1A5C'),
        c.title([515, 159, 706, 82], '#0F1A5C', { heavy: true }),
        rect([515, 274, 286, 4], '#0F1A5C'),
        rect([515, 281, 286, 4], '#0F1A5C'),
        ...c.note(0, 515, 328, 677, ['#0F1A5C', '#0F1A5C']),
        ...c.note(1, 515, 485, 677, ['#0F1A5C', '#0F1A5C']),
        rect([515, 638, 706, 4], '#0F1A5C'),
      ]),
    (c) =>
      page('#3CD896', [
        ...analysisHeading(c, 74, 64, 1122, '#0F1A5C', '#0F1A5C'),
        rect([74, 208, 1132, 4], '#0F1A5C'),
        rect([74, 218, 1132, 4], '#0F1A5C'),
        rect([74, 265, 1132, 316], '#0F1A5C'),
        ...weekendBars(c, {
          x: 119,
          y: 338,
          width: 765,
          gap: 102,
          ink: '#3CD896',
          colors: ['#F1E9D6', '#3CD896'],
        }),
        c.text('+2', [932, 326, 226, 105], '#3CD896', 53, { role: 'figure', bold: true }),
        c.text(c.words.subtitle, [931, 454, 237, 74], '#3CD896', 17),
        rect([74, 639, 1132, 4], '#0F1A5C'),
      ]),
  ),
  vellum: details(
    vellum,
    ['lesson', 'intro'],
    'diagram',
    (c) =>
      page('#2A3870', [
        c.text(c.words.bodyLabel, [244, 82, 792, 31], '#E8D85C', 12, { align: 'center' }),
        rect([626, 131, 28, 2], '#3A7878'),
        c.title([178, 166, 924, 79], '#E8D85C', { align: 'center', italic: true }),
        rect([448, 331, 1, 195], '#E8D85C33'),
        rect([832, 331, 1, 195], '#E8D85C33'),
        ...[92, 476, 860].flatMap((x, i) => [
          c.text('0' + (i + 1), [x, 324, 328, 34], '#E8D85C', 16, { align: 'center' }),
          ...c.note(i, x, 382, 328, ['#E8D85C', '#E8D85C'], 'center'),
        ]),
        rect([66, 607, 28, 2], '#3A7878'),
        c.text(['02 / 03', c.words.bodyLabel], [66, 622, 336, 60], '#E8D85C', 12),
      ]),
    (c) =>
      page('#2A3870', [
        c.text(c.words.analysisLabel, [192, 75, 896, 24], '#E8D85C', 12, { align: 'center' }),
        rect([626, 120, 28, 2], '#3A7878'),
        c.title([192, 150, 896, 77], '#E8D85C', { align: 'center', italic: true }),
        c.text(c.words.days[1], [192, 252, 896, 31], '#E8D85C', 15, { align: 'center' }),
        rect([640, 300, 1, 221], '#E8D85C33'),
        ...hours[1].flatMap((value, index) => {
          const x = 227 + index * 431
          return [
            c.text(String(value), [x, 313, 396, 114], '#E8D85C', 56, {
              role: 'figure',
              align: 'center',
              italic: true,
            }),
            c.text(
              c.words.phases[index]! + ' · ' + c.words.unit,
              [x, 441, 396, 36],
              '#E8D85C',
              14,
              { align: 'center' },
            ),
          ]
        }),
        rect([227, 530, 827, 1], '#E8D85C33'),
        rect([66, 607, 28, 2], '#3A7878'),
        c.text(['03 / 03', c.words.analysisLabel], [66, 622, 336, 60], '#E8D85C', 12),
      ]),
  ),
}
