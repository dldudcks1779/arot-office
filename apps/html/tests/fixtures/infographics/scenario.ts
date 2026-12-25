/**
 * The material, model writes and expected figures behind the infographic
 * output fixtures: a presentation, a report and a dashboard that hold the 12
 * kinds between them. `infographic-output.test.ts` runs these writes through
 * the HTML editor's real write path and compares the result with the
 * committed `*.html` next to this file (UPDATE_INFOGRAPHIC_FIXTURES=1 writes
 * them again). The same data drives the manual check in the built app, so
 * this file holds data only: no runtime import.
 */
import type { InfographicRequest, InfographicRow } from '@genoffice/pipelines/infographics'

export type FixtureDoc = 'presentation' | 'report' | 'dashboard'

/** A file the AI reads with read_attachment: named on the figure's source line. */
export interface FixtureAttachment {
  name: string
  text: string
}

export interface DiagramExpectation {
  /** texts the drawing shows (whitespace ignored, so a text may wrap anywhere) */
  drawing: string[]
  /** the description list under the drawing, item by item */
  items: string[]
  /** the visible source line; null when the figure names none */
  source: string | null
}

export interface DiagramCase {
  id: string
  request: InfographicRequest
  expect: DiagramExpectation
}

/** One write of the model: the HTML holds `{{viz:<id>}}` where a marker goes. */
export type FixtureWrite =
  | { tool: 'write_page'; html: string }
  | { tool: 'write_document'; html: string }
  | { tool: 'apply_ops'; ops: Array<{ op: 'str_replace'; old: string; new: string }> }

export interface FixtureScenario {
  doc: FixtureDoc
  /** what the person typed; it is material too, and carries no name */
  user: string
  attachments: FixtureAttachment[]
  /** the open document before the AI writes ('' for a new one) */
  initial: string
  writes: FixtureWrite[]
  /** the diagrams in the order they appear in the finished page */
  diagrams: DiagramCase[]
  /** diagrams with made-up data: the person agreed to them on the example card */
  samples: string[]
}

function row(fields: Partial<InfographicRow>): InfographicRow {
  return { label: '', text: '', value: null, unit: '', period: '', evidence: '', ...fields }
}

// ── presentation: steps, cycle, compare, timeline (Korean, written by the model) ──

const PLAN = '출시 계획서.txt'
const PLAN_TEXT = [
  '출시 절차',
  '첫째, 요구사항 정리: 현장 교사·학부모·학생 대표를 만나 꼭 필요한 기능을 확정한다.',
  '둘째, 화면 설계와 접근성 검토 (Accessibility review for low-vision users): 큰 글씨 모드와 고대비 색을 포함한 시안을 만든다.',
  '셋째, 개발과 내부 시험: 기능을 만들고 팀 안에서 먼저 써 본다.',
  '넷째, 공개: 누리집과 앱 장터에 같은 날 올린다.',
  '',
  '개선 주기',
  '개선은 의견 수집, 원인 분석, 수정 배포, 효과 확인 순서로 진행하며 효과 확인이 끝나면 다시 의견 수집으로 돌아가 반복한다.',
  '',
  '추진 일정',
  '2026년 3월: 기획 착수 — 운영위원회 첫 회의',
  '2026년 6월: 시범 운영 (Pilot in 12 schools)',
  '2026년 9월: 정식 공개',
].join('\n')

const PRESENTATION_USER =
  '첨부한 계획서로 출시 발표 자료를 만들어 줘. 요금제 비교도 넣어 줘: 기본형 <Basic>의 가격은 무료이고 고급형 "Pro" & Plus의 가격은 월 9,900원이다. 저장 공간은 기본형 <Basic> 5GB, 고급형 "Pro" & Plus 100GB이다.'

const CYCLE_EVIDENCE =
  '개선은 의견 수집, 원인 분석, 수정 배포, 효과 확인 순서로 진행하며 효과 확인이 끝나면 다시 의견 수집으로 돌아가 반복한다.'

const PRESENTATION_DIAGRAMS: DiagramCase[] = [
  {
    id: 'pres-steps',
    request: {
      kind: 'steps',
      title: '출시 절차',
      sample: false,
      rows: [
        row({
          label: '요구사항 정리',
          text: '현장 교사·학부모·학생 대표를 만나 꼭 필요한 기능을 확정한다',
          evidence: '요구사항 정리: 현장 교사·학부모·학생 대표를 만나 꼭 필요한 기능을 확정한다.',
        }),
        row({
          label: '화면 설계와 접근성 검토 (Accessibility review for low-vision users)',
          text: '큰 글씨 모드와 고대비 색을 포함한 시안을 만든다',
          evidence:
            '화면 설계와 접근성 검토 (Accessibility review for low-vision users): 큰 글씨 모드와 고대비 색을 포함한 시안을 만든다.',
        }),
        row({
          label: '개발과 내부 시험',
          text: '기능을 만들고 팀 안에서 먼저 써 본다',
          evidence: '개발과 내부 시험: 기능을 만들고 팀 안에서 먼저 써 본다.',
        }),
        row({
          label: '공개',
          text: '누리집과 앱 장터에 같은 날 올린다',
          evidence: '공개: 누리집과 앱 장터에 같은 날 올린다.',
        }),
      ],
    },
    expect: {
      drawing: [
        '1',
        '요구사항 정리',
        '화면 설계와 접근성 검토 (Accessibility review for low-vision users)',
        '4',
        '누리집과 앱 장터에 같은 날 올린다',
      ],
      items: [
        '요구사항 정리 — 현장 교사·학부모·학생 대표를 만나 꼭 필요한 기능을 확정한다',
        '화면 설계와 접근성 검토 (Accessibility review for low-vision users) — 큰 글씨 모드와 고대비 색을 포함한 시안을 만든다',
        '개발과 내부 시험 — 기능을 만들고 팀 안에서 먼저 써 본다',
        '공개 — 누리집과 앱 장터에 같은 날 올린다',
      ],
      source: `출처: ${PLAN}`,
    },
  },
  {
    id: 'pres-cycle',
    request: {
      kind: 'cycle',
      title: '개선 주기',
      sample: false,
      rows: ['의견 수집', '원인 분석', '수정 배포', '효과 확인'].map((label) =>
        row({ label, evidence: CYCLE_EVIDENCE }),
      ),
    },
    expect: {
      drawing: ['의견 수집', '원인 분석', '수정 배포', '효과 확인', '↻ 처음 단계로 돌아감 (4 → 1)'],
      items: ['의견 수집', '원인 분석', '수정 배포', '효과 확인'],
      source: `출처: ${PLAN}`,
    },
  },
  {
    id: 'pres-compare',
    request: {
      kind: 'compare',
      title: '요금제 비교: 기본형 <Basic> vs "Pro" & Plus',
      sample: false,
      rows: [
        row({
          label: '기본형 <Basic>',
          text: '가격: 무료',
          evidence: '기본형 <Basic>의 가격은 무료',
        }),
        row({
          label: '고급형 "Pro" & Plus',
          text: '가격: 월 9,900원',
          evidence: '고급형 "Pro" & Plus의 가격은 월 9,900원',
        }),
        row({
          label: '기본형 <Basic>',
          text: '저장 공간:',
          value: 5,
          unit: 'GB',
          evidence: '기본형 <Basic> 5GB',
        }),
        row({
          label: '고급형 "Pro" & Plus',
          text: '저장 공간:',
          value: 100,
          unit: 'GB',
          evidence: '고급형 "Pro" & Plus 100GB',
        }),
      ],
    },
    expect: {
      drawing: [
        '기본형 <Basic>',
        '고급형 "Pro" & Plus',
        '가격',
        '무료',
        '월 9,900원',
        '저장 공간',
        '5GB',
        '100GB',
      ],
      items: [
        '가격 — 기본형 <Basic>: 무료; 고급형 "Pro" & Plus: 월 9,900원',
        '저장 공간 — 기본형 <Basic>: 5 GB; 고급형 "Pro" & Plus: 100 GB',
      ],
      // the person's own message carries no name
      source: null,
    },
  },
  {
    id: 'pres-timeline',
    request: {
      kind: 'timeline',
      title: '추진 일정',
      sample: false,
      rows: [
        row({
          period: '2026년 3월',
          label: '기획 착수',
          text: '운영위원회 첫 회의',
          evidence: '2026년 3월: 기획 착수 — 운영위원회 첫 회의',
        }),
        row({
          period: '2026년 6월',
          text: '시범 운영 (Pilot in 12 schools)',
          evidence: '2026년 6월: 시범 운영 (Pilot in 12 schools)',
        }),
        row({ period: '2026년 9월', text: '정식 공개', evidence: '2026년 9월: 정식 공개' }),
      ],
    },
    expect: {
      drawing: ['2026년 3월', '기획 착수', '2026년 6월', 'Pilot in 12 schools', '2026년 9월'],
      items: [
        '2026년 3월: 기획 착수 — 운영위원회 첫 회의',
        '2026년 6월: 시범 운영 (Pilot in 12 schools)',
        '2026년 9월: 정식 공개',
      ],
      source: `출처: ${PLAN}`,
    },
  },
]

const PRESENTATION_PAGE = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>새 학습 서비스 출시 발표</title>
<style>
:root { --brief-primary: #2b5d8a; --brief-accent: #c2410c; --brief-text: #1f2933; --brief-bg: #ffffff; --brief-surface: #f1f5f9; --brief-font-body: "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; }
body { margin: 0; font-family: var(--brief-font-body); color: var(--brief-text); background: var(--brief-bg); }
section.slide { min-height: 100vh; box-sizing: border-box; padding: 4vh 6vw; display: flex; flex-direction: column; justify-content: center; }
section.slide + section.slide { border-top: 1px solid var(--brief-surface); }
h1 { font-size: 2.4em; margin: 0 0 .4em; }
h2 { font-size: 1.6em; margin: 0 0 .6em; }
</style>
</head>
<body>
<section class="slide"><h1>새 학습 서비스 출시 계획</h1><p>출시 절차, 개선 주기, 요금제, 일정을 한 번에 봅니다.</p></section>
<section class="slide"><h2>출시 절차</h2>
{{viz:pres-steps}}
</section>
<section class="slide"><h2>개선은 계속 돕니다</h2>
{{viz:pres-cycle}}
</section>
<section class="slide"><h2>요금제 비교</h2>
{{viz:pres-compare}}
</section>
<section class="slide"><h2>추진 일정</h2>
{{viz:pres-timeline}}
</section>
</body>
</html>
`

// ── report: bar ×2, line, donut, target, pyramid (Korean, edits of an open document) ──

const OPS = '2025 운영 자료.txt'
const OPS_TEXT = [
  '분기별 신규 가입자: 1분기 1,200명, 2분기 1,350명, 3분기 980명, 4분기 1,510명.',
  '월별 방문자: 1월 방문자 4.2만 명, 2월 방문자 4.7만 명, 3월 방문자 자료 없음(집계 오류), 4월 방문자 5.5만 명, 5월 방문자 6.1만 명.',
  '예산 구성: 인건비 4.5억 원, 운영비 3억 원, 시설비 2.5억 원, 예비비 0억 원.',
  '연간 목표 가입자 4,000명 대비 연간 실적 가입자 5,040명으로 목표를 넘었다.',
  '지원 체계는 위에서부터 전략 위원회, 지역 거점 센터, 학교 담당자, 현장 교사 순서로 이루어진다.',
].join('\n')

const REPORT_USER =
  '보고서의 각 절에 알맞은 도해를 넣어 줘. 지역별 증감은 표를 쓰고, 나머지는 첨부 자료를 써.'

/** a value the document holds but withholds from the AI */
export const REPORT_WITHHELD = '<p data-gx-redact="비공개 지역">강원 7.7억 원</p>'

const REPORT_INITIAL = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>2025 사업 보고서</title>
<style>
:root { --brief-primary: #1f5f8b; --brief-accent: #b4441c; --brief-font-body: "Malgun Gothic", sans-serif; }
body { font-family: var(--brief-font-body); max-width: 760px; margin: 2em auto; padding: 0 1em; line-height: 1.6; }
table { border-collapse: collapse; }
td, th { border: 1px solid #cbd5e1; padding: .3em .6em; }
</style>
</head>
<body>
<h1>2025 사업 보고서</h1>
<h2>1. 지역별 영업이익 증감</h2>
<table>
<tr><th>지역</th><th>증감</th></tr>
<tr><td>서울·수도권</td><td>12.5억 원</td></tr>
<tr><td>부산·울산·경남 동남권 광역 협력 지역</td><td>-3.2억 원</td></tr>
<tr><td>제주</td><td>0억 원</td></tr>
</table>
${REPORT_WITHHELD}
<p>표의 증감을 도해로 보인다.</p>
<h2>2. 가입자와 방문자</h2>
<p>가입자는 분기마다, 방문자는 달마다 집계했다.</p>
<h2>3. 예산과 목표</h2>
<p>예산 구성과 연간 가입자 목표 달성 정도.</p>
<h2>4. 지원 체계</h2>
<p>지원은 네 단계로 이루어진다.</p>
</body>
</html>
`

const REPORT_DIAGRAMS: DiagramCase[] = [
  {
    id: 'report-bar-region',
    request: {
      kind: 'bar',
      title: '지역별 영업이익 증감',
      sample: false,
      rows: [
        row({
          label: '서울·수도권',
          value: 12.5,
          unit: '억 원',
          evidence: '서울·수도권 12.5억 원',
        }),
        row({
          label: '부산·울산·경남 동남권 광역 협력 지역',
          value: -3.2,
          unit: '억 원',
          evidence: '부산·울산·경남 동남권 광역 협력 지역 -3.2억 원',
        }),
        row({ label: '제주', value: 0, unit: '억 원', evidence: '제주 0억 원' }),
      ],
    },
    expect: {
      drawing: [
        '서울·수도권',
        '12.5억 원',
        '부산·울산·경남 동남권 광역 협력 지역',
        '-3.2억 원',
        '제주',
        '0억 원',
      ],
      items: [
        '서울·수도권: 12.5억 원',
        '부산·울산·경남 동남권 광역 협력 지역: -3.2억 원',
        '제주: 0억 원',
      ],
      // the open document is material without a name
      source: null,
    },
  },
  {
    id: 'report-bar-quarters',
    request: {
      kind: 'bar',
      title: '분기별 신규 가입자',
      sample: false,
      rows: [
        ['1분기', 1200, '1분기 1,200명'],
        ['2분기', 1350, '2분기 1,350명'],
        ['3분기', 980, '3분기 980명'],
        ['4분기', 1510, '4분기 1,510명'],
      ].map(([label, value, evidence]) =>
        row({
          label: label as string,
          value: value as number,
          unit: '명',
          evidence: evidence as string,
        }),
      ),
    },
    expect: {
      drawing: ['1분기', '1,200명', '2분기', '1,350명', '3분기', '980명', '4분기', '1,510명'],
      items: ['1분기: 1,200명', '2분기: 1,350명', '3분기: 980명', '4분기: 1,510명'],
      source: `출처: ${OPS}`,
    },
  },
  {
    id: 'report-line',
    request: {
      kind: 'line',
      title: '월별 방문자',
      sample: false,
      rows: [
        row({
          label: '방문자',
          period: '1월',
          value: 4.2,
          unit: '만 명',
          evidence: '1월 방문자 4.2만 명',
        }),
        row({
          label: '방문자',
          period: '2월',
          value: 4.7,
          unit: '만 명',
          evidence: '2월 방문자 4.7만 명',
        }),
        row({ label: '방문자', period: '3월', evidence: '3월 방문자 자료 없음' }),
        row({
          label: '방문자',
          period: '4월',
          value: 5.5,
          unit: '만 명',
          evidence: '4월 방문자 5.5만 명',
        }),
        row({
          label: '방문자',
          period: '5월',
          value: 6.1,
          unit: '만 명',
          evidence: '5월 방문자 6.1만 명',
        }),
      ],
    },
    expect: {
      drawing: ['방문자 (만 명)', '1월', '4.2', '3월', '자료 없음', '5월', '6.1'],
      items: ['1월: 4.2만 명', '2월: 4.7만 명', '3월: 자료 없음', '4월: 5.5만 명', '5월: 6.1만 명'],
      source: `출처: ${OPS}`,
    },
  },
  {
    id: 'report-donut',
    request: {
      kind: 'donut',
      title: '예산 구성',
      sample: false,
      rows: [
        ['인건비', 4.5, '인건비 4.5억 원'],
        ['운영비', 3, '운영비 3억 원'],
        ['시설비', 2.5, '시설비 2.5억 원'],
        ['예비비', 0, '예비비 0억 원'],
      ].map(([label, value, evidence]) =>
        row({
          label: label as string,
          value: value as number,
          unit: '억 원',
          evidence: evidence as string,
        }),
      ),
    },
    expect: {
      drawing: ['합계', '10억 원', '인건비', '4.5억 원 (45%)', '예비비', '0억 원 (0%)'],
      items: [
        '인건비: 4.5억 원 (45%)',
        '운영비: 3억 원 (30%)',
        '시설비: 2.5억 원 (25%)',
        '예비비: 0억 원 (0%)',
      ],
      source: `출처: ${OPS}`,
    },
  },
  {
    id: 'report-target',
    request: {
      kind: 'target',
      title: '연간 가입자 목표 대비 실적',
      sample: false,
      rows: [
        row({
          label: '연간 목표 가입자',
          value: 4000,
          unit: '명',
          evidence: '연간 목표 가입자 4,000명',
        }),
        row({
          label: '연간 실적 가입자',
          value: 5040,
          unit: '명',
          evidence: '연간 실적 가입자 5,040명',
        }),
      ],
    },
    expect: {
      drawing: [
        '달성률: 126%',
        '연간 목표 가입자: 4,000명',
        '연간 실적 가입자: 5,040명',
        '목표 초과: +1,040명',
      ],
      items: [
        '연간 목표 가입자: 4,000명',
        '연간 실적 가입자: 5,040명',
        '달성률: 126%',
        '목표 초과: +1,040명',
      ],
      source: `출처: ${OPS}`,
    },
  },
  {
    id: 'report-pyramid',
    request: {
      kind: 'pyramid',
      title: '지원 체계',
      sample: false,
      rows: ['전략 위원회', '지역 거점 센터', '학교 담당자', '현장 교사'].map((label) =>
        row({
          label,
          evidence:
            '지원 체계는 위에서부터 전략 위원회, 지역 거점 센터, 학교 담당자, 현장 교사 순서로 이루어진다.',
        }),
      ),
    },
    expect: {
      drawing: [
        '전략 위원회',
        '지역 거점 센터',
        '학교 담당자',
        '현장 교사',
        '층의 너비는 순서만 나타내며 양이 아닙니다',
      ],
      items: ['전략 위원회', '지역 거점 센터', '학교 담당자', '현장 교사'],
      source: `출처: ${OPS}`,
    },
  },
]

// ── dashboard: kpi, matrix, radial and an example chart (English, a new page) ──

const NOTES = 'q3-review-notes.txt'
const NOTES_TEXT = [
  'Q3 2025 headline figures',
  'Active users: 12,480 users (Q3 2025)',
  'Churn rate: 2.4% (Q3 2025)',
  'Open critical tickets: 0 (Q3 2025)',
  'Net cash flow: -3,500 EUR (Q3 2025)',
  '',
  'Prioritisation grid',
  'The horizontal axis runs from Low effort to High effort; the vertical axis runs from Low impact to High impact.',
  'Quick wins (top left) go first.',
  'Major projects (top right) are planned for next term.',
  'Fill-ins (bottom left) wait for spare time.',
  'Thankless tasks (bottom right) are dropped.',
  '',
  'Core value',
  'Everything we build serves one idea, Learning for everyone, supported by Access, Quality, Inclusion & equity and Teacher support <24/7>.',
].join('\n')

const DASHBOARD_USER =
  'Make a one-page Q3 dashboard from the attached notes. Also add one example chart of visits by region with made-up numbers, so I can see the layout before the real data comes.'

const CORE_EVIDENCE =
  'Everything we build serves one idea, Learning for everyone, supported by Access, Quality, Inclusion & equity and Teacher support <24/7>.'

const DASHBOARD_DIAGRAMS: DiagramCase[] = [
  {
    id: 'dash-kpi',
    request: {
      kind: 'kpi',
      title: 'Q3 2025 at a glance',
      sample: false,
      rows: [
        row({
          label: 'Active users',
          value: 12480,
          unit: 'users',
          period: 'Q3 2025',
          text: 'People who opened the service at least once in the quarter',
          evidence: 'Active users: 12,480 users (Q3 2025)',
        }),
        row({
          label: 'Churn rate',
          value: 2.4,
          unit: '%',
          period: 'Q3 2025',
          evidence: 'Churn rate: 2.4% (Q3 2025)',
        }),
        row({
          label: 'Open critical tickets',
          value: 0,
          period: 'Q3 2025',
          evidence: 'Open critical tickets: 0 (Q3 2025)',
        }),
        row({
          label: 'Net cash flow',
          value: -3500,
          unit: 'EUR',
          period: 'Q3 2025',
          evidence: 'Net cash flow: -3,500 EUR (Q3 2025)',
        }),
      ],
    },
    expect: {
      drawing: [
        '12,480 users',
        'Active users',
        '2.4%',
        'Churn rate',
        'Open critical tickets',
        '-3,500 EUR',
        'Net cash flow',
        'Q3 2025',
      ],
      items: [
        'Active users: 12,480 users (Q3 2025) — People who opened the service at least once in the quarter',
        'Churn rate: 2.4% (Q3 2025)',
        'Open critical tickets: 0 (Q3 2025)',
        'Net cash flow: -3,500 EUR (Q3 2025)',
      ],
      source: `Source: ${NOTES}`,
    },
  },
  {
    id: 'dash-matrix',
    request: {
      kind: 'matrix',
      title: 'Where the work goes',
      sample: false,
      rows: [
        row({
          label: 'Low effort',
          text: 'High effort',
          evidence: 'The horizontal axis runs from Low effort to High effort',
        }),
        row({
          label: 'Low impact',
          text: 'High impact',
          evidence: 'the vertical axis runs from Low impact to High impact',
        }),
        row({ label: 'Quick wins', text: 'go first', evidence: 'Quick wins (top left) go first.' }),
        row({
          label: 'Major projects',
          text: 'are planned for next term',
          evidence: 'Major projects (top right) are planned for next term.',
        }),
        row({
          label: 'Fill-ins',
          text: 'wait for spare time',
          evidence: 'Fill-ins (bottom left) wait for spare time.',
        }),
        row({
          label: 'Thankless tasks',
          text: 'are dropped',
          evidence: 'Thankless tasks (bottom right) are dropped.',
        }),
      ],
    },
    expect: {
      drawing: [
        'Quick wins',
        'Major projects',
        'Fill-ins',
        'Thankless tasks',
        'Low effort',
        'High effort',
        'Low impact',
        'High impact',
      ],
      items: [
        '← Low effort / High effort →',
        '↓ Low impact / High impact ↑',
        '↖ Quick wins — go first',
        '↗ Major projects — are planned for next term',
        '↙ Fill-ins — wait for spare time',
        '↘ Thankless tasks — are dropped',
      ],
      source: `Source: ${NOTES}`,
    },
  },
  {
    id: 'dash-radial',
    request: {
      kind: 'radial',
      title: 'Learning for everyone & what holds it up',
      sample: false,
      rows: [
        'Learning for everyone',
        'Access',
        'Quality',
        'Inclusion & equity',
        'Teacher support <24/7>',
      ].map((label) => row({ label, evidence: CORE_EVIDENCE })),
    },
    expect: {
      drawing: [
        'Learning for everyone',
        'Access',
        'Quality',
        'Inclusion & equity',
        'Teacher support <24/7>',
      ],
      items: [
        '◎ Learning for everyone',
        'Access',
        'Quality',
        'Inclusion & equity',
        'Teacher support <24/7>',
      ],
      source: `Source: ${NOTES}`,
    },
  },
  {
    id: 'dash-sample',
    request: {
      kind: 'bar',
      title: 'Visits by region',
      sample: true,
      rows: [
        row({ label: 'North', value: 320, unit: 'visits' }),
        row({ label: 'South', value: 210, unit: 'visits' }),
        row({ label: 'West', value: 145, unit: 'visits' }),
      ],
    },
    expect: {
      drawing: ['Example data – not real figures', 'North', '320 visits', 'West', '145 visits'],
      items: ['North: 320 visits', 'South: 210 visits', 'West: 145 visits'],
      source: null,
    },
  },
]

const DASHBOARD_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Q3 dashboard</title>
<style>
:root { --brief-primary: #0f766e; --brief-accent: #b45309; --brief-text: #111827; --brief-bg: #ffffff; --brief-surface: #f0fdfa; --brief-font-body: "Segoe UI", Arial, sans-serif; }
body { font-family: var(--brief-font-body); color: var(--brief-text); max-width: 760px; margin: 2em auto; padding: 0 1em; }
</style>
</head>
<body>
<h1>Q3 2025 dashboard</h1>
<h2>Headline numbers</h2>
{{viz:dash-kpi}}
<h2>Priorities</h2>
{{viz:dash-matrix}}
<h2>Core value</h2>
{{viz:dash-radial}}
<h2>Visits by region</h2>
<p>The real figures arrive next month.</p>
</body>
</html>
`

export const SCENARIOS: Record<FixtureDoc, FixtureScenario> = {
  presentation: {
    doc: 'presentation',
    user: PRESENTATION_USER,
    attachments: [{ name: PLAN, text: PLAN_TEXT }],
    initial: '',
    writes: [{ tool: 'write_page', html: PRESENTATION_PAGE }],
    diagrams: PRESENTATION_DIAGRAMS,
    samples: [],
  },
  report: {
    doc: 'report',
    user: REPORT_USER,
    attachments: [{ name: OPS, text: OPS_TEXT }],
    initial: REPORT_INITIAL,
    writes: [
      {
        tool: 'apply_ops',
        ops: [
          {
            op: 'str_replace',
            old: '<p>표의 증감을 도해로 보인다.</p>',
            new: '<p>표의 증감을 도해로 보인다.</p>\n{{viz:report-bar-region}}',
          },
        ],
      },
      {
        tool: 'apply_ops',
        ops: [
          {
            op: 'str_replace',
            old: '<p>가입자는 분기마다, 방문자는 달마다 집계했다.</p>',
            new: '<p>가입자는 분기마다, 방문자는 달마다 집계했다.</p>\n{{viz:report-bar-quarters}}\n{{viz:report-line}}',
          },
          {
            op: 'str_replace',
            old: '<p>예산 구성과 연간 가입자 목표 달성 정도.</p>',
            new: '<p>예산 구성과 연간 가입자 목표 달성 정도.</p>\n{{viz:report-donut}}\n{{viz:report-target}}',
          },
          {
            op: 'str_replace',
            old: '<p>지원은 네 단계로 이루어진다.</p>',
            new: '<p>지원은 네 단계로 이루어진다.</p>\n{{viz:report-pyramid}}',
          },
        ],
      },
    ],
    diagrams: REPORT_DIAGRAMS,
    samples: [],
  },
  dashboard: {
    doc: 'dashboard',
    user: DASHBOARD_USER,
    attachments: [{ name: NOTES, text: NOTES_TEXT }],
    initial: '',
    writes: [
      { tool: 'write_document', html: DASHBOARD_PAGE },
      {
        tool: 'apply_ops',
        ops: [
          {
            op: 'str_replace',
            old: '<p>The real figures arrive next month.</p>',
            new: '<p>The real figures arrive next month.</p>\n{{viz:dash-sample}}',
          },
        ],
      },
    ],
    diagrams: DASHBOARD_DIAGRAMS,
    samples: ['dash-sample'],
  },
}

/** Every diagram of the three documents by id. */
export const DIAGRAMS: Record<string, DiagramCase> = Object.fromEntries(
  Object.values(SCENARIOS).flatMap((s) => s.diagrams.map((d) => [d.id, d])),
)

/** The output of read_attachment for an attachment, as the model receives it. */
export function attachmentOutput(attachment: FixtureAttachment): string {
  const chars = attachment.text.length
  return `${attachment.name} — ${chars} chars total, this slice 0–${chars} (end)\n\n${attachment.text}`
}
