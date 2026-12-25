// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { findInRenderedText } from '../src/renderer/editors/markdownFind'
import { pickFlowMatchIndex, pickHwpStudioMatch } from '../src/renderer/editors/hwpSearchJump'

describe('HWP search jump targeting across body, multiple table cells, and multiple sections', () => {
  it('picks the exact section occurrence in studio page view findMatches results', () => {
    const matches = [
      { id: 's0-body', kind: 'body', sec: 0 },
      { id: 's0-cell-1', kind: 'table', sec: 0 },
      { id: 's0-cell-2', kind: 'table', sec: 0 },
      { id: 's1-body', kind: 'body', sec: 1 },
      { id: 's1-cell-1', kind: 'table', sec: 1 },
      { id: 's1-cell-2', kind: 'table', sec: 1 },
    ]

    expect(
      pickHwpStudioMatch(matches, { section: 0, sectionOccurrence: 2, occurrence: 2 })?.id,
    ).toBe('s0-cell-2')
    expect(
      pickHwpStudioMatch(matches, { section: 1, sectionOccurrence: 1, occurrence: 4 })?.id,
    ).toBe('s1-cell-1')
    expect(
      pickHwpStudioMatch(matches, { section: 1, sectionOccurrence: 2, occurrence: 5 })?.id,
    ).toBe('s1-cell-2')
  })

  it('picks the exact section and cell Range in HWP flow view DOM via data-sec attributes', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <div class="flow-p" data-sec="0" data-para="0"><p>1구역 본문 위약금 첫 항목</p></div>
      <table><tr>
        <td data-sec="0" data-para="1"><div class="flow-p" data-sec="0" data-para="1"><p>1구역 첫째 칸 위약금 10%</p></div></td>
        <td data-sec="0" data-para="1"><div class="flow-p" data-sec="0" data-para="1"><p>1구역 둘째 칸 위약금 20%</p></div></td>
      </tr></table>
      <div class="flow-p" data-sec="1" data-para="0"><p>2구역 본문 위약금 조항</p></div>
      <table><tr>
        <td data-sec="1" data-para="1"><div class="flow-p" data-sec="1" data-para="1"><p>2구역 첫째 칸 위약금 30%</p></div></td>
        <td data-sec="1" data-para="1"><div class="flow-p" data-sec="1" data-para="1"><p>2구역 둘째 칸 위약금 40%</p></div></td>
      </tr></table>
    `

    const ranges = findInRenderedText(root, '위약금')
    expect(ranges).toHaveLength(6)

    const s0Cell2Idx = pickFlowMatchIndex(ranges, {
      section: 0,
      sectionOccurrence: 2,
      occurrence: 2,
    })
    expect(ranges[s0Cell2Idx]?.startContainer.textContent).toContain('1구역 둘째 칸 위약금 20%')

    const s1Cell1Idx = pickFlowMatchIndex(ranges, {
      section: 1,
      sectionOccurrence: 1,
      occurrence: 4,
    })
    expect(ranges[s1Cell1Idx]?.startContainer.textContent).toContain('2구역 첫째 칸 위약금 30%')

    const s1Cell2Idx = pickFlowMatchIndex(ranges, {
      section: 1,
      sectionOccurrence: 2,
      occurrence: 5,
    })
    expect(ranges[s1Cell2Idx]?.startContainer.textContent).toContain('2구역 둘째 칸 위약금 40%')
  })
})
