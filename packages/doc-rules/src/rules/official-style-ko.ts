import type { RuleSet } from '../rule-set'

/**
 * Korean administrative prose and notation rules based on the Ministry of the Interior
 * and Safety (행정안전부) 「2025 행정업무운영 편람」 and Enforcement Rules of the
 * Regulation on Administrative Work Operation and Innovation.
 */
export const OFFICIAL_STYLE_RULES: RuleSet = {
  id: 'official-style-ko',
  version: 2,
  title: '공문 문체·표기 점검 (행정업무운영 편람)',
  source:
    'https://www.mois.go.kr/frt/bbs/type001/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000012&nttId=122878',
  limits: {
    mergedShare: 1 / 3,
    mergedRowSpan: 2,
    blankRun: 5,
  },
  rules: [
    {
      id: 'official.date-notation',
      severity: 'check',
      enabled: true,
      principle: 'official',
      title: '공문 날짜 표기 형식 확인',
      why: '행정업무운영 편람은 날짜를 "2026. 11. 3."처럼 마침표 뒤에 한 칸 띄워 적도록 정합니다.',
    },
    {
      id: 'official.ending-mix',
      severity: 'check',
      enabled: true,
      principle: 'official',
      title: '서술식과 개조식 어미 혼용',
      why: '대외 공문·안내문은 서술식(~합니다/바랍니다), 내부 보고서는 개조식(~함/~임)으로 한 문서의 어투를 통일하는 것이 좋습니다.',
    },
    {
      id: 'official.archaic-wording',
      severity: 'suggestion',
      enabled: true,
      principle: 'official',
      title: '순화 권장 행정 용어·상투어',
      why: '어려운 한자어나 권위적 상투어는 쉬운 우리말로 바꾸면 누구나 뜻을 바로 이해할 수 있습니다.',
    },
    {
      id: 'official.closing-mark',
      severity: 'suggestion',
      enabled: false,
      principle: 'official',
      title: '결문("끝." · "붙임") 표기 확인',
      why: '공문 본문 끝의 "끝."은 마지막 글자에서 2타(한 글자) 띄워 적고, "붙임" 뒤에는 쌍점 없이 2타 띄워 적습니다.',
    },
    {
      id: 'official.date-weekday',
      severity: 'violation',
      enabled: true,
      principle: 'official',
      title: '날짜와 요일이 맞지 않음',
      why: '괄호 안의 요일이 그 날짜의 실제 요일과 다르거나, 달력에 없는 날짜입니다. 받는 사람이 날짜를 잘못 알 수 있습니다.',
    },
    {
      id: 'official.sum-reading',
      severity: 'violation',
      enabled: true,
      principle: 'official',
      title: '금액 숫자와 한글 금액이 다름',
      why: '금액은 숫자 뒤 괄호에 한글로 한 번 더 적습니다(금113,560원(금일십일만삼천오백육십원)). 두 값이 다르면 어느 쪽이 맞는지 알 수 없습니다.',
    },
    {
      id: 'official.budget-sum',
      severity: 'check',
      enabled: true,
      principle: 'official',
      title: '예산표 계산이 맞지 않음',
      why: '수량 × 단가가 금액과 다르거나, 소계·합계가 위 행들의 합과 다릅니다. 단위(원·천원)가 칸마다 다르면 확인이 필요합니다.',
    },
    {
      id: 'official.attachment-list',
      severity: 'check',
      enabled: true,
      principle: 'official',
      title: '붙임 목록과 붙임 쪽이 맞지 않음',
      why: '본문 끝의 붙임 목록과 파일 뒤쪽의 [붙임 n] 쪽은 번호·차례·이름이 같아야 합니다. 목록에만 있는 붙임은 따로 보내는 파일로 봅니다.',
    },
    {
      id: 'official.time-notation',
      severity: 'check',
      enabled: true,
      principle: 'official',
      title: '시각 표기 형식 확인',
      why: '시각은 24시각제로 시와 분을 쌍점(:)으로 구분해 적고, 10시 전은 앞에 0을 붙입니다(오후 2시 30분 → 14:30, 9:30 → 09:30).',
    },
    {
      id: 'official.sum-notation',
      severity: 'check',
      enabled: true,
      principle: 'official',
      title: '금액 숫자에 쉼표 없음',
      why: '금액은 세 자리마다 쉼표를 찍어 적습니다(1500000원 → 1,500,000원).',
    },
    {
      id: 'official.placeholder-left',
      severity: 'check',
      enabled: true,
      principle: 'official',
      title: '채우지 않은 빈자리(○○)',
      why: '○○, △△로 비워 둔 자리가 남아 있습니다. 보내기 전에 실제 값으로 채우거나 지웁니다.',
    },
  ],
}

/**
 * High-precision list of administrative wording pairs from the MOIS plain-language
 * administrative manual. Kept concise and unambiguous to avoid false positives.
 */
export const OFFICIAL_WORDING_PAIRS: readonly {
  pattern: RegExp
  term: string
  plain: string
}[] = [
  { pattern: /금일(?=[은는이가의를에\s.,)]|$)/, term: '금일', plain: '오늘' },
  { pattern: /금번(?=[은는이가의를에\s.,)]|$)/, term: '금번', plain: '이번' },
  { pattern: /익일(?=[은는이가의를에\s.,)]|$)/, term: '익일', plain: '다음 날' },
  { pattern: /상기(?=[의\s])/, term: '상기', plain: '위의' },
  { pattern: /만전을\s*기하/, term: '만전을 기하-', plain: '최선을 다하-' },
  { pattern: /철저를\s*기하/, term: '철저를 기하-', plain: '철저히 하-' },
  { pattern: /적의\s*조치/, term: '적의 조치', plain: '적절한 조치' },
  { pattern: /에\s*의거하여/, term: '~에 의거하여', plain: '~에 따라' },
  { pattern: /확행\s*바랍니다/, term: '확행 바랍니다', plain: '꼭 지켜 주시기 바랍니다' },
  { pattern: /통보\s*바람/, term: '통보 바람', plain: '알려 주시기 바랍니다' },
  { pattern: /엄수할\s*것/, term: '엄수할 것', plain: '꼭 지켜 주시기 바랍니다' },
  { pattern: /시행코자/, term: '시행코자', plain: '시행하고자' },
  { pattern: /우천\s*시/, term: '우천 시', plain: '비가 오면' },
  { pattern: /제반(?=\s)/, term: '제반', plain: '여러' },
  // the humbling '-오-' is not used in official writing; the honorific '-시-' is
  { pattern: /하오니/, term: '하오니', plain: '하니' },
  { pattern: /드리오니/, term: '드리오니', plain: '드리니' },
  { pattern: /바라오니/, term: '바라오니', plain: '바라니' },
  { pattern: /있사오니/, term: '있사오니', plain: '있으니' },
]
