import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import {
  isAllowedVideoPermission,
  isAllowedVideoRequest,
  projectIdOf,
} from '../src/main/video-guard'

const run = promisify(execFile)
const GUARD = join(__dirname, '../host/guard.cjs')

describe('what the video tab may load', () => {
  const ports = new Set(['4001', '4002'])
  it.each([
    'http://127.0.0.1:4001/projects/a',
    'http://x.localhost:4002/p/film.html',
    'ws://127.0.0.1:4001/api/events',
    'blob:http://127.0.0.1:4001/1',
    'data:image/png;base64,AA==',
  ])('allows %s', (url) => expect(isAllowedVideoRequest(url, ports)).toBe(true))
  it.each([
    'https://assets.openfilm.dev/a.json',
    'http://127.0.0.1:9222/json',
    'http://127.0.0.1.example.com:4001/',
    'http://127.0.0.1:4001/api/update',
    'http://127.0.0.1:4001/api/diagnostics',
    'http://127.0.0.1:4001/api/community/index',
    'file:///C:/Windows/win.ini',
    'nonsense',
  ])('refuses %s', (url) => expect(isAllowedVideoRequest(url, ports)).toBe(false))
})

it('reads the project from an editor address', () => {
  expect(projectIdOf('http://127.0.0.1:1/projects/ab%20c?key=1')).toBe('ab c')
  expect(projectIdOf('http://127.0.0.1:1/')).toBeNull()
  expect(projectIdOf('nonsense')).toBeNull()
})

describe('the server process guard', () => {
  const inGuard = async (code: string): Promise<string> =>
    (
      await run(process.execPath, ['--require', GUARD, '--input-type=module', '-e', code])
    ).stdout.trim()

  it('refuses an outside fetch and lets a local server answer', async () => {
    const out = await inGuard(`
      import { createServer } from 'node:http'
      const s = createServer((q, r) => r.end('local')).listen(0, '127.0.0.1', async () => {
        const local = await (await fetch('http://127.0.0.1:' + s.address().port)).text()
        const outside = await fetch('http://192.0.2.1/').then(() => 'reached', (e) => e.cause?.code)
        const named = await fetch('https://example.com/').then(() => 'reached', (e) => e.cause?.code)
        console.log([local, outside, named].join(' ')); process.exit(0)
      })`)
    expect(out).toBe('local ECONNREFUSED ECONNREFUSED')
  })

  it('lets git run on the history store only', async () => {
    const out = await inGuard(`
      import { spawn } from 'node:child_process'
      const tell = (args) => new Promise((r) => spawn('git', args).on('error', (e) => r(e.code)).on('close', () => r('ran')))
      console.log(await tell(['--git-dir=/nowhere', 'status']), await tell(['clone', 'https://example.com/x']),
        await tell(['--git-dir=/nowhere', 'fetch', 'https://example.com/x']))`)
    expect(out).toBe('ran ENOENT ENOENT')
  })

  it('starts no program outside its list, also through a named import', async () => {
    const out = await inGuard(`
      import { spawn, exec } from 'node:child_process'
      spawn('npx', ['-y', 'x']).on('error', (e) => {
        let shell = 'ran'
        try { exec('echo 1') } catch { shell = 'refused' }
        console.log(e.code, shell)
      })`)
    expect(out).toBe('ENOENT refused')
  })
})

describe('what the tab may have of the PC', () => {
  const editor = 'http://127.0.0.1:5123'
  const may = (permission: string, media: string[] = [], origin = `${editor}/`) =>
    isAllowedVideoPermission(permission, { origin, media }, editor)

  it('is the microphone, for the editing page alone', () => {
    expect(may('media', ['audio'])).toBe(true)
    expect(may('media', ['audio'], 'http://localhost:5124/')).toBe(false)
    expect(may('media', ['audio'], '')).toBe(false)
    expect(isAllowedVideoPermission('media', { origin: '', media: ['audio'] }, null)).toBe(false)
  })

  it('is never the camera or anything else', () => {
    expect(may('media', ['video'])).toBe(false)
    expect(may('media', ['audio', 'video'])).toBe(false)
    expect(may('media')).toBe(false)
    expect(may('geolocation')).toBe(false)
    expect(may('fullscreen')).toBe(true)
  })
})
