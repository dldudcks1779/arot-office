// Only exercise the home page and IPC, with a fresh profile and an in-memory GitHub fixture.
// The Windows-only --apply mode is restricted to a disposable GitHub-hosted VM.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright-core')
const version = require('../apps/shell/package.json').version
const exe = path.resolve(process.argv[2] || process.env.AROT_EXE)
const apply = process.argv.includes('--apply')
const mac = process.platform === 'darwin'
const profile = fs.mkdtempSync(path.join(mac ? '/tmp' : os.tmpdir(), 'arot-up-'))
const updateDir = path.join(profile, 'arot-updates')
const disabledFile = path.join(updateDir, 'disabled')
const retiredFile = path.join(updateDir, 'access.bin')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fixture = { id: 1511446106, full_name: 'dldudcks1779/arot-office', private: false }

async function run() {
  if (apply) {
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
    assert.equal(process.env.GITHUB_ACTIONS, 'true')
    assert.equal(process.platform, 'win32')
    assert.equal(
      path.dirname(exe).toLowerCase(),
      path.join(process.env.LOCALAPPDATA, 'Programs', 'arot-office').toLowerCase(),
    )
  }
  // The public client must retire an old profile's credential file without using it.
  fs.mkdirSync(updateDir)
  fs.writeFileSync(retiredFile, 'test migration')
  const env = { ...process.env, GENOFFICE_USER_DATA: profile, GENOFFICE_NO_SPARE_VIEW: '1' }
  for (const key of ['ELECTRON_RUN_AS_NODE', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key]
  const app = await electron.launch({
    executablePath: exe,
    args: ['--user-data-dir=' + profile],
    env,
    timeout: 45000,
  })
  let exited = false
  try {
    // Intercept before opening settings. The first check is the production startup timer.
    await app.evaluate(
      ({ app }, { repo, version }) => {
        if (app.getVersion() !== version) throw Error('version')
        const base = 'https://api.github.com/repos/' + repo.full_name
        const test = (global.arotFeedTest = { latestChecks: 0, offline: false })
        global.fetch = async (url, options) => {
          const headers = new Headers(options?.headers)
          if (
            headers.has('authorization') ||
            headers.has('cookie') ||
            options?.credentials !== 'omit' ||
            options.redirect !== 'manual'
          )
            throw Error('Expected an anonymous request')
          if (url === base) return Response.json(repo)
          if (url === base + '/releases/latest') {
            test.latestChecks++
            if (test.offline) return new Response(null, { status: 503 })
            if (test.install) {
              const { installer, next, sha } = test.install
              return Response.json({
                tag_name: 'v' + next,
                draft: false,
                prerelease: false,
                assets: [
                  {
                    id: 77,
                    name: 'arot-office-Setup-' + next + '-x64.exe',
                    state: 'uploaded',
                    digest: 'sha256:' + sha,
                    size: process.getBuiltinModule('fs').statSync(installer).size,
                  },
                ],
              })
            }
            return Response.json({ tag_name: 'v' + version, draft: false, prerelease: false })
          }
          if (test.install && url === base + '/releases/assets/77') {
            if (headers.get('accept') !== 'application/octet-stream') throw Error('Wrong accept')
            const fs = process.getBuiltinModule('fs')
            const { Readable } = process.getBuiltinModule('stream')
            return new Response(Readable.toWeb(fs.createReadStream(test.install.installer)))
          }
          throw Error('Unexpected request')
        }
      },
      { repo: fixture, version },
    )
    const page = await app.firstWindow({ timeout: 30000 })
    page.setDefaultTimeout(15000)
    await page.locator('.office-settings').click()
    await page.locator('.set-nav').getByText('업데이트', { exact: true }).click()
    const panel = page.getByTestId('arot-updates')
    await panel.waitFor()
    const current = () => page.evaluate(() => window.aiOffice.arotUpdate.get())
    const state = await current()
    assert.equal(state.currentVersion, version)
    const toggle = panel.getByRole('switch', { name: '자동 업데이트' })
    const check = panel.getByRole('button', { name: '지금 확인' })
    const latest = panel.getByText('최신 버전입니다.', { exact: true })
    assert.equal(state.enabled, true)
    assert.equal(state.mounted, false)
    assert.equal(await toggle.isChecked(), true)
    assert.equal(await panel.locator('input, form').count(), 0)
    assert.doesNotMatch(await panel.innerText(), /로그인|토큰|저장소 연결/)
    assert.equal(fs.existsSync(retiredFile), false)
    await latest.waitFor({ timeout: 30000 })
    assert.equal(await app.evaluate(() => global.arotFeedTest.latestChecks), 1)
    console.log('PASS: anonymous automatic startup check, profile migration, version', version)
    if (!process.env.CI) {
      fs.mkdirSync('arot-qa', { recursive: true })
      await page.screenshot({ path: 'arot-qa/updates.png' })
    }
    await toggle.click()
    await panel.locator('[role=switch][aria-checked=false]').waitFor()
    assert.equal((await current()).phase, 'disabled')
    assert.equal(fs.existsSync(disabledFile), true)
    await check.click()
    await latest.waitFor()
    assert.equal((await current()).enabled, false)
    assert.equal(fs.existsSync(disabledFile), true)
    assert.equal(await app.evaluate(() => global.arotFeedTest.latestChecks), 2)
    console.log('PASS: manual check while automatic checks are disabled')
    await app.evaluate(() => {
      global.arotFeedTest.offline = true
    })
    await toggle.click()
    await panel.locator('[role=status].update-error').waitFor()
    assert.equal(await toggle.isChecked(), true)
    assert.equal((await current()).phase, 'error')
    assert.equal(fs.existsSync(disabledFile), false)
    await app.evaluate(() => {
      global.arotFeedTest.offline = false
    })
    await check.click()
    await latest.waitFor()
    assert.equal((await current()).enabled, true)
    assert.equal(await app.evaluate(() => global.arotFeedTest.latestChecks), 4)
    assert.equal(fs.existsSync(retiredFile), false)
    console.log('PASS: re-enable triggers a check, reports network errors and retries')
    if (apply) {
      // Deliver the actual installer as the next synthetic release to the installed app.
      const parts = version.split('.').map(Number)
      parts[2]++
      const next = parts.join('.')
      const installer = process.env.AROT_SETUP
      const sha = crypto.createHash('sha256').update(fs.readFileSync(installer)).digest('hex')
      assert.equal(sha, process.env.AROT_SHA)
      await app.evaluate(
        (_, install) => {
          global.arotFeedTest.install = install
        },
        { installer, next, sha },
      )
      await check.click()
      await panel.getByRole('button', { name: '다시 시작 및 설치' }).waitFor({ timeout: 90000 })
      assert.equal((await current()).availableVersion, next)
      const marker = path.join(path.dirname(exe), 'arot-old-install.marker')
      fs.writeFileSync(marker, 'test')
      console.log('PASS: verified bytes staged by installed app, quitting normally')
      const end = app.waitForEvent('close', { timeout: 30000 })
      await app.evaluate(({ app }) => {
        setImmediate(() => app.quit())
      })
      await end
      exited = true
      for (let i = 0; i < 120 && fs.existsSync(marker); i++) await sleep(1000)
      assert(!fs.existsSync(marker), 'The old installation was not replaced')
      console.log('PASS: installer launched on quit')
      return
    }
  } finally {
    if (!exited) await app.close()
    if (!apply) {
      // Chromium's dictionary process may release a Windows file handle after the main process.
      await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    }
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
