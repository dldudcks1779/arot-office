'use strict'

const project = 'dldudcks1779/arot-office'
const releases = 'https://github.com/' + project + '/releases'
const api = 'https://api.github.com/repos/' + project + '/releases/latest'
const latest = releases + '/latest'
const links = document.querySelectorAll('a[data-download]')
const statusText = document.querySelector('[data-version]')
const notice = document.getElementById('notice')
const interval = 5 * 60 * 1000
let requested = 0
let inFlight

// The desktop updater and website accept the same stable tag and asset names.
// Build the target ourselves, never render release body HTML or trust arbitrary links.
function validateRelease(release) {
  const tag = release.tag_name
  if (typeof tag !== 'string' || !/^v(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(tag) ||
      release.draft !== false || release.prerelease !== false ||
      release.html_url !== releases + '/tag/' + tag || !Array.isArray(release.assets)) return
  const version = tag.slice(1)
  const names = {
    win: 'arot-office-Setup-' + version + '-x64.exe',
    arm64: 'arot-office-' + version + '-arm64.dmg',
    x64: 'arot-office-' + version + '-x64.dmg',
  }
  const urls = {}
  for (const [platform, filename] of Object.entries(names)) {
    const url = releases + '/download/' + tag + '/' + filename
    const matches = release.assets.filter(a => a?.name === filename)
    const file = matches[0]
    if (matches.length !== 1 || file.state !== 'uploaded' || file.browser_download_url !== url ||
        !Number.isSafeInteger(file.size) || file.size < 1) return
    urls[platform] = url
  }
  return {tag, urls}
}

async function readLatest() {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 6500)
  try {
    const response = await fetch(api, {
      signal: controller.signal, cache: 'no-store', credentials: 'omit',
      redirect: 'error', referrerPolicy: 'no-referrer',
    })
    if (response.ok) return validateRelease(await response.json())
  } catch {
    // The static link to Releases works without the API, even with JavaScript off.
  } finally {
    clearTimeout(timeout)
  }
}

function refresh() {
  if (inFlight || document.hidden || Date.now() - requested < interval) return
  requested = Date.now()
  inFlight = readLatest().then(result => {
    for (const link of links) link.href = result?.urls[link.dataset.download] ?? latest
    statusText.textContent = result ? '최신 버전 ' + result.tag : 'GitHub에서 최신 버전 확인'
    notice.hidden = Boolean(result)
  }).finally(() => { inFlight = null })
}
refresh()
document.addEventListener('visibilitychange', refresh)
window.addEventListener('pageshow', refresh)
window.addEventListener('focus', refresh)
setInterval(refresh, interval)
for (const link of links) {
  link.addEventListener('click', async event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    refresh()
    if (!inFlight) return
    event.preventDefault()
    await inFlight
    location.assign(link.href)
  })
}

const navButton = document.getElementById('nav-toggle')
const nav = document.getElementById('nav')
const picker = document.getElementById('picker')
const mac = document.getElementById('mac-toggle')
const menu = document.getElementById('mac-menu')
function showNav(open) {
  navButton.setAttribute('aria-expanded', String(open))
  navButton.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기')
}
function showPicker(open) {
  menu.hidden = !open
  mac.setAttribute('aria-expanded', String(open))
}
mac.addEventListener('click', () => showPicker(menu.hidden))
navButton.addEventListener('click', () => showNav(navButton.getAttribute('aria-expanded') !== 'true'))
document.addEventListener('click', e => {
  if (!picker.contains(e.target) || e.target.closest('#mac-menu a')) showPicker(false)
  if (!navButton.contains(e.target)) showNav(false)
})
document.addEventListener('focusin', e => {
  if (!picker.contains(e.target)) showPicker(false)
  if (!nav.contains(e.target) && !navButton.contains(e.target)) showNav(false)
})
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  if (!menu.hidden) {
    showPicker(false)
    mac.focus()
  } else if (navButton.getAttribute('aria-expanded') === 'true') {
    showNav(false)
    navButton.focus()
  }
})
