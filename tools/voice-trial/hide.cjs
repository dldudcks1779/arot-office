// Loaded with `electron -r` before the app: no window of the app is ever shown,
// taken to the front or put in the taskbar, no icon appears beside the clock,
// and questions are answered from a list. The app restarted by the recorder is
// started the same way, so it is hidden too.
const Module = require('node:module')
const { appendFileSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const electron = require('electron')

const { TRIAL_OUT, TRIAL_DRIVE, IEUM_VOICE_RECORDER, IEUM_VOICE_TEST_INPUT } = process.env
const log = (what, data) =>
  appendFileSync(
    join(TRIAL_OUT, 'app.jsonl'),
    `${JSON.stringify({ at: Date.now(), pid: process.pid, what, ...(data && { data }) })}\n`,
  )

// Only the recorder that plays a sound file in place of the microphone.
const recorder = IEUM_VOICE_RECORDER ?? ''
if (!IEUM_VOICE_TEST_INPUT || !readFileSync(recorder).includes('IEUM_VOICE_TEST_INPUT')) {
  log('refused', 'not the recorder of the tests')
  process.exit(3)
}

const shared = (global.TRIAL = { log, windows: new Set(), answers: [] })

class Hidden extends electron.BrowserWindow {
  constructor(options = {}) {
    super({ ...options, show: false, skipTaskbar: true, paintWhenInitiallyHidden: true })
    this.seen = true
    shared.windows.add(this)
  }
  show() {
    this.seen = true
    this.emit('show')
  }
  showInactive() {
    this.seen = true
  }
  hide() {
    this.seen = false
  }
  minimize() {
    this.minimized = true
    this.emit('minimize')
  }
  restore() {
    this.minimized = false
    this.emit('restore')
  }
  isMinimized() {
    return Boolean(this.minimized)
  }
  focus() {}
  moveTop() {}
  isVisible() {
    return this.seen
  }
}
class Tray {
  on() {}
  removeAllListeners() {}
  setToolTip() {}
  setContextMenu() {}
  setImage() {}
  destroy() {}
  isDestroyed() {
    return false
  }
}
const dialog = new Proxy(electron.dialog, {
  get: (target, key) => {
    if (key === 'showMessageBox') {
      return async (...args) => {
        const { buttons = [], cancelId = 0 } = args.at(-1)
        const wanted = shared.answers.shift()
        const index = buttons.indexOf(wanted)
        log('question', { buttons: buttons.length, answered: index >= 0 })
        return { response: index >= 0 ? index : cancelId, checkboxChecked: false }
      }
    }
    if (key === 'showOpenDialog') {
      return async () => ({
        canceled: !shared.openPath,
        filePaths: [shared.openPath].filter(Boolean),
      })
    }
    if (key === 'showSaveDialog') return async () => ({ canceled: true, filePath: '' })
    return target[key]
  },
})
const patched = new Proxy(electron, {
  get: (target, key) =>
    key === 'BrowserWindow'
      ? Hidden
      : key === 'Tray'
        ? Tray
        : key === 'dialog'
          ? dialog
          : target[key],
})
const load = Module._load
Module._load = function (name, ...rest) {
  return name === 'electron' || name === 'electron/main' ? patched : load.call(this, name, ...rest)
}

process.on('uncaughtException', (error) => log('uncaught', error.name))
electron.app.whenReady().then(() => {
  log('ready')
  setTimeout(
    () =>
      require(TRIAL_DRIVE)(electron, shared).catch((error) => {
        // It stays: one that ended would only be started again by the recorder.
        log('drive-failed', String(error.message).slice(0, 160))
      }),
    3_000,
  )
})
