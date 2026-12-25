import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { memorySkillFiles, SkillsExtension } from '@modelcontextprotocol/server/ext/skills'
import { describe, expect, it } from 'vitest'
import { MCP_SKILL_FILES } from '../src/mcp/skill-content'

const installedSkill = readFileSync(new URL('../../../skills/ieumoffice/SKILL.md', import.meta.url))
const hwpx = MCP_SKILL_FILES['ieumoffice-hwpx/SKILL.md']
const pptx = MCP_SKILL_FILES['ieumoffice-pptx/SKILL.md']

describe('installed IeumOffice skill', () => {
  it('fits the skill size and description limits', () => {
    const description = /^description: (.+)$/m.exec(installedSkill.toString('utf8'))?.[1] ?? ''
    expect([...description].length).toBeGreaterThan(0)
    expect([...description].length).toBeLessThanOrEqual(1024)
    expect(installedSkill.byteLength).toBeLessThanOrEqual(100_000)
  })
})

describe('bundled MCP skill files', () => {
  it('builds an ordered SDK manifest for the two exact UTF-8 files', async () => {
    const catalog = await SkillsExtension.load(memorySkillFiles(MCP_SKILL_FILES), { strict: true })
    expect(catalog.entries.map((entry) => entry.frontmatter.name)).toEqual([
      'ieumoffice-hwpx',
      'ieumoffice-pptx',
    ])
    for (const [index, [path, content]] of Object.entries(MCP_SKILL_FILES).entries()) {
      const bytes = Buffer.from(content, 'utf8')
      const uri = 'skill://' + path
      const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
      const entry = catalog.entries[index]!
      expect(entry.uri).toBe(uri)
      expect(entry.resources).toEqual([{ uri, digest, size: bytes.byteLength }])
      expect(bytes.byteLength).toBeLessThanOrEqual(100_000)
    }
  })

  it('guides HWPX edits from reading through a preview, apply, and reread', () => {
    expect(hwpx).toMatch(
      /hwp_read[\s\S]*ieumoffice:\/\/guide\/hwp[\s\S]*hwp_apply[\s\S]*dry_run: true[\s\S]*hwp_apply[\s\S]*hwp_read/,
    )
    expect(hwpx).toContain('occurrence')
  })

  it('guides PPTX creation through the staged flow and its rendered checks', () => {
    expect(pptx).toMatch(
      /create_pptx[\s\S]*deck_start[\s\S]*deck_page[\s\S]*deck_build[\s\S]*slides_render[\s\S]*slides_audit[\s\S]*deck_replace/,
    )
    expect(pptx).toContain('detail.deck')
    expect(pptx).toContain('output_url')
  })

  it('keeps successful operations out of retries across all three files', () => {
    for (const text of [installedSkill.toString('utf8'), hwpx, pptx]) {
      expect(text).toMatch(/atomic.*no file was written/i)
      expect(text).toMatch(/status: "partial".*reread the actual result/)
      expect(text).toContain('Keep operations that already succeeded out of the retry.')
    }
  })
})
