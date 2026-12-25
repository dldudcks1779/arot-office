/**
 * The builtin manifest's optional fields: `requires`, `fallbackFor` with
 * `fallbackInEditors`, and `basicBody`, and how they change the list and the
 * editors a builtin is used in.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SKILL_EDITORS } from '@genoffice/agent-core/skill-editors'
import {
  applyBuiltinSkillManifest,
  listUserSkills,
  readBuiltinSkillsManifest,
  resolveUserSkillStates,
  type BuiltinSkillManifestEntry,
  type UserSkill,
} from '../src/user-skills'

const roots: string[] = []
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'builtin-manifest-test-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function entry(
  name: string,
  extra: Partial<BuiltinSkillManifestEntry> = {},
): BuiltinSkillManifestEntry {
  return {
    name,
    source: 'ieumoffice',
    path: '',
    commit: '',
    license: 'Apache-2.0',
    agentOnly: false,
    modified: false,
    ...extra,
  }
}

function builtin(name: string, extra: Partial<UserSkill> = {}): UserSkill {
  return {
    id: `builtin:${name}`,
    source: 'builtin',
    plugin: undefined,
    name,
    folderName: name,
    dir: `/b/${name}`,
    title: name,
    description: name,
    template: undefined,
    templateExists: false,
    hasScripts: false,
    mcpServers: [],
    github: false,
    agentOnly: false,
    fileEditors: undefined,
    files: 1,
    bytes: 1,
    unreadable: undefined,
    ...extra,
  }
}

const MANIFEST = [
  entry('gosu', { requires: ['bundled-python'], basicBody: 'basic.md' }),
  entry('old-hwp', { fallbackFor: 'gosu' }),
  entry('admin', { fallbackFor: 'gosu', fallbackInEditors: ['hwp'] }),
  entry('plain'),
]
const SKILLS = ['gosu', 'old-hwp', 'admin', 'plain'].map((name) => builtin(name))
const namesOf = (skills: UserSkill[]) => skills.map((skill) => skill.name)

describe('readBuiltinSkillsManifest', () => {
  it('reads the optional fields and drops values it cannot use', async () => {
    const dir = temp()
    writeFileSync(
      join(dir, 'builtin-skills.json'),
      JSON.stringify([
        {
          name: 'gosu',
          requires: ['bundled-python', 'quantum-chip'],
          basicBody: 'guide/basic.md',
        },
        { name: 'admin', fallbackFor: 'gosu', fallbackInEditors: ['hwp', 'nope'] },
        { name: 'bad', basicBody: '../outside.md', requires: ['quantum-chip'], fallbackFor: 7 },
        { name: 'bad2', basicBody: 'a\\b.md', fallbackInEditors: ['hwp'] },
      ]),
    )
    const read = await readBuiltinSkillsManifest(dir)
    expect(read[0]).toMatchObject({ requires: ['bundled-python'], basicBody: 'guide/basic.md' })
    expect(read[1]).toMatchObject({ fallbackFor: 'gosu', fallbackInEditors: ['hwp'] })
    for (const bad of read.slice(2)) {
      expect(bad.basicBody).toBeUndefined()
      expect(bad.requires).toBeUndefined()
      expect(bad.fallbackFor).toBeUndefined()
      expect(bad.fallbackInEditors).toBeUndefined()
    }
  })
})

describe('applyBuiltinSkillManifest', () => {
  it('with the runtime there: the replacement is listed, the fallback is not', () => {
    const kept = applyBuiltinSkillManifest(SKILLS, MANIFEST, { bundledPython: true })
    expect(namesOf(kept)).toEqual(['gosu', 'admin', 'plain'])
    expect(kept[0]!.basicBody).toBe('basic.md')
    expect(kept.find((s) => s.name === 'admin')!.stepsAsideIn).toEqual(['hwp'])
    expect(kept.find((s) => s.name === 'plain')!.stepsAsideIn).toBeUndefined()
  })

  it('without it: the replacement is gone and the fallbacks come back whole', () => {
    const kept = applyBuiltinSkillManifest(SKILLS, MANIFEST, { bundledPython: false })
    expect(namesOf(kept)).toEqual(['old-hwp', 'admin', 'plain'])
    expect(kept.find((s) => s.name === 'admin')!.stepsAsideIn).toBeUndefined()
  })

  it('keeps a fallback when its replacement cannot be read or is missing', () => {
    const unreadable = [builtin('gosu', { unreadable: 'too-large' }), ...SKILLS.slice(1)]
    expect(
      namesOf(applyBuiltinSkillManifest(unreadable, MANIFEST, { bundledPython: true })),
    ).toEqual(['gosu', 'old-hwp', 'admin', 'plain'])
    expect(
      namesOf(applyBuiltinSkillManifest(SKILLS.slice(1), MANIFEST, { bundledPython: true })),
    ).toEqual(['old-hwp', 'admin', 'plain'])
  })

  it('brings the fallbacks back when the person turned the replacement off or hid it', () => {
    const python = { bundledPython: true }
    const off = { states: { 'builtin:gosu': { enabled: false } } }
    const turnedOff = applyBuiltinSkillManifest(SKILLS, MANIFEST, python, off)
    expect(namesOf(turnedOff)).toEqual(['gosu', 'old-hwp', 'admin', 'plain'])
    expect(turnedOff.find((s) => s.name === 'admin')!.stepsAsideIn).toBeUndefined()
    const admin = resolveUserSkillStates(turnedOff, off).find((s) => s.name === 'admin')!
    expect(admin.editors).toBeUndefined()
    expect(resolveUserSkillStates(turnedOff, off).find((s) => s.name === 'gosu')!.enabled).toBe(
      false,
    )

    const hidden = applyBuiltinSkillManifest(SKILLS, MANIFEST, python, {
      hiddenBuiltins: ['GOSU'],
    })
    expect(namesOf(hidden)).toEqual(['gosu', 'old-hwp', 'admin', 'plain'])
    expect(hidden.find((s) => s.name === 'admin')!.stepsAsideIn).toBeUndefined()
  })

  it('keeps the fallbacks out while the replacement is on, saved or not', () => {
    const python = { bundledPython: true }
    for (const settings of [
      undefined,
      {},
      { states: { 'builtin:gosu': { enabled: true } } },
      { states: { 'app:gosu': { enabled: false } }, hiddenBuiltins: ['plain'] },
    ]) {
      const kept = applyBuiltinSkillManifest(SKILLS, MANIFEST, python, settings)
      expect(namesOf(kept)).toEqual(['gosu', 'admin', 'plain'])
      expect(kept.find((s) => s.name === 'admin')!.stepsAsideIn).toEqual(['hwp'])
    }
  })

  it('never touches skills of other sources with the same names', () => {
    const own = { ...builtin('old-hwp'), id: 'app:old-hwp', source: 'app' as const }
    const kept = applyBuiltinSkillManifest([...SKILLS, own], MANIFEST, { bundledPython: true })
    expect(kept.map((s) => s.id)).toContain('app:old-hwp')
    expect(kept.find((s) => s.id === 'app:old-hwp')!.basicBody).toBeUndefined()
  })
})

describe('the editors of a builtin stepping aside', () => {
  it('takes the editors out of an every-editor scope and out of a chosen one', () => {
    const kept = applyBuiltinSkillManifest(SKILLS, MANIFEST, { bundledPython: true })
    const admin = resolveUserSkillStates(kept, {}).find((s) => s.name === 'admin')!
    expect(admin.editors).toEqual(SKILL_EDITORS.filter((id) => id !== 'hwp'))
    const chosen = resolveUserSkillStates(kept, {
      states: { 'builtin:admin': { editors: ['hwp', 'docs'] } },
    }).find((s) => s.name === 'admin')!
    expect(chosen.editors).toEqual(['docs'])
  })

  it('leaves the scope alone when stepping aside would leave no editor', () => {
    const kept = applyBuiltinSkillManifest(SKILLS, MANIFEST, { bundledPython: true })
    const onlyHwp = resolveUserSkillStates(kept, {
      states: { 'builtin:admin': { editors: ['hwp'] } },
    }).find((s) => s.name === 'admin')!
    expect(onlyHwp.editors).toEqual(['hwp'])
  })
})

describe('listUserSkills', () => {
  it('follows the runtime it is given, and treats none as everything there', async () => {
    const root = temp()
    const dir = join(root, 'builtin')
    for (const name of ['gosu', 'old-hwp']) {
      mkdirSync(join(dir, name), { recursive: true })
      writeFileSync(
        join(dir, name, 'SKILL.md'),
        `---\nname: ${name}\ndescription: About ${name}\n---\nBody\n`,
      )
    }
    writeFileSync(join(dir, 'builtin-skills.json'), JSON.stringify(MANIFEST.slice(0, 2)))
    const base = { homeDir: join(root, 'home'), builtinDir: dir }
    const builtins = async (runtime?: { bundledPython: boolean }) =>
      namesOf(await listUserSkills({ ...base, runtime })).filter(
        (name) => name === 'gosu' || name === 'old-hwp',
      )
    expect(await builtins()).toEqual(['gosu'])
    expect(await builtins({ bundledPython: true })).toEqual(['gosu'])
    expect(await builtins({ bundledPython: false })).toEqual(['old-hwp'])
    const off = { states: { 'builtin:gosu': { enabled: false } } }
    expect(
      namesOf(await listUserSkills({ ...base, runtime: { bundledPython: true }, settings: off })),
    ).toEqual(expect.arrayContaining(['gosu', 'old-hwp']))
  })
})
