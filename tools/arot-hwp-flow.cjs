// Exercise a packaged app with real edits. Every launch uses a new, isolated
// profile so reopening a document cannot read a cached tab or recovery snapshot.
const { _electron: electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const JSZip = require('jszip')

const root = path.resolve(__dirname, '..')
// On a Mac set AROT_EXE to the .app bundle or its Contents/MacOS executable.
const packaged = process.env.AROT_EXE
  ? path.resolve(process.env.AROT_EXE)
  : path.join(root, 'apps/shell/release-arot/win-unpacked/arot-office.exe')
const exe = packaged.endsWith('.app') ? path.join(packaged, 'Contents/MacOS/arot-office') : packaged
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'arot-hwp-flow-'))
const source = path.join(work, '한글 문서.hwp')
const target = source + 'x'
const first = '한글 첫 번째 편집'
const second = '한글 두 번째 편집'
const third = '한글 세 번째 편집'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function until(check, error, ms = 25000) {
  const deadline = Date.now() + ms
  do {
    const value = await check()
    if (value) return value
    await sleep(150)
  } while (Date.now() < deadline)
  throw new Error(error)
}

async function withEditor(file, test) {
  const profile = fs.mkdtempSync(path.join(work, 'profile-'))
  fs.writeFileSync(path.join(profile, 'app-settings.json'), JSON.stringify({
    onboardingSeen: true, editorPickSeen: true,
  }))
  const env = { ...process.env, GENOFFICE_USER_DATA: profile, GENOFFICE_NO_SPARE_VIEW: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({
    executablePath: exe, args: ['--user-data-dir=' + profile, ...(file ? [file] : [])], env, timeout: 50000,
  })
  try {
    const userData = await app.evaluate(({ app }) => app.getPath('userData'))
    assert.equal(fs.realpathSync(userData), fs.realpathSync(profile))
    if (!file) {
      const home = await app.firstWindow({ timeout: 40000 })
      await home.getByTestId('new-hwpx').click({ timeout: 40000 })
    }
    const page = await until(async () => {
      for (const view of app.windows()) {
        if (view.url().includes('://hwp/') ||
            await view.evaluate(() => location.href.includes('://hwp/')).catch(() => false)) return view
      }
    }, 'HWP tab did not open')
    page.on('pageerror', err => console.error('HWP renderer', err.message))
    await page.locator('.hwp-app[data-phase="ready"]').waitFor({ timeout: 40000 })
    const iframe = page.locator('.hwp-editor-host iframe')
    const frame = await (await iframe.elementHandle()).contentFrame()
    await frame.locator('[data-cmd="ext:ieum-save"]').first().waitFor({ state: 'attached' })
    await frame.evaluate(() => window.rhwpStudio.plugins.load('ieum-agent'))
    const invoke = (method, ...args) => frame.evaluate(
      ([method, args]) => window.rhwpStudio.plugins.invoke('ieum-agent', method, args),
      [method, args],
    )
    const read = async () => JSON.stringify(await invoke('readText'))
    async function type(marker) {
      const box = await iframe.boundingBox()
      await page.mouse.click(box.x + box.width * 0.4, box.y + 300)
      await page.keyboard.insertText(marker)
      await until(async () => (await read()).includes(marker), 'typed text missing')
    }
    const command = detail => frame.evaluate(detail => window.dispatchEvent(
      new CustomEvent('ieum:file-command', { detail }),
    ), detail)
    async function save(destination, marker) {
      assert((await read()).includes(marker), 'edit missing in live document')
      await command('save')
      return until(async () => {
        const errors = await page.locator('.hwp-notice-error').allTextContents()
        if (errors.length) throw new Error(errors.join('\n'))
        if (!fs.existsSync(destination)) return false
        const bytes = fs.readFileSync(destination)
        const zip = await JSZip.loadAsync(bytes, { checkCRC32: true })
        const section = await zip.file('Contents/section0.xml').async('string')
        if (!section.includes(marker)) return false
        const preview = await zip.file('Preview/PrvText.txt').async('string')
        assert(preview.includes(marker), 'stale HWPX preview')
        return bytes
      }, 'No saved HWPX with expected text: ' + marker)
    }
    return await test({ app, page, type, command, read, invoke, save })
  } catch (err) {
    for (const view of app.windows()) {
      console.error(view.url(), await view.locator('body').innerText({ timeout: 1500 })
        .then(text => text.slice(-600)).catch(() => 'unavailable'))
    }
    console.error('Scratch files:', fs.readdirSync(work))
    throw err
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
}

async function convert(destination) {
  return withEditor(source, async ({ type, save }) => {
    await type(first)
    return save(destination, first)
  })
}

async function newAndExport() {
  const newFile = path.join(work, '새 문서.hwpx')
  const pdf = path.join(work, '새 문서.pdf')
  const marker = '새 한글 문서 AROT 123'
  await withEditor(null, async ({ app, page, type, command, save }) => {
    // Answer just the native file pickers. Never synthesize the bytes being tested.
    await app.evaluate(({ dialog }, targets) => {
      globalThis.arotPickerFilters = []
      dialog.showSaveDialog = async (...args) => {
        const extensions = args.at(-1).filters.flatMap(filter => filter.extensions)
        globalThis.arotPickerFilters.push(extensions)
        const filePath = targets[extensions[0]]
        return { canceled: !filePath, filePath }
      }
    }, { hwpx: newFile, pdf })
    await type(marker)
    const saved = await save(newFile, marker)
    console.log('PASS: created HWPX from home, edited, saved and checked contents')
    await command('pdf')
    await until(async () => {
      const errors = await page.locator('.hwp-notice-error').allTextContents()
      if (errors.length) throw new Error(errors.join('\n'))
      return fs.existsSync(pdf) && fs.readFileSync(pdf).subarray(-64).includes('%%EOF')
    }, 'PDF export did not complete', 120000)
    const filters = await app.evaluate(() => globalThis.arotPickerFilters)
    assert.equal(filters.length, 2)
    assert.equal(filters[0][0], 'hwpx')
    assert(!filters[0].includes('hwp'))
    assert.deepEqual(filters[1], ['pdf'])
    assert(fs.readFileSync(newFile).equals(saved), 'PDF export modified the HWPX')
  })
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const loading = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(pdf)) })
  try {
    const document = await loading.promise
    assert.equal(document.numPages, 1)
    const page = await document.getPage(1)
    const content = await page.getTextContent()
    const compact = text => text.normalize('NFC').replace(/\s+/g, '')
    const text = content.items.map(item => item.str).join('')
    assert(compact(text).includes(compact(marker)), 'unexpected PDF text: ' + text)
    console.log('PASS: exported one-page PDF with correct Korean and Latin text')
  } finally {
    await loading.destroy()
  }
  await withEditor(newFile, async ({ read }) => {
    assert((await read()).includes(marker), 'new document missing text on reopen')
  })
  console.log('PASS: reopened new HWPX in a fresh profile')
}

async function run() {
  console.log('HWP QA:', work)
  await newAndExport()
  fs.copyFileSync(path.join(root, 'apps/hwp/src/renderer/assets/blank.hwp'), source)
  const original = fs.readFileSync(source)
  const converted = await convert(target)
  assert(fs.readFileSync(source).equals(original), 'source HWP changed')
  console.log('PASS: HWP edit and conversion, original byte-for-byte preserved')

  const edited = await withEditor(target, async ({ read, invoke, save }) => {
    assert((await read()).includes(first), 'first edit missing on reopen')
    assert.equal((await invoke('replaceAllText', first, second)).ok, true)
    return save(target, second)
  })
  assert(!edited.equals(converted))
  assert(fs.readFileSync(target + '.bak').equals(converted), 'backup differs from first save')
  console.log('PASS: reopened HWPX, edited, saved and verified exact backup')

  const restored = path.join(work, '복구한 문서.hwpx')
  fs.copyFileSync(target + '.bak', restored)
  await withEditor(restored, async ({ read }) => {
    const text = await read()
    assert(text.includes(first) && !text.includes(second), 'original text missing from restored backup')
  })
  console.log('PASS: opened backup copy as HWPX in a fresh profile and read first edit')

  const latest = await withEditor(target, async ({ read, invoke, save }) => {
    const text = await read()
    assert(text.includes(second) && !text.includes(first), 'second edit missing on reopen')
    assert.equal((await invoke('replaceAllText', second, third)).ok, true)
    return save(target, third)
  })
  assert(fs.readFileSync(target + '.bak').equals(converted), 'first backup overwritten')
  assert(fs.readFileSync(target + '.1.bak').equals(edited), 'second backup differs from second save')
  console.log('PASS: verified second edit, saved again, both backups preserved')

  await convert(path.join(work, '한글 문서 (1).hwpx'))
  assert(fs.readFileSync(target).equals(latest), 'existing HWPX overwritten during conversion')
  console.log('PASS: second conversion selected numbered HWPX and left existing file alone')

  await withEditor(target, async ({ read }) => {
    const text = await read()
    assert(text.includes(third) && !text.includes(second), 'final edit missing on reopen')
  })
  assert(fs.readFileSync(source).equals(original), 'source HWP changed')
  console.log('PASS: reopened saved HWPX in fresh profile and verified final text')
}

run().catch(err => { console.error(err); process.exitCode = 1 })
