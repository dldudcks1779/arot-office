// Runs inside the hidden app (hide.cjs): records with the recorder of the tests,
// does what TRIAL_PLAN says at its times, writes down how the recording is every
// few seconds, and finishes at the end. An app that the recorder started again
// after it was killed runs this too, and goes on with the same recording.
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { app, webContents } = require('electron')

const plan = JSON.parse(process.env.TRIAL_PLAN)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

module.exports = async (electron, { log, windows, answers }) => {
  const until = async (what, look, ms = 120_000) => {
    for (const end = Date.now() + ms; ; await wait(250)) {
      const seen = await look()
      if (seen) return seen
      if (Date.now() > end) throw new Error(`waited in vain for ${what}`)
    }
  }
  const all = () => webContents.getAllWebContents().filter((w) => !w.isDestroyed())
  const voicePages = () => all().filter((w) => w.getURL().startsWith('genoffice-app://voice'))
  const shellWindow = await until('the window', () => [...windows][0])
  const shell = (code) => shellWindow.webContents.executeJavaScript(code, true)
  // An app that came back shows the recording's tab, not Home.
  await until('the tabs', () =>
    shell(`document.readyState === 'complete' && !!window.aiOfficeTabs`),
  )
  log('pid', { main: process.pid })

  // The recording: the tab that has it again, or a new one that begins it.
  const recordingPage = async () => {
    for (const page of voicePages()) {
      const screen = await page.executeJavaScript(`voiceApi.load().then((s) => s.screen)`, true)
      if (screen === 'recording') return page
    }
    return null
  }
  let page = await until('a tab that records', recordingPage, 20_000).catch(() => null)
  if (!page) {
    await shell(`window.aiOffice.newVoice()`)
    page = await until('the voice tab', () => voicePages()[0])
    await until('its start', () =>
      page.executeJavaScript(`voiceApi.load().then((s) => s.screen === 'start')`, true),
    )
    const started = await page.executeJavaScript(
      `voiceApi.record({ microphone: 'test-1', language: 'ko' })`,
      true,
    )
    log('record', started)
    await until('the recording', recordingPage)
  } else log('attached-again')
  page.setBackgroundThrottling(false)

  const look = () =>
    page
      .executeJavaScript(
        `voiceApi.load().then((s) => s.screen === 'recording' ? { session: s.session, state: s.status.state, durationMs: s.status.durationMs, microphone: s.status.microphone?.id ?? null, notices: s.status.notices.map((n) => n.type), power: s.status.power, trouble: s.trouble, openGap: s.status.openGap?.reason ?? null } : { screen: s.screen })`,
        true,
      )
      .catch(() => ({ page: 'gone' }))
  const status = setInterval(async () => {
    if (page.isDestroyed()) page = (await recordingPage()) ?? page
    log('status', await look())
  }, plan.everyMs ?? 5_000)
  log('status', await look())

  const tabs = () => shell(`window.aiOfficeTabs.list()`)
  const tabOf = async (kind) => (await tabs()).find((tab) => tab.kind === kind)
  // what an app before this one did already
  const done = new Set(
    readFileSync(join(process.env.TRIAL_OUT, 'app.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter(({ what }) => what === 'done')
      .map(({ data }) => data),
  )
  const actions = {
    // other documents: opened, written in, the window moved about
    docs: async () => {
      await shell(`window.aiOffice.newMarkdown()`)
      await shell(`window.aiOffice.newDoc()`)
      await until('two documents', async () => (await tabs()).length >= 4)
    },
    window: async () => {
      shellWindow.minimize()
      await wait(1_000)
      shellWindow.restore()
      shellWindow.setSize(900, 700)
      shellWindow.setSize(1280, 820)
    },
    'detach-doc': async () =>
      shell(`window.aiOfficeTabs.detach(${JSON.stringify((await tabOf('markdown'))?.id)})`),
    'detach-voice': async () =>
      shell(`window.aiOfficeTabs.detach(${JSON.stringify((await tabOf('voice'))?.id)})`),
    // another note is written down meanwhile
    'other-note': async () => {
      const before = new Set(voicePages())
      await shell(`window.aiOffice.newVoice()`)
      const other = await until('another voice tab', () => voicePages().find((w) => !before.has(w)))
      await until('its start', () =>
        other.executeJavaScript(`voiceApi.load().then((s) => s.screen === 'start')`, true),
      )
      global.TRIAL.openPath = plan.otherSound
      log(
        'other-note',
        await other.executeJavaScript(`voiceApi.openSound({ language: 'ko' })`, true),
      )
    },
    'crash-page': async () => page.forcefullyCrashRenderer(),
    'crash-other': async () => {
      const other = all().find((w) => w.getURL().startsWith('genoffice-app://markdown'))
      other?.forcefullyCrashRenderer()
    },
  }
  for (const { at, run } of plan.steps ?? []) {
    if (done.has(run)) continue
    await wait(Math.max(0, at - Date.now()))
    try {
      await actions[run]()
      log('done', run)
    } catch (error) {
      log('step-failed', { run, why: String(error.message).slice(0, 120) })
    }
  }

  await wait(Math.max(0, plan.endAt - Date.now()))
  clearInterval(status)
  page = (await recordingPage()) ?? page
  log('status', await look())
  answers.push('나중에', '나중에')
  log('finish', await page.executeJavaScript(`voiceApi.command({ type: 'finish' })`, true))
  await until('the end', async () => !(await recordingPage()), 60_000)
  await page.executeJavaScript(`voiceApi.keepForLater()`, true).catch(() => {})
  log('finished')
  answers.push('저장 안 함', '저장 안 함', '나중에')
  app.exit(0)
}
