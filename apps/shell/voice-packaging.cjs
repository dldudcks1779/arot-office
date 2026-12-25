/**
 * What of voice notes goes into a package: nothing, until apps/voice/release.json
 * says that they are released. build/installer.nsh repeats the switch, because
 * NSIS reads no JSON (tests/voice-packaging.test.ts keeps them in step).
 *
 * tools/prepare-voice.mjs makes what is listed here, and
 * tools/check-voice-packaged.mjs looks for it in the packed app.
 */
const { execFileSync } = require('node:child_process')
const { copyFileSync, existsSync, readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')

const PROGRAMS = ['ieum-voice-recorder', 'ieum-voice-tool']
const TARGET = '../../packages/voice-recorder/native/target'
const KITS = '../../packages/speech/out/kit'
/** where the engine looks for the Visual C++ runtime before it looks in Windows */
const ENGINE = 'node_modules/@transcribe-cpp/win32-x64-cpu-vulkan'
const VC_RUNTIME = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']
/** an older one ends the engine without a word (vendor/speech-kit/README.md) */
const VC_RUNTIME_AT_LEAST = [14, 40]

const voiceReleased = () =>
  JSON.parse(readFileSync(join(__dirname, '../voice/release.json'), 'utf8')).released === true

// The two programs lie side by side: the app looks for the tool beside the recorder.
const programs = (from, exe = '') =>
  PROGRAMS.map((name) => ({ from: `${from}/${name}${exe}`, to: `native/${name}${exe}` }))
// electron-builder puts the CPU of the pack in the place of ${arch}
// and leaves every node_modules out that is not itself what is to be copied
const kit = (platform) =>
  ['', '/node_modules'].map((part) => ({
    from: `${KITS}/${platform}-\${arch}${part}`,
    to: `speech/kit/${platform}-\${arch}${part}`,
  }))

const NOTHING = {
  resources: [],
  win: [],
  mac: [],
  linux: [],
  associations: [],
  typeDeclarations: [],
  macInfo: {},
  macEntitlements: null,
  debDepends: [],
}

/** @param {{ released: boolean, winArm64?: boolean }} how */
function voiceParts({ released, winArm64 = false }) {
  if (!released) return NOTHING
  return {
    resources: [
      { from: '../voice/out', to: 'modules/voice' },
      { from: '../../packages/speech/host', to: 'speech/host' },
    ],
    win: [
      ...programs(
        winArm64 ? `${TARGET}/aarch64-pc-windows-msvc/release` : `${TARGET}/release`,
        '.exe',
      ),
      // there is no engine for Windows on ARM: the app says that it cannot write down speech
      ...(winArm64 ? [] : kit('win32')),
    ],
    mac: [
      ...programs(`${TARGET}/release`),
      ...kit('darwin'),
      // why the microphone is asked for, in the languages of the system
      { from: 'build/mac-info-strings', to: '.' },
    ],
    linux: [...programs(`${TARGET}/release`), ...kit('linux')],
    associations: [
      {
        ext: 'voicenote',
        name: 'Voice Note',
        description: 'Voice Note',
        role: 'Editor',
        icon: 'voice',
        mimeType: 'application/vnd.ieumoffice.voicenote+zip',
      },
    ],
    typeDeclarations: [
      {
        UTTypeIdentifier: 'io.github.pblsketch.ieumoffice.voicenote',
        UTTypeDescription: 'Voice Note',
        UTTypeConformsTo: ['public.zip-archive', 'public.data'],
        UTTypeTagSpecification: {
          'public.filename-extension': ['voicenote'],
          'public.mime-type': ['application/vnd.ieumoffice.voicenote+zip'],
        },
      },
    ],
    macInfo: {
      NSMicrophoneUsageDescription:
        'The microphone is used to record voice notes and to show the sound level before you start. The app does not send recordings anywhere by itself.',
    },
    macEntitlements: 'build/entitlements.mac.voice.plist',
    debDepends: ['libasound2 | libasound2t64'],
  }
}

/**
 * electron-builder only mentions a source that is not there, and packs without it.
 * @param {{ platform: string, arch: string, bothMacCpus: boolean, winArm64: boolean }} pack
 */
function assertVoicePartsPresent({ platform, arch, bothMacCpus, winArm64 }) {
  if (!voiceReleased()) return
  const parts = voiceParts({ released: true, winArm64 })
  const own = { win32: parts.win, darwin: parts.mac, linux: parts.linux }[platform] ?? []
  for (const { from } of [...parts.resources, ...own]) {
    const path = join(__dirname, from.replace('${arch}', arch))
    const there =
      from.startsWith(KITS) && !from.endsWith('node_modules') ? join(path, '.stamp') : path
    if (!existsSync(there)) {
      throw new Error(`voice notes: ${there} is missing (run "node tools/prepare-voice.mjs" first)`)
    }
    if (platform === 'darwin' && bothMacCpus && from.startsWith(TARGET)) {
      const held = execFileSync('lipo', ['-archs', path], { encoding: 'utf8' })
      if (!/x86_64/.test(held) || !/arm64/.test(held)) {
        throw new Error(`${path} is [${held.trim()}] but both mac packages ship it`)
      }
    }
  }
}

const versionOf = (name) => name.split('.').map(Number)
const compare = (a, b) => a.reduce((d, n, i) => d || n - (b[i] ?? 0), 0)

/** The newest Visual C++ runtime of the Visual Studio that is installed here. */
function vcRuntimeDir() {
  const found = []
  const list = (dir) => (existsSync(dir) ? readdirSync(dir) : [])
  for (const root of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
    const studio = join(root ?? '', 'Microsoft Visual Studio')
    for (const year of root ? list(studio) : []) {
      for (const edition of list(join(studio, year))) {
        const redist = join(studio, year, edition, 'VC/Redist/MSVC')
        for (const version of list(redist).filter((v) => /^\d+(\.\d+)+$/.test(v))) {
          for (const crt of list(join(redist, version, 'x64'))) {
            const dir = join(redist, version, 'x64', crt)
            if (/^Microsoft\.VC\d+\.CRT$/.test(crt))
              found.push({ dir, version: versionOf(version) })
          }
        }
      }
    }
  }
  const [newest] = found.sort((a, b) => compare(b.version, a.version))
  if (!newest || compare(newest.version, VC_RUNTIME_AT_LEAST) < 0) {
    throw new Error(`voice notes need the Visual C++ runtime ${VC_RUNTIME_AT_LEAST.join('.')}+`)
  }
  return newest.dir
}

/**
 * The speech engine needs the Visual C++ runtime. An installer without
 * administrator rights cannot install it, so it lies beside the engine, which
 * then takes it from there (Visual Studio's Redist.txt allows it).
 */
function addVcRuntime({ platform, arch, resourcesDir }) {
  if (!voiceReleased() || platform !== 'win32' || arch !== 'x64') return
  const engine = join(resourcesDir, 'speech/kit/win32-x64', ENGINE)
  const from = vcRuntimeDir()
  for (const name of VC_RUNTIME) copyFileSync(join(from, name), join(engine, name))
}

module.exports = { voiceParts, voiceReleased, assertVoicePartsPresent, addVcRuntime }
