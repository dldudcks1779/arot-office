/**
 * Verifying an infographic request against the material the turn could
 * read: every kind with a good and a bad request, made-up evidence, unit and
 * period mix-ups, and example data.
 */
import { describe, expect, it } from 'vitest'
import {
  verifyInfographicRequest,
  type InfographicRow,
  type InfographicSourceText,
  type InfographicVerification,
} from '../src/infographics/index'

function row(fields: Partial<InfographicRow> = {}): InfographicRow {
  return { label: '', text: '', value: null, unit: '', period: '', evidence: '', ...fields }
}

function request(kind: string, rows: InfographicRow[], extra: Record<string, unknown> = {}) {
  return { kind, title: 'Title', sample: false, rows, ...extra }
}

const REPORT = [
  '2024년 실적 요약',
  '매출 1,234억 원, 영업이익 −56억 원.',
  '고객 수 12만 명.',
  '연도별 매출(억 원): 2021년 980, 2022년 1,050, 2023년 —, 2024년 1,234',
  '부서별 손익(억 원): 영업부 12, 개발부 0, 지원부 -3',
  '지역별 매출 비중(%): 서울 45, 경기 30, 부산 25',
  '신청 절차: 1단계 접수 → 2단계 검토 → 3단계 승인',
  'A안: 비용 낮음, 기간 6개월. B안: 비용 높음, 기간 3개월.',
  '2019년 설립, 2021년 첫 제품 출시, 2023년 해외 진출',
  '조직 구조: 본부 > 팀 > 파트',
  'PDCA 순환: 계획 → 실행 → 점검 → 개선 → 다시 계획',
  '디지털 전환의 세 축은 클라우드, 데이터, 보안이다.',
  '가로축: 비용 낮음 ↔ 비용 높음. 세로축: 효과 낮음 ↔ 효과 높음.',
  '좌상 빠른 성과, 우상 주요 과제, 좌하 보류, 우하 재검토.',
  '| 연도 | 매출 | 이익 |',
  '| 2024 | 1,234 | 56 |',
  '팀별 인원: 기획 5, 기획 7',
].join('\n')

const SOURCES: InfographicSourceText[] = [
  { name: 'User request', text: '판매 목표 100건, 실적 120건으로 목표 대비 그림을 그려 줘.' },
  { name: 'report.hwpx', text: REPORT },
  {
    name: 'Search: market note',
    text: 'Revenue was 1,234.0 million USD in 2024, up 5% from 2023.',
  },
]

function verify(input: unknown, options = {}): InfographicVerification {
  return verifyInfographicRequest(input, SOURCES, options)
}

function reasons(result: InfographicVerification): string {
  if (result.ok) throw new Error('expected problems')
  return result.problems
    .map((p) => `${p.row ?? '-'} ${p.reason.charAt(0).toLowerCase()}${p.reason.slice(1)}`)
    .join('\n')
}

const LINE_HEAD = '연도별 매출(억 원): 2021년 980'
const LINE_ALL = '연도별 매출(억 원): 2021년 980, 2022년 1,050, 2023년 —, 2024년 1,234'
const BAR_ALL = '부서별 손익(억 원): 영업부 12, 개발부 0, 지원부 -3'
const DONUT_ALL = '지역별 매출 비중(%): 서울 45, 경기 30, 부산 25'

/** One good request per kind, each grounded in SOURCES. */
const GOOD: Record<string, ReturnType<typeof request>> = {
  kpi: request('kpi', [
    row({
      label: '매출',
      value: 1234,
      unit: '억 원',
      period: '2024년',
      evidence: '2024년 실적 요약\n매출 1,234억 원',
    }),
    row({ label: '영업이익', value: -56, unit: '억 원', evidence: '영업이익 −56억 원' }),
    row({ label: '고객 수', value: 12, unit: '만 명', evidence: '고객 수 12만 명' }),
  ]),
  steps: request('steps', [
    row({ label: '접수', evidence: '1단계 접수' }),
    row({ label: '검토', evidence: '2단계 검토' }),
    row({ label: '승인', evidence: '3단계 승인' }),
  ]),
  compare: request('compare', [
    row({ label: 'A안', text: '비용: 낮음', evidence: 'A안: 비용 낮음' }),
    row({ label: 'B안', text: '비용: 높음', evidence: 'B안: 비용 높음' }),
    row({
      label: 'A안',
      text: '기간: 6개월',
      value: 6,
      unit: '개월',
      evidence: 'A안: 비용 낮음, 기간 6개월',
    }),
    row({
      label: 'B안',
      text: '기간: 3개월',
      value: 3,
      unit: '개월',
      evidence: 'B안: 비용 높음, 기간 3개월',
    }),
  ]),
  timeline: request('timeline', [
    row({ period: '2019년', text: '설립', evidence: '2019년 설립' }),
    row({ period: '2021년', text: '첫 제품 출시', evidence: '2021년 첫 제품 출시' }),
    row({ period: '2023년', text: '해외 진출', evidence: '2023년 해외 진출' }),
  ]),
  pyramid: request('pyramid', [
    row({ label: '본부', evidence: '본부 > 팀 > 파트' }),
    row({ label: '팀', evidence: '본부 > 팀 > 파트' }),
    row({ label: '파트', evidence: '본부 > 팀 > 파트' }),
  ]),
  cycle: request('cycle', [
    row({ label: '계획', evidence: '계획 → 실행' }),
    row({ label: '실행', evidence: '계획 → 실행' }),
    row({ label: '점검', evidence: '점검 → 개선' }),
    row({ label: '개선', evidence: '개선 → 다시 계획' }),
  ]),
  radial: request('radial', [
    row({
      label: '디지털 전환',
      text: '세 축',
      evidence: '디지털 전환의 세 축은 클라우드, 데이터, 보안이다.',
    }),
    row({ label: '클라우드', evidence: '클라우드, 데이터, 보안' }),
    row({ label: '데이터', evidence: '클라우드, 데이터, 보안' }),
    row({ label: '보안', evidence: '클라우드, 데이터, 보안' }),
  ]),
  matrix: request('matrix', [
    row({ label: '비용 낮음', text: '비용 높음', evidence: '가로축: 비용 낮음 ↔ 비용 높음' }),
    row({ label: '효과 낮음', text: '효과 높음', evidence: '세로축: 효과 낮음 ↔ 효과 높음' }),
    row({ label: '빠른 성과', evidence: '좌상 빠른 성과' }),
    row({ label: '주요 과제', evidence: '우상 주요 과제' }),
    row({ label: '보류', evidence: '좌하 보류' }),
    row({ label: '재검토', evidence: '우하 재검토' }),
  ]),
  bar: request('bar', [
    row({ label: '영업부', value: 12, unit: '억 원', evidence: '부서별 손익(억 원): 영업부 12' }),
    row({
      label: '개발부',
      value: 0,
      unit: '억 원',
      evidence: '부서별 손익(억 원): 영업부 12, 개발부 0',
    }),
    row({ label: '지원부', value: -3, unit: '억 원', evidence: BAR_ALL }),
  ]),
  line: request(
    'line',
    [
      row({ label: '매출', period: '2021년', value: 980, unit: '억 원', evidence: LINE_HEAD }),
      row({
        label: '매출',
        period: '2022년',
        value: 1050,
        unit: '억 원',
        evidence: `${LINE_HEAD}, 2022년 1,050`,
      }),
      row({ label: '매출', period: '2023년', evidence: `${LINE_HEAD}, 2022년 1,050, 2023년 —` }),
      row({ label: '매출', period: '2024년', value: 1234, unit: '억 원', evidence: LINE_ALL }),
    ],
    { title: '2021~2024년 매출' },
  ),
  donut: request('donut', [
    row({ label: '서울', value: 45, unit: '%', evidence: '지역별 매출 비중(%): 서울 45' }),
    row({ label: '경기', value: 30, unit: '%', evidence: '지역별 매출 비중(%): 서울 45, 경기 30' }),
    row({ label: '부산', value: 25, unit: '%', evidence: DONUT_ALL }),
  ]),
  target: request('target', [
    row({ label: '목표', value: 100, unit: '건', evidence: '판매 목표 100건' }),
    row({ label: '실적', value: 120, unit: '건', evidence: '실적 120건' }),
  ]),
}

/** One bad request per kind, with the reason it must fail. */
const BAD: Record<string, [ReturnType<typeof request>, RegExp]> = {
  kpi: [
    request('kpi', [
      row({ label: '매출', value: 1243, unit: '억 원', evidence: '매출 1,234억 원' }),
    ]),
    /^0 the evidence gives 1234 for this row, not 1243/m,
  ],
  steps: [request('steps', [row({ label: '접수', evidence: '1단계 접수' })]), /at least 2 rows/],
  compare: [
    request('compare', [
      GOOD.compare!.rows[0]!,
      GOOD.compare!.rows[1]!,
      GOOD.compare!.rows[3]!,
      GOOD.compare!.rows[2]!,
    ]),
    /^2 label must be "A안"/m,
  ],
  timeline: [
    request('timeline', [
      row({ period: '2019년', text: '설립', evidence: '2019년 설립' }),
      row({ text: '해외 진출', evidence: '2023년 해외 진출' }),
    ]),
    /^1 period must not be empty/m,
  ],
  pyramid: [
    request('pyramid', [row({ label: '본부', evidence: '본부 > 팀 > 파트' })]),
    /at least 2 rows/,
  ],
  cycle: [
    request('cycle', [
      row({ label: '계획', value: 1, evidence: '계획 → 실행' }),
      row({ label: '실행', evidence: '계획 → 실행' }),
    ]),
    /^0 value must be null/m,
  ],
  radial: [request('radial', GOOD.radial!.rows.slice(0, 2)), /at least 3 rows/],
  matrix: [request('matrix', GOOD.matrix!.rows.slice(0, 5)), /exactly 6 rows/],
  bar: [
    request('bar', [
      GOOD.bar!.rows[0]!,
      row({ label: '서울', value: 45, unit: '%', evidence: DONUT_ALL }),
    ]),
    /^1 unit "%" differs from "억 원"/m,
  ],
  line: [
    request('line', [GOOD.line!.rows[3]!, GOOD.line!.rows[0]!]),
    /^1 period "2021년" is not later than "2024년"/m,
  ],
  donut: [
    request('donut', [GOOD.donut!.rows[0]!, row({ ...GOOD.donut!.rows[1]!, value: -30 })]),
    /^1 value must not be negative/m,
  ],
  target: [
    request('target', [row({ label: '실적', value: 120, unit: '건', evidence: '실적 120건' })]),
    /exactly 2 rows/,
  ],
}

describe('the twelve kinds against real material', () => {
  for (const kind of Object.keys(GOOD)) {
    it(`${kind}: accepts the grounded request and names its sources`, () => {
      const result = verify(GOOD[kind])
      if (!result.ok) throw new Error(reasons(result))
      expect(result.request.kind).toBe(kind)
      expect(result.rowSources).toHaveLength(result.request.rows.length)
      for (const names of result.rowSources) expect(names.length).toBeGreaterThan(0)
      expect(result.sources.length).toBeGreaterThan(0)
    })

    it(`${kind}: rejects the unfit request`, () => {
      const [input, reason] = BAD[kind]!
      expect(reasons(verify(input))).toMatch(reason)
    })
  }

  it('covers every kind', () => {
    expect(Object.keys(GOOD).sort()).toEqual(Object.keys(BAD).sort())
    expect(Object.keys(GOOD)).toHaveLength(12)
  })

  it('takes the source names from the material that matched, in the order given', () => {
    const result = verify(GOOD.target)
    expect(result.ok && result.sources).toEqual(['User request'])
    const mixed = verify(
      request('kpi', [
        row({ label: '고객 수', value: 12, unit: '만 명', evidence: '고객 수 12만 명' }),
        row({
          label: 'Revenue',
          value: 1234,
          unit: 'million USD',
          period: '2024',
          evidence: 'Revenue was 1,234.0 million USD in 2024',
        }),
      ]),
    )
    if (!mixed.ok) throw new Error(reasons(mixed))
    expect(mixed.sources).toEqual(['report.hwpx', 'Search: market note'])
    expect(mixed.rowSources).toEqual([['report.hwpx'], ['Search: market note']])
  })

  it('lists every source that holds the same passage', () => {
    const twice: InfographicSourceText[] = [
      { name: 'first.docx', text: '판매 목표 100건' },
      { name: 'second.pdf', text: '올해 판매 목표 100건이다' },
      { name: 'third.txt', text: 'no match here' },
    ]
    const result = verifyInfographicRequest(
      request('kpi', [row({ label: '목표', value: 100, unit: '건', evidence: '판매 목표 100건' })]),
      twice,
    )
    expect(result.ok && result.rowSources).toEqual([['first.docx', 'second.pdf']])
  })
})

describe('evidence that cannot be trusted', () => {
  it('rejects a passage that is in none of the material', () => {
    const text = reasons(
      verify(
        request('kpi', [
          row({ label: '매출', value: 9999, unit: '억 원', evidence: '매출 9,999억 원' }),
        ]),
      ),
    )
    expect(text).toMatch(/^0 the evidence is not found in any material/m)
  })

  it('rejects an empty evidence on real data', () => {
    expect(
      reasons(verify(request('kpi', [row({ label: '매출', value: 1234, unit: '억 원' })]))),
    ).toMatch(/^0 the evidence is empty/m)
  })

  it('rejects a passage that does not name the row', () => {
    expect(
      reasons(
        verify(
          request('kpi', [
            row({ label: '순이익', value: 1234, unit: '억 원', evidence: '매출 1,234억 원' }),
          ]),
        ),
      ),
    ).toMatch(/^0 the evidence does not contain the label "순이익"/m)
    expect(
      reasons(
        verify(
          request('kpi', [
            row({
              label: '매출',
              period: '2023년',
              value: 1234,
              unit: '억 원',
              evidence: '매출 1,234억 원',
            }),
          ]),
        ),
      ),
    ).toMatch(/^0 the evidence does not contain the period "2023년"/m)
  })

  it('rejects a passage that names the row but not its unit', () => {
    expect(
      reasons(
        verify(
          request('kpi', [row({ label: '개발부', value: 0, unit: '억 원', evidence: '개발부 0' })]),
        ),
      ),
    ).toMatch(/^0 the evidence does not contain the unit "억 원"/m)
  })

  it('rejects a value written with another unit in the passage', () => {
    expect(
      reasons(
        verify(
          request('kpi', [
            row({ label: '고객 수', value: 12, unit: '명', evidence: '고객 수 12만 명' }),
          ]),
        ),
      ),
    ).toMatch(/^0 the evidence writes the value as "12만", not with the unit "명"/m)
    expect(
      reasons(
        verify(request('kpi', [row({ label: '고객 수', value: 12, evidence: '고객 수 12만 명' })])),
      ),
    ).toMatch(/^0 the evidence writes a unit right after the value/m)
  })

  it('rejects a value the passage gives to another item', () => {
    // 경기 is 30 in the passage; 45 belongs to 서울
    expect(
      reasons(
        verify(request('kpi', [row({ label: '경기', value: 45, unit: '%', evidence: DONUT_ALL })])),
      ),
    ).toMatch(/^0 the evidence gives 30 for this row, not 45/m)
  })

  it('rejects a column table whose label and value cannot be paired by position', () => {
    expect(
      reasons(
        verify(
          request('kpi', [
            row({
              label: '이익',
              period: '2024',
              value: 56,
              evidence: '| 연도 | 매출 | 이익 | | 2024 | 1,234 | 56 |',
            }),
          ]),
        ),
      ),
    ).toMatch(/^0 the evidence gives 1234 for this row, not 56/m)
  })

  it('rejects a passage that pairs the label with more than one number', () => {
    expect(
      reasons(
        verify(
          request('kpi', [row({ label: '기획', value: 7, evidence: '팀별 인원: 기획 5, 기획 7' })]),
        ),
      ),
    ).toMatch(/^0 the evidence pairs this row with more than one number \(5, 7\)/m)
    expect(
      reasons(
        verify(
          request('kpi', [
            row({
              label: 'Revenue',
              value: 1234,
              unit: 'million USD',
              period: '2024',
              evidence: 'Revenue was 1,234.0 million USD in 2024, up 5%',
            }),
          ]),
        ),
      ),
    ).toMatch(/more than one number \(5, 1234\)|more than one number \(1234, 5\)/)
  })

  it('rejects one end of a range as the value', () => {
    const material: InfographicSourceText[] = [{ name: 'n', text: '참가자 10~20명, 대기 3명' }]
    expect(
      reasons(
        verifyInfographicRequest(
          request('kpi', [
            row({ label: '참가자', value: 10, unit: '명', evidence: '참가자 10~20명' }),
          ]),
          material,
        ),
      ),
    ).toMatch(/^0 the evidence gives a range/m)
    expect(
      verifyInfographicRequest(
        request('kpi', [row({ label: '대기', value: 3, unit: '명', evidence: '대기 3명' })]),
        material,
      ).ok,
    ).toBe(true)
  })

  it('rejects a passage with no number after the label', () => {
    expect(
      reasons(
        verify(
          request('kpi', [
            row({
              label: '매출',
              value: 1234,
              unit: '억 원',
              evidence: '2024년 실적 요약' + '\n매출',
            }),
          ]),
        ),
      ),
    ).toMatch(/^0 the evidence does not contain the value 1234|^0 the evidence states no number/m)
  })

  it('rejects numbers in the text, label or title that the evidence does not state', () => {
    expect(
      reasons(
        verify(
          request('steps', [
            row({ label: '접수', text: '3일 이내', evidence: '1단계 접수' }),
            GOOD.steps!.rows[1]!,
          ]),
        ),
      ),
    ).toMatch(/^0 the text contains the number 3, which the evidence does not state/m)
    expect(reasons(verify({ ...GOOD.steps!, title: '2025년 신청 절차' }))).toMatch(
      /^- the title contains the number 2025, which neither the rows' evidence nor the material/m,
    )
    expect(verify({ ...GOOD.steps!, title: '3단계 신청 절차' }).ok).toBe(true)
    // the report's year sits in its heading, not in the steps' passages
    expect(verify({ ...GOOD.steps!, title: '2024년 신청 절차' }).ok).toBe(true)
    // a number the backing material does not give is still refused
    expect(reasons(verify({ ...GOOD.steps!, title: '2024년 77개 신청 절차' }))).toMatch(
      /^- the title contains the number 77, which neither/m,
    )
  })

  it('rejects a missing value that is replaced by zero only when the evidence does not say zero', () => {
    // 2023년 has no figure in the report
    expect(
      reasons(
        verify(
          request('line', [
            GOOD.line!.rows[0]!,
            row({
              label: '매출',
              period: '2023년',
              value: 0,
              unit: '억 원',
              evidence: `${LINE_HEAD}, 2022년 1,050, 2023년 —`,
            }),
          ]),
        ),
      ),
    ).toMatch(/^1 the evidence/m)
  })

  it('tolerates only whitespace and Unicode normalization differences', () => {
    const ok = verify(
      request('kpi', [
        row({ label: '매출', value: 1234, unit: '억 원', evidence: '매출   １，２３４억\u00A0원' }),
      ]),
    )
    expect(ok.ok).toBe(true)
    // a paraphrase is not the passage
    expect(
      reasons(
        verify(
          request('kpi', [
            row({ label: '매출', value: 1234, unit: '억 원', evidence: '매출은 1,234억 원' }),
          ]),
        ),
      ),
    ).toMatch(/not found in any material of this conversation/)
  })

  it('accepts the number in any common spelling and a Unicode minus', () => {
    const material: InfographicSourceText[] = [
      { name: 'n', text: 'A 1,234.0점, B −7점, C -7.50점' },
    ]
    const result = verifyInfographicRequest(
      request('bar', [
        row({ label: 'A', value: 1234, unit: '점', evidence: 'A 1,234.0점' }),
        row({ label: 'B', value: -7, unit: '점', evidence: 'B −7점' }),
        row({ label: 'C', value: -7.5, unit: '점', evidence: 'C -7.50점' }),
      ]),
      material,
    )
    if (!result.ok) throw new Error(reasons(result))
    // a hyphen between digits is not a minus sign
    const range: InfographicSourceText[] = [{ name: 'n', text: '기간 2022-12 매출 5억' }]
    expect(
      verifyInfographicRequest(
        request('kpi', [
          row({
            label: '매출',
            value: 5,
            unit: '억',
            period: '2022-12',
            evidence: '2022-12 매출 5억',
          }),
        ]),
        range,
      ).ok,
    ).toBe(true)
  })

  it('keeps special characters as text and matches them literally', () => {
    const material: InfographicSourceText[] = [
      { name: 'page.html', text: `<b>R&D "core"</b> 15건, 'Ops' 4건` },
    ]
    const result = verifyInfographicRequest(
      request('bar', [
        row({ label: `R&D "core"`, value: 15, unit: '건', evidence: `R&D "core"</b> 15건` }),
        row({ label: `'Ops'`, value: 4, unit: '건', evidence: `'Ops' 4건` }),
      ]),
      material,
    )
    if (!result.ok) throw new Error(reasons(result))
    expect(result.request.rows.map((r) => r.label)).toEqual([`R&D "core"`, `'Ops'`])
    expect(result.request.rows[0]!.evidence).toBe(`R&D "core"</b> 15건`)
  })

  it('handles English prose with the value between the label and the time', () => {
    const result = verify(
      request(
        'kpi',
        [
          row({
            label: 'Revenue',
            value: 1234,
            unit: 'million USD',
            period: '2024',
            evidence: 'Revenue was 1,234.0 million USD in 2024',
          }),
        ],
        { title: 'Revenue in 2024' },
      ),
    )
    if (!result.ok) throw new Error(reasons(result))
  })

  it('handles a long Korean label', () => {
    const label = '지역 사회와 함께하는 디지털 역량 강화 프로그램 참여자 수'
    const material: InfographicSourceText[] = [{ name: 'plan', text: `${label} 1,200명` }]
    const result = verifyInfographicRequest(
      request('kpi', [row({ label, value: 1200, unit: '명', evidence: `${label} 1,200명` })]),
      material,
    )
    expect(result.ok).toBe(true)
  })

  it('finds nothing when no material is given', () => {
    expect(reasons(verifyInfographicRequest(GOOD.target, []))).toMatch(
      /^0 the evidence is not found/m,
    )
  })

  it('rejects a period mix-up and a unit mix-up through the kind rules', () => {
    expect(
      reasons(
        verify(
          request('bar', [
            row({
              label: '매출',
              value: 1234,
              unit: '억 원',
              period: '2024년',
              evidence: '2024년 실적 요약\n매출 1,234억 원',
            }),
            row({
              label: '매출',
              value: 980,
              unit: '억 원',
              period: '2021년',
              evidence: LINE_HEAD,
            }),
          ]),
        ),
      ),
    ).toMatch(/^1 period "2021년" differs from "2024년"/m)
    expect(
      reasons(
        verify(
          request('line', [
            GOOD.line!.rows[0]!,
            row({
              label: '매출',
              period: '2022년',
              value: 1050,
              unit: '원',
              evidence: `${LINE_HEAD}, 2022년 1,050`,
            }),
          ]),
        ),
      ),
    ).toMatch(/^1 unit "원" differs from "억 원"/m)
  })

  it('does not build an achievement rate from a lone figure', () => {
    const material: InfographicSourceText[] = [
      { name: 'User request', text: '목표 대비 80건을 그려 줘' },
    ]
    const result = verifyInfographicRequest(
      request('target', [
        row({ label: '목표', value: 100, unit: '건', evidence: '목표 대비 80건' }),
        row({ label: '실적', value: 80, unit: '건', evidence: '목표 대비 80건' }),
      ]),
      material,
    )
    const text = reasons(result)
    expect(text).toMatch(/^0 the evidence gives 80 for this row, not 100/m)
    expect(text).toMatch(/^1 the evidence does not contain the label "실적"/m)
  })
})

describe('example data', () => {
  const sample = request(
    'bar',
    [row({ label: 'A', value: 10, unit: 'pt' }), row({ label: 'B', value: 20, unit: 'pt' })],
    { sample: true, title: 'Example only' },
  )

  it('is refused unless the caller confirmed the explicit request', () => {
    expect(reasons(verify(sample))).toMatch(
      /^- sample is true, but the user has not explicitly asked for example data/m,
    )
    expect(reasons(verify(sample, { sampleAllowed: false }))).toMatch(/not explicitly asked/)
    // the request is checked against the whole conversation, so no reason speaks of one turn
    expect(reasons(verify(sample))).not.toMatch(/this turn/)
  })

  it('needs no evidence once allowed and names no source', () => {
    const result = verify(sample, { sampleAllowed: true })
    if (!result.ok) throw new Error(reasons(result))
    expect(result.request.sample).toBe(true)
    expect(result.sources).toEqual([])
    expect(result.rowSources).toEqual([[], []])
  })

  it('never mixes a real, evidenced value into a sample', () => {
    const mixed = request(
      'bar',
      [
        row({
          label: '영업부',
          value: 12,
          unit: '억 원',
          evidence: '부서별 손익(억 원): 영업부 12',
        }),
        row({ label: 'B', value: 20, unit: '억 원' }),
      ],
      { sample: true },
    )
    expect(reasons(verify(mixed, { sampleAllowed: true }))).toMatch(
      /^0 a sample diagram must not carry evidence/m,
    )
  })

  it('still applies the kind rules', () => {
    const negative = request(
      'donut',
      [row({ label: 'A', value: -1, unit: '%' }), row({ label: 'B', value: 101, unit: '%' })],
      {
        sample: true,
      },
    )
    expect(reasons(verify(negative, { sampleAllowed: true }))).toMatch(
      /^0 value must not be negative/m,
    )
  })

  it('a real request that leaves evidence empty is not treated as a sample', () => {
    const real = { ...sample, sample: false }
    expect(reasons(verify(real, { sampleAllowed: true }))).toMatch(/^0 the evidence is empty/m)
  })
})
