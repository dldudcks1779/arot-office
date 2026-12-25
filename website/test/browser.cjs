// node website/test/browser.cjs [site URL]   (BROWSER_CHANNEL=chromium for bundled Chromium)
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

const site = process.argv[2] || 'http://127.0.0.1:5013/'
const repo = 'dldudcks1779/arot-office'
const api = 'https://api.github.com/repos/' + repo + '/releases'
const releases = 'https://github.com/' + repo + '/releases'
const fallback = releases + '/latest'

function fixture(version) {
  const tag = 'v' + version
  const files = [
    ['arot-office-Setup-' + version + '-x64.exe', 198754524, 'application/x-msdownload'],
    ['arot-office-' + version + '-arm64.dmg', 252180766, 'application/x-apple-diskimage'],
    ['arot-office-' + version + '-x64.dmg', 258064492, 'application/x-apple-diskimage'],
  ]
  return {
    id: 987,
    tag_name: tag,
    html_url: releases + '/tag/' + tag,
    url: api + '/987',
    draft: false,
    prerelease: false,
    published_at: '2026-01-01T00:00:00Z',
    assets: files.map(([name, size, content_type], i) => ({
      id: 100 + i,
      state: 'uploaded',
      name,
      size,
      content_type,
      digest: 'sha256:' + String(i + 1).repeat(64),
      url: api + '/assets/' + (100 + i),
      browser_download_url: releases + '/download/' + tag + '/' + name,
    })),
  }
}

async function checkWidth(page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  assert(extra <= 0, 'Horizontal overflow at ' + page.viewportSize().width + 'px: ' + extra)
}

async function checkPage(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 880 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const latest = api + '/latest'
  let status = 200
  let data = fixture('9.8.7')
  // Inspect links only. Never fetch an installer, even if the page tries to prefetch one.
  await page.route(/\/releases\/download\/|\.(exe|dmg)(\?|$)/i, (route) => route.abort())
  await page.route(latest, (route) =>
    route.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*' }, json: data }),
  )

  async function load(reload, valid) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === latest && r.request().method() === 'GET'),
      reload
        ? page.reload({ waitUntil: 'networkidle' })
        : page.goto(site, { waitUntil: 'networkidle' }),
    ])
    assert.equal(response.status(), status)
    if (valid) {
      const labels = await page.locator('[data-version]').allTextContents()
      assert(labels.some((s) => s.includes(data.tag_name)), 'Missing ' + data.tag_name)
    }
    for (const [i, type] of ['win', 'arm64', 'x64'].entries()) {
      const links = page.locator('a[data-download="' + type + '"]')
      const expected = valid ? data.assets[i].browser_download_url : fallback
      const urls = await links.evaluateAll((nodes) => nodes.map((a) => a.href))
      assert(urls.length > 0, 'Missing ' + type + ' anchor')
      for (const url of urls) assert.equal(url, expected, type + ' installer URL')
    }
    if (!valid) assert.equal(await page.locator('a[href*="/releases/download/"]').count(), 0)
    await checkWidth(page)
  }

  await load(false, true)
  if (width < 600) {
    const nav = page.locator('#nav-toggle')
    await nav.click()
    assert.equal(await nav.getAttribute('aria-expanded'), 'true')
    await checkWidth(page)
    await nav.click()
    assert.equal(await nav.getAttribute('aria-expanded'), 'false')
  }
  const picker = page.locator('#mac-toggle')
  const menu = page.locator('#mac-menu')
  await picker.click()
  await menu.waitFor({ state: 'visible' })
  await checkWidth(page)
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await picker.click()
  await menu.waitFor({ state: 'visible' })
  await page.mouse.click(3, 3)
  await menu.waitFor({ state: 'hidden' })
  const faq = page.locator('#faq details').first()
  const before = await faq.evaluate((el) => el.open)
  await faq.locator('summary').click()
  assert.equal(await faq.evaluate((el) => el.open), !before)
  await checkWidth(page)

  data = fixture('9.8.8')
  await load(true, true)
  data = fixture('9.8.9')
  data.assets[0].browser_download_url = 'https://example.invalid/installer.exe'
  await load(true, false)
  data = fixture('9.8.9')
  data.assets.pop()
  await load(true, false)
  data = fixture('9.8.9')
  data.prerelease = true
  await load(true, false)
  data = fixture('9.8.9')
  data.draft = true
  await load(true, false)
  data = fixture('9.8.9')
  data.assets.push(data.assets[1])
  await load(true, false)
  data = fixture('9.8.9')
  await load(true, true)
  status = 403
  data = { message: 'API rate limit exceeded' }
  await load(true, false)
  assert.deepEqual(errors, [])
  await page.close()
  console.log('PASS', width, 'px: download links, navigation, picker, FAQ, reload and fallback')
}

async function run() {
  const channel = process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'chrome' : 'chromium')
  const browser = await chromium.launch({ channel, headless: true })
  try {
    for (const width of [1440, 375]) await checkPage(browser, width)
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
