/** Standalone dev entry point for `@genoffice/image`. */
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { formatOfPath } from '../shared/formats'
import { configureImageRuntime, createImageView } from './image-main'

void app.whenReady().then(() => {
  configureImageRuntime({ preloadPath: join(__dirname, '../preload/index.js') })
  const win = new BrowserWindow({ width: 1280, height: 860 })
  const view = createImageView(process.argv.slice(1).find(formatOfPath))
  win.contentView.addChildView(view)
  const resize = () => {
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: 0, width, height })
  }
  resize()
  win.on('resize', resize)
})
