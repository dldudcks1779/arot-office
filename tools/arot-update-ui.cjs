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
const tokenFile = path.join(profile, 'arot-updates', 'access.bin')
const fake = 'github_pat_' + 'dummy_local_test_'.repeat(4)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fixture = { id: 1511446106, full_name: 'dldudcks1779/arot-office', private: true }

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
    const page = await app.firstWindow({ timeout: 30000 })
    page.setDefaultTimeout(15000)
    await page.locator('.office-settings').click()
    await page.locator('.set-nav').getByText('업데이트', { exact: true }).click()
    const panel = page.getByTestId('arot-updates')
    await panel.waitFor()
    const current = () => page.evaluate(() => window.aiOffice.arotUpdate.get())
    const state = await current()
    assert.equal(state.currentVersion, version)
    assert.equal(state.phase, 'disconnected')
    assert.equal(state.mounted, false)
    assert.equal(await panel.getByLabel('GitHub 토큰').getAttribute('type'), 'password')
    console.log('PASS: update settings, version and trusted IPC', version)
    if (!process.env.CI) {
      fs.mkdirSync('arot-qa', { recursive: true })
      await page.screenshot({ path: 'arot-qa/updates.png' })
    }
    const repo = fixture
    await app.evaluate(
      ({ app }, { repo, version }) => {
        if (app.getVersion() !== version) throw Error('version')
        global.fetch = async (url, options) => {
          if (!options?.headers?.Authorization || options.redirect !== 'manual')
            throw Error('invalid request')
          const base = 'https://api.github.com/repos/' + repo.full_name
          if (url === base) return Response.json(repo)
          if (url === base + '/releases/latest')
            return Response.json({ tag_name: 'v' + version, draft: false, prerelease: false })
          throw Error('Unexpected request')
        }
      },
      { repo, version },
    )
    const input = panel.getByLabel('GitHub 토큰')
    const submit = async (value) => {
      await input.fill(value)
      await panel.getByRole('button', { name: '연결하고 확인' }).click()
    }
    await submit('not-a-token')
    await panel.getByRole('alert').waitFor()
    assert.equal(await input.inputValue(), '')
    assert.equal(fs.existsSync(tokenFile), false)
    if (mac) return // avoid Keychain consent prompts on a hosted Mac
    await submit(fake)
    await panel.getByText('최신 버전입니다.', { exact: true }).waitFor()
    assert.equal((await current()).configured, true)
    assert(!JSON.stringify(await current()).includes(fake))
    assert(!fs.readFileSync(tokenFile).includes(fake))
    await panel.getByRole('button', { name: '지금 확인' }).click()
    await panel.getByText('최신 버전입니다.', { exact: true }).waitFor()
    console.log('PASS: token validation, OS encryption, recheck, current version')
    if (apply) {
      // Deliver the actual installer as the next synthetic release to the installed app.
      const parts = version.split('.').map(Number)
      parts[2]++
      const next = parts.join('.')
      const installer = process.env.AROT_SETUP
      const sha = crypto.createHash('sha256').update(fs.readFileSync(installer)).digest('hex')
      assert.equal(sha, process.env.AROT_SHA)
      await app.evaluate(
        (_, { repo, installer, next, sha }) => {
          const fs = process.getBuiltinModule('fs')
          const { Readable } = process.getBuiltinModule('stream')
          const first = global.fetch
          const base = 'https://api.github.com/repos/' + repo.full_name
          global.fetch = async (url, options) => {
            if (url === base + '/releases/latest')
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
                    size: fs.statSync(installer).size,
                  },
                ],
              })
            if (url === base + '/releases/assets/77')
              return new Response(Readable.toWeb(fs.createReadStream(installer)))
            return first(url, options)
          }
        },
        { repo, installer, next, sha },
      )
      await panel.getByRole('button', { name: '지금 확인' }).click()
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
    await panel.getByRole('button', { name: '연결 해제', exact: true }).click()
    await panel.getByRole('button', { name: '토큰 삭제 및 연결 해제' }).click()
    await input.waitFor()
    assert.equal(fs.existsSync(tokenFile), false)
    assert.equal((await current()).configured, false)
    console.log('PASS: disconnect deletes the credential')
  } finally {
    if (!exited) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    if (!apply) {
      await sleep(700)
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 })
    }
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
