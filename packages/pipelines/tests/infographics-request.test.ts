/**
 * The shape of one infographic request and the row layout each kind needs,
 * checked without any source material.
 */
import { describe, expect, it } from 'vitest'
import {
  formatInfographicProblems,
  INFOGRAPHIC_LIMITS,
  parseInfographicRequest,
  splitCompareText,
  type InfographicRow,
} from '../src/infographics/index'

function row(fields: Partial<InfographicRow> = {}): InfographicRow {
  return { label: '', text: '', value: null, unit: '', period: '', evidence: '', ...fields }
}

function request(kind: string, rows: unknown[], extra: Record<string, unknown> = {}) {
  return { kind, title: 'Title', sample: false, rows, ...extra }
}

function problemsOf(input: unknown) {
  const result = parseInfographicRequest(input)
  if (result.ok) throw new Error('expected problems')
  return result.problems
}

/** One line per problem, `<row> <reason>`, the reason's first letter lowered for matching. */
function reasons(input: unknown): string {
  return problemsOf(input)
    .map((p) => `${p.row ?? '-'} ${p.reason.charAt(0).toLowerCase()}${p.reason.slice(1)}`)
    .join('\n')
}

const STEPS = [row({ label: 'Apply' }), row({ label: 'Review' })]

describe('parseInfographicRequest: shape', () => {
  it('accepts a well-formed request and normalizes its strings', () => {
    const result = parseInfographicRequest(
      request(
        'steps',
        [
          row({ label: '  Apply\n now ', text: '  Send the form.\nThen wait.  ' }),
          row({ label: 'Cafe\u0301' }),
        ],
        { title: '  Two   steps  ' },
      ),
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.request.title).toBe('Two steps')
    expect(result.request.rows[0]).toEqual(
      row({ label: 'Apply now', text: 'Send the form.\nThen wait.' }),
    )
    // NFC: the combining accent becomes one character
    expect(result.request.rows[1]!.label).toBe('Caf\u00E9')
  })

  it('accepts the request as a JSON string, but not an over-long or broken one', () => {
    expect(parseInfographicRequest(JSON.stringify(request('steps', STEPS))).ok).toBe(true)
    expect(reasons('{"kind": "steps", ')).toMatch(/not valid JSON/)
    expect(reasons(' '.repeat(INFOGRAPHIC_LIMITS.requestChars + 1))).toMatch(/longer than/)
  })

  it('rejects anything but an object', () => {
    for (const input of [null, 3, 'null', [], [request('steps', STEPS)], true])
      expect(reasons(input)).toMatch(/must be a JSON object/)
  })

  it('names every missing and every unknown key of the request', () => {
    const text = reasons({ kind: 'steps', rows: STEPS, chart: 'pie', color: '#fff' })
    expect(text).toMatch(/missing the key "title"/)
    expect(text).toMatch(/missing the key "sample"/)
    expect(text).toMatch(/unknown key "chart"/)
    expect(text).toMatch(/unknown key "color"/)
  })

  it('rejects a kind outside the twelve', () => {
    for (const kind of ['pie', 'KPI', 'gantt', '', 3])
      expect(reasons(request(kind as string, STEPS))).toMatch(/kind must be one of kpi, steps/)
  })

  it('rejects an empty title and a non-boolean sample', () => {
    expect(reasons(request('steps', STEPS, { title: '   ' }))).toMatch(/title must not be empty/)
    expect(reasons(request('steps', STEPS, { title: 3 }))).toMatch(/title must be a string/)
    expect(reasons(request('steps', STEPS, { sample: 'false' }))).toMatch(
      /sample must be true or false/,
    )
  })

  it('needs a non-empty array of rows within the limit', () => {
    expect(reasons(request('steps', []))).toMatch(/rows must not be empty/)
    expect(reasons(request('steps', 'Apply, Review' as unknown as unknown[]))).toMatch(
      /rows must be an array/,
    )
    const many = Array.from({ length: INFOGRAPHIC_LIMITS.rows + 1 }, (_, i) =>
      row({ label: `S${i}` }),
    )
    expect(reasons(request('steps', many))).toMatch(/at most 40 rows/)
  })

  it('needs all six row fields and nothing else', () => {
    const { period: _period, ...noPeriod } = row({ label: 'Apply' })
    const problems = problemsOf(
      request('steps', [noPeriod, { ...row({ label: 'Review' }), color: 'red' }, 'Approve']),
    )
    expect(problems).toContainEqual({ row: 0, reason: 'The row is missing the key "period".' })
    expect(problems).toContainEqual({ row: 1, reason: 'The row has the unknown key "color".' })
    expect(problems).toContainEqual({ row: 2, reason: 'The row must be a JSON object.' })
  })

  it('takes value as a finite number or null and the other fields as strings', () => {
    for (const value of [Number.NaN, Infinity, -Infinity, '12', undefined, true]) {
      const text = reasons(
        request('bar', [
          row({ label: 'A', value: value as number }),
          row({ label: 'B', value: 1 }),
        ]),
      )
      expect(text).toMatch(/^0 value must be a finite number or null/m)
    }
    const text = reasons(
      request('steps', [
        row({ label: 3 as unknown as string }),
        row({ label: 'B', unit: null as unknown as string }),
      ]),
    )
    expect(text).toMatch(/^0 label must be a string/m)
    expect(text).toMatch(/^1 unit must be a string/m)
  })

  it('stores negative zero as zero', () => {
    const result = parseInfographicRequest(
      request('bar', [row({ label: 'A', value: -0 }), row({ label: 'B', value: 2 })]),
    )
    expect(result.ok && Object.is(result.request.rows[0]!.value, 0)).toBe(true)
  })

  it('bounds the length of every field and refuses control characters', () => {
    expect(
      reasons(request('steps', STEPS, { title: 'x'.repeat(INFOGRAPHIC_LIMITS.title + 1) })),
    ).toMatch(/title is longer than 200 characters/)
    expect(
      reasons(
        request('steps', [row({ label: 'x'.repeat(INFOGRAPHIC_LIMITS.label + 1) }), STEPS[1]]),
      ),
    ).toMatch(/^0 label is longer than 200 characters/m)
    expect(
      reasons(
        request('steps', [
          row({ label: 'A', evidence: 'e'.repeat(INFOGRAPHIC_LIMITS.evidence + 1) }),
          STEPS[1],
        ]),
      ),
    ).toMatch(/^0 evidence is longer than/m)
    expect(reasons(request('steps', [row({ label: 'A\u0000' }), STEPS[1]]))).toMatch(
      /^0 label contains a control character/m,
    )
  })

  it('keeps special characters as plain text', () => {
    const label = `<script>alert("x")</script> & 'R&D'`
    const result = parseInfographicRequest(
      request('steps', [row({ label }), row({ label: 'A < B & C' })]),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.request.rows[0]!.label).toBe(label)
      expect(result.request.rows[1]!.label).toBe('A < B & C')
    }
  })

  it('keeps a long Korean label intact', () => {
    const label =
      '지역 사회와 함께하는 디지털 역량 강화 프로그램의 단계별 운영 계획 수립 및 이행 점검 '
        .repeat(2)
        .trim()
    const result = parseInfographicRequest(
      request('steps', [row({ label }), row({ label: '평가' })]),
    )
    expect(result.ok && result.request.rows[0]!.label).toBe(label)
  })
})

describe('parseInfographicRequest: duplicates', () => {
  it('rejects a row that repeats another in meaning', () => {
    const problems = problemsOf(
      request('kpi', [
        row({ label: 'Revenue', value: 1, period: '2024' }),
        row({ label: ' revenue ', value: 2, period: '2024' }),
      ]),
    )
    expect(problems).toEqual([{ row: 1, reason: expect.stringMatching(/repeats rows\[0\]/) }])
  })

  it('treats the same name at another time as another row', () => {
    const result = parseInfographicRequest(
      request('kpi', [
        row({ label: 'Revenue', value: 1, period: '2023' }),
        row({ label: 'Revenue', value: 2, period: '2024' }),
      ]),
    )
    expect(result.ok).toBe(true)
  })

  it('lets a timeline hold two different events at one time', () => {
    const ok = parseInfographicRequest(
      request('timeline', [
        row({ period: '2021', text: 'Founded' }),
        row({ period: '2021', text: 'First hire' }),
      ]),
    )
    expect(ok.ok).toBe(true)
    expect(
      reasons(
        request('timeline', [
          row({ period: '2021', text: 'Founded' }),
          row({ period: '2021', text: 'founded' }),
        ]),
      ),
    ).toMatch(/repeats rows\[0\]/)
  })
})

describe('parseInfographicRequest: kind layouts', () => {
  it('kpi needs a value on every row', () => {
    expect(parseInfographicRequest(request('kpi', [row({ label: 'Users', value: 12 })])).ok).toBe(
      true,
    )
    expect(reasons(request('kpi', [row({ label: 'Users' })]))).toMatch(/^0 value is missing/m)
    expect(reasons(request('kpi', [row({ value: 12 })]))).toMatch(/^0 label must not be empty/m)
  })

  it('qualitative kinds take no value and need a label', () => {
    for (const kind of ['steps', 'pyramid', 'cycle']) {
      expect(reasons(request(kind, [row({ label: 'A', value: 1 }), row({ label: 'B' })]))).toMatch(
        /^0 value must be null/m,
      )
      expect(reasons(request(kind, [row({ label: 'A' }), row({ text: 'no label' })]))).toMatch(
        /^1 label must not be empty/m,
      )
      expect(reasons(request(kind, [row({ label: 'A' })]))).toMatch(/at least 2 rows/)
    }
  })

  it('a unit belongs to a value', () => {
    expect(
      reasons(request('steps', [row({ label: 'A', unit: 'days' }), row({ label: 'B' })])),
    ).toMatch(/^0 unit is set but value is null/m)
  })

  it('compare alternates the same two subjects and pairs one criterion', () => {
    const pairs = [
      row({ label: 'Plan A', text: 'Cost: low' }),
      row({ label: 'Plan B', text: 'Cost: high' }),
      row({ label: 'Plan A', text: 'Time: 6 months', value: 6, unit: 'months' }),
      row({ label: 'Plan B', text: 'Time: 3 months', value: 3, unit: 'months' }),
    ]
    expect(parseInfographicRequest(request('compare', pairs)).ok).toBe(true)
    expect(reasons(request('compare', pairs.slice(0, 3)))).toMatch(/even number of rows/)
    expect(reasons(request('compare', [pairs[0], pairs[1], pairs[3], pairs[2]]))).toMatch(
      /^2 label must be "Plan A"/m,
    )
    expect(
      reasons(request('compare', [pairs[0], row({ label: 'Plan A', text: 'Cost: high' })])),
    ).toMatch(/two different subjects/)
    expect(
      reasons(request('compare', [pairs[0], row({ label: 'Plan B', text: 'Price: high' })])),
    ).toMatch(/^1 .*criterion "Price" differs from "Cost"/m)
    expect(
      reasons(request('compare', [row({ label: 'Plan A', text: 'cheap' }), pairs[1]])),
    ).toMatch(/^0 text must read "criterion: description"/m)
    expect(
      reasons(
        request('compare', [
          pairs[0],
          pairs[1],
          pairs[2],
          row({ label: 'Plan B', text: 'Time: 3', value: 3, unit: 'weeks' }),
        ]),
      ),
    ).toMatch(/^3 unit "weeks" differs from "months"/m)
  })

  it('splits a compare text at the first colon', () => {
    expect(splitCompareText('Cost: low: really')).toEqual({
      criterion: 'Cost',
      description: 'low: really',
    })
    expect(splitCompareText('비용： 낮음')).toEqual({ criterion: '비용', description: '낮음' })
    expect(splitCompareText('no colon')).toBeNull()
    expect(splitCompareText(': empty criterion')).toBeNull()
  })

  it('timeline needs a time and an event on every row', () => {
    expect(
      reasons(
        request('timeline', [row({ period: '2021', text: 'Founded' }), row({ text: 'Launch' })]),
      ),
    ).toMatch(/^1 period must not be empty/m)
    expect(
      reasons(
        request('timeline', [row({ period: '2021', text: 'Founded' }), row({ period: '2022' })]),
      ),
    ).toMatch(/^1 text must not be empty/m)
  })

  it('radial needs a center and two items', () => {
    expect(reasons(request('radial', [row({ label: 'Core' }), row({ label: 'One' })]))).toMatch(
      /at least 3 rows/,
    )
  })

  it('matrix needs two axis rows and four quadrant rows', () => {
    const rows = [
      row({ label: 'Low cost', text: 'High cost' }),
      row({ label: 'Low effect', text: 'High effect' }),
      row({ label: 'Quick wins' }),
      row({ label: 'Major projects' }),
      row({ label: 'Hold' }),
      row({ label: 'Rethink' }),
    ]
    expect(parseInfographicRequest(request('matrix', rows)).ok).toBe(true)
    expect(reasons(request('matrix', rows.slice(0, 5)))).toMatch(/exactly 6 rows/)
    expect(reasons(request('matrix', [row({ label: 'Low cost' }), ...rows.slice(1)]))).toMatch(
      /^0 text must name the right end/m,
    )
    expect(
      reasons(request('matrix', [rows[0], row({ label: 'Same', text: 'same' }), ...rows.slice(2)])),
    ).toMatch(/^1 .*two different ends/m)
  })

  it('bar allows zero and negative values but no gap, one unit and one period', () => {
    const ok = parseInfographicRequest(
      request('bar', [
        row({ label: 'A', value: 12, unit: 'M' }),
        row({ label: 'B', value: 0, unit: 'M' }),
        row({ label: 'C', value: -3, unit: 'M' }),
      ]),
    )
    expect(ok.ok).toBe(true)
    expect(reasons(request('bar', [row({ label: 'A', value: 1 }), row({ label: 'B' })]))).toMatch(
      /^1 value is missing.*do not replace a missing value with 0/m,
    )
    expect(
      reasons(
        request('bar', [
          row({ label: 'A', value: 1, unit: 'M' }),
          row({ label: 'B', value: 2, unit: '%' }),
        ]),
      ),
    ).toMatch(/^1 unit "%" differs from "M"/m)
    expect(
      reasons(
        request('bar', [
          row({ label: 'A', value: 1, period: '2023' }),
          row({ label: 'B', value: 2, period: '2024' }),
        ]),
      ),
    ).toMatch(/^1 period "2024" differs from "2023".*line/m)
  })

  it('line keeps gaps, one series and one unit, and needs times in order', () => {
    const rows = [
      row({ label: 'Sales', period: '2021', value: 1, unit: 'M' }),
      row({ label: 'Sales', period: '2022' }),
      row({ label: 'Sales', period: '2023', value: 3, unit: 'M' }),
    ]
    const ok = parseInfographicRequest(request('line', rows))
    expect(ok.ok && ok.request.rows[1]!.value).toBe(null)
    expect(reasons(request('line', [rows[0], rows[1]]))).toMatch(/at least 2 values/)
    expect(reasons(request('line', [rows[2], rows[0]]))).toMatch(
      /^1 period "2021" is not later than "2023"/m,
    )
    expect(reasons(request('line', [rows[0], row({ ...rows[2], unit: 'K' })]))).toMatch(
      /^1 unit "K" differs/m,
    )
    expect(reasons(request('line', [rows[0], row({ ...rows[2], label: 'Cost' })]))).toMatch(
      /^1 label must be "Sales"/m,
    )
    expect(reasons(request('line', [rows[0], row({ ...rows[2], period: '' })]))).toMatch(
      /^1 period must not be empty/m,
    )
    expect(
      reasons(
        request('line', [
          row({ ...rows[0], period: '2023' }),
          row({ ...rows[2], period: '2023-01' }),
        ]),
      ),
    ).toMatch(/^1 period "2023-01" cannot be ordered after "2023"/m)
    expect(reasons(request('line', [row({ ...rows[0], period: 'early' }), rows[2]]))).toMatch(
      /^0 period "early" has no number/m,
    )
  })

  it('line orders years, quarters and month names', () => {
    const series = (periods: string[]) =>
      request(
        'line',
        periods.map((period, i) => row({ label: 'S', period, value: i, unit: 'u' })),
      )
    expect(parseInfographicRequest(series(['Q4 2022', 'Q1 2023', 'Q2 2023'])).ok).toBe(true)
    expect(parseInfographicRequest(series(['2022년 4분기', '2023년 1분기'])).ok).toBe(true)
    expect(parseInfographicRequest(series(['Nov 2022', 'Dec 2022', 'Jan 2023'])).ok).toBe(true)
    expect(parseInfographicRequest(series(['2023-09', '2023-10', '2023-11'])).ok).toBe(true)
    expect(parseInfographicRequest(series(['1월', '2월', '10월'])).ok).toBe(true)
  })

  it('donut needs non-negative parts of a positive whole without a total row', () => {
    const part = (label: string, value: number | null, unit = '%') => row({ label, value, unit })
    expect(parseInfographicRequest(request('donut', [part('A', 60), part('B', 40)])).ok).toBe(true)
    expect(
      parseInfographicRequest(request('donut', [part('A', 0, 'people'), part('B', 4, 'people')]))
        .ok,
    ).toBe(true)
    expect(reasons(request('donut', [part('A', -1, 'people'), part('B', 4, 'people')]))).toMatch(
      /^0 value must not be negative/m,
    )
    expect(reasons(request('donut', [part('A', 0, 'people'), part('B', 0, 'people')]))).toMatch(
      /total of the parts must be positive/,
    )
    expect(reasons(request('donut', [part('A', 60), part('B', null)]))).toMatch(
      /^1 value is missing/m,
    )
    expect(reasons(request('donut', [part('A', 60), part('B', 30), part('Total', 90)]))).toMatch(
      /^2 .*total/m,
    )
    expect(reasons(request('donut', [part('A', 50), part('B', 40)]))).toMatch(
      /percentages add up to 90, not 100/,
    )
    // rounding of the published shares is tolerated, up to half a unit per part
    expect(
      parseInfographicRequest(request('donut', [part('A', 33), part('B', 33), part('C', 33)])).ok,
    ).toBe(true)
    expect(
      parseInfographicRequest(request('donut', [part('A', 33.3), part('B', 33.3), part('C', 33.3)]))
        .ok,
    ).toBe(true)
    expect(reasons(request('donut', [part('A', 60, 'people'), part('B', 40, 'won')]))).toMatch(
      /^1 unit "won" differs/m,
    )
  })

  it('target is the target then the actual, and the actual may exceed it', () => {
    const t = (label: string, value: number | null, extra: Partial<InfographicRow> = {}) =>
      row({ label, value, unit: 'cases', ...extra })
    expect(
      parseInfographicRequest(request('target', [t('Target', 100), t('Actual', 120)])).ok,
    ).toBe(true)
    expect(parseInfographicRequest(request('target', [t('Target', 100), t('Actual', 0)])).ok).toBe(
      true,
    )
    expect(reasons(request('target', [t('Actual', 80)]))).toMatch(/exactly 2 rows/)
    expect(reasons(request('target', [t('Target', 0), t('Actual', 1)]))).toMatch(
      /^0 the target must be positive/m,
    )
    expect(reasons(request('target', [t('Target', 10), t('Actual', -1)]))).toMatch(
      /^1 the actual must not be negative/m,
    )
    expect(reasons(request('target', [t('Target', 10), t('Actual', null)]))).toMatch(
      /^1 value is missing/m,
    )
    expect(reasons(request('target', [t('Target', 10), t('Actual', 8, { unit: '%' })]))).toMatch(
      /^1 unit "%" differs/m,
    )
    expect(
      reasons(
        request('target', [
          t('Target', 10, { period: '2024' }),
          t('Actual', 8, { period: '2023' }),
        ]),
      ),
    ).toMatch(/^1 period "2023" differs/m)
  })
})

describe('formatInfographicProblems', () => {
  it('writes one line per problem with the zero-based row index', () => {
    expect(
      formatInfographicProblems([
        { row: null, reason: 'The title is empty.' },
        { row: 2, reason: 'The value is missing.' },
      ]),
    ).toBe('- request: The title is empty.\n- rows[2]: The value is missing.')
  })
})
