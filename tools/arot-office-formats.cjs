// Run with node tools/arot-office-formats.cjs [doc docx xls xlsx ppt pptx new-docx new-xlsx new-pptx].
// --test-copy selects the isolated copy when another build is replacing win-unpacked.
// All files, including the packaged app's profile, live in a fresh temporary folder.
const { _electron: electron } = require('playwright-core')
const JSZip = require('jszip')
const { PDFDocument } = require('pdf-lib')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const executablePath = process.env.AROT_EXE || path.join(
  root,
  process.argv.includes('--test-copy')
    ? '../.arot-tools/test-app/arot-office.exe'
    : 'apps/shell/release-arot/win-unpacked/arot-office.exe',
)
const cases = {
  xlsx: ['sheets', 'apps/shell/build/shell-new/blank.xlsx'],
  xls: ['sheets', 'apps/sheets/native/xlsx-engine/tests/fixtures/xls-formulas.xls'],
  docx: ['docs', 'packages/docx2hwp/tests/fixtures/notice.docx'],
  doc: ['docs', 'packages/doc2docx/tests/fixtures/rich.doc'],
  pptx: ['slides', 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'],
  ppt: ['slides', 'packages/file-parse/tests/fixtures/legacy-sample.ppt'],
  'new-xlsx': ['sheets'],
  'new-docx': ['docs'],
  'new-pptx': ['slides'],
}
const requested = process.argv.slice(2).filter((arg) => arg !== '--test-copy')
const selected = requested.length ? requested : Object.keys(cases)
assert(
  selected.every((ext) => Object.hasOwn(cases, ext)) && new Set(selected).size === selected.length,
)
const dir = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : os.tmpdir(), 'arot-qa-')))
const subdir = (name) => {
  const d = path.join(dir, name)
  fs.mkdirSync(d, { recursive: true })
  return d
}
const docs = subdir('test-documents')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const savedCases = new Map()

async function waitFor(read, why, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const result = await read()
    if (result) return result
    await sleep(200)
  }
  throw new Error('Timed out waiting for ' + why)
}

async function testFormat(app, shell, ext, reopen) {
  const [editor, fixture] = cases[ext]
  const isNew = !fixture
  const legacy = ext.length === 3
  const modern = legacy ? ext + 'x' : ext.replace(/^new-/, '')
  const name = '예제-' + ext
  const src = path.join(docs, name + '.' + ext)
  const out = path.join(docs, name + '.' + modern)
  const pdf = path.join(docs, name + '.pdf')
  const create = isNew && !reopen
  if (!reopen && !create) fs.copyFileSync(path.join(root, fixture), src, fs.constants.COPYFILE_EXCL)
  const original = create ? null : fs.readFileSync(reopen ? out : src)
  const label = reopen ? 'reopening' : create ? 'creating' : 'opening'
  console.log(ext, label, path.basename(reopen || create ? out : src))
  const windows = new Set(app.windows())
  await app.evaluate(
    ({ dialog }, input) => {
      globalThis.testDialogs = []
      globalThis.testCsv = false
      dialog.showOpenDialog = async () =>
        input ? { canceled: false, filePaths: [input] } : { canceled: true, filePaths: [] }
      dialog.showSaveDialog = async () => ({ canceled: true })
    },
    create ? null : reopen ? out : src,
  )
  const entry = create ? shell.getByTestId('new-' + modern) : shell.locator('.office-open')
  await entry.click({ timeout: 10000 })
  const page = await waitFor(async () => {
    for (const p of app.windows()) {
      if (windows.has(p)) continue
      if (
        await p
          .evaluate(
            (key) => !!window[key],
            { docs: 'desktop', slides: 'slidesApi', sheets: 'desktopApi' }[editor],
          )
          .catch(() => false)
      )
        return p
    }
  }, editor + ' editor')
  page.on('pageerror', (error) => console.error(ext, 'renderer error', error.message.slice(0, 250)))
  const viewId = await app.evaluate(
    ({ webContents }, url) =>
      Math.max(
        ...webContents
          .getAllWebContents()
          .filter((wc) => wc.getURL() === url)
          .map((wc) => wc.id),
      ),
    await page.evaluate(() => location.href),
  )
  assert(viewId > 0, 'editor WebContents unavailable')
  const action = async (command, target) => {
    await app.evaluate(
      ({ dialog, webContents }, { id, channel, command, target }) => {
        globalThis.testCsv = command === 'export-csv'
        dialog.showSaveDialog = async (...args) => {
          const options = args.at(-1)
          globalThis.testDialogs.push({
            type: 'save',
            suggested: options.defaultPath,
            first: options.filters?.[0]?.extensions,
          })
          return { canceled: false, filePath: target }
        }
        webContents.fromId(id).send(channel, command)
      },
      {
        id: viewId,
        channel: { sheets: 'menu:action', slides: 'slides:menu', docs: 'menu:command' }[editor],
        command,
        target,
      },
    )
  }
  let slideCount
  const token = 'ArotTest' + ext
  const cell = String(37182 + Object.keys(cases).indexOf(ext))
  if (reopen) {
    if (editor === 'docs') {
      await page.waitForFunction(
        (t) => document.querySelector('.ProseMirror')?.textContent.includes(t),
        token,
        { timeout: 30000 },
      )
    } else if (editor === 'slides') {
      await page.waitForFunction(
        (count) => document.querySelectorAll('.thumb').length === count,
        savedCases.get(ext).slideCount,
        { timeout: 30000 },
      )
    } else {
      // Export the loaded grid, without touching the operating system's clipboard.
      const csv = path.join(docs, name + '.csv')
      await page.locator('[data-u-comp="defined-name"] input').first().waitFor({ timeout: 35000 })
      let retryAt = 0
      await waitFor(async () => {
        if (fs.existsSync(csv)) return fs.readFileSync(csv, 'utf8').includes(cell)
        if (Date.now() >= retryAt) {
          retryAt = Date.now() + 2000
          await action('export-csv', csv)
        }
      }, 'reopened grid value ' + cell)
    }
    assert(fs.readFileSync(out).equals(original), 'reopening changed the saved file')
    console.log('PASS', ext, 'reopened and verified edit')
    return
  }
  if (editor === 'docs') {
    const body = page.locator('.ProseMirror[contenteditable=true]').first()
    await body.waitFor({ timeout: 30000 })
    if (create) await sleep(800)
    else
      await page.waitForFunction(
        () => document.querySelector('.ProseMirror')?.innerText.trim().length > 0,
        null,
        { timeout: 25000 },
      )
    await body.focus()
    await page.keyboard.press('Control+Home')
    await page.keyboard.insertText(token)
    await page.waitForFunction(
      (t) => document.querySelector('.ProseMirror')?.textContent.includes(t),
      token,
      { timeout: 5000 },
    )
  } else if (editor === 'slides') {
    const slides = page.locator('.thumb')
    await slides.first().waitFor({ timeout: 30000 })
    slideCount = await slides.count()
    await slides.first().click({ timeout: 6000 })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+n' : 'Control+m')
    await page.waitForFunction(
      (n) => document.querySelectorAll('.thumb').length === n + 1,
      slideCount,
      { timeout: 6000 },
    )
  } else {
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('canvas')).some(
          (el) => el.clientWidth > 450 && el.clientHeight > 260,
        ),
      null,
      { timeout: 35000 },
    )
    await sleep(1200)
    const grid = await page.evaluate(() => {
      const rect = [...document.querySelectorAll('canvas')]
        .map((el) => el.getBoundingClientRect())
        .find((r) => r.width > 450 && r.height > 260)
      return { x: rect.x + 89, y: rect.y + 36 }
    })
    await page.mouse.click(grid.x, grid.y)
    await page.keyboard.type(cell, { delay: 55 })
    await page.keyboard.press('Enter')
  }
  await sleep(500)
  console.log(ext, 'saving')
  await action('save', out)
  await waitFor(
    () =>
      fs.existsSync(out) &&
      (create || legacy || fs.existsSync(src + '.bak')) &&
      (!original || !fs.readFileSync(out).equals(original)),
    'edited ' + modern,
  )
  if (legacy || create) {
    if (legacy) assert(fs.readFileSync(src).equals(original), 'legacy original changed')
    if (create) assert(!fs.existsSync(out + '.bak'), 'first save unexpectedly created a backup')
    const save = await app.evaluate(() => globalThis.testDialogs.find((x) => x.type === 'save'))
    assert(save?.first?.includes(modern), 'wrong default save format ' + JSON.stringify(save))
  } else {
    assert(fs.readFileSync(src + '.bak').equals(original), 'backup differs from original')
  }
  const zip = await JSZip.loadAsync(fs.readFileSync(out), { checkCRC32: true })
  assert(zip.file('[Content_Types].xml'), 'missing OOXML types')
  if (editor === 'docs') {
    assert(
      (await zip.file('word/document.xml').async('string')).includes(token),
      'typing was not saved',
    )
  } else if (editor === 'slides') {
    assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length, slideCount + 1)
  } else {
    const xml = await Promise.all(
      zip.file(/^xl\/worksheets\/sheet\d+\.xml$/).map((x) => x.async('string')),
    )
    assert(
      xml.some((text) => text.includes(cell)),
      'edited cell was not saved',
    )
    if (legacy)
      assert(
        xml.some((text) => /<f[ >]/.test(text)),
        'lost legacy formulas',
      )
  }
  savedCases.set(ext, { slideCount: editor === 'slides' ? slideCount + 1 : null })
  console.log(ext, 'verified OOXML, edit and', create ? 'first save' : 'original')
  await sleep(600)
  await action('export-pdf', pdf)
  const pages = await waitFor(
    async () => {
      if (!fs.existsSync(pdf)) return false
      const bytes = fs.readFileSync(pdf)
      if (!bytes.subarray(-50).includes('%%EOF')) return false
      return (await PDFDocument.load(bytes)).getPageCount()
    },
    'PDF output',
    45000,
  )
  console.log('PASS', ext, 'PDF pages', pages)
}

async function runPhase(reopen) {
  const phase = reopen ? 'reopen' : 'edit'
  const scratch = (folder) => subdir(path.join(phase, folder))
  const profile = scratch('profile')
  fs.writeFileSync(
    path.join(profile, 'app-settings.json'),
    JSON.stringify({ defaultSaveDir: docs }),
  )
  const env = {
    ...process.env,
    GENOFFICE_USER_DATA: profile,
    GENOFFICE_NO_SPARE_VIEW: '1',
    ...(process.platform === 'win32' ? {
      APPDATA: scratch('appdata'),
      LOCALAPPDATA: scratch('localdata'),
      USERPROFILE: scratch('home'),
      HOME: scratch('home'),
      TEMP: scratch('tmp'),
      TMP: scratch('tmp'),
    } : {}),
  }
  delete env.ELECTRON_RUN_AS_NODE
  console.log('Launching', phase, 'profile')
  const app = await electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile],
    env,
    timeout: 60000,
  })
  try {
    const dataDir = await app.evaluate(({ app, dialog, shell }, scratch) => {
      app.setPath('documents', scratch)
      dialog.showMessageBox = async (...args) => {
        const options = args.at(-1)
        globalThis.testDialogs?.push({
          type: 'notice',
          message: options.message,
          detail: options.detail,
        })
        const csv = globalThis.testCsv
          ? options.buttons?.findIndex((button) => /CSV/i.test(button))
          : -1
        return { response: csv >= 0 ? csv : (options.cancelId ?? 0), checkboxChecked: false }
      }
      dialog.showSaveDialog = async () => ({ canceled: true })
      shell.openPath = async () => ''
      shell.showItemInFolder = () => {}
      return app.getPath('userData')
    }, docs)
    assert.equal(
      path.resolve(dataDir).toLowerCase(),
      profile.toLowerCase(),
      'packaged userData was not isolated',
    )
    const shell = await app.firstWindow({ timeout: 40000 })
    await shell.locator('.office-page').waitFor({ timeout: 40000 })
    for (const ext of selected) {
      if (reopen && !savedCases.has(ext)) continue
      try {
        await testFormat(app, shell, ext, reopen)
      } catch (err) {
        process.exitCode = 1
        console.error('FAIL', ext, err.message.slice(0, 600))
        console.error('Dialogs:', await app.evaluate(() => globalThis.testDialogs))
        const page = app.windows().at(-1)
        if (page && page !== shell && !page.isClosed()) {
          console.log(
            'Editor status:',
            await page
              .evaluate(() => document.body.innerText.slice(-340))
              .catch(() => 'unavailable'),
          )
        }
      }
      await shell.locator('.tab-item.tab-home').first().click({ timeout: 12000 })
    }
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
}
async function main() {
  console.log('Isolated output:', dir)
  await runPhase(false)
  if (savedCases.size) await runPhase(true)
  assert.equal(savedCases.size, selected.length, 'incomplete save coverage')
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
