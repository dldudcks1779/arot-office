import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { readFile, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { createInterface } from 'node:readline'

const MODERN = '2026-07-28'
const LEGACY = '2025-11-25'
const SKILLS = 'io.modelcontextprotocol/skills'
const CLIENT = { name: 'IeumOffice packaged smoke', version: '1' }
const SKILL_URIS = ['skill://ieumoffice-hwpx/SKILL.md', 'skill://ieumoffice-pptx/SKILL.md']
const ACCEPT = 'application/json, text/event-stream'
const TIMEOUT = 120_000

async function withDeadline(promise, ms, message) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function envelope(skills = true) {
  return {
    'io.modelcontextprotocol/protocolVersion': MODERN,
    'io.modelcontextprotocol/clientInfo': CLIENT,
    'io.modelcontextprotocol/clientCapabilities': skills ? { extensions: { [SKILLS]: {} } } : {},
  }
}

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function start(binary, bundle, cwd, args, preload) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(path|systemroot|systemdrive|windir|comspec|pathext|programfiles(\(x86\))?|commonprogramfiles(\(x86\))?)$/i.test(
        name,
      ),
    ),
  )
  Object.assign(env, {
    ELECTRON_RUN_AS_NODE: '1',
    GENOFFICE_APP_BIN: binary,
    GENOFFICE_HOME: cwd,
    GENOFFICE_AUTH_DIR: cwd,
    GENOFFICE_USER_DATA: cwd,
    GENOFFICE_AI_SETTINGS: join(cwd, 'ai-settings.json'),
    GENOFFICE_AUDIT_LOG: 'off',
    GENOFFICE_ALLOWED_ROOTS: cwd,
    TEMP: cwd,
    TMP: cwd,
  })
  const started = performance.now()
  const child = spawn(
    binary,
    [...(preload ? ['--require', preload] : []), bundle, 'mcp', ...args],
    {
      cwd,
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  let diagnostics = ''
  const capture = (data) => {
    diagnostics = (diagnostics + data.toString()).slice(-12000)
  }
  child.stderr.on('data', capture)
  child.stdin.on('error', capture)
  const exited = new Promise((resolve) => {
    child.once('error', (error) => resolve({ error }))
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  const logs = createInterface({ input: child.stderr })
  const listening = new Promise((resolve) => {
    logs.on('line', (line) => {
      const match = /^\[mcp\] listening on (http:\/\/127\.0\.0\.1:\d+)\/mcp\b/.exec(line)
      if (match) resolve(match[1])
    })
  })
  const lines = createInterface({ input: child.stdout })
  const pending = new Map()
  const receiveError = exited.then((result) => {
    throw new Error(
      'Packaged CLI exited before replying: ' + JSON.stringify(result) + '\n' + diagnostics,
    )
  })
  void receiveError.catch(() => undefined)
  lines.on('line', (line) => {
    try {
      const reply = JSON.parse(line)
      pending.get(reply.id)?.resolve(reply)
    } catch {
      for (const waiter of pending.values())
        waiter.reject(new Error('Non-JSON stdio line: ' + line))
    }
  })
  let id = 0
  return {
    elapsed: () => performance.now() - started,
    async address() {
      return withDeadline(
        Promise.race([listening, receiveError]),
        30_000,
        'Packaged HTTP server did not start',
      )
    },
    async send(method, params = {}, timeout = TIMEOUT) {
      const requestId = ++id
      const reply = new Promise((resolve, reject) => pending.set(requestId, { resolve, reject }))
      try {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }) + '\n')
        return await withDeadline(
          Promise.race([reply, receiveError]),
          timeout,
          'No packaged stdio response for ' + method,
        )
      } finally {
        pending.delete(requestId)
      }
    },
    notify(method) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n')
    },
    async close() {
      child.stdin.end()
      try {
        const result = await withDeadline(exited, 10_000, 'Packaged CLI did not exit on shutdown')
        assert.equal(result.code, 0, 'Packaged CLI shutdown failed: ' + diagnostics)
      } catch (error) {
        child.kill()
        await withDeadline(exited, 5000, 'Could not stop packaged CLI')
        throw error
      } finally {
        lines.close()
        logs.close()
      }
    },
  }
}

function resultOf(reply, description) {
  assert.equal(reply.error, undefined, description + ': ' + JSON.stringify(reply.error))
  assert.ok(reply.result, description + ' returned no result')
  return reply.result
}

function stdio(client, modern) {
  return async (method, params = {}, options = {}) =>
    resultOf(
      await client.send(
        method,
        modern ? { ...params, _meta: envelope(options.skills) } : params,
        options.timeout,
      ),
      method,
    )
}

async function verifySkills(rpc) {
  const listed = await rpc('skills/list')
  assert.deepEqual(
    listed.skills.map(({ uri }) => uri),
    SKILL_URIS,
  )
  for (const [index, uri] of SKILL_URIS.entries()) {
    const metadata = await rpc('skills/get', { uri })
    assert.deepEqual(metadata.skill, listed.skills[index])
    assert.equal(metadata.skill.frontmatter.name, uri.split('/')[2])
    const { contents } = await rpc('resources/read', { uri })
    assert.equal(contents.length, 1)
    assert.equal(contents[0].uri, uri)
    const { text } = contents[0]
    assert.match(text, /^---\r?\n/)
    assert.deepEqual(metadata.skill.resources, [
      { uri, digest: 'sha256:' + hash(text), size: Buffer.byteLength(text, 'utf8') },
    ])
  }
}

async function tool(rpc, name, args, expected = 'ok') {
  const result = await rpc('tools/call', { name, arguments: args })
  const text = result.content?.filter((item) => item.type === 'text') ?? []
  const envelope = text
    .map(({ text }) => {
      try {
        return JSON.parse(text)
      } catch {
        return null
      }
    })
    .find((item) => ['ok', 'error', 'partial'].includes(item?.status))
  assert.ok(envelope, name + ' returned no JSON envelope: ' + JSON.stringify(text))
  assert.equal(envelope.status, expected, name + ': ' + JSON.stringify(envelope))
  assert.equal(Boolean(result.isError), expected === 'error', name + ' isError')
  return { envelope, content: result.content }
}

async function stdioSmoke(run, cwd) {
  const modern = run([])
  try {
    const rpc = stdio(modern, true)
    const discovery = await rpc('server/discover', {}, { timeout: 3000 })
    const discoveredMs = modern.elapsed()
    assert.ok(discoveredMs <= 3000, 'Packaged stdio discovery took ' + discoveredMs + ' ms')
    assert.ok(discovery.supportedVersions.includes(MODERN))
    assert.ok(discovery.capabilities.extensions[SKILLS])
    await verifySkills(rpc)
    const guide = await rpc('resources/read', { uri: 'ieumoffice://guide/hwp' }, { skills: false })
    assert.match(guide.contents[0].text, /replace_text/)
    const listed = await rpc('tools/list', {}, { skills: false })
    assert.ok(listed.tools.some(({ name }) => name === 'hwp_apply'))
    await editHwpx(rpc, cwd)
    console.log('Packaged stdio discovery: ' + Math.round(discoveredMs) + ' ms')
  } finally {
    await modern.close()
  }

  const legacy = run([])
  try {
    const rpc = stdio(legacy, false)
    const init = await rpc('initialize', {
      protocolVersion: LEGACY,
      clientInfo: CLIENT,
      capabilities: {},
    })
    assert.equal(init.protocolVersion, LEGACY)
    assert.equal(init.serverInfo.name, 'ieumoffice')
    legacy.notify('notifications/initialized')
    const guide = await rpc('resources/read', { uri: 'ieumoffice://guide/hwp' })
    assert.match(guide.contents[0].text, /replace_text/)
    await verifyLegacyRead(rpc, join(cwd, 'fixture.hwpx'))
    console.log('Packaged legacy stdio: guide, tool list and HWPX read')
  } finally {
    await legacy.close()
  }
}

async function verifyLegacyRead(rpc, file) {
  const listed = await rpc('tools/list')
  assert.ok(listed.tools.some(({ name }) => name === 'hwp_read'))
  const read = await tool(rpc, 'hwp_read', { file })
  assert.match(read.envelope.detail.text, /MCP fixture repaired paragraph/)
}

async function editHwpx(rpc, cwd) {
  const file = join(cwd, 'fixture.hwpx')
  const before = 'MCP fixture original paragraph'
  const after = 'MCP fixture corrected paragraph'
  const insert = 'MCP fixture insertion once'
  const add = { op: 'insert_paragraphs', where: 'after', anchor: after, paragraphs: [insert] }
  const bad = { op: 'replace_text', find: 'MCP fixture missing text', replace: 'unused' }
  const replace = { op: 'replace_text', find: before, replace: after }
  await tool(rpc, 'create_hwp', {
    type: 'hwpx',
    out: file,
    ops: [{ op: 'insert_paragraphs', where: 'end', paragraphs: [before] }],
  })
  const original = hash(await readFile(file))
  const read = async () => (await tool(rpc, 'hwp_read', { file })).envelope.detail.text
  assert.match(await read(), /MCP fixture original paragraph/)
  await tool(rpc, 'hwp_apply', { file, ops: [replace], dry_run: true })
  assert.equal(hash(await readFile(file)), original, 'HWPX preview wrote to disk')
  const rejected = await tool(rpc, 'hwp_apply', { file, ops: [replace, bad] }, 'error')
  assert.equal(rejected.envelope.error, 'op_rejected')
  assert.equal(hash(await readFile(file)), original, 'HWPX atomic failure wrote to disk')

  await tool(rpc, 'hwp_apply', { file, ops: [replace] })
  assert.match(await read(), /MCP fixture corrected paragraph/)
  const partial = await tool(
    rpc,
    'hwp_apply',
    { file, ops: [add, bad], best_effort: true },
    'partial',
  )
  assert.ok(partial.content[0].text.includes('partial'))
  assert.deepEqual(
    partial.envelope.detail.failures.map(({ index }) => index),
    [1],
  )
  const actual = await read()
  assert.equal(actual.split(insert).length - 1, 1)
  const failedOps = [add, { ...bad, find: after, replace: 'MCP fixture repaired paragraph' }]
  await tool(rpc, 'hwp_apply', {
    file,
    ops: partial.envelope.detail.failures.map(({ index }) => failedOps[index]),
  })
  const repaired = await read()
  assert.match(repaired, /MCP fixture repaired paragraph/)
  assert.equal(
    repaired.split(insert).length - 1,
    1,
    'HWPX retry duplicated the successful operation',
  )
  console.log('HWPX: read, dry run, atomic failure, edit, partial result and retry')
}

function loopbackUrl(origin, location) {
  const parsed = new URL(location)
  assert.equal(parsed.origin, origin, 'Expected a URL on the fixture listener')
  return parsed
}

function httpClient(origin, token) {
  let id = 0
  const auth = { authorization: 'Bearer ' + token }
  async function post(method, params, requestHeaders, notification = false) {
    const requestId = notification ? undefined : ++id
    const response = await fetch(origin + '/mcp', {
      method: 'POST',
      headers: { ...auth, accept: ACCEPT, 'content-type': 'application/json', ...requestHeaders },
      body: JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }),
      signal: AbortSignal.timeout(TIMEOUT),
      redirect: 'error',
    })
    const text = await response.text()
    assert.equal(response.status, notification ? 202 : 200, method + ': ' + text)
    if (notification) return
    const packet = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data: '))
      .at(-1)
    const reply = JSON.parse(packet ? packet.slice(6) : text)
    assert.equal(reply.id, requestId)
    return { result: resultOf(reply, method), headers: response.headers }
  }

  return {
    async modern(method, params = {}, { skills = true } = {}) {
      const name = method === 'resources/read' ? params.uri : params.name
      const { result, headers } = await post(
        method,
        { ...params, _meta: envelope(skills) },
        {
          'mcp-protocol-version': MODERN,
          'mcp-method': method,
          ...(name ? { 'mcp-name': name } : {}),
          connection: 'close',
        },
      )
      assert.equal(headers.has('mcp-session-id'), false, method + ' opened a modern session')
      return result
    },
    async legacy() {
      const { result, headers } = await post(
        'initialize',
        { protocolVersion: LEGACY, clientInfo: CLIENT, capabilities: {} },
        {},
      )
      assert.equal(result.protocolVersion, LEGACY)
      const id = headers.get('mcp-session-id')
      assert.ok(id)
      const session = { 'mcp-session-id': id, 'mcp-protocol-version': LEGACY }
      await post('notifications/initialized', undefined, session, true)
      return {
        request: async (method, params) => (await post(method, params, session)).result,
        async close() {
          const response = await fetch(origin + '/mcp', {
            method: 'DELETE',
            headers: { ...auth, ...session },
            signal: AbortSignal.timeout(5000),
            redirect: 'error',
          })
          assert.equal(response.status, 200)
          await response.text()
        },
      }
    },
    async upload(filename, bytes) {
      const response = await fetch(origin + '/files/' + filename, {
        method: 'PUT',
        headers: auth,
        body: bytes,
        signal: AbortSignal.timeout(TIMEOUT),
        redirect: 'error',
      })
      assert.equal(response.status, 201)
      const { url } = await response.json()
      return loopbackUrl(origin, url).href
    },
    async download(location) {
      const response = await fetch(loopbackUrl(origin, location), {
        headers: auth,
        signal: AbortSignal.timeout(TIMEOUT),
        redirect: 'error',
      })
      assert.equal(response.status, 200)
      return Buffer.from(await response.arrayBuffer())
    },
  }
}

async function httpSmoke(run, preload, cwd) {
  const token = randomBytes(24).toString('hex')
  const server = run(['--http', '0', '--host', '127.0.0.1', '--token', token], preload)
  try {
    const client = httpClient(await server.address(), token)
    const legacy = await client.legacy()
    try {
      const discovery = await client.modern('server/discover')
      assert.ok(discovery.supportedVersions.includes(MODERN))
      assert.ok(discovery.capabilities.extensions[SKILLS])
      await verifySkills(client.modern)
      const guide = await legacy.request('resources/read', { uri: 'ieumoffice://guide/hwp' })
      assert.match(guide.contents[0].text, /replace_text/)
      const file = await client.upload('fixture.hwpx', await readFile(join(cwd, 'fixture.hwpx')))
      await verifyLegacyRead(legacy.request, file)
    } finally {
      await legacy.close()
    }
    const start = await tool(client.modern, 'deck_start', {
      dir: 'Packaged test presentation',
      style: '# Style\n\nPalette: #112233 on white.',
      outline: {
        core_hook: 'One packaged test presentation',
        pages: [
          {
            title: 'Cover',
            type: 'cover',
            layout: 'cover_typography_hero',
            brief: 'Cover: use a bold title with the 2024 figure and source from the brief.',
            image_queries: [],
          },
        ],
      },
    })
    const dir = start.envelope.detail.deck
    assert.match(dir, /^deck-[0-9a-f]{32}$/)
    await tool(client.modern, 'deck_page', {
      dir,
      index: 0,
      page: {
        title: 'Cover',
        type: 'cover',
        layout: 'cover_typography_hero',
        elements: [
          {
            type: 'text',
            x: 80,
            y: 80,
            w: 800,
            h: 80,
            paragraphs: [
              { runs: [{ text: 'Packaged MCP presentation', sizePt: 28, color: '#112233' }] },
            ],
          },
        ],
      },
    })
    const built = await tool(client.modern, 'deck_build', { dir })
    const file = built.envelope.output_url
    assert.ok(built.envelope.detail.next.includes(file))
    const downloaded = await client.download(file)
    assert.ok(downloaded.length > 1000)
    assert.equal(downloaded.subarray(0, 2).toString(), 'PK')
    const audited = await tool(client.modern, 'slides_audit', { file })
    assert.ok(Array.isArray(audited.envelope.detail.issues))
    const rendered = await tool(client.modern, 'slides_render', { file })
    const png = rendered.content.find(
      ({ type, mimeType }) => type === 'image' && mimeType === 'image/png',
    )
    assert.ok(png, 'slides_render did not return a PNG attachment')
    assert.equal(Buffer.from(png.data, 'base64').subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    const read = await tool(client.modern, 'slides_read', { file })
    assert.match(JSON.stringify(read.envelope.detail), /Packaged MCP presentation/)
    console.log(
      'Loopback HTTP: legacy guide, tool list and HWPX read, modern skills, staged PPTX, download, render, audit and read',
    )
  } finally {
    await server.close()
  }
}

async function main(argv) {
  assert.ok(
    argv.length === 2 && argv[0] === '--app-dir' && isAbsolute(argv[1]),
    'Usage: node packages/cli/tests/mcp-bundled-protocol.smoke.mjs --app-dir <absolute win-unpacked directory>',
  )
  const binary = join(argv[1], 'IeumOffice.exe')
  const bundle = join(argv[1], 'resources', 'cli', 'genoffice.cjs')
  for (const file of [binary, bundle]) {
    assert.ok((await stat(file).catch(() => null))?.isFile(), 'Missing packaged file: ' + file)
  }
  const scratchRoot = await realpath(tmpdir())
  const cwd = await realpath(await mkdtemp(join(scratchRoot, 'ieum-mcp-packaged-smoke-')))
  assert.equal(dirname(cwd), scratchRoot, 'Fixture directory is outside the temporary directory')
  try {
    await writeFile(join(cwd, 'ai-settings.json'), '{}')
    // Closing the parent pipe asks the real Windows HTTP CLI to take its SIGTERM cleanup path.
    const preload = join(cwd, 'packaged-http-fixture.cjs')
    await writeFile(
      preload,
      [
        "const childProcess = require('node:child_process')",
        'const spawn = childProcess.spawn',
        'childProcess.spawn = function (command, args, options) {',
        "  if (args?.includes('--headless-export')) {",
        '    if (command !== process.env.GENOFFICE_APP_BIN) {',
        "      throw new Error('Headless export must use the fixture package')",
        '    }',
        "    args = ['--user-data-dir=' + process.env.GENOFFICE_USER_DATA, ...args]",
        '  }',
        '  return spawn.call(this, command, args, options)',
        '}',
        "require('node:module').syncBuiltinESMExports()",
        "process.stdin.once('end', () => process.emit('SIGTERM'))",
        'process.stdin.resume()',
        '',
      ].join('\n'),
    )
    const run = (args, setup) => start(binary, bundle, cwd, args, setup)
    await stdioSmoke(run, cwd)
    await httpSmoke(run, preload, cwd)
  } finally {
    assert.equal(await realpath(cwd), cwd, 'Fixture directory changed during the test')
    await rm(cwd, { recursive: true, force: true })
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.stack ?? String(error))
  process.exitCode = 1
})
