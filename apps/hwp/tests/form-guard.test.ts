import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { checkFormGuard, snapshotFormStructure } from '../studio-plugin/form-guard.mjs'
import { tablesOf } from '../studio-plugin/agent-plugin.mjs'

const require = createRequire(import.meta.url)
const BLANK = join(__dirname, '..', 'src', 'renderer', 'assets', 'blank.hwp')

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

// Adapter matching agent-plugin's cellAt & gridOf signatures
function makeHelpers() {
  const cellAt = (tablePath: { controlIndex: number }[], cellIndex: number, cellParaIndex = 0) => [
    ...tablePath.slice(0, -1),
    { controlIndex: tablePath[tablePath.length - 1].controlIndex, cellIndex, cellParaIndex },
  ]
  const gridOf = (
    doc: HwpDocument,
    table: { sec: number; para: number; cells: number; path: { controlIndex: number }[] },
  ) => {
    const out = []
    for (let cell = 0; cell < table.cells; cell++) {
      const info = JSON.parse(
        doc.getCellInfoByPath(table.sec, table.para, JSON.stringify(cellAt(table.path, cell, 0))),
      ) as { row: number; col: number; rowSpan?: number; colSpan?: number }
      out.push({
        cell,
        row: info.row,
        col: info.col,
        rowSpan: info.rowSpan || 1,
        colSpan: info.colSpan || 1,
      })
    }
    return out
  }
  return { tablesOf, gridOf, cellAt }
}

describe('form-guard', () => {
  it('detects leftover placeholders and forbidden strings in body and table cells', () => {
    const doc = new HwpDocument(readFileSync(BLANK))
    try {
      doc.insertText(0, 0, 0, '○○ 기관 신청서 (예시)')
      doc.splitParagraph(0, 0, doc.getLogicalLength(0, 0))
      doc.pasteHtml(
        0,
        1,
        0,
        '<table><tr><td>성명</td><td>홍길동</td></tr><tr><td>연도</td><td>2025년 구기관명</td></tr></table>',
      )

      const helpers = makeHelpers()
      const baseline = snapshotFormStructure(doc, helpers.tablesOf, helpers.gridOf)
      expect(baseline.tableCount).toBe(1)
      expect(baseline.tables[0].rows).toBe(2)
      expect(baseline.tables[0].cols).toBe(2)

      const report = checkFormGuard(doc, helpers, {
        baseline,
        forbidWords: ['구기관명'],
        checkPlaceholders: true,
      })
      expect(report.ok).toBe(false)
      expect(report.structureOk).toBe(true)
      expect(
        report.residues.some(
          (r: { where: string; token: string }) => r.where === 'body' && r.token === '○○',
        ),
      ).toBe(true)
      expect(
        report.residues.some(
          (r: { where: string; token: string }) => r.where === 'body' && r.token === '(예시)',
        ),
      ).toBe(true)
      expect(
        report.residues.some(
          (r: { where: string; token: string }) => r.where === 'cell' && r.token === '홍길동',
        ),
      ).toBe(true)
      expect(
        report.residues.some(
          (r: { where: string; token: string }) => r.where === 'cell' && r.token === '구기관명',
        ),
      ).toBe(true)

      // Detect table dimension drift if a row is added relative to baseline
      doc.insertTableRow(0, 1, 0, 1, true)
      const afterRowAdd = checkFormGuard(doc, helpers, { baseline, checkPlaceholders: false })
      expect(afterRowAdd.structureOk).toBe(false)
      expect(afterRowAdd.structureDiffs[0]).toMatchObject({
        kind: 'table_dimensions_changed',
        table: 1,
        before: '2x2',
        after: '3x2',
      })
    } finally {
      doc.free()
    }
  })

  it('passes cleanly when no placeholders or forbidden words remain', () => {
    const doc = new HwpDocument(readFileSync(BLANK))
    try {
      doc.insertText(0, 0, 0, '가람시 교육 지원 신청서')
      const report = checkFormGuard(doc, makeHelpers(), {
        forbidWords: ['구기관명'],
        checkPlaceholders: true,
      })
      expect(report.ok).toBe(true)
      expect(report.residueCount).toBe(0)
    } finally {
      doc.free()
    }
  })
})
