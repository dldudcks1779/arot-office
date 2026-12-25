// Exercise a real website and a clean browser profile. Do not keep installers.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function verify() {
  const site = process.argv[2] || 'https://arot-office.web.app/'
  const channel = process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'chrome' : 'chromium')
  const browser = await chromium.launch({ channel, headless: true })
  try {
    const page = await browser.newPage({ acceptDownloads: true })
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    page.on('console', msg => {
      if (/content security policy/i.test(msg.text())) errors.push('CSP error')
    })
    const latest = page.waitForResponse('https://api.github.com/repos/dldudcks1779/arot-office/releases/latest')
    const res = await page.goto(site)
    assert.equal(res.status(), 200)
    const response = await latest
    console.log('GitHub release API', response.status())
    assert.ok(response.ok())
    const release = await response.json()
    assert.match(release.tag_name, /^v\d+\.\d+\.\d+$/)
    await page.waitForFunction(tag => document.querySelector('[data-version]').innerText.includes(tag), release.tag_name)
    await page.evaluate(() => document.fonts.ready)
    assert(await page.evaluate(() => document.fonts.check('16px Office') && [...document.images].every(i => i.naturalWidth > 0)))
    const ver = release.tag_name.slice(1)
    const names = { win: 'arot-office-Setup-' + ver + '-x64.exe', arm64: 'arot-office-' + ver + '-arm64.dmg', x64: 'arot-office-' + ver + '-x64.dmg' }
    for(const [platform, name] of Object.entries(names)){
      const link = page.locator('.actions [data-download="' + platform + '"]')
      if (platform !== 'win') await page.locator('#mac-toggle').click()
      const asset = release.assets.find(item => item.name === name)
      assert(asset)
      assert.equal(await link.getAttribute('href'), asset.browser_download_url)
      const [download] = await Promise.all([page.waitForEvent('download',{timeout:45000}), link.click()])
      await download.cancel()
      assert.equal(download.suggestedFilename(), name)
      console.log('PASS download started', name, asset.size)
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
verify().catch(err => { console.error(err.message.slice(0,300)); process.exitCode = 1 })
