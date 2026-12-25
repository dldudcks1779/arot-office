import { describe, expect, it } from 'vitest'
import {
  agentCommandReadablePathValue,
  agentCommandSpawnEnv,
  codexAgentReadableDirs,
} from '../src/agent-session'
import { subscriptionChildEnv } from '../src/subscription/env'

describe('the app additions to a session environment', () => {
  it('gives nothing to spawn when there are no additions', () => {
    expect(agentCommandSpawnEnv(undefined)).toEqual({})
  })

  it('never brings back a stripped variable or replaces PATH', () => {
    const spawnEnv = agentCommandSpawnEnv({
      pathPrepend: ['C:\\py'],
      vars: {
        PYTHONDONTWRITEBYTECODE: '1',
        GOSU_RENDER_CMD: '["a"]',
        Path: 'C:\\evil',
        openai_api_key: 'sk-x',
        ANTHROPIC_BASE_URL: 'http://x',
      },
      readableDirs: [],
    })
    expect(spawnEnv).toEqual({
      env: { PYTHONDONTWRITEBYTECODE: '1', GOSU_RENDER_CMD: '["a"]' },
      pathPrepend: ['C:\\py'],
    })
    const env = subscriptionChildEnv({
      base: { Path: 'C:\\Windows', OPENAI_API_KEY: 'sk-no' },
      platform: 'win32',
      command: 'C:\\fake\\codex.exe',
      extra: spawnEnv.env,
      pathPrepend: spawnEnv.pathPrepend,
    })
    expect(env.Path!.startsWith('C:\\py;')).toBe(true)
    // the program folder is put on PATH with the host's path rules, so a
    // Windows path is only split into a folder on a Windows host
    if (process.platform === 'win32') expect(env.Path).toContain('C:\\fake')
    expect(env.Path).toContain('C:\\Windows')
    expect(env.PATH).toBeUndefined()
    expect(env.OPENAI_API_KEY).toBeUndefined()
  })

  it('puts the runtime ahead of the program folder on POSIX too', () => {
    const env = subscriptionChildEnv({
      base: { PATH: '/usr/bin' },
      platform: 'linux',
      pathPrepend: ['/opt/ieum/python/bin'],
    })
    expect(env.PATH).toBe('/opt/ieum/python/bin:/usr/bin')
  })

  it('lists the runtime and the app folder among the folders Codex commands may read', () => {
    const value = agentCommandReadablePathValue(
      { pathPrepend: ['C:\\App\\python'], vars: {}, readableDirs: ['C:\\App\\python', 'C:\\App'] },
      'C:\\Windows',
      'win32',
    )
    const dirs = codexAgentReadableDirs(
      value,
      { projectRoot: 'C:\\Users\\me\\Project', protectedPaths: ['C:\\Users\\me\\.codex'] },
      'win32',
      () => true,
    )
    expect(dirs).toEqual(['C:\\App\\python', 'C:\\App', 'C:\\Windows'])
    expect(agentCommandReadablePathValue(undefined, 'C:\\Windows', 'win32')).toBe('C:\\Windows')
  })

  it('keeps a protected folder out even when the app names it', () => {
    const dirs = codexAgentReadableDirs(
      agentCommandReadablePathValue(
        { pathPrepend: [], vars: {}, readableDirs: ['C:\\Users\\me\\.codex\\bin'] },
        undefined,
        'win32',
      ),
      { projectRoot: 'C:\\Users\\me\\Project', protectedPaths: ['C:\\Users\\me\\.codex'] },
      'win32',
      () => true,
    )
    expect(dirs).toEqual([])
  })
})
