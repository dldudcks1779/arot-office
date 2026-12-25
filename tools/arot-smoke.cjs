// Launch a build with an isolated, disposable profile. No personal documents.
const { _electron: electron } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arot-test-'))
const root = path.resolve(__dirname, '..')
const exe = process.argv[2]
const result = path.join(root, 'arot-qa')
fs.mkdirSync(result, { recursive: true })
const env = { ...process.env, GENOFFICE_USER_DATA: dir, GENOFFICE_NO_SPARE_VIEW: '1' }
delete env.ELECTRON_RUN_AS_NODE
const sleep = ms => new Promise(r => setTimeout(r,ms))
async function run() {
  const app = await electron.launch({
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: ['--user-data-dir=' + dir, ...(exe ? [] : [path.join(root,'apps/shell')])], env, timeout: 50000
  })
  app.process().stderr.on('data', msg => {
    if (/uncaught|failed to load|error:|exception/i.test(msg)) console.log(String(msg).slice(0,500))
  })
  try {
    const page = await app.firstWindow({timeout:40000})
    page.on('pageerror', e=>console.error('UI error:',e.message))
    await page.locator('.office-page').waitFor({timeout:40000})
    const screen = async name => {
      const b64=await app.evaluate(async ({BrowserWindow})=>{
        const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/renderer/index.html'))
        return w ? (await w.capturePage()).toPNG().toString('base64') : null
      })
      if(b64)fs.writeFileSync(path.join(result,name+'.png'),Buffer.from(b64,'base64'))
    }
    await sleep(600)
    console.log('Home', (await page.locator('.office-page').innerText()).slice(0,280))
    await screen('start')
    for (const [ext,title] of [['hwpx','한글'],['xlsx','Excel'],['pptx','PowerPoint'],['docx','Word']]) {
      const button = page.getByTestId('new-'+ext)
      assert((await button.textContent()).includes(title))
      await button.click({timeout:10000})
      await page.locator('.tab-item.active:not(.tab-home)').waitFor({timeout:12000})
      await sleep(3300)
      const views = await app.evaluate(({webContents})=>webContents.getAllWebContents()
         .map(w=>[w.getURL().split('?')[0].slice(-120),w.isCrashed()]))
      console.log(ext,await page.locator('.tab-item.active').innerText(),views)
      await screen(ext)
      assert(views.length>1 && views.every(v=>!v[1]))
      await page.locator('.tab-item.tab-home').first().click({timeout:8000})
    }
    console.log('PASS: four editor tabs')
  } finally {
    await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  }
}
run().catch(err=>{console.error(err);process.exitCode=1})
