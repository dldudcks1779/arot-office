/**
 * Compact, on-demand Hangul document reference index for low-token AI and CLI lookup.
 *
 * Instead of packing every formatting rule, equation syntax detail, official-document
 * convention, and pagefit profile into every system prompt turn, the model or CLI agent
 * queries only the entry it needs via `lookup_hwp_guide` / `ieumoffice guide hwp lookup`.
 */

import { TAIL_SECTIONS } from './run-plan'

/** A section of the system text without its heading line. */
function withoutHeading(section: string): string {
  return section.split('\n').slice(1).join('\n')
}

export type HwpGuideTopic = 'layout' | 'tables' | 'pagefit' | 'official' | 'equations' | 'forms'

export interface HwpGuideEntry {
  id: string
  topic: HwpGuideTopic
  keywords: readonly string[]
  title: string
  body: string
}

export const HWP_GUIDE_ENTRIES: readonly HwpGuideEntry[] = [
  {
    id: 'pagefit-profiles',
    topic: 'pagefit',
    keywords: ['pagefit', 'profile', 'minimal', 'readable', 'gongmun', '쪽맞춤', '가독성', '공문'],
    title: 'Pagefit profiles (minimal / readable / gongmun)',
    body: [
      '- minimal: keepWithNext on headings, widowOrphan on multi-line body, move pageBreakBefore to keep-chain start, drop empty-page breaks, fix header-only table splits, migrate bottom-border gaps.',
      '- readable: minimal + Korean reading units (table+caption/intro/notes, attach~closing, boxes, item+sub-item), repeat multi-page table headers, keepWithAnchor on whole block tables, split oversized tables when >=40mm gap remains (min 3 rows), tighten short trailing lines (-1%..-8%).',
      '- gongmun: dense Korean official report profile (>=85% page fill target, split tables >=20% page height when >=35mm gap remains, min 2 data rows per split part).',
      'Use inspect_page_fit first (read-only) or fit_pages (one undo step, never alters text/fonts/sizes).',
    ].join('\n'),
  },
  {
    id: 'keep-chains-and-breaks',
    topic: 'layout',
    keywords: ['keep_with_next', 'keepWithNext', 'break', 'orphan', '쪽나누기', '제목', '고아'],
    title: 'Keep chains and forced page breaks in Hangul',
    body: [
      '- Hangul binds keepWithNext to the next PARAGRAPH only, not to a table or picture.',
      '- A forced pageBreakBefore after a keepWithNext chain splits the chain and strands the heading. Place pageBreakBefore on the first paragraph of the keep chain.',
      '- For paragraph bottom borders, keep spacingAfter at 0 and place >=5.5pt spacingBefore on the next paragraph (or outerTop on the next table) so Hangul does not draw the border into the following line.',
    ].join('\n'),
  },
  {
    id: 'table-flow-and-headers',
    topic: 'tables',
    keywords: [
      'table',
      'header',
      'repeat',
      'keepWithAnchor',
      'margin',
      '표',
      '머리줄',
      '여백',
      '순서',
    ],
    title: 'Table flow, repeating headers, and reading order',
    body: [
      '- Multi-page tables (>=3 rows): set repeatHeader=true and header=true on row 0; split at row boundaries (pageBreak=1), never mid-cell.',
      '- Whole block tables (treatAsChar=false, pageBreak=0): set keepWithAnchor=true so Hangul does not pull following text ahead of the table when the table moves to the next page.',
      '- Narrow cells (<35mm) should use left alignment rather than justify to avoid wide word gaps.',
      '- Use check_layout after fill_cells/insert_table to catch vertical cell clipping.',
    ].join('\n'),
  },
  {
    id: 'official-notation',
    topic: 'official',
    keywords: [
      'official',
      'gongmun',
      'date',
      'amount',
      'ending',
      '공문',
      '날짜',
      '금액',
      '어투',
      '끝',
      '붙임',
    ],
    title: 'Korean official document notation (MOIS 2025 Manual)',
    body: [
      '- Dates: space after every period — "2026. 11. 14.(토)" (not "2026.11.14"). Time: 24-hour "14:00~16:00".',
      '- Register: polite prose (~알려 드립니다 / ~바랍니다) for external notices; terse items (~함. / ~임.) for internal reports. Do not mix both in the same body.',
      '- Plain Korean wording: 금일→오늘, 금번→이번, 익일→다음 날, 상기→위의, 만전을 기하→최선을 다하, 적의 조치→적절한 조치, ~에 의거하여→~에 따라.',
      '- Labels 수신 / 제목 / 붙임 take two spaces and no colon. End the body or attachment list with two spaces + "끝.".',
      '- Numbering ladder: 1. → 가. → 1) → 가) → (1) → (가) → ① → ㉮.',
    ].join('\n'),
  },
  {
    id: 'equation-syntax',
    topic: 'equations',
    keywords: ['equation', 'formula', 'math', '수식', '분수', '적분', '부등호'],
    title: 'Hangul equation script rules',
    body: [
      '- Use Hangul equation syntax, never LaTeX backslashes: fractions "a over b", roots "sqrt {x}", limits "sum _{i=1} ^{n}", inequalities "le", "ge", "ne", Greek "alpha", "beta".',
      '- Insert equations after style_paragraphs so each equation inherits the surrounding font size.',
    ].join('\n'),
  },
  {
    id: 'form-guard-workflow',
    topic: 'forms',
    keywords: ['form', 'guard', 'placeholder', 'residue', '양식', '누름틀', '자리표시', '채우기'],
    title: 'Safe form filling and residue verification',
    body: [
      '- Read the table or fields first (read_table / list_fields) and fill with fill_cells / fill_field / check_boxes.',
      '- Never overwrite label cells or cells containing pictures/stamps.',
      '- After filling, use check_form_guard (optionally with forbid=["이전기관명", "2025"]) to find remaining ○○, (예시), YYYY or stale strings in body text, cells and form fields. Check coverage for omissions, including excluded metadata. Absence of markers does not mean all answers are present.',
    ].join('\n'),
  },
  // the two long sections a prepared run may leave out of the system text (decision 0237)
  {
    id: 'document-looks',
    topic: 'layout',
    keywords: [
      'look',
      'new document',
      'design',
      '모양',
      '꾸미기',
      '새 문서',
      '보고서',
      '안내문',
      '공문',
    ],
    title: 'The look of a document you write',
    body: withoutHeading(TAIL_SECTIONS.look),
  },
  {
    id: 'form-filling',
    topic: 'forms',
    keywords: ['form', 'fill_cells', 'tick', '양식', '서식', '채우기', '체크', '신청서'],
    title: 'Filling in forms',
    body: withoutHeading(TAIL_SECTIONS.forms),
  },
]

/**
 * Search the compact HWP guide index by keyword and/or topic.
 */
export function lookupHwpGuide(
  query: string,
  topic?: HwpGuideTopic,
): { matches: HwpGuideEntry[]; topics: readonly HwpGuideTopic[] } {
  const topics: readonly HwpGuideTopic[] = [
    'layout',
    'tables',
    'pagefit',
    'official',
    'equations',
    'forms',
  ]
  const pool = topic ? HWP_GUIDE_ENTRIES.filter((e) => e.topic === topic) : HWP_GUIDE_ENTRIES
  const q = query.trim().toLowerCase()
  if (!q) return { matches: [...pool], topics }

  const terms = q.split(/\s+/).filter(Boolean)
  const scored = pool
    .map((entry) => {
      const hay =
        `${entry.id} ${entry.topic} ${entry.title} ${entry.keywords.join(' ')} ${entry.body}`.toLowerCase()
      let score = 0
      for (const t of terms) {
        if (entry.id.toLowerCase().includes(t)) score += 4
        if (entry.keywords.some((k) => k.toLowerCase().includes(t))) score += 3
        if (entry.title.toLowerCase().includes(t)) score += 2
        if (hay.includes(t)) score += 1
      }
      return { entry, score }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)

  return { matches: scored.map((s) => s.entry), topics }
}
