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
// Chromium can collect a pending DevTools promise after a large screenshot.
// Repeat only read-only probes, never a click, drop, launch or assertion.
async function inspectApp(app, read, argument) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await app.evaluate(read, argument)
    } catch (err) {
      if (attempt >= 2 || !err.message.includes('Resulting promise was garbage collected')) throw err
      console.log('Retrying a collected DevTools read')
      await sleep(250)
    }
  }
}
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
      const b64=await inspectApp(app, async ({BrowserWindow})=>{
        const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/renderer/index.html'))
        return w ? (await w.capturePage()).toPNG().toString('base64') : null
      })
      if(b64)fs.writeFileSync(path.join(result,name+'.png'),Buffer.from(b64,'base64'))
    }
    await sleep(600)
    console.log('Home', (await page.locator('.office-page').innerText()).slice(0,280))
    await screen('start')
    for (const [ext,title] of [['hwpx','한글 문서'],['xlsx','스프레드시트'],['pptx','프레젠테이션'],['docx','워드 문서']]) {
      const button = page.getByTestId('new-'+ext)
      assert((await button.textContent()).includes(title))
      await button.click({timeout:10000})
      await page.locator('.tab-item.active:not(.tab-home)').waitFor({timeout:12000})
      // A selected tab is not a loaded editor. Wait for a usable control
      // in the same view as the document tests before taking a screenshot.
      const kind = ({ hwpx:'hwp', xlsx:'sheets', pptx:'slides', docx:'docs' })[ext]
      const selector = {
        hwp: '.hwp-app[data-phase="ready"] .hwp-editor-host iframe',
        sheets: '[data-u-comp="defined-name"] input',
        slides: '.thumb',
        docs: '.ProseMirror[contenteditable=true]',
      }[kind]
      const deadline=Date.now()+40000
      let ready=false
      while(Date.now()<deadline){
        ready=await inspectApp(app, async ({webContents}, {kind,selector})=>{
          const view=webContents.getAllWebContents().find(w=>w.getURL().startsWith('genoffice-app://'+kind+'/'))
          if(!view) return false
          if(view.isCrashed()) throw Error('Editor crashed: '+kind)
          return view.executeJavaScript('!!document.querySelector('+JSON.stringify(selector)+')')
        },{kind,selector})
        if(ready) break
        await sleep(300)
      }
      assert(ready, 'Editor did not load: '+kind)
      await sleep(500)
      const views = await inspectApp(app, ({webContents})=>webContents.getAllWebContents()
         .map(w=>[w.getURL().split('?')[0].slice(-120),w.isCrashed()]))
      console.log(ext,await page.locator('.tab-item.active').innerText(),views)
      const content = await inspectApp(app, async ({webContents},kind)=>{
        const view = webContents.getAllWebContents().find(w=>w.getURL().startsWith('genoffice-app://'+kind+'/'))
        if(!view || view.isCrashed()) throw Error('Editor unavailable: '+kind)
        const info = await view.executeJavaScript('({text:document.body.innerText.slice(0,200),elements:document.querySelectorAll("*").length, frames:document.querySelectorAll("iframe").length})')
        return {info, png:(await view.capturePage()).toPNG().toString('base64')}
      },kind)
      fs.writeFileSync(path.join(result,ext+'.png'),Buffer.from(content.png,'base64'))
      console.log(kind,content.info)
      assert(content.info.elements > 20 || content.info.frames, 'Empty editor')
      assert(views.length>1 && views.every(v=>!v[1]))
      await page.locator('.tab-item.tab-home').first().click({timeout:8000})
    }
    console.log('PASS: four editor tabs')
    if(process.argv.includes('--drop')){
      const files=[
        ['apps/hwp/src/renderer/assets/blank.hwp','신청서.hwp'],
        ['packages/pptx-engine/tests/fixtures/01_standard_business.pptx','설명.pptx'],
        ['apps/mobile/src-tauri/src/sheets/engine-lib/tests/fixtures/crypto/example_password.plain.xlsx','예산.xlsx'],
        ['apps/docs/tests/encrypted-fixtures/office-standard-plain.docx','계획.docx']
      ].map(([source,name])=>{
        const copy=path.join(dir,name)
        fs.copyFileSync(path.join(root,source),copy)
        return copy
      })
      const cdp=await page.context().newCDPSession(page)
      const drop=async files=>{
        // The tab button changes before the home view and its drag listeners
        // have mounted. Wait for the real drop target on a busy Mac.
        await page.locator('.office-drop-note').waitFor({state:'visible',timeout:15000})
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
        for(const type of ['dragEnter','dragOver','drop']){
          await cdp.send('Input.dispatchDragEvent',{type,x:205,y:260,data:{items:[],files,dragOperationsMask:1}})
          if(type==='dragOver') await page.locator('.office-drag').waitFor({timeout:10000})
        }
      }
      await drop(files)
      const tabs=page.locator('.tab-item:not(.tab-home)')
      await tabs.nth(7).waitFor({state:'attached',timeout:30000})
      await sleep(1500)
      console.log('Drop result',await tabs.allInnerTexts())
      assert.equal(await tabs.count(),8)
      const home=page.locator('.tab-item.tab-home').first()
      await home.click()
      await sleep(1000)
      console.log('Recents',await page.locator('.office-row').allInnerTexts())
      await screen('recents')
      await drop(files.slice(-1))
      await sleep(900)
      assert.equal(await tabs.count(),8)
      console.log('PASS: mixed drag and repeated open')
    }
  } finally {
    await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  }
}
run().catch(err=>{console.error(err);process.exitCode=1})
