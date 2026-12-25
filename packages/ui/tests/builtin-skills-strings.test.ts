import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LANGS, type Lang } from '@genoffice/i18n'
import {
  BUILTIN_SKILL_NAMES,
  BUILTIN_SKILL_STRINGS,
  builtinSkillDesc,
  isBuiltinSkillName,
  type BuiltinSkillName,
  type BuiltinSkillStringKey,
} from '../src/strings-builtin-skills'

const KEYS = Object.keys(BUILTIN_SKILL_STRINGS.zh) as BuiltinSkillStringKey[]

/** Languages written in another script: a value equal to the English one is an untranslated copy */
const NON_LATIN: readonly Lang[] = ['zh', 'ja', 'ko', 'th', 'ru', 'ar', 'he', 'hi', 'zh-TW']

const MANIFEST = join(__dirname, '../../../apps/shell/resources/builtin-skills/builtin-skills.json')

describe('BUILTIN_SKILL_STRINGS', () => {
  it('covers every UI language', () => {
    expect(Object.keys(BUILTIN_SKILL_STRINGS).sort()).toEqual([...LANGS].sort())
  })

  it('has only a description key (no title key) for every built-in skill', () => {
    const expected = BUILTIN_SKILL_NAMES.map((name) => `builtinSkillDesc.${name}`)
    expect([...KEYS].sort()).toEqual(expected.sort())
  })

  it('has every key, non-empty, in every language', () => {
    for (const lang of LANGS) {
      const dict = BUILTIN_SKILL_STRINGS[lang] as Record<string, string>
      expect(Object.keys(dict).sort(), lang).toEqual([...KEYS].sort())
      for (const key of KEYS) {
        expect(dict[key]?.trim().length, `${lang}.${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('is translated, not copied from English, in every non-Latin-script language', () => {
    for (const lang of NON_LATIN) {
      for (const key of KEYS) {
        expect(BUILTIN_SKILL_STRINGS[lang][key], `${lang}.${key}`).not.toBe(
          BUILTIN_SKILL_STRINGS.en[key],
        )
      }
    }
  })

  it('names no vendor product in any description', () => {
    for (const lang of LANGS) {
      for (const key of KEYS) {
        expect(BUILTIN_SKILL_STRINGS[lang][key], `${lang}.${key}`).not.toMatch(
          /claude|anthropic|openai|chatgpt|codex/i,
        )
      }
    }
  })

  it('resolves descriptions through the accessor', () => {
    expect(builtinSkillDesc('ko', 'humanizer')).toBe(
      '글에서 AI가 쓴 티가 나는 표현을 찾아 내용은 그대로 두고 자연스럽게 고칩니다.',
    )
    expect(builtinSkillDesc('en', 'find-skills')).toMatch(/agent window/)
    expect(isBuiltinSkillName('humanizer')).toBe(true)
    expect(isBuiltinSkillName('docx')).toBe(true)
    expect(isBuiltinSkillName('odt')).toBe(false)
  })

  it('does not limit humanizer to English text, while copy-editing still says English', () => {
    expect(builtinSkillDesc('en', 'humanizer')).toBe(
      'Finds phrasing that sounds AI-written and makes it natural without changing what it says.',
    )
    expect(builtinSkillDesc('en', 'humanizer')).not.toMatch(/english/i)
    expect(builtinSkillDesc('ko', 'humanizer')).not.toMatch(/영어/)
    expect(builtinSkillDesc('en', 'copy-editing')).toMatch(/English/)
    expect(builtinSkillDesc('ko', 'copy-editing')).toMatch(/영어/)
  })

  it('lists the same skills as the shipped builtin-skills.json', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { name: string }[]
    expect(manifest.map((e) => e.name).sort()).toEqual([...BUILTIN_SKILL_NAMES].sort())
  })

  it('scopes each skill written for one editor to that editor, in a standard front matter', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
      name: string
      source: string
      agentOnly: boolean
    }[]
    const editors: Record<string, string> = {
      'hwp-document': 'hwp',
      'hwp-exam-paper': 'hwp',
      'hwp-worksheet': 'hwp',
      'school-documents': 'hwp',
      mindmap: 'mindmap',
      diagram: 'diagram',
      whiteboard: 'whiteboard',
      'html-document': 'html',
    }
    for (const [name, editor] of Object.entries(editors)) {
      expect(
        manifest.find((e) => e.name === name),
        name,
      ).toMatchObject({ source: 'ieumoffice', agentOnly: false })
      const text = readFileSync(join(MANIFEST, '..', name, 'SKILL.md'), 'utf8')
      const front = text.split('\n---\n')[0]!
      expect(front.split('\n')[1], name).toBe(`name: ${name}`)
      expect(front.split('\n').slice(-2), name).toEqual(['metadata:', `  ieum-editors: ${editor}`])
      // the standard's limit for a description
      const description = /\ndescription: '(.+)'\n/.exec(front)?.[1] ?? ''
      expect(description.length, name).toBeGreaterThan(80)
      expect(description.length, name).toBeLessThanOrEqual(1024)
      // each ends with a check the assistant runs before it answers
      expect(text, name).toMatch(/\n## \d\. Check before you answer \(required\)\n/)
    }
  })

  it('ships hangeul-gosu for the Hangul editor, with the older Hangul skills as fallbacks', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, unknown>[]
    const byName = (name: string) => manifest.find((e) => e.name === name)
    const notice = readFileSync(join(__dirname, '../../../NOTICE'), 'utf8')
    const commit = notice
      .split('- hangeul-gosu: https://github.com/yoorrard/hangeul-gosu, repository root,\n')[1]
      ?.match(/^ {2}based on commit ([0-9a-f]{40}) \(/)?.[1]
    expect(commit).toBeDefined()
    expect(byName('hangeul-gosu')).toEqual({
      name: 'hangeul-gosu',
      source: 'yoorrard/hangeul-gosu',
      path: '',
      commit,
      license: 'MIT',
      agentOnly: false,
      modified: true,
      requires: ['bundled-python'],
      basicBody: 'ieumoffice-basic.md',
    })
    const folder = join(MANIFEST, '..', 'hangeul-gosu')
    const text = readFileSync(join(folder, 'SKILL.md'), 'utf8')
    expect(text.startsWith('---\nname: hangeul-gosu\n')).toBe(true)
    const front = text.split('\n---\n')[0]!
    expect(front.split('\n').slice(-2)).toEqual(['metadata:', '  ieum-editors: hwp'])
    // the IeumOffice section comes right after the front matter
    expect(text.slice(front.length + 5).startsWith('\n## 이음오피스에서\n')).toBe(true)
    const guide = readFileSync(join(folder, 'ieumoffice-basic.md'))
    expect(guide.length).toBeLessThanOrEqual(8 * 1024)
    expect(guide.toString('utf8')).toMatch(/hwp-exam-paper/)
    expect(readFileSync(join(folder, 'LICENSE'), 'utf8')).toMatch(/^MIT License/)
    for (const name of [
      'hwp-document',
      'school-documents',
      'hwp-worksheet',
      'hwp-official-prose',
    ]) {
      expect(byName(name), name).toMatchObject({ fallbackFor: 'hangeul-gosu' })
      expect(byName(name)!.fallbackInEditors, name).toBeUndefined()
    }
    for (const name of ['administration-report', 'administration-report-draft']) {
      expect(byName(name), name).toMatchObject({
        fallbackFor: 'hangeul-gosu',
        fallbackInEditors: ['hwp'],
      })
    }
    // the exam paper skill stays as it was
    expect(byName('hwp-exam-paper')).toEqual({
      name: 'hwp-exam-paper',
      source: 'ieumoffice',
      path: '',
      commit: '',
      license: 'Apache-2.0',
      agentOnly: false,
      modified: false,
    })
    expect(builtinSkillDesc('ko', 'hangeul-gosu')).toMatch(/설치/)
  })

  it('ships drawio-design for the diagram editor, with diagram as its fallback', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, unknown>[]
    const byName = (name: string) => manifest.find((e) => e.name === name)
    const notice = readFileSync(join(__dirname, '../../../NOTICE'), 'utf8')
    const commit = notice
      .split('- drawio-design: https://github.com/MitchStares/drawio-design, path\n')[1]
      ?.match(/read at commit ([0-9a-f]{40})\./)?.[1]
    expect(commit).toBeDefined()
    expect(byName('drawio-design')).toEqual({
      name: 'drawio-design',
      source: 'MitchStares/drawio-design',
      path: 'skills/drawio-design',
      commit,
      license: 'MIT',
      agentOnly: false,
      modified: true,
      basicBody: 'ieumoffice-basic.md',
    })
    const folder = join(MANIFEST, '..', 'drawio-design')
    const text = readFileSync(join(folder, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n')
    expect(text.startsWith('---\nname: drawio-design\n')).toBe(true)
    const front = text.split('\n---\n')[0]!
    expect(front.split('\n').slice(-2)).toEqual(['metadata:', '  ieum-editors: diagram'])
    const description = /\ndescription: '(.+)'\n/.exec(front)?.[1] ?? ''
    expect(description.length).toBeGreaterThan(80)
    expect(description.length).toBeLessThanOrEqual(1024)
    expect(text.slice(front.length + 5).startsWith('\n## In IeumOffice\n')).toBe(true)
    const guide = readFileSync(join(folder, 'ieumoffice-basic.md'), 'utf8').replace(/\r\n/g, '\n')
    expect(guide.length).toBeLessThanOrEqual(10 * 1024)
    expect(guide).toMatch(/\n## \d\. Check before you answer \(required\)\n/)
    expect(readFileSync(join(folder, 'LICENSE'), 'utf8')).toMatch(/^MIT License/)
    expect(readFileSync(join(folder, 'LICENSE.original'), 'utf8')).toMatch(/^MIT License/)
    expect(byName('diagram')).toEqual({
      name: 'diagram',
      source: 'ieumoffice',
      path: '',
      commit: '',
      license: 'Apache-2.0',
      agentOnly: false,
      modified: false,
      fallbackFor: 'drawio-design',
    })
    expect(builtinSkillDesc('ko', 'drawio-design')).toMatch(/52종/)
  })

  it('ships the four document skills for the agent window only, as upstream wrote them', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
      name: string
      source: string
      license: string
      agentOnly: boolean
      modified: boolean
    }[]
    for (const name of ['docx', 'pptx', 'xlsx', 'pdf']) {
      // their instructions run scripts, which only the agent window does
      expect(
        manifest.find((e) => e.name === name),
        name,
      ).toMatchObject({ license: 'Apache-2.0', agentOnly: true, modified: false })
      expect(builtinSkillDesc('en', name as BuiltinSkillName)).toMatch(/only in the agent window/)
      expect(builtinSkillDesc('ko', name as BuiltinSkillName)).toMatch(/에이전트 창에서만/)
    }
  })
})
