import { describe, expect, it } from 'vitest'
import { isReadingTool } from '../src/reading-tools'

describe('isReadingTool', () => {
  it('says yes to the tools of the editors that only read', () => {
    for (const name of [
      'read_document',
      'list_tables',
      'find_text',
      'read_style',
      'inspect_page_fit',
      'lookup_hwp_guide',
      'check_layout',
      'trace_precedents',
      'web_search',
    ])
      expect(isReadingTool(name), name).toBe(true)
  })

  it('says no to edits, to tools of connected servers and to a status that moves on', () => {
    for (const name of [
      'format_paragraph',
      'check_boxes',
      'insert_table',
      'generate_image',
      'goto_page',
      'pdf_status',
      'mcp__browser__read_page',
      'mcp__browser__next_page',
    ])
      expect(isReadingTool(name), name).toBe(false)
  })
})
