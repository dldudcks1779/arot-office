/**
 * One picture through the Antigravity program (decision 0248), against a fake
 * `agy acp` that saves its picture where the real one does. No real program
 * runs and no allowance is used.
 */
import { spawn as nodeSpawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  antigravityImagePrompt,
  generateAntigravityImage,
  type AntigravityImageDeps,
} from '../src/antigravity-image'
import { AiRunError } from '../src/run-error'
import type { SubscriptionProgram } from '../src/subscription/locate'
import type { SubscriptionSpawn } from '../src/subscription/process'

const dirs: string[] = []
async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const FAKE_AGY = `
import { createInterface } from 'node:readline'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [mode, record] = process.env.FAKE_AGY.split('|')
const gemini = process.argv[process.argv.indexOf('--gemini-dir') + 1]
const agent = process.argv[process.argv.indexOf('--agent') + 1]
const note = (value) => appendFileSync(record, JSON.stringify(value) + '\\n')
const send = (value) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\\n')
const update = (value) => send({ method: 'session/update', params: { sessionId: 's1', update: value } })
const folder = join(gemini, 'antigravity-cli', 'brain', 's1')

// a 26-byte head is all the app reads of a PNG: the signature and the color type at byte 25
const png = (colorType) => {
  const bytes = Buffer.alloc(40)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes)
  bytes[25] = colorType
  return bytes
}
const save = (name, bytes) => {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, name), bytes)
}
const image = (status, extra = {}) =>
  update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', name: 'generate_image', status, ...extra })

note({
  args: process.argv.slice(2),
  settings: JSON.parse(readFileSync(join(gemini, 'antigravity-cli', 'settings.json'), 'utf8')),
  agent: readFileSync(join(gemini, 'config', 'agents', agent, 'agent.md'), 'utf8'),
})
createInterface({ input: process.stdin }).on('line', (line) => {
  const msg = JSON.parse(line)
  note(msg)
  if (msg.method === 'initialize') return send({ id: msg.id, result: { protocolVersion: 1 } })
  if (msg.method === 'session/set_config_option') return send({ id: msg.id, result: {} })
  if (msg.method === 'session/new') {
    if (mode === 'signed-out')
      return send({ id: msg.id, error: { code: -32000, message: 'Authentication required' } })
    return send({
      id: msg.id,
      result: {
        sessionId: 's1',
        _meta: { antigravity: { tier: { id: mode === 'paygo' ? 'paygo' : 'g1-pro-tier' } } },
        configOptions: [
          { id: 'model', currentValue: 'neon', options: [{ value: 'neon' }, { value: 'helium' }] },
          { id: 'thought_level', currentValue: 'high' },
        ],
        models: {
          currentModelId: 'neon-high',
          availableModels: ['neon-low', 'neon-high', 'helium-low', 'helium-high'].map((modelId) => ({ modelId })),
        },
      },
    })
  }
  if (msg.method !== 'session/prompt') return
  const end = () => send({ id: msg.id, result: { stopReason: 'end_turn' } })
  if (mode === 'limit') return send({ id: msg.id, error: { code: 1, message: 'RESOURCE_EXHAUSTED: quota' } })
  if (mode === 'silent') return
  if (mode === 'refuses') {
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'I cannot draw that.' } })
    return end()
  }
  if (mode === 'other-tool') {
    update({ sessionUpdate: 'tool_call', toolCallId: 'x', name: 'run_command', status: 'in_progress' })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'x', status: 'completed' })
    save('late.png', png(6))
    return
  }
  // what the request attached is kept beside the result, in a dot folder
  mkdirSync(join(folder, '.user_uploaded'), { recursive: true })
  writeFileSync(join(folder, '.user_uploaded', 'upload.png'), png(2))
  save('out.png', mode === 'big' ? Buffer.concat([png(6), Buffer.alloc(5000)]) : png(mode === 'opaque' ? 2 : 6))
  // the picture is there: the app does not wait for an end that never comes
  image('completed')
})
`

async function fakeAgy(mode: string): Promise<{
  deps: AntigravityImageDeps
  lines: () => Promise<Record<string, never>[]>
  session: () => string | undefined
}> {
  const dir = await tempDir('fake-agy-image-')
  const script = join(dir, 'agy.mjs')
  const record = join(dir, 'record.jsonl')
  await writeFile(script, FAKE_AGY)
  let session: string | undefined
  const program = {
    provider: 'antigravity',
    entry: script,
    command: process.execPath,
    prefixArgs: [script],
  } as unknown as SubscriptionProgram
  const spawn = ((command: string, args: readonly string[], options: object) =>
    nodeSpawn(command, args, {
      ...options,
      env: { ...process.env, FAKE_AGY: `${mode}|${record}` },
    })) as unknown as SubscriptionSpawn
  return {
    deps: {
      locate: async () => program,
      spawn,
      registry: null,
      killTree: (child) => void (child as unknown as { kill(): void }).kill(),
      createTempDir: async () => (session = await tempDir('agy-image-session-')),
    },
    lines: async () =>
      (await readFile(record, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
    session: () => session,
  }
}

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47]

describe('generateAntigravityImage', () => {
  it('takes the picture of a locked session whose only tool is the image tool', async () => {
    const { deps, lines, session } = await fakeAgy('draws')
    const outcome = await generateAntigravityImage(
      {
        prompt: '한글 "안녕"이 적힌 간판',
        aspectRatio: '16:9',
        references: [{ bytes: new Uint8Array([1, 2, 3]), mime: 'image/jpeg' }],
      },
      deps,
    )
    expect(outcome).toMatchObject({ kind: 'image', mime: 'image/png' })
    const bytes = (outcome as { bytes: Uint8Array }).bytes
    expect([...bytes.slice(0, 4)]).toEqual(PNG_HEAD)
    // the result, not the attached picture kept in the dot folder (color type 2)
    expect(bytes[25]).toBe(6)

    const [start, ...messages] = (await lines()) as unknown as [
      { args: string[]; settings: Record<string, unknown>; agent: string },
      ...{ method: string; params: Record<string, unknown> }[],
    ]
    expect(start.args).toEqual(
      expect.arrayContaining([
        'acp',
        '--process-per-session',
        '--sandbox',
        '--disable-telemetry',
        '--include-default-customizations=false',
      ]),
    )
    expect(start.args.join(' ')).not.toContain('skip-permissions')
    expect(start.settings).toMatchObject({ useG1Credits: false, toolPermission: 'request-review' })
    expect(start.agent).toContain('tools: [generate_image]')
    expect(start.agent).toContain('inheritMcp: false')

    const prompt = messages.find((m) => m.method === 'session/prompt')!.params.prompt
    expect(prompt).toEqual([
      { type: 'text', text: '한글 "안녕"이 적힌 간판\n\nPicture settings:\n- aspect ratio: 16:9' },
      { type: 'image', mimeType: 'image/jpeg', data: 'AQID' },
    ])
    expect(existsSync(session()!)).toBe(false)
  })

  it('runs the configured model at its lowest level', async () => {
    const { deps, lines } = await fakeAgy('draws')
    await generateAntigravityImage({ prompt: 'a cat', configuredModel: 'helium' }, deps)
    const set = (await lines())
      .map((line) => line as unknown as { method?: string; params?: Record<string, string> })
      .filter((line) => line.method === 'session/set_config_option')
      .map((line) => [line.params!.configId, line.params!.value])
    expect(set).toEqual([
      ['model', 'helium'],
      ['thought_level', 'low'],
    ])
  })

  it('refuses an opaque picture when transparency was asked for', async () => {
    const { deps } = await fakeAgy('opaque')
    expect(await generateAntigravityImage({ prompt: 'icon', transparent: true }, deps)).toEqual({
      kind: 'refused',
      message: expect.stringContaining('transparent background'),
    })
    const clear = await fakeAgy('draws')
    expect(
      await generateAntigravityImage({ prompt: 'icon', transparent: true }, clear.deps),
    ).toMatchObject({ kind: 'image' })
  })

  it('does not take a picture over the size limit', async () => {
    const { deps } = await fakeAgy('big')
    expect(await generateAntigravityImage({ prompt: 'a cat', maxBytes: 1000 }, deps)).toMatchObject(
      {
        kind: 'refused',
      },
    )
  })

  it('never draws on a login billed by usage, and starts nothing while turned off', async () => {
    const paygo = await fakeAgy('paygo')
    expect(await generateAntigravityImage({ prompt: 'a cat' }, paygo.deps)).toMatchObject({
      kind: 'unavailable',
      reason: 'not-subscription',
    })
    expect(JSON.stringify(await paygo.lines())).not.toContain('session/prompt')

    const off = await fakeAgy('draws')
    expect(await generateAntigravityImage({ prompt: 'a cat', off: true }, off.deps)).toMatchObject({
      kind: 'unavailable',
      reason: 'off',
    })
    expect(off.session()).toBeUndefined()
  })

  it('ends a run that used another tool and takes nothing from it', async () => {
    const { deps, session } = await fakeAgy('other-tool')
    await expect(generateAntigravityImage({ prompt: 'a cat' }, deps)).rejects.toMatchObject({
      kind: 'unsafe-tools',
    })
    expect(existsSync(session()!)).toBe(false)
  })

  it('passes on why no picture came', async () => {
    const { deps } = await fakeAgy('refuses')
    expect(await generateAntigravityImage({ prompt: 'a cat' }, deps)).toEqual({
      kind: 'refused',
      message: 'Antigravity did not make a picture. Antigravity said: I cannot draw that.',
    })
  })

  it.each([
    ['limit', 'rate-limit'],
    ['signed-out', 'signed-out'],
  ])('reports %s as %s', async (mode, kind) => {
    const { deps } = await fakeAgy(mode)
    const error = await generateAntigravityImage({ prompt: 'a cat' }, deps).catch((e) => e)
    expect(error).toBeInstanceOf(AiRunError)
    expect(error).toMatchObject({ kind, provider: 'antigravity' })
  })

  it('ends with the person’s stop, or after its time, and leaves no folder', async () => {
    const stopped = await fakeAgy('silent')
    const controller = new AbortController()
    const run = generateAntigravityImage(
      { prompt: 'a cat', signal: controller.signal },
      stopped.deps,
    )
    setTimeout(() => controller.abort(), 400)
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(existsSync(stopped.session()!)).toBe(false)

    const slow = await fakeAgy('silent')
    await expect(
      generateAntigravityImage({ prompt: 'a cat', timeoutMs: 600 }, slow.deps),
    ).rejects.toMatchObject({ kind: 'timeout' })
    expect(existsSync(slow.session()!)).toBe(false)
  })
})

describe('antigravityImagePrompt', () => {
  it('leaves a request without settings as it is', () => {
    expect(antigravityImagePrompt({ prompt: 'a cat', aspectRatio: 'auto' })).toBe('a cat')
  })
})
