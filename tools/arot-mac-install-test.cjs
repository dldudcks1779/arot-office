// On a native Mac after npm ci:
// node tools/arot-mac-install-test.cjs <release.dmg> <path/to/Contents/MacOS/arot-office>
// The input application is read-only. Both swap targets live under mkdtemp.
const assert = require('node:assert/strict')
const cp = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { basename, join, resolve } = require('node:path')
const ts = require('typescript')

async function verify(root, dmg, executable) {
  const match = /^arot-office-(\d+\.\d+\.\d+)-(arm64|x64)\.dmg$/.exec(basename(dmg))
  assert(match)
  const [, version, arch] = match
  assert.equal(arch, process.arch)

  const input = join(__dirname, '../apps/shell/src/main/arot-mac-install.ts')
  const js = join(root, 'installer.cjs')
  fs.writeFileSync(
    js,
    ts.transpileModule(fs.readFileSync(input, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  )
  const { stageArotMacUpdate, launchArotMacUpdate } = require(js)

  // A small, signed "old version" with the production executable's architecture.
  const app = join(root, 'arot-office.app')
  const contents = join(app, 'Contents')
  const execPath = join(contents, 'MacOS', 'arot-office')
  const plist = join(contents, 'Info.plist')
  fs.mkdirSync(join(contents, 'MacOS'), { recursive: true })
  fs.copyFileSync(executable, execPath)
  fs.chmodSync(execPath, 0o755)
  fs.writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
    <plist version="1.0"><dict>
      <key>CFBundleIdentifier</key><string>local.arot.office</string>
      <key>CFBundleName</key><string>arot-office</string>
      <key>CFBundleExecutable</key><string>arot-office</string>
      <key>CFBundlePackageType</key><string>APPL</string>
      <key>CFBundleVersion</key><string>1</string>
      <key>CFBundleShortVersionString</key><string>0.0.0</string>
    </dict></plist>`,
  )
  cp.execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app])
  const installedVersion = () =>
    cp
      .execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', plist], {
        encoding: 'utf8',
      })
      .trim()

  const opener = join(root, 'reject-open')
  fs.writeFileSync(
    opener,
    `#!/bin/sh
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$1/Contents/Info.plist" >> "$0.log"
exit 1
`,
    { mode: 0o700 },
  )

  for (const restart of [true, false]) {
    const update = await stageArotMacUpdate({ dmg, version }, { execPath })
    assert.equal(installedVersion(), '0.0.0')
    assert.equal(update.bundle, app)
    // Replace just the waiting PID and opener. Exercise the actual detached
    // helper, forcing one restart failure to prove the previous app is restored.
    const spawn = cp.spawn
    const fakeApp = spawn('/bin/sleep', ['0.5'])
    let helper
    cp.spawn = (file, args, options) => {
      assert.equal(file, '/bin/sh')
      assert.equal(args[3], String(process.pid))
      assert.equal(args.at(-1), '/usr/bin/open')
      args[3] = String(fakeApp.pid)
      args[args.length - 1] = opener
      helper = spawn(file, args, options)
      return helper
    }
    try {
      assert.equal(launchArotMacUpdate(update, restart), true)
      assert.equal(launchArotMacUpdate(update, restart), false)
    } finally {
      cp.spawn = spawn
    }
    helper.ref()
    assert.deepEqual(await once(helper, 'close'), [restart ? 1 : 0, null])
    assert.equal(installedVersion(), restart ? '0.0.0' : version)
    assert.equal(fs.readFileSync(opener + '.log', 'utf8').trim(), version + '\n0.0.0')
    cp.execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
    assert.equal(fs.existsSync(update.directory), false)
  }
  console.log('Passed DMG staging, failed restart rollback and clean-quit update', version, arch)
}

assert.equal(process.platform, 'darwin')
const root = fs.mkdtempSync(join(tmpdir(), "arot 'mac' test-"))
verify(root, resolve(process.argv[2]), resolve(process.argv[3]))
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => fs.rmSync(root, { recursive: true, force: true }))
