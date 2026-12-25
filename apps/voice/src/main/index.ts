/** Standalone dev entry point for `@genoffice/voice`. */
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { registerRendererScheme } from '@genoffice/electron-utils/renderer-protocol'
import { configureVoiceRuntime, createVoiceView, startVoice, VOICE_NOTE_EXT } from './voice-main'

registerRendererScheme()

void app.whenReady().then(() => {
  configureVoiceRuntime({
    preloadPath: join(__dirname, '../preload/index.js'),
    rendererDir: join(__dirname, '../renderer'),
  })
  void startVoice()
  const win = new BrowserWindow({ width: 1280, height: 860 })
  const path = process.argv.slice(1).find((arg) => arg.endsWith(VOICE_NOTE_EXT))
  const view = createVoiceView(path === undefined ? undefined : { path })
  win.contentView.addChildView(view)
  const resize = () => {
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: 0, width, height })
  }
  resize()
  win.on('resize', resize)
})
