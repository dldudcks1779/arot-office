import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import {
  BUNDLED_PYTHON_OFF_ENV,
  SELF_CHECK_MODULES,
  bundledPythonLayout,
  createBundledPython,
  pythonChildEnv,
  type BundledPythonDeps,
  type RunResult,
} from '../src/main/bundled-python/bundled-python'

function deps(over: Partial<BundledPythonDeps> = {}): BundledPythonDeps {
  return {
    platform: 'win32',
    arch: 'x64',
    isPackaged: true,
    resourcesPath: 'C:\\App\\resources',
    appPath: 'C:\\repo\\apps\\shell',
    env: {},
    tempDir: 'C:\\Temp',
    exists: () => true,
    run: vi.fn(async (): Promise<RunResult> => ({ code: 0, detail: '' })),
    ...over,
  }
}

describe('the self-check environment', () => {
  const secrets = {
    ANTHROPIC_API_KEY: 'sk-secret',
    OPENAI_API_KEY: 'sk-other',
    PYTHONPATH: 'C:\\evil',
    PYTHONHOME: 'C:\\evil',
    GENOFFICE_TOKEN: 'x',
    USERPROFILE: 'C:\\Users\\me',
  }

  it('gives the interpreter only what it needs on Windows', async () => {
    const d = deps({ env: { ...secrets, SystemRoot: 'D:\\Win' } })
    await createBundledPython(d).status()
    const env = vi.mocked(d.run).mock.calls[0]![3]
    const dir = join('C:\\App\\resources', 'python')
    expect(env).toEqual({
      SYSTEMROOT: 'D:\\Win',
      WINDIR: 'D:\\Win',
      PATH: [dir, 'D:\\Win\\System32', 'D:\\Win'].join(';'),
      TEMP: 'C:\\Temp',
      TMP: 'C:\\Temp',
      PYTHONDONTWRITEBYTECODE: '1',
    })
  })

  it('gives PATH, HOME, a temp folder and a UTF-8 locale on macOS and Linux', async () => {
    const d = deps({
      platform: 'linux',
      resourcesPath: '/opt/app/resources',
      tempDir: '/tmp',
      env: { ...secrets, HOME: '/home/me', PATH: '/home/me/bin:/usr/bin' },
    })
    await createBundledPython(d).status()
    const env = vi.mocked(d.run).mock.calls[0]![3]
    expect(env).toEqual({
      PATH: [join('/opt/app/resources', 'python', 'bin'), '/usr/bin', '/bin'].join(':'),
      HOME: '/tmp',
      TMPDIR: '/tmp',
      LANG: 'C.UTF-8',
      PYTHONDONTWRITEBYTECODE: '1',
    })
  })

  it('is the same base the builds use', () => {
    expect(
      pythonChildEnv({ platform: 'win32', hostEnv: {}, binDir: 'C:\\py', tempDir: 'C:\\w' }),
    ).toEqual({
      SYSTEMROOT: 'C:\\Windows',
      WINDIR: 'C:\\Windows',
      PATH: 'C:\\py;C:\\Windows\\System32;C:\\Windows',
      TEMP: 'C:\\w',
      TMP: 'C:\\w',
    })
  })
})

describe('bundled Python layout', () => {
  it('lives in resources/python when packaged, python.exe at its root on Windows', () => {
    expect(bundledPythonLayout(deps())).toEqual({
      dir: join('C:\\App\\resources', 'python'),
      binDir: join('C:\\App\\resources', 'python'),
      exe: join('C:\\App\\resources', 'python', 'python.exe'),
    })
  })

  it('uses bin/python3 on macOS and Linux', () => {
    const l = bundledPythonLayout(
      deps({ platform: 'darwin', arch: 'arm64', resourcesPath: '/A.app/Contents/Resources' }),
    )
    expect(l.binDir).toBe(join('/A.app/Contents/Resources', 'python', 'bin'))
    expect(l.exe).toBe(join('/A.app/Contents/Resources', 'python', 'bin', 'python3'))
  })

  it('reads the prepare script output per platform and arch in dev', () => {
    const l = bundledPythonLayout(deps({ isPackaged: false, platform: 'linux', arch: 'x64' }))
    expect(l.dir).toBe(join('C:\\repo\\apps\\shell', 'python-runtime', 'linux-x64'))
  })
})

describe('bundled Python status', () => {
  it('is available when the self-check imports succeed', async () => {
    const d = deps()
    const s = await createBundledPython(d).status()
    expect(s.available).toBe(true)
    expect(s.exe).toBe(join('C:\\App\\resources', 'python', 'python.exe'))
    expect(s.env).toEqual({ PYTHONDONTWRITEBYTECODE: '1' })
    expect(d.run).toHaveBeenCalledTimes(1)
    const [exe, args] = vi.mocked(d.run).mock.calls[0]
    expect(exe).toBe(s.exe)
    expect(args).toEqual(['-I', '-B', '-c', `import ${SELF_CHECK_MODULES.join(', ')}`])
  })

  it('is unavailable without running anything when the files are missing', async () => {
    const d = deps({ exists: () => false })
    const s = await createBundledPython(d).status()
    expect(s.available).toBe(false)
    expect(s.reason).toMatch(/no bundled Python/)
    expect(s.exe).toBeUndefined()
    expect(d.run).not.toHaveBeenCalled()
  })

  it('is unavailable when an import fails, with the error in the reason', async () => {
    const run = vi.fn(async (): Promise<RunResult> => ({
      code: 1,
      detail: "ModuleNotFoundError: No module named 'hwpx'",
    }))
    const s = await createBundledPython(deps({ run })).status()
    expect(s.available).toBe(false)
    expect(s.reason).toContain('exited with 1')
    expect(s.reason).toContain("No module named 'hwpx'")
  })

  it('is unavailable when the interpreter cannot start or the runner throws', async () => {
    const noStart = await createBundledPython(
      deps({ run: async () => ({ code: null, detail: 'spawn EACCES' }) }),
    ).status()
    expect(noStart).toMatchObject({ available: false })
    expect(noStart.reason).toContain('did not run: spawn EACCES')
    const throws = await createBundledPython(
      deps({
        run: async () => {
          throw new Error('boom')
        },
      }),
    ).status()
    expect(throws.available).toBe(false)
    expect(throws.reason).toContain('boom')
  })

  it(`is forced off by ${BUNDLED_PYTHON_OFF_ENV}=1 without touching the disk`, async () => {
    const exists = vi.fn(() => true)
    const d = deps({ env: { [BUNDLED_PYTHON_OFF_ENV]: '1' }, exists })
    const s = await createBundledPython(d).status()
    expect(s).toEqual({ available: false, reason: `disabled by ${BUNDLED_PYTHON_OFF_ENV}=1` })
    expect(exists).not.toHaveBeenCalled()
    expect(d.run).not.toHaveBeenCalled()
  })

  it('runs the self-check once: callers during and after it share one verdict', async () => {
    let release!: (r: RunResult) => void
    const run = vi.fn(
      () =>
        new Promise<RunResult>((resolve) => {
          release = resolve
        }),
    )
    const py = createBundledPython(deps({ run }))
    py.start()
    const early = py.status()
    py.start()
    expect(run).toHaveBeenCalledTimes(1)
    release({ code: 0, detail: '' })
    const first = await early
    const later = await py.status()
    expect(first.available).toBe(true)
    expect(later).toBe(first)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('keeps a failed verdict for the rest of the run', async () => {
    let calls = 0
    const run = vi.fn(async (): Promise<RunResult> => {
      calls++
      return calls === 1 ? { code: 1, detail: 'ImportError' } : { code: 0, detail: '' }
    })
    const py = createBundledPython(deps({ run }))
    expect((await py.status()).available).toBe(false)
    expect((await py.status()).available).toBe(false)
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe('bundled Python pins', () => {
  const lock = JSON.parse(
    readFileSync(join(__dirname, '..', 'build', 'bundled-python.lock.json'), 'utf8'),
  ) as {
    selfCheck: string[]
    runtimes: Record<string, { url: string; sha256: string }>
    packages: { name: string; version: string; sha256: string[] }[]
  }

  it('self-checks the same modules the build-time prepare step checks', () => {
    expect(lock.selfCheck).toEqual([...SELF_CHECK_MODULES])
  })

  it('pins a runtime with a SHA-256 for every shipped target', () => {
    expect(Object.keys(lock.runtimes).sort()).toEqual([
      'darwin-arm64',
      'darwin-x64',
      'linux-x64',
      'win32-x64',
    ])
    for (const r of Object.values(lock.runtimes)) {
      expect(r.url).toMatch(/^https:\/\/github\.com\/astral-sh\/python-build-standalone\//)
      expect(r.url).toContain('install_only_stripped')
      expect(r.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  it('pins every package to one version with hashes, and leaves out pandas and markitdown', () => {
    for (const p of lock.packages) {
      expect(p.version).toMatch(/^\d/)
      expect(p.sha256.length).toBeGreaterThan(0)
    }
    const names = lock.packages.map((p) => p.name.toLowerCase())
    expect(names).not.toContain('pandas')
    expect(names).not.toContain('markitdown')
  })
})
