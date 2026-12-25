// CI checks the production release client using an ephemeral Contents: read token.
// Download the last published release into a test-only directory. Nothing is installed.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

async function run() {
  const token = process.env.GH_TOKEN
  assert(token && process.env.GITHUB_ACTIONS === 'true')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arot-feed-'))
  try {
    const js = path.join(root, 'arot-release.cjs')
    const input = path.join(__dirname, '../apps/shell/src/main/arot-release.ts')
    fs.writeFileSync(
      js,
      ts.transpileModule(fs.readFileSync(input, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
    )
    const { findArotRelease, downloadArotRelease, verifyArotFile } = require(js)
    const release = await findArotRelease(token, '0.0.0')
    assert(release)
    const file = await downloadArotRelease(token, release, root)
    await verifyArotFile(file, release)
    assert.equal(await findArotRelease(token, release.version), null)
    console.log(
      'PASS: private latest release, full download, SHA-256 and no-op on same version',
      release.filename,
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 })
  }
}
run().catch(() => {
  console.error('Private release feed check failed')
  process.exitCode = 1
})
