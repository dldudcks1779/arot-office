/**
 * Keeps the video editor's server processes on this PC. Loaded before anything
 * else in the host and, through NODE_OPTIONS, in every Node process it starts.
 *
 * - sockets: only loopback addresses, local pipes and Unix sockets connect
 * - programs: only the media tools the editor needs start; a drawing browser
 *   is started so that it resolves no outside name
 *
 * Refusals are written to stderr as `[video-guard] ...` with the host only,
 * never a path or a query.
 */
'use strict'
const net = require('node:net')
const dgram = require('node:dgram')
const childProcess = require('node:child_process')
const { basename } = require('node:path')
const { syncBuiltinESMExports } = require('node:module')

if (!globalThis.__ieumVideoGuard) {
  globalThis.__ieumVideoGuard = true

  const LOOPBACK =
    /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|::1|\[::1\]|::ffff:127(\.\d{1,3}){3})$/i
  const isLocal = (host) =>
    host === undefined || host === null || host === '' || LOOPBACK.test(String(host))
  const note = (what) => process.stderr.write(`[video-guard] refused ${what}\n`)

  const connect = net.Socket.prototype.connect
  net.Socket.prototype.connect = function (...args) {
    // net.connect() hands its normalized argument array over as the first argument
    const first = Array.isArray(args[0]) ? args[0][0] : args[0]
    const target = first && typeof first === 'object' ? first : null
    const host = target
      ? target.path
        ? null
        : target.host
      : typeof args[1] === 'string'
        ? args[1]
        : null
    if (!isLocal(host)) {
      note(`connection to ${host}`)
      const error = Object.assign(new Error('outside connections are off in the video editor'), {
        code: 'ECONNREFUSED',
      })
      process.nextTick(() => this.destroy(error))
      return this
    }
    return connect.apply(this, args)
  }
  dgram.createSocket = () => {
    note('a datagram socket')
    throw new Error('outside connections are off in the video editor')
  }

  const ALLOWED = new Set([
    'ffmpeg',
    'ffprobe',
    'taskkill',
    // reads its own memory use and disk kind; started by the editor with fixed scripts
    'powershell',
    basename(process.execPath)
      .replace(/\.exe$/i, '')
      .toLowerCase(),
  ])
  const BROWSER = /^(chrome|chromium|chrome-headless-shell|headless_shell)$/
  const OFFLINE_BROWSER = [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    '--disable-background-networking',
    '--no-proxy-server',
  ]
  /** git keeps the project's versions in a store of its own; nothing that talks to another store runs. */
  const GIT_OUTSIDE = new Set([
    'clone',
    'fetch',
    'pull',
    'push',
    'remote',
    'ls-remote',
    'submodule',
  ])
  const isHistoryGit = (args) =>
    Array.isArray(args) &&
    String(args[0]).startsWith('--git-dir=') &&
    !args.some((arg) => GIT_OUTSIDE.has(String(arg)))

  /** The program and arguments to really start. A refused one becomes a name that does not exist (ENOENT). */
  const screened = (command, args) => {
    const name = basename(String(command))
      .replace(/\.(exe|cmd)$/i, '')
      .toLowerCase()
    if (BROWSER.test(name)) return [command, [...OFFLINE_BROWSER, ...(args ?? [])]]
    if (ALLOWED.has(name) || (name === 'git' && isHistoryGit(args))) return [command, args ?? []]
    note(`program ${name}`)
    return ['ieum-video-refused-program', []]
  }
  const { spawn, execFile } = childProcess
  childProcess.spawn = (command, args, options) => {
    if (!Array.isArray(args)) [args, options] = [[], args]
    return spawn(...screened(command, args), options ?? {})
  }
  childProcess.execFile = (command, ...rest) => {
    const args = Array.isArray(rest[0]) ? rest.shift() : []
    return execFile(...screened(command, args), ...rest)
  }
  for (const name of ['exec', 'execSync', 'fork']) {
    childProcess[name] = () => {
      note(name)
      throw new Error('not available in the video editor')
    }
  }
  for (const name of ['spawnSync', 'execFileSync']) {
    const run = childProcess[name]
    childProcess[name] = (command, args, options) => {
      if (!Array.isArray(args)) [args, options] = [[], args]
      return run(...screened(command, args), options)
    }
  }
  syncBuiltinESMExports()
}
