// Exercise the anonymous production client on the current host, or use --all
// to check Windows and both Mac installers. No installer is ever executed.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { compileFunction } = require('node:vm')
const ts = require('typescript')

// Pin all checks to one response per metadata endpoint, saving anonymous API quota.
// Installer bodies always stream directly from GitHub.
const metadata = new Map()
async function anonymousFetch(url, options) {
  const headers = new Headers(options.headers)
  assert.equal(options.credentials, 'omit')
  assert(!headers.has('authorization') && !headers.has('cookie'))
  if (headers.get('accept') !== 'application/vnd.github+json') return fetch(url, options)
  const key = String(url)
  if (!metadata.has(key)) {
    const response = await fetch(url, options)
    if (!response.ok) return response
    // Capture the body now. A live Response stays connected to the metadata
    // request's 30s signal even after a much longer installer download finishes.
    metadata.set(key, await response.text())
  }
  return new Response(metadata.get(key), { headers: { 'Content-Type': 'application/json' } })
}

async function run() {
  const flags = process.argv.slice(2)
  assert(flags.length === 0 || (flags.length === 1 && flags[0] === '--all'))
  const targets = flags.length
    ? [
        ['win32', 'x64'],
        ['darwin', 'arm64'],
        ['darwin', 'x64'],
      ]
    : [[process.platform, process.arch]]
  const input = path.join(__dirname, '../apps/shell/src/main/arot-release.ts')
  const { outputText } = ts.transpileModule(fs.readFileSync(input, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  // Only the release client's platform selection changes. Node's filesystem
  // and networking keep their native process and host platform.
  const load = compileFunction(outputText, ['exports', 'require', 'process', 'fetch'])
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arot-feed-'))
  try {
    const distinct = new Set()
    for (const [platform, arch] of targets) {
      const client = {}
      load(client, require, { platform, arch }, anonymousFetch)
      const release = await client.findArotRelease('0.0.0')
      assert(release && !distinct.has(release.assetId))
      distinct.add(release.assetId)
      const file = await client.downloadArotRelease(release, root)
      await client.verifyArotFile(file, release)
      assert.equal(await client.findArotRelease(release.version), null)
      fs.unlinkSync(file)
      console.log(
        'PASS public latest, anonymous download, SHA-256 and same-version skip',
        release.filename,
        release.sha256,
      )
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 })
  }
}
run().catch((error) => {
  console.error('Public release feed check failed', error?.code ?? 'unexpected error')
  process.exitCode = 1
})
