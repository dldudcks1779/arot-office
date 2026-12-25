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
 * The shipped builtin skills around drawio-design: drawio-design is the
 * diagram editor's default skill (with or without bundled Python), serves
 * ieumoffice-basic.md to the basic AI window and SKILL.md to the agent window,
 * and brings the older `diagram` skill back when turned off or hidden.
 */

const BUILTIN = join(__dirname, '..', 'resources', 'builtin-skills')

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

async function basicPanel(service: UserSkillsService, editor: 'diagram' | 'docs') {
  return (await service.list())
    .filter((view) => view.source === 'builtin' && !view.agentOnly && view.enabled)
    .filter((view) => skillUsedIn(view.editors, editor))
    .map((view) => view.name)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'skills-drawio-design-'))
  mkdirSync(join(root, 'home'), { recursive: true })
  settingsPath = join(root, 'app-settings.json')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('drawio-design as default diagram skill', () => {
  it('lists drawio-design and folds the older diagram skill out of every list', async () => {
    for (const python of [true, false, undefined]) {
      const service = serviceWith(python)
      const listed = await names(service)
      expect(listed, String(python)).toContain('drawio-design')
      expect(listed, String(python)).not.toContain('diagram')
      const agent = (await service.enabledForAgent()).map((skill) => skill.name)
      expect(agent, String(python)).toContain('drawio-design')
      expect(agent, String(python)).not.toContain('diagram')
    }
  })

  it('shows drawio-design only in the diagram editor panel', async () => {
    const service = serviceWith(true)
    expect(await basicPanel(service, 'diagram')).toContain('drawio-design')
    expect(await basicPanel(service, 'docs')).not.toContain('drawio-design')
  })

  it('gives the basic window ieumoffice-basic.md and the agent window SKILL.md', async () => {
    const service = serviceWith(true)
    const read = await service.aiRead('builtin:drawio-design')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    const guide = readFileSync(join(BUILTIN, 'drawio-design', 'ieumoffice-basic.md'), 'utf8')
    expect(read.skill.body).toBe(guide)
    expect(read.skill.files).not.toContain('ieumoffice-basic.md')
    expect(read.skill.files).toContain('references/style-guide.md')
    expect(read.skill.files).toContain('references/type-architecture.md')
    const agent = (await service.enabledForAgent()).find((skill) => skill.name === 'drawio-design')
    expect(agent?.dir).toBe(join(BUILTIN, 'drawio-design'))
    const skillMd = readFileSync(join(agent!.dir, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n')
    expect(skillMd.startsWith('---\nname: drawio-design\n')).toBe(true)
    expect(skillMd).toMatch(/\n## In IeumOffice\n/)
  })

  it('marks drawio-design basic-ready even though it ships scripts', async () => {
    const list = await serviceWith(true).list()
    const skill = list.find((view) => view.name === 'drawio-design')
    expect(skill?.hasScripts).toBe(true)
    expect(skill?.basicReady).toBe(true)
  })

  it('brings back diagram when drawio-design is turned off or hidden', async () => {
    for (const [how, skills] of Object.entries({
      off: { states: { 'builtin:drawio-design': { enabled: false } } },
      hidden: { hiddenBuiltins: ['drawio-design'] },
    })) {
      writeFileSync(settingsPath, JSON.stringify({ skills }))
      const service = serviceWith(true)
      expect(await names(service), how).toContain('diagram')
      expect(await basicPanel(service, 'diagram'), how).toContain('diagram')
      expect(await basicPanel(service, 'diagram'), how).not.toContain('drawio-design')
      expect(await service.aiRead('builtin:diagram'), how).toMatchObject({ ok: true })
      const agent = (await service.enabledForAgent()).map((skill) => skill.name)
      expect(agent, how).toContain('diagram')
      expect(agent, how).not.toContain('drawio-design')
    }
  })

  it('folds diagram back away once drawio-design is turned back on', async () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({ skills: { states: { 'builtin:drawio-design': { enabled: false } } } }),
    )
    const service = serviceWith(true)
    expect(await names(service)).toContain('diagram')
    expect(await service.setState('builtin:drawio-design', { enabled: true })).toMatchObject({
      ok: true,
    })
    expect(await names(service)).not.toContain('diagram')
  })
})
