// Local, non-publishing distribution of the four office editors.
const path = require('node:path')
const fs = require('node:fs')
const base = require('./electron-builder.cjs')
const product = 'arot-office'
const enabled = new Set(['modules/hwp', 'modules/sheets', 'modules/slides', 'modules/docs'])
const resources = base.extraResources.filter(({ to }) =>
  enabled.has(to) || to.startsWith('wasm/') || to.endsWith('.txt') ||
  ['template-fonts','ui-fonts','LICENSES.chromium.html','render-pages/render-pages.cjs'].includes(to)
)
const native = [
  ['../sheets/native/xlsx-engine/target/release/', 'xlsx-sidecar'],
  ['../../packages/file-parse/native/parse-sidecar/target/release/', 'ieum-parse-sidecar'],
]
function helpers(ext) {
  return native.map(([folder, file]) => ({ from: folder + file + ext, to: 'native/' + file + ext }))
}
const formats = [
  ['한글 문서','hwpx','hwp'], ['스프레드시트','xlsx','xls'],
  ['프레젠테이션','pptx','ppt'], ['워드 문서','docx','doc'],
]
const associations = formats.map(([name, current, old]) => ({
  name: product + '.' + current, description: product + ' ' + name, ext: [current, old],
  role: 'Editor', rank: 'Alternate',
}))
module.exports = {
  appId: 'local.arot.office',
  productName: product,
  electronVersion: base.electronVersion,
  extraMetadata: { name: product, productName: product, author: 'AroT' },
  directories: { output: 'release-arot', buildResources: 'arot-assets' },
  files: base.files,
  extraResources: resources,
  publish: null,
  npmRebuild: false,
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'arot-assets/icon.ico',
    extraResources: helpers('.exe'),
  },
  nsis: {
    oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true,
    runAfterFinish: false, createDesktopShortcut: true, shortcutName: product,
    artifactName: 'arot-office-Setup-${version}-x64.exe',
    include: 'arot-assets/open-with.nsh',
  },
  dmg: { sign: false, artifactName: 'arot-office-${version}-${arch}.dmg' },
  mac: {
    target: [{ target: 'dmg', arch: ['arm64','x64'] }],
    category: 'public.app-category.productivity',
    icon: 'arot-assets/icon.icns',
    artifactName: 'arot-office-${version}-${arch}.dmg',
    identity: '-', hardenedRuntime: false, gatekeeperAssess: false, notarize: false,
    extraResources: helpers(''), fileAssociations: associations,
  },
  beforePack: async ({ electronPlatformName }) => {
    for (const { from } of [...resources, ...helpers(electronPlatformName === 'win32' ? '.exe' : '')]) {
      if (!fs.existsSync(path.resolve(__dirname,from))) throw Error('Missing resource ' + from)
    }
    for (const dir of ['docs', 'sheets', 'slides', 'hwp']) {
      for (const file of ['renderer/index.html', 'preload/index.js']) {
        if (!fs.existsSync(path.resolve(__dirname,'..',dir,'out',file))) throw Error(dir + ': missing ' + file)
      }
    }
  },
}
