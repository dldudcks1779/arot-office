// Simulate a crash only in our own isolated, disposable Electron process.
const { _electron: electron } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arot-recovery-')))
const exe = process.env.AROT_EXE || path.resolve(__dirname,'../apps/shell/release-arot/win-unpacked/arot-office.exe')
const marker = '중단 후 복구 AROT 5287'
const env = {...process.env, GENOFFICE_USER_DATA:dir, GENOFFICE_NO_SPARE_VIEW:'1'}
delete env.ELECTRON_RUN_AS_NODE
const sleep = n => new Promise(r=>setTimeout(r,n))
async function until(test, message, timeout=40000) {
  const end=Date.now()+timeout
  do {
    const result=await test()
    if(result) return result
    await sleep(500)
  }while(Date.now()<end)
  throw Error(message)
}
let app
async function launch(){
  app=await electron.launch({executablePath:exe,args:['--user-data-dir='+dir],env,timeout:60000})
  const actual=await app.evaluate(({app,dialog})=>{
    globalThis.cancelled=false
    dialog.showSaveDialog=async ()=>{globalThis.cancelled=true;return {canceled:true}}
    return app.getPath('userData')
  })
  assert.equal(fs.realpathSync(actual),dir)
  const shell=await app.firstWindow({timeout:40000})
  await shell.locator('.office-page').waitFor({timeout:40000})
  return shell
}
async function doc(){
  const view=await until(()=>app.windows().find(p=>p.url().includes('://docs/')),'Word did not open')
  const body=view.locator('.ProseMirror[contenteditable=true]').first()
  await body.waitFor({timeout:30000})
  return {body,view}
}
async function run(){
  const home = await launch()
  await home.getByTestId('new-docx').click()
  const {body,view}=await doc()
  await sleep(1400)
  await body.focus()
  await view.keyboard.insertText(marker)
  await until(async()=> (await body.innerText()).includes(marker),'missing edit')
  await app.evaluate(({webContents})=>{
    webContents.getAllWebContents().find(w=>w.getURL().includes('://docs/')).send('menu:command','save')
  })
  await until(()=>app.evaluate(()=>globalThis.cancelled),'missing save dialog')
  assert.ok((await body.innerText()).includes(marker))
  console.log('PASS: cancelled first save kept draft')
  const copyExists=()=>fs.readdirSync(dir).filter(n=>n.endsWith('-autosave')).some(folder=>{
    const root=path.join(dir,folder,'untitled')
    return fs.existsSync(root)&&fs.readdirSync(root).some(n=>n.endsWith('.meta.json'))
  })
  await until(copyExists,'no recovery data',150000)
  console.log('PASS: recovery metadata on disk')
  const child=app.process()
  assert.equal(child.exitCode,null)
  // On Windows Playwright may return a separate launcher process. Exit
  // from the tested main process itself, after rechecking its unique profile.
  await app.evaluate(({app},profile)=>{
    if (app.getPath('userData') !== profile) throw Error('Wrong test profile')
    process.exit(88)
  },dir).catch(err=>{
    if (!/closed|destroyed|target/i.test(err.message)) throw err
  })
  await until(()=>child.exitCode!==null||child.signalCode!==null,'test process not closed')
  console.log("Test process exit",child.exitCode)
  app=undefined
  await sleep(1200)
  const reopened=await launch()
  const list=reopened.locator('.recovery-list')
  await list.waitFor({timeout:35000})
  assert.equal(await list.locator('.recovery-row').count(),1)
  assert.equal(await list.locator('.recovery-row').getAttribute('data-choice'),'restore')
  await list.locator('.recovery-confirm').click()
  const recovered=await doc()
  await until(async()=> (await recovered.body.innerText()).includes(marker),'lost unsaved edits')
  console.log('PASS: restored unsaved Korean text after a forced process exit')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  if(app) await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
})
