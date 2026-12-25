import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import {
  applyPageFit,
  detectReadingUnits,
  inspectPageFit,
  isAttachStart,
  isClosingMark,
  isTableCaptionLine,
  isTableIntroLine,
  isUnitLine,
  itemMarkRank,
  resolvePageFitProfile,
} from '../studio-plugin/pagefit.mjs'

const require = createRequire(import.meta.url)
const BLANK = join(__dirname, '..', 'src', 'renderer', 'assets', 'blank.hwp')

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

function openBlank(): HwpDocument {
  return new HwpDocument(readFileSync(BLANK))
}

function appendPara(doc: HwpDocument, text: string): number {
  const count = doc.getParagraphCount(0)
  const prev = count - 1
  if (prev === 0 && doc.getParagraphLength(0, 0) === 0) {
    if (text.length > 0) doc.insertText(0, 0, 0, text)
    return 0
  }
  doc.splitParagraph(0, prev, doc.getLogicalLength(0, prev))
  const next = doc.getParagraphCount(0) - 1
  if (text.length > 0) doc.insertText(0, next, 0, text)
  return next
}

describe('pagefit pure rules', () => {
  it('resolves built-in profiles and rejects unknown names', () => {
    expect(resolvePageFitProfile('minimal').targetFillPercent).toBe(80)
    expect(resolvePageFitProfile('readable').splitGapMm).toBe(40)
    expect(resolvePageFitProfile('gongmun').splitGapMm).toBe(35)
    expect(resolvePageFitProfile('gongmun', { adjustTracking: false }).adjustShortLastLine).toBe(
      false,
    )
    expect(() => resolvePageFitProfile('unknown' as never)).toThrow(/unknown pagefit profile/)
  })

  it('recognises Korean reading-unit cues', () => {
    expect(isTableCaptionLine('<표 1> 세부 추진 일정')).toBe(true)
    expect(isTableCaptionLine('표 2. 예산 현황')).toBe(true)
    expect(isTableIntroLine('세부 내역은 아래 표와 같습니다.')).toBe(true)
    expect(isTableIntroLine('추진 일정:')).toBe(true)
    expect(isUnitLine('(단위: 천원)')).toBe(true)
    expect(isAttachStart('붙임  1. 추진 계획 1부.')).toBe(true)
    expect(isClosingMark('  끝.')).toBe(true)
    expect(itemMarkRank('□ 추진 배경')).toEqual({ family: 'sym', rank: 0 })
    expect(itemMarkRank('○ 세부 사항')).toEqual({ family: 'sym', rank: 1 })
    expect(itemMarkRank('Ⅰ. 총괄')).toEqual({ family: 'ord', rank: 0 })
    expect(itemMarkRank('1. 개요')).toEqual({ family: 'ord', rank: 1 })
    expect(itemMarkRank('가. 목적')).toEqual({ family: 'ord', rank: 2 })
  })

  it('detects table+caption+intro+note, heading+body, and attach~closing reading units', () => {
    const paras = [
      { text: '1. 추진 현황', headType: 'Outline', fontSizeHu: 1400, bold: true, lineCount: 1 },
      { text: '세부 일정은 아래 표와 같습니다.', fontSizeHu: 1000, lineCount: 1 },
      { text: '<표 1> 일정표', fontSizeHu: 1000, lineCount: 1 },
      { text: '(단위: 백만원)', fontSizeHu: 900, lineCount: 1 },
      { text: '', hasTable: true, fontSizeHu: 1000, lineCount: 1 },
      { text: '※ 일정은 사정에 따라 변경될 수 있음.', fontSizeHu: 900, lineCount: 1 },
      { text: '붙임  1. 세부 계획서 1부.', fontSizeHu: 1000, lineCount: 1 },
      { text: '      2. 참고 자료 1부.  끝.', fontSizeHu: 1000, lineCount: 1 },
    ]
    const units = detectReadingUnits(paras, 1000)
    expect(units.some((u) => u.kind === 'heading' && u.startIdx === 0 && u.endIdx === 1)).toBe(true)
    expect(units.some((u) => u.kind === 'table' && u.startIdx === 1 && u.endIdx === 5)).toBe(true)
    expect(units.some((u) => u.kind === 'attach' && u.startIdx === 6 && u.endIdx === 7)).toBe(true)
  })
})

describe('pagefit on real rhwp documents', () => {
  it('sets keepWithNext on headings, widowOrphan on multi-line body, and fixes keep-chain breaks', () => {
    const doc = openBlank()
    try {
      const h = appendPara(doc, '1. 사업 추진 개요')
      doc.applyCharFormat(
        0,
        h,
        0,
        doc.getParagraphLength(0, h),
        JSON.stringify({ bold: true, fontSize: 1400 }),
      )

      const body = appendPara(
        doc,
        '본 사업은 지역 사회의 교육 환경을 개선하고 학생들의 학습 기회를 넓히기 위하여 여러 기관이 협력하여 추진하는 중장기 지원 계획의 일환으로 마련되었습니다. 모든 참여 기관은 상호 긴밀하게 소통하며 일정을 준수합니다.',
      )
      const pAfter = appendPara(doc, '2. 다음 장 시작 문단')
      // Simulate a broken chain: heading keeps with body, and pageBreakBefore sits after body
      doc.applyParaFormat(0, h, JSON.stringify({ keepWithNext: true }))
      doc.applyParaFormat(0, body, JSON.stringify({ keepWithNext: true }))
      doc.applyParaFormat(0, pAfter, JSON.stringify({ pageBreakBefore: true }))

      const before = inspectPageFit(doc, { profile: 'readable' })
      expect(before.issues.some((i) => i.kind === 'break_chain_conflict')).toBe(true)

      const result = applyPageFit(doc, { profile: 'readable' })
      expect(result.dryRun).toBe(false)
      expect(result.applied.some((a) => a.kind === 'widow_orphan')).toBe(true)
      expect(result.applied.some((a) => a.kind === 'move_break_to_chain_start')).toBe(true)

      const hProps = JSON.parse(doc.getParaPropertiesAt(0, h))
      const bodyProps = JSON.parse(doc.getParaPropertiesAt(0, body))
      const afterProps = JSON.parse(doc.getParaPropertiesAt(0, pAfter))
      expect(hProps.keepWithNext).toBe(true)
      expect(bodyProps.widowOrphan).toBe(true)
      expect(afterProps.pageBreakBefore).toBe(false)

      // Both HWP and HWPX round-trip cleanly after pagefit
      for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
        const reopened = new HwpDocument(bytes)
        expect(reopened.pageCount()).toBe(doc.pageCount())
        reopened.free()
      }
    } finally {
      doc.free()
    }
  })

  it('enables keepWithAnchor on a whole block table and migrates bottom-border spacing', () => {
    const doc = openBlank()
    try {
      const title = appendPara(doc, '추진 일정 안내')
      doc.applyParaFormat(
        0,
        title,
        JSON.stringify({
          borderBottom: { type: 1, width: 5, color: '#333333' },
          spacingAfter: 1600, // 8pt
        }),
      )
      const next = appendPara(doc, '아래 표는 월별 세부 일정을 정리한 것입니다.')
      const tblPara = appendPara(doc, '')
      doc.pasteHtml(
        0,
        tblPara,
        0,
        '<table><tr><td><b>구분</b></td><td><b>내용</b></td></tr><tr><td>1월</td><td>착수</td></tr><tr><td>2월</td><td>진행</td></tr></table>',
      )
      doc.setTableProperties(
        0,
        tblPara,
        0,
        JSON.stringify({ treatAsChar: false, pageBreak: 0, keepWithAnchor: false }),
      )

      const before = inspectPageFit(doc, { profile: 'gongmun' })
      expect(before.issues.some((i) => i.kind === 'bottom_border_gap')).toBe(true)
      expect(before.issues.some((i) => i.kind === 'table_order_risk')).toBe(true)

      const res = applyPageFit(doc, { profile: 'gongmun' })
      expect(res.applied.some((a) => a.kind === 'bottom_border_gap')).toBe(true)
      expect(res.applied.some((a) => a.kind === 'hold_whole_table')).toBe(true)

      const titleAfter = JSON.parse(doc.getParaPropertiesAt(0, title))
      const nextAfter = JSON.parse(doc.getParaPropertiesAt(0, next))
      const tblAfter = JSON.parse(doc.getTableProperties(0, tblPara, 0))
      expect(titleAfter.spacingAfter).toBe(0)
      expect(nextAfter.spacingBefore).toBeGreaterThan(0)
      expect(tblAfter.keepWithAnchor).toBe(true)
    } finally {
      doc.free()
    }
  })

  it('enables repeatHeader and converts overflowing inline tables on multi-page tables', () => {
    const doc = openBlank()
    try {
      appendPara(doc, '1. 상세 항목 목록')
      const tblPara = appendPara(doc, '')
      let rowsHtml = '<tr><td><b>번호</b></td><td><b>항목</b></td></tr>'
      for (let r = 1; r <= 38; r++) {
        rowsHtml += `<tr><td>${r}</td><td>행정문서 품질 점검 항목 제${r}호 세부 기준 확인</td></tr>`
      }
      doc.pasteHtml(0, tblPara, 0, `<table>${rowsHtml}</table>`)
      doc.setTableProperties(0, tblPara, 0, JSON.stringify({ pageBreak: 1, repeatHeader: false }))

      const before = inspectPageFit(doc, { profile: 'readable' })
      expect(before.issues.some((i) => i.kind === 'unrepeated_header')).toBe(true)

      const res = applyPageFit(doc, { profile: 'readable' })
      expect(res.applied.some((a) => a.kind === 'repeat_table_header')).toBe(true)

      const tblAfter = JSON.parse(doc.getTableProperties(0, tblPara, 0))
      expect(tblAfter.repeatHeader).toBe(true)
      expect(tblAfter.treatAsChar).toBe(false)
      expect(tblAfter.pageBreak).toBe(1)
      const cell0 = JSON.parse(doc.getCellProperties(0, tblPara, 0, 0))
      expect(cell0.isHeader).toBe(true)
    } finally {
      doc.free()
    }
  })

  it('dryRun does not mutate the document', () => {
    const doc = openBlank()
    try {
      const h = appendPara(doc, '제목입니다')
      doc.applyCharFormat(
        0,
        h,
        0,
        doc.getParagraphLength(0, h),
        JSON.stringify({ bold: true, fontSize: 1600 }),
      )
      const before = doc.getParaPropertiesAt(0, h)
      const res = applyPageFit(doc, { profile: 'readable', dryRun: true })
      expect(res.dryRun).toBe(true)
      expect(res.applied).toEqual([])
      expect(doc.getParaPropertiesAt(0, h)).toBe(before)
    } finally {
      doc.free()
    }
  })
})
