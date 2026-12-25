import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SpawnOptions } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  GOSU_RENDER_ENV,
  GOSU_TEMP_PREFIX,
  checkReportFindings,
  createGosuBuilder,
  gosuBuildArgs,
  isPathLike,
  prepareGosuSpec,
  type GosuBuildDeps,
  type GosuChild,
} from '../src/main/gosu-build/gosu-build'
import type { BundledPythonStatus } from '../src/main/bundled-python/bundled-python'

const RENDER_JSON =
  '{"cmd":["C:\\\\App\\\\IeumOffice.exe","render-pages.cjs"],"env":{"ELECTRON_RUN_AS_NODE":"1"}}'

const READY: BundledPythonStatus = {
  available: true,
  dir: 'C:\\App\\resources\\python',
  binDir: 'C:\\App\\resources\\python',
  exe: 'C:\\App\\resources\\python\\python.exe',
  env: { PYTHONDONTWRITEBYTECODE: '1' },
}

class FakeChild extends EventEmitter implements GosuChild {
  pid: number | undefined = 4242
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  killed = false
}

interface SpawnCall {
  command: string
  args: string[]
  options: SpawnOptions
  child: FakeChild
}

let root: string
let tempRoot: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'gosu-test-'))
  tempRoot = join(root, 'temp')
  mkdirSync(tempRoot)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

/** The run's work folder from build.py's argv: <work>/spec.json */
function workDirOf(args: string[]): string {
  const spec = args.find((a) => a.endsWith('spec.json'))!
  return spec.slice(0, -'spec.json'.length - 1)
}

type Behaviour = (call: SpawnCall) => void

function setup(
  behaviour: Behaviour = succeed(),
  over: Partial<GosuBuildDeps> = {},
): { deps: GosuBuildDeps; calls: SpawnCall[]; kills: GosuChild[] } {
  const calls: SpawnCall[] = []
  const kills: GosuChild[] = []
  const deps: GosuBuildDeps = {
    pythonStatus: async () => READY,
    skillDir: () => 'C:\\App\\resources\\builtin-skills\\hangeul-gosu',
    renderCommandJson: () => RENDER_JSON,
    tempRoot: () => tempRoot,
    platform: 'win32',
    hostEnv: {
      SystemRoot: 'C:\\Windows',
      PATH: 'C:\\Users\\me\\bin',
      OPENAI_API_KEY: 'sk-secret',
      ANTHROPIC_API_KEY: 'sk-ant',
      GENOFFICE_SECRET: 'x',
      CLAUDE_CODE_OAUTH_TOKEN: 'tok',
    },
    spawn: (command, args, options) => {
      const child = new FakeChild()
      const call = { command, args, options, child }
      calls.push(call)
      setTimeout(() => behaviour(call), 0)
      return child
    },
    killTree: (child) => {
      kills.push(child)
      const fake = child as FakeChild
      fake.killed = true
      setTimeout(() => fake.emit('close', null), 0)
    },
    ...over,
  }
  return { deps, calls, kills }
}

function succeed(
  result: Record<string, unknown> = {
    ok: true,
    out: 'x',
    pages: 3,
    pages_from: 'renderer',
    fitted: true,
    check: { must_fix: 0, to_review: 2 },
    messages: ['note'],
  },
  code = 0,
): Behaviour {
  return ({ args, child }) => {
    const work = workDirOf(args)
    writeFileSync(join(work, 'out.hwpx'), Buffer.from('PK-hwpx'))
    writeFileSync(join(work, 'result.json'), JSON.stringify(result))
    child.emit('close', code)
  }
}

const SPEC = JSON.stringify({ preset: 'school', blocks: [['para', '안녕하세요']] })

describe('path-like strings', () => {
  it.each([
    'C:\\Users\\me\\secret.png',
    'c:/x',
    'D:',
    '/etc/passwd',
    '\\\\server\\share\\a.png',
    '~/.ssh/id_rsa',
    'file:///C:/x.png',
    '../../x.png',
    'images\\..\\..\\x',
    '..',
    'C:\\a\\b.png',
    'D:/x.jpg',
    '\\\\server\\share\\a.png',
    '\\\\?\\C:\\a.png',
    '/home/u/a.png',
    '/a.png',
    '/etc',
    '~/a.png',
    '~\\a.png',
    '~',
    '~bob/a.png',
    '../a.png',
    'file:///c/a.png',
    'C:a.png',
    '\\Windows\\win.ini',
  ])('refuses %s', (value) => {
    expect(isPathLike(value)).toBe(true)
  })

  it.each([
    '안녕하세요',
    '2026/03/05',
    'A: yes',
    '/',
    '...',
    '그리고..',
    'books',
    'a/b 비교',
    '~3월',
    '~ 12. 31.',
    '~12월 31일',
    'A:정답',
    'Q:질문',
    'Q:yes',
    '/5점',
    '/ 5점',
    '/5',
    '// 메모',
    'images/a.png',
  ])('keeps text %s', (value) => {
    expect(isPathLike(value)).toBe(false)
  })
})

describe('prepareGosuSpec', () => {
  const work = 'C:\\tmp\\gosu-1'

  it('rejects invalid JSON without running anything', () => {
    const r = prepareGosuSpec('{nope', {}, work)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.failure.reason).toBe('invalid-spec')
  })

  it('rejects a spec that is not an object', () => {
    const r = prepareGosuSpec('[1]', {}, work)
    expect(!r.ok && r.failure.reason).toBe('invalid-spec')
  })

  it.each([
    [{ blocks: [['cover', { title: 't', scene: 'C:\\pics\\a.png' }]] }, 'blocks[0][1].scene'],
    [{ blocks: [['photo', '/home/me/a.jpg', 80]] }, 'blocks[0][1]'],
    [{ blocks: [{ type: 'figure', path: '..\\..\\a.png', width: 80 }] }, 'blocks[0].path'],
    [{ blocks: [['gallery', [['~/a.png', 'cap']]]] }, 'blocks[0][1][0][0]'],
    [{ blocks: [['slot', ['x', 'D:\\fallback.png']]] }, 'blocks[0][1][1]'],
    [{ blocks: [['table', null, { $data: 'a.xlsx', get: 'header' }]] }, 'blocks[0][2].$data'],
    [{ preset: 'C:\\presets\\mine.json' }, 'preset'],
    [{ preset: 'presets/formal' }, 'preset'],
    [{ overrides: { bullet: '\\\\srv\\x' } }, 'overrides.bullet'],
    [{ blocks: [['photo', { image: 'a', extra: 1 }, 80]] }, 'blocks[0][1]'],
  ])('rejects a path in %j at %s', (spec, key) => {
    const r = prepareGosuSpec(JSON.stringify(spec), { a: 'C:\\pic.png' }, work)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.failure.reason).toBe('rejected-paths')
      expect(r.failure.keys).toContain(key)
      expect(r.failure.messages.join(' ')).toContain(key)
    }
  })

  it('drops path-valued top-level keys and forces images to the temp folder', () => {
    const r = prepareGosuSpec(
      JSON.stringify({
        images: 'C:\\Users\\me\\Pictures',
        fit_state: 'C:\\x.fit.json',
        tight_state: '/x.tight.json',
        toc_state: 'x.toc.json',
        art_dir: 'C:\\art',
        template: '/tpl',
        blocks: [],
      }),
      {},
      work,
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.spec).toEqual({ blocks: [], images: 'images' })
      expect(r.notes.join(' ')).toContain('fit_state')
    }
  })

  it('rejects an unknown picture id and lists where', () => {
    const r = prepareGosuSpec(
      JSON.stringify({ blocks: [['figure', { image: 'nope' }, 80]] }),
      { known: 'C:\\a.png' },
      work,
    )
    expect(!r.ok && r.failure.reason).toBe('unknown-image')
    if (!r.ok) expect(r.failure.keys).toEqual(['blocks[0][1]'])
  })

  it('maps picture ids to copies in the temp folder, one copy per id', () => {
    const r = prepareGosuSpec(
      JSON.stringify({
        blocks: [
          ['figure', { image: 'p1' }, 80],
          ['cover', { title: 't', scene: { image: 'p1' } }],
          ['photo', { image: 'p2' }, 60],
        ],
      }),
      { p1: 'C:\\x\\A.PNG', p2: 'C:\\x\\b.jpg', unused: 'C:\\x\\c.png' },
      work,
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const p1 = join(work, 'images', 'image-1.png')
    const p2 = join(work, 'images', 'image-2.jpg')
    expect(r.spec.blocks).toEqual([
      ['figure', p1, 80],
      ['cover', { title: 't', scene: p1 }],
      ['photo', p2, 60],
    ])
    expect([...r.copies]).toEqual([
      ['p1', p1],
      ['p2', p2],
    ])
  })
})

describe('createGosuBuilder', () => {
  function tempLeft(): string[] {
    return readdirSync(tempRoot).filter((n) => n.startsWith(GOSU_TEMP_PREFIX))
  }

  it('answers unavailable without running when the bundled Python is missing', async () => {
    const { deps, calls } = setup(succeed(), {
      pythonStatus: async () => ({
        available: false,
        reason: 'disabled by IEUM_BUNDLED_PYTHON_OFF=1',
      }),
    })
    const r = await createGosuBuilder(deps).build({ token: 't', spec: SPEC })
    expect(r).toMatchObject({ ok: false, reason: 'unavailable' })
    expect(!r.ok && r.messages[0]).toContain('IEUM_BUNDLED_PYTHON_OFF')
    expect(calls).toHaveLength(0)
    expect(tempLeft()).toEqual([])
  })

  it('answers invalid-spec for bad JSON without running', async () => {
    const { deps, calls } = setup()
    const r = await createGosuBuilder(deps).build({ token: 't', spec: '{' })
    expect(r).toMatchObject({ ok: false, reason: 'invalid-spec' })
    expect(calls).toHaveLength(0)
    expect(tempLeft()).toEqual([])
  })

  it('rejects paths without running', async () => {
    const { deps, calls } = setup()
    const r = await createGosuBuilder(deps).build({
      token: 't',
      spec: JSON.stringify({ blocks: [['figure', 'C:\\secret.png', 80]] }),
    })
    expect(r).toMatchObject({ ok: false, reason: 'rejected-paths', keys: ['blocks[0][1]'] })
    expect(calls).toHaveLength(0)
    expect(tempLeft()).toEqual([])
  })

  it('rejects an unknown picture id without running', async () => {
    const { deps, calls } = setup()
    const r = await createGosuBuilder(deps).build({
      token: 't',
      spec: JSON.stringify({ blocks: [['figure', { image: 'x' }, 80]] }),
      images: {},
    })
    expect(r).toMatchObject({ ok: false, reason: 'unknown-image' })
    expect(calls).toHaveLength(0)
  })

  it('runs the fixed command without a shell, in the skill folder, with the rewritten spec', async () => {
    const picture = join(root, 'pic.png')
    writeFileSync(picture, Buffer.from('PNGDATA'))
    let seen: { spec: unknown; copied: string } | null = null
    const { deps, calls } = setup((call) => {
      const work = workDirOf(call.args)
      const spec = JSON.parse(readFileSync(join(work, 'spec.json'), 'utf8'))
      seen = { spec, copied: readFileSync(join(work, 'images', 'image-1.png'), 'utf8') }
      succeed()(call)
    })
    const r = await createGosuBuilder(deps).build({
      token: 't',
      spec: JSON.stringify({ blocks: [['figure', { image: 'pic' }, 80]] }),
      images: { pic: picture },
    })
    expect(r.ok).toBe(true)
    const [call] = calls
    expect(call!.command).toBe(READY.exe)
    const work = workDirOf(call!.args)
    expect(call!.args).toEqual(gosuBuildArgs(deps.skillDir(), work))
    expect(call!.args).toContain('--fit')
    expect(call!.args).toContain('--check')
    expect(call!.args.slice(-2)).toEqual(['--json-result', join(work, 'result.json')])
    expect(call!.options).toMatchObject({ cwd: deps.skillDir(), shell: false, windowsHide: true })
    expect(seen!.copied).toBe('PNGDATA')
    expect(seen!.spec).toEqual({
      blocks: [['figure', join(work, 'images', 'image-1.png'), 80]],
      images: 'images',
    })
  })

  it('gives the child a minimal environment with the render command and no secrets', async () => {
    const { deps, calls } = setup()
    await createGosuBuilder(deps).build({ token: 't', spec: SPEC })
    const env = calls[0]!.options.env as Record<string, string>
    const work = workDirOf(calls[0]!.args)
    expect(env[GOSU_RENDER_ENV]).toBe(RENDER_JSON)
    expect(env.PYTHONUTF8).toBe('1')
    expect(env.PYTHONDONTWRITEBYTECODE).toBe('1')
    expect(env.PATH!.split(';')[0]).toBe(READY.binDir)
    expect(env.PATH).not.toContain('C:\\Users\\me\\bin')
    expect(env.SYSTEMROOT).toBe('C:\\Windows')
    expect(env.TEMP).toBe(work)
    expect(env.TMP).toBe(work)
    expect(Object.keys(env).sort()).toEqual(
      [
        'GOSU_RENDER_CMD',
        'PATH',
        'PYTHONDONTWRITEBYTECODE',
        'PYTHONUTF8',
        'SYSTEMROOT',
        'TEMP',
        'TMP',
        'WINDIR',
      ].sort(),
    )
    const all = JSON.stringify(env)
    for (const secret of ['sk-secret', 'sk-ant', 'tok', 'GENOFFICE', 'API_KEY', 'TOKEN']) {
      expect(all).not.toContain(secret)
    }
  })

  it('uses HOME, TMPDIR and a process group on POSIX', async () => {
    const { deps, calls } = setup(succeed(), {
      platform: 'linux',
      pythonStatus: async () => ({ ...READY, binDir: '/opt/py/bin', exe: '/opt/py/bin/python3' }),
    })
    await createGosuBuilder(deps).build({ token: 't', spec: SPEC })
    const env = calls[0]!.options.env as Record<string, string>
    const work = workDirOf(calls[0]!.args)
    expect(env.PATH).toBe('/opt/py/bin:/usr/bin:/bin')
    expect(env.HOME).toBe(work)
    expect(env.TMPDIR).toBe(work)
    expect(calls[0]!.options.detached).toBe(true)
  })

  it('returns the document bytes and the result on success, and removes the temp folder', async () => {
    const { deps } = setup()
    const r = await createGosuBuilder(deps).build({
      token: 't',
      spec: JSON.stringify({ images: 'pics', blocks: [] }),
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Buffer.from(r.bytes).toString()).toBe('PK-hwpx')
    expect(r).toMatchObject({
      pages: 3,
      pages_from: 'renderer',
      fitted: true,
      check: { must_fix: 0, to_review: 2 },
    })
    expect(r.messages).toContain('note')
    expect(r.messages.some((m) => m.includes('ignored images'))).toBe(true)
    expect(tempLeft()).toEqual([])
  })

  it('still returns the document when the check exits 1 (things to fix)', async () => {
    const { deps } = setup(
      succeed(
        {
          ok: true,
          pages: 1,
          pages_from: 'estimate',
          fitted: false,
          check: { must_fix: 2, to_review: 0 },
          messages: [],
        },
        1,
      ),
    )
    const r = await createGosuBuilder(deps).build({ token: 't', spec: SPEC })
    expect(r).toMatchObject({ ok: true, fitted: false, check: { must_fix: 2, to_review: 0 } })
  })

  it('turns a failed build (exit 1, ok false) into an error with the skill messages', async () => {
    const { deps } = setup(({ args, child }) => {
      writeFileSync(
        join(workDirOf(args), 'result.json'),
        JSON.stringify({ ok: false, messages: ['블록 0: 없는 부품 "nope"'] }),
      )
      child.emit('close', 1)
    })
    const r = await createGosuBuilder(deps).build({ token: 't', spec: SPEC })
    expect(r).toEqual({ ok: false, reason: 'build-failed', messages: ['블록 0: 없는 부품 "nope"'] })
    expect(tempLeft()).toEqual([])
  })

  it('reports exit code and stderr when no result was written', async () => {
    const { deps } = setup(({ child }) => {
      child.stderr.emit('data', Buffer.from('Traceback: boom'))
      child.emit('close', 1)
    })
    const r = await createGosuBuilder(deps).build({ token: 't', spec: SPEC })
    expect(r).toMatchObject({ ok: false, reason: 'build-failed' })
    expect(!r.ok && r.messages.join('\n')).toContain('exit code 1')
    expect(!r.ok && r.messages.join('\n')).toContain('Traceback: boom')
  })

  it('cancel ends the process tree and cleans up', async () => {
    const { deps, calls, kills } = setup(() => {
      /* runs until killed */
    })
    const controller = new AbortController()
    const builder = createGosuBuilder(deps)
    const pending = builder.build({ token: 't', spec: SPEC }, controller.signal)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(builder.running).toBe(1)
    controller.abort()
    const r = await pending
    expect(r).toMatchObject({ ok: false, reason: 'cancelled' })
    expect(kills).toEqual([calls[0]!.child])
    expect(builder.running).toBe(0)
    expect(tempLeft()).toEqual([])
  })

  it('stopAll (app quit) ends every running build as cancelled', async () => {
    const { deps, calls, kills } = setup(() => undefined)
    const builder = createGosuBuilder(deps)
    const a = builder.build({ token: 'a', spec: SPEC })
    const b = builder.build({ token: 'b', spec: SPEC })
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    builder.stopAll()
    expect(await a).toMatchObject({ reason: 'cancelled' })
    expect(await b).toMatchObject({ reason: 'cancelled' })
    expect(kills).toHaveLength(2)
    expect(tempLeft()).toEqual([])
  })

  it('a signal aborted before the start runs nothing', async () => {
    const { deps, calls } = setup()
    const controller = new AbortController()
    controller.abort()
    const r = await createGosuBuilder(deps).build({ token: 't', spec: SPEC }, controller.signal)
    expect(r).toMatchObject({ ok: false, reason: 'cancelled' })
    expect(calls).toHaveLength(0)
  })

  it('refuses a supplied picture that is not a picture file', async () => {
    const { deps, calls } = setup()
    const text = join(root, 'notes.txt')
    writeFileSync(text, 'x')
    const r = await createGosuBuilder(deps).build({
      token: 't',
      spec: JSON.stringify({ blocks: [['figure', { image: 'a' }, 80]] }),
      images: { a: text },
    })
    expect(r).toMatchObject({ ok: false, reason: 'bad-image', keys: ['a'] })
    expect(calls).toHaveLength(0)
    expect(tempLeft()).toEqual([])
  })

  it('refuses a supplied picture that does not exist', async () => {
    const { deps } = setup()
    const r = await createGosuBuilder(deps).build({
      token: 't',
      spec: JSON.stringify({ blocks: [['figure', { image: 'a' }, 80]] }),
      images: { a: join(root, 'missing.png') },
    })
    expect(r).toMatchObject({ ok: false, reason: 'bad-image' })
    expect(existsSync(join(root, 'missing.png'))).toBe(false)
  })

  it('reports a child that could not start and still cleans up', async () => {
    const { deps } = setup(({ child }) => {
      child.pid = undefined
      child.emit('error', new Error('ENOENT'))
    })
    const r = await createGosuBuilder(deps).build({ token: 't', spec: SPEC })
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
    expect(tempLeft()).toEqual([])
  })
})

describe('checkReportFindings', () => {
  it('keeps the item lines with their tool and drops headings, tallies and all-clears', () => {
    const report = [
      '##### lint_hwpx.py out.hwpx',
      '표 9 표 안의 표 0',
      'OK',
      '',
      '##### lint_style.py out.hwpx style_rules.json',
      '== 반드시 고침 ==',
      '  3쪽 12째 줄: "결재하여 주시기 바랍니다" → 쓰지 않는다',
      '== 살펴봄 ==',
      '반드시 고침 1 · 살펴봄 0 · 용어 흔들림 0',
      '##### check_numbers.py out.hwpx',
      '다시 볼 수치 0곳 · 채우지 않은 자리 0곳',
    ].join('\r\n')
    expect(checkReportFindings(report)).toEqual([
      '[lint_style] 3쪽 12째 줄: "결재하여 주시기 바랍니다" → 쓰지 않는다',
    ])
  })

  it('caps the list and is empty for an empty report', () => {
    expect(checkReportFindings('')).toEqual([])
    const many = [
      '##### lint_style.py x',
      ...Array.from({ length: 60 }, (_, i) => `줄 ${i}: 고칠 것`),
    ]
    expect(checkReportFindings(many.join('\n'))).toHaveLength(40)
  })
})
