import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { skillUsedIn } from '@genoffice/agent-core/skill-editors'
import {
  createUserSkillsService,
  type UserSkillsService,
} from '../src/main/user-skills/user-skills-service'

/**
 * The shipped builtin skills around hangeul-gosu: which are listed while the
 * bundled Python is there and which come back when it is not, the basic
 * window's own body for it, and the administration skills stepping aside in
 * the Hangul editor only.
 */

const BUILTIN = join(__dirname, '..', 'resources', 'builtin-skills')
const FOLDED = ['hwp-document', 'school-documents', 'hwp-worksheet', 'hwp-official-prose']
const ADMIN = ['administration-report', 'administration-report-draft']

let root: string
let settingsPath: string

function serviceWith(python: boolean | undefined): UserSkillsService {
  return createUserSkillsService({
    homeDir: () => join(root, 'home'),
    builtinDir: () => BUILTIN,
    settingsPath: () => settingsPath,
    tempDir: () => join(root, 'temp'),
    trash: vi.fn(async () => {}),
    fetch: () => Promise.reject(new Error('no network in tests')),
    ...(python === undefined ? {} : { bundledPythonAvailable: async () => python }),
  })
}

const names = async (service: UserSkillsService) =>
  (await service.list()).filter((view) => view.source === 'builtin').map((view) => view.name)

/** Builtin names the basic AI panel of `editor` lists (agent-only ones left out) */
async function basicPanel(service: UserSkillsService, editor: 'hwp' | 'docs') {
  return (await service.list())
    .filter((view) => view.source === 'builtin' && !view.agentOnly && view.enabled)
    .filter((view) => skillUsedIn(view.editors, editor))
    .map((view) => view.name)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'skills-gosu-'))
  mkdirSync(join(root, 'home'), { recursive: true })
  settingsPath = join(root, 'app-settings.json')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('hangeul-gosu with the bundled Python', () => {
  it('lists hangeul-gosu and leaves the folded Hangul skills out of every list', async () => {
    const service = serviceWith(true)
    const listed = await names(service)
    expect(listed).toContain('hangeul-gosu')
    expect(listed).toContain('hwp-exam-paper')
    for (const name of FOLDED) expect(listed, name).not.toContain(name)
    const agent = (await service.enabledForAgent()).map((skill) => skill.name)
    expect(agent).toContain('hangeul-gosu')
    for (const name of FOLDED) expect(agent, name).not.toContain(name)
    for (const name of ADMIN) expect(agent, name).toContain(name)
  })

  it('is available when no Python check is wired (tests and other callers)', async () => {
    expect(await names(serviceWith(undefined))).toContain('hangeul-gosu')
  })

  it('shows hangeul-gosu in the Hangul editor only, and the admin skills everywhere but there', async () => {
    const service = serviceWith(true)
    const hwp = await basicPanel(service, 'hwp')
    const docs = await basicPanel(service, 'docs')
    expect(hwp).toContain('hangeul-gosu')
    expect(hwp).toContain('hwp-exam-paper')
    expect(docs).not.toContain('hangeul-gosu')
    for (const name of ADMIN) {
      expect(hwp, name).not.toContain(name)
      expect(docs, name).toContain(name)
    }
  })

  it('keeps the Hangul editor out of an admin skill the person set for every editor', async () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({
        skills: { states: { 'builtin:administration-report': { editors: 'all' } } },
      }),
    )
    const hwp = await basicPanel(serviceWith(true), 'hwp')
    expect(hwp).not.toContain('administration-report')
  })

  it('gives the basic window the guide file and the agent window SKILL.md', async () => {
    const service = serviceWith(true)
    const read = await service.aiRead('builtin:hangeul-gosu')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    const guide = readFileSync(join(BUILTIN, 'hangeul-gosu', 'ieumoffice-basic.md'), 'utf8')
    expect(read.skill.body).toBe(guide)
    expect(read.skill.body).toMatch(/한글 고수 만들기 도구/)
    expect(read.skill.files).not.toContain('ieumoffice-basic.md')
    expect(read.skill.files).toContain('docs/spec.md')
    const agent = (await service.enabledForAgent()).find((skill) => skill.name === 'hangeul-gosu')
    expect(agent?.dir).toBe(join(BUILTIN, 'hangeul-gosu'))
    const skillMd = readFileSync(join(agent!.dir, 'SKILL.md'), 'utf8')
    expect(skillMd.startsWith('---\nname: hangeul-gosu\n')).toBe(true)
    expect(skillMd).toMatch(/\n## 이음오피스에서\n/)
  })

  it('marks hangeul-gosu basic-ready and leaves other script skills unmarked', async () => {
    const list = await serviceWith(true).list()
    const gosu = list.find((view) => view.name === 'hangeul-gosu')
    expect(gosu?.hasScripts).toBe(true)
    expect(gosu?.basicReady).toBe(true)
    const docx = list.find((view) => view.source === 'builtin' && view.name === 'docx')
    expect(docx?.hasScripts).toBe(true)
    expect(docx?.basicReady).toBeUndefined()
  })

  it('keeps returning SKILL.md to the basic window for a skill with no guide file', async () => {
    const read = await serviceWith(true).aiRead('builtin:hwp-exam-paper')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    const text = readFileSync(join(BUILTIN, 'hwp-exam-paper', 'SKILL.md'), 'utf8')
    expect(text.replace(/\r\n/g, '\n')).toContain(read.skill.body.trim())
  })

  it('refuses a folded skill quietly, whatever the settings file kept for it', async () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({
        skills: {
          states: {
            'builtin:hwp-document': { enabled: true, invoke: 'manual', editors: ['docs'] },
            'builtin:school-documents': { enabled: false },
          },
          hiddenBuiltins: ['hwp-worksheet'],
        },
      }),
    )
    const service = serviceWith(true)
    const listed = await names(service)
    for (const name of FOLDED) expect(listed, name).not.toContain(name)
    expect(await service.aiRead('builtin:hwp-document')).toMatchObject({
      ok: false,
      reason: 'not-found',
    })
    expect(await service.setState('builtin:hwp-document', { enabled: true })).toMatchObject({
      ok: false,
      reason: 'not-found',
    })
    // the saved values are left as they were, for a run without the Python
    const saved = JSON.parse(readFileSync(settingsPath, 'utf8')) as {
      skills: { states: Record<string, unknown> }
    }
    expect(saved.skills.states['builtin:hwp-document']).toEqual({
      enabled: true,
      invoke: 'manual',
      editors: ['docs'],
    })
  })
})

describe('with the bundled Python but hangeul-gosu turned off or hidden', () => {
  const saved = {
    off: { states: { 'builtin:hangeul-gosu': { enabled: false } } },
    hidden: { hiddenBuiltins: ['hangeul-gosu'] },
  }

  for (const [how, skills] of Object.entries(saved)) {
    it(`brings back the folded skills and the admin skills in the Hangul editor (${how})`, async () => {
      writeFileSync(settingsPath, JSON.stringify({ skills }))
      const service = serviceWith(true)
      const listed = await names(service)
      for (const name of FOLDED) expect(listed, name).toContain(name)
      const gosu = (await service.list()).find((view) => view.name === 'hangeul-gosu')
      expect(gosu).toMatchObject({ enabled: false, hidden: how === 'hidden' })
      const hwp = await basicPanel(service, 'hwp')
      expect(hwp).not.toContain('hangeul-gosu')
      for (const name of [...ADMIN, 'hwp-document', 'school-documents', 'hwp-worksheet']) {
        expect(hwp, name).toContain(name)
      }
      expect(await service.aiRead('builtin:hwp-document')).toMatchObject({ ok: true })
      const agent = (await service.enabledForAgent()).map((skill) => skill.name)
      expect(agent).not.toContain('hangeul-gosu')
      for (const name of FOLDED) expect(agent, name).toContain(name)
    })
  }

  it('folds them away again once hangeul-gosu is turned back on', async () => {
    writeFileSync(settingsPath, JSON.stringify({ skills: saved.off }))
    const service = serviceWith(true)
    expect(await names(service)).toContain('hwp-document')
    expect(await service.setState('builtin:hangeul-gosu', { enabled: true })).toMatchObject({
      ok: true,
    })
    const listed = await names(service)
    for (const name of FOLDED) expect(listed, name).not.toContain(name)
    const hwp = await basicPanel(service, 'hwp')
    for (const name of ADMIN) expect(hwp, name).not.toContain(name)
  })
})

describe('without the bundled Python', () => {
  it('hides hangeul-gosu and brings back the folded Hangul skills in every list', async () => {
    const service = serviceWith(false)
    const listed = await names(service)
    expect(listed).not.toContain('hangeul-gosu')
    for (const name of FOLDED) expect(listed, name).toContain(name)
    const agent = (await service.enabledForAgent()).map((skill) => skill.name)
    expect(agent).not.toContain('hangeul-gosu')
    for (const name of FOLDED) expect(agent, name).toContain(name)
    expect(await service.aiRead('builtin:hangeul-gosu')).toMatchObject({
      ok: false,
      reason: 'not-found',
    })
  })

  it('shows the admin skills in the Hangul editor again', async () => {
    const hwp = await basicPanel(serviceWith(false), 'hwp')
    for (const name of [...ADMIN, 'hwp-document', 'school-documents', 'hwp-worksheet']) {
      expect(hwp, name).toContain(name)
    }
  })

  it('treats a failed Python check as unavailable', async () => {
    const service = createUserSkillsService({
      homeDir: () => join(root, 'home'),
      builtinDir: () => BUILTIN,
      settingsPath: () => settingsPath,
      tempDir: () => join(root, 'temp'),
      trash: vi.fn(async () => {}),
      fetch: () => Promise.reject(new Error('no network in tests')),
      bundledPythonAvailable: () => Promise.reject(new Error('check crashed')),
    })
    const listed = await names(service)
    expect(listed).not.toContain('hangeul-gosu')
    expect(listed).toContain('hwp-document')
  })
})
