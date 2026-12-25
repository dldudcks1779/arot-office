/**
 * Shared sfnt/ttc plumbing: system font directory scan, per-face name-table
 * index, and targeted table reads. Everything works from small fd reads of the
 * tables it needs — CJK collections run 100MB+ (PingFang.ttc ~180MB), so
 * whole-file reads at scan time are not an option.
 */
import fs, { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

export const norm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_]/g, '')

/**
 * Font asset catalogs under AssetsV2 (downloaded and OS-preinstalled), newest catalog
 * version first. The version suffix moves with macOS releases (macOS 26 downloads into
 * com_apple_MobileAsset_Font8 and leaves Font7 empty), so catalogs are discovered rather
 * than hardcoded.
 */
export function appleFontAssetRoots(assetsV2 = '/System/Library/AssetsV2'): string[] {
  const roots: Array<{ path: string; ver: number }> = []
  for (const base of [assetsV2, join(assetsV2, 'PreinstalledAssetsV2/InstallWithOs')]) {
    let names: string[]
    try {
      names = readdirSync(base)
    } catch {
      continue
    }
    for (const d of names) {
      const m = /^com_apple_MobileAsset_Font(\d+)$/.exec(d)
      if (m) roots.push({ path: join(base, d), ver: Number(m[1]) })
    }
  }
  // Newer catalogs first; at equal version the downloaded catalog beats the preinstalled one
  return roots.sort((a, b) => b.ver - a.ver).map((r) => r.path)
}

/**
 * Per-user font directory on Linux (fontconfig's XDG location). Desktop "install font for
 * this user" actions (KDE, GNOME, Dolphin, copy-to-~/.local/share/fonts by hand) land here,
 * so leaving it out of the scan makes those families invisible to metrics while Chromium —
 * which resolves through fontconfig — still draws them. Layout then falls back to heuristic
 * advances: every run after a Latin one starts too early, by roughly half an em, so a CJK
 * glyph covers the last digit of the run before it.
 */
export function xdgUserFontDir(dataHome = process.env.XDG_DATA_HOME): string {
  return join(dataHome || join(homedir(), '.local', 'share'), 'fonts')
}

const FONT_FILE_RE = /\.(ttf|otf|ttc|otc)$/i

/** A `"..."` string of a .reg file starting at `from`: its text, and the index after the closing quote. */
function readRegString(line: string, from: number): { text: string; end: number } | null {
  if (line[from] !== '"') return null
  let text = ''
  for (let i = from + 1; i < line.length; i++) {
    const ch = line[i]!
    if (ch === '\\' && i + 1 < line.length) text += line[++i]
    else if (ch === '"') return { text, end: i + 1 }
    else text += ch
  }
  return null
}

/** `%NAME%` references replaced from `env` (names matched without case); null when one is not set. */
function expandWindowsEnv(
  value: string,
  env: Readonly<Record<string, string | undefined>>,
): string | null {
  const byName = new Map<string, string>()
  for (const [name, v] of Object.entries(env)) {
    if (v !== undefined) byName.set(name.toLowerCase(), v)
  }
  let unset = false
  const expanded = value.replace(/%([^%]+)%/g, (_all, name: string) => {
    const v = byName.get(name.toLowerCase())
    if (v === undefined) unset = true
    return v ?? ''
  })
  return unset ? null : expanded
}

/**
 * Font files named by a `reg export` of a Fonts key (the text of the .reg file). Fonts
 * installed "as a shortcut", and fonts of other programs (Hancom Office keeps its TrueType
 * set under its own folder), are registered there with an absolute path, while system fonts
 * carry a bare file name that lives under the system fonts folder. Only the key's own values
 * are read, not those of the subkeys the export also holds. A REG_EXPAND_SZ value
 * (`hex(2):`) has its `%NAME%` references expanded, and is skipped when one is not set.
 * Values that are not font files are skipped.
 */
export function parseWindowsRegistryFonts(
  exported: string,
  systemFontsDir: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string[] {
  const seen = new Set<string>()
  const files: string[] = []
  const lines = exported.replace(/^\uFEFF/, '').split(/\r?\n/)
  let sections = 0
  for (let n = 0; n < lines.length; n++) {
    let line = lines[n]!
    if (line.startsWith('[')) {
      if (++sections > 1) break
      continue
    }
    if (sections !== 1) continue
    const name = readRegString(line, 0)
    if (!name || line[name.end] !== '=') continue
    // a long hex value runs over several lines, each but the last ending in a backslash
    while (line.endsWith('\\') && n + 1 < lines.length)
      line = line.slice(0, -1) + lines[++n]!.trim()
    const data = line.slice(name.end + 1)
    let value: string | null = null
    if (data.startsWith('"')) {
      value = readRegString(data, 0)?.text ?? null
    } else if (data.startsWith('hex(2):')) {
      const bytes = data
        .slice('hex(2):'.length)
        .split(',')
        .map((byte) => Number.parseInt(byte, 16))
      if (bytes.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) continue
      const text = Buffer.from(bytes).toString('utf16le').replaceAll('\u0000', '')
      value = expandWindowsEnv(text, env)
    }
    if (!value || !FONT_FILE_RE.test(value)) continue
    const absolute = /^(?:[a-z]:[\\/]|\\\\)/i.test(value)
    const path = absolute ? value : `${systemFontsDir.replace(/[\\/]+$/, '')}\\${value}`
    const key = path.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    files.push(path)
  }
  return files
}

const WINDOWS_NT_KEY = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
const REGISTRY_ROOTS = { HKLM: 'HKEY_LOCAL_MACHINE', HKCU: 'HKEY_CURRENT_USER' } as const
const warnedRegistryRoots = new Set<string>()

/** What is asked of `reg`. Each call throws when `reg` ends with an error. */
export interface WindowsRegistry {
  /** The key and its values as the text of a `.reg` file. */
  exportKey(key: string): string
  /** What `reg query` prints for the key: its values, then the keys directly under it. */
  queryKey(key: string): string
}

/** `reg` on this machine; null where no program can be run. */
function windowsRegistry(): WindowsRegistry | null {
  let execFileSync: typeof import('node:child_process').execFileSync
  try {
    ;({ execFileSync } = createRequire(import.meta.url)(
      'node:child_process',
    ) as typeof import('node:child_process'))
  } catch {
    return null
  }
  return {
    // To a file, which `reg` writes in UTF-16: `reg query` prints in the OEM code page, where
    // a path in a script that page lacks (a Hangul folder on an English Windows) comes out
    // as question marks.
    exportKey(key) {
      const tempDir = process.env.TEMP || process.env.TMP
      if (!tempDir) throw new Error('no TEMP folder to export the key to')
      const file = join(tempDir, `ieum-fonts-${process.pid}-${key.slice(0, key.indexOf('\\'))}.reg`)
      try {
        execFileSync('reg', ['export', key, file, '/y'], {
          stdio: 'ignore',
          windowsHide: true,
          timeout: 5000,
        })
        return readFileSync(file, 'utf16le')
      } finally {
        try {
          fs.unlinkSync(file)
        } catch {
          /* never written */
        }
      }
    },
    // key names are plain ASCII in every code page
    queryKey(key) {
      return execFileSync('reg', ['query', key], {
        encoding: 'latin1',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 5000,
      })
    },
  }
}

/**
 * Font files the Windows registry lists for this machine and this user. A key that could
 * not be read is reported once and leaves its fonts out; the other key is still read.
 *
 * `reg` ends with 1 both for a key that is not there (the user's, until a font is installed
 * for that user alone) and for one it failed to export, which it does now and then for a key
 * it exports the next moment. So a failed export is not taken for a missing key: the user's
 * key counts as missing only when its parent's listing does not name it, and a key that is
 * there is exported a second time.
 */
export function windowsRegistryFontFiles(
  systemFontsDir: string,
  registry: WindowsRegistry | null = windowsRegistry(),
): string[] {
  const files: string[] = []
  if (!registry) return files
  for (const root of ['HKLM', 'HKCU'] as const) {
    const key = `${root}\\${WINDOWS_NT_KEY}\\Fonts`
    try {
      let exported: string
      try {
        exported = registry.exportKey(key)
      } catch {
        if (root === 'HKCU') {
          const named = `${REGISTRY_ROOTS[root]}\\${WINDOWS_NT_KEY}\\Fonts`.toLowerCase()
          const listing = registry.queryKey(`${root}\\${WINDOWS_NT_KEY}`)
          if (!listing.split(/\r?\n/).some((line) => line.trim().toLowerCase() === named)) continue
        }
        exported = registry.exportKey(key)
      }
      files.push(...parseWindowsRegistryFonts(exported, systemFontsDir))
    } catch (error) {
      if (warnedRegistryRoots.has(root)) continue
      warnedRegistryRoots.add(root)
      console.warn(
        `[font-metrics] Fonts registered under ${root} were not read; only the font folders are scanned:`,
        error,
      )
    }
  }
  return files
}

/**
 * Directories named by `<dir>` elements of a fontconfig file (XML comments ignored).
 * `prefix="xdg"` means the XDG data home, `prefix="default"` and `cwd` are left out, and a
 * leading `~` is the home directory.
 */
export function parseFontconfigDirs(
  xml: string,
  home = homedir(),
  xdgDataHome = process.env.XDG_DATA_HOME,
): string[] {
  const dirs: string[] = []
  const text = xml.replace(/<!--[\s\S]*?-->/g, '')
  for (const m of text.matchAll(/<dir\b([^>]*)>([^<]*)<\/dir>/g)) {
    const raw = m[2]!.trim()
    if (!raw) continue
    const prefix = /\bprefix\s*=\s*["']([^"']*)["']/.exec(m[1]!)?.[1]
    if (prefix === 'xdg') dirs.push(join(xdgDataHome || join(home, '.local', 'share'), raw))
    else if (raw === '~' || raw.startsWith('~/')) dirs.push(join(home, raw.slice(1)))
    else if (prefix === 'cwd' || prefix === 'relative') continue
    else if (isAbsolute(raw)) dirs.push(raw)
  }
  return dirs
}

/** Extra font directories the Linux fontconfig setup names; best effort, [] when unreadable. */
function fontconfigDirs(): string[] {
  const files = [
    '/etc/fonts/local.conf',
    join(homedir(), '.config', 'fontconfig', 'fonts.conf'),
    join(homedir(), '.fonts.conf'),
  ]
  try {
    for (const name of readdirSync('/etc/fonts/conf.d').sort()) {
      if (name.endsWith('.conf')) files.push(join('/etc/fonts/conf.d', name))
    }
  } catch {
    /* no fontconfig directory */
  }
  const dirs: string[] = []
  for (const file of files) {
    try {
      dirs.push(...parseFontconfigDirs(readFileSync(file, 'utf8')))
    } catch {
      /* missing or unreadable */
    }
  }
  return dirs
}

function windowsFontsDir(): string {
  return join(process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows', 'Fonts')
}

export function fontDirs(): string[] {
  switch (process.platform) {
    case 'darwin':
      return [
        '/System/Library/Fonts',
        '/System/Library/Fonts/Supplemental',
        '/Library/Fonts',
        join(homedir(), 'Library/Fonts'),
        // On-demand system font assets: PingFang and other CJK faces live here on
        // recent macOS ( <hash>.asset/AssetData/*.ttc ), not under /System/Library/Fonts
        ...appleFontAssetRoots(),
      ]
    case 'win32':
      return [
        windowsFontsDir(),
        process.env.LOCALAPPDATA
          ? join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')
          : join(homedir(), 'AppData/Local/Microsoft/Windows/Fonts'),
      ]
    default: {
      const defaults = [
        '/usr/share/fonts',
        '/usr/local/share/fonts',
        xdgUserFontDir(),
        join(homedir(), '.fonts'),
      ]
      for (const dir of fontconfigDirs()) if (!defaults.includes(dir)) defaults.push(dir)
      return defaults
    }
  }
}

/** A control character or U+FFFD: what a mis-decoded string is full of. */
function isControlOrReplacement(ch: string): boolean {
  const code = ch.codePointAt(0)!
  return code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0xfffd
}

let koreanLegacyDecoder: { decode(input: Uint8Array): string } | null | undefined

/**
 * A name-table string in a legacy Korean code page (Windows Wansung, platform 3 encoding 5, or
 * Mac Korean, platform 1 encoding 3): old Hancom and Hanyang fonts such as `#신문태명` name
 * themselves this way, and reading those bytes as UTF-16 gives gibberish. Null when the bytes
 * are not a clean string (or, with `requireHangul`, hold no Hangul at all).
 */
export function decodeKoreanLegacy(
  buf: Buffer,
  off: number,
  len: number,
  requireHangul = false,
): string | null {
  if (koreanLegacyDecoder === undefined) {
    try {
      koreanLegacyDecoder = new TextDecoder('euc-kr', { fatal: true })
    } catch {
      koreanLegacyDecoder = null
    }
  }
  if (!koreanLegacyDecoder || off < 0 || len <= 0 || off + len > buf.length) return null
  let text: string
  try {
    text = koreanLegacyDecoder.decode(buf.subarray(off, off + len))
  } catch {
    return null
  }
  text = text.replaceAll('\u0000', '').trim()
  if (!text || [...text].some(isControlOrReplacement)) return null
  if (requireHangul && !/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(text)) return null
  return text
}

/** Platform/encoding pairs whose name strings are UTF-16BE. */
export const isUtf16NameRecord = (platform: number, encoding: number): boolean =>
  platform === 0 || (platform === 3 && (encoding === 0 || encoding === 1 || encoding === 10))

export const TTC_TAG = 0x74746366 // 'ttcf'
export const OTTO_TAG = 0x4f54544f // CFF-flavored sfnt (e.g. PingFang on recent macOS)
const SFNT_FLAVORS = new Set([0x00010000, 0x74727565, OTTO_TAG]) // 1.0 / 'true' / 'OTTO'

export function readAt(fd: number, pos: number, len: number): Buffer {
  const buf = Buffer.alloc(len)
  if (readSync(fd, buf, 0, len, pos) !== len) throw new Error('short read')
  return buf
}

export interface FaceNames {
  ps: string[]
  families: string[]
  subfamilies: string[]
}

function parseNames(buf: Buffer): FaceNames {
  const out: FaceNames = { ps: [], families: [], subfamilies: [] }
  const count = buf.readUInt16BE(2)
  const strBase = buf.readUInt16BE(4)
  for (let i = 0; i < count; i++) {
    const r = 6 + 12 * i
    if (r + 12 > buf.length) break
    const platform = buf.readUInt16BE(r)
    const encoding = buf.readUInt16BE(r + 2)
    const nameId = buf.readUInt16BE(r + 6)
    const list =
      nameId === 6
        ? out.ps
        : nameId === 1 || nameId === 16
          ? out.families
          : nameId === 2 || nameId === 17
            ? out.subfamilies
            : null
    if (!list) continue
    const len = buf.readUInt16BE(r + 8)
    const off = strBase + buf.readUInt16BE(r + 10)
    if (off + len > buf.length) continue
    let s: string
    if (isUtf16NameRecord(platform, encoding)) {
      s = Buffer.from(buf.subarray(off, off + len))
        .swap16()
        .toString('utf16le')
    } else if (platform === 3 && encoding === 5) {
      const text = decodeKoreanLegacy(buf, off, len)
      if (text === null) continue
      s = text
    } else if (platform === 1 && encoding === 3 && (nameId === 1 || nameId === 16)) {
      const text = decodeKoreanLegacy(buf, off, len, true)
      if (text === null) continue
      s = text
    } else if (platform === 1 && encoding === 0) {
      s = buf.toString('latin1', off, off + len)
    } else {
      continue // other legacy code pages: not decodable here
    }
    if (s && !list.includes(s)) list.push(s)
  }
  return out
}

/** Table directory of the face whose offset table starts at `offset`; null for non-sfnt faces */
export function readTableDir(
  fd: number,
  offset: number,
): Map<string, { off: number; len: number }> | null {
  const head = readAt(fd, offset, 12)
  if (!SFNT_FLAVORS.has(head.readUInt32BE(0))) return null
  const numTables = head.readUInt16BE(4)
  if (numTables === 0 || numTables > 64) return null
  const dir = readAt(fd, offset + 12, 16 * numTables)
  const tables = new Map<string, { off: number; len: number }>()
  for (let t = 0; t < numTables; t++) {
    tables.set(dir.toString('latin1', 16 * t, 16 * t + 4), {
      off: dir.readUInt32BE(16 * t + 8),
      len: dir.readUInt32BE(16 * t + 12),
    })
  }
  return tables
}

/** Bytes of one table, bounded by `maxLen`; null when absent or implausibly sized */
export function readTable(
  fd: number,
  tables: Map<string, { off: number; len: number }>,
  tag: string,
  maxLen: number,
): Buffer | null {
  const entry = tables.get(tag)
  if (!entry || entry.len < 2 || entry.len > maxLen) return null
  return readAt(fd, entry.off, entry.len)
}

/** Names of the face whose offset table starts at `offset`; null for non-sfnt faces */
export function readFaceNames(fd: number, offset: number): FaceNames | null {
  const tables = readTableDir(fd, offset)
  if (!tables) return null
  const name = readTable(fd, tables, 'name', 1 << 20)
  return name && name.length >= 6 ? parseNames(name) : null
}

export interface FaceRef {
  path: string
  /** Position of the face's offset table within the file (0 unless .ttc) */
  offset: number
  /** Normalized family + subfamily text, for style ranking on family matches */
  style: string
}

export interface FontIndex {
  byPs: Map<string, FaceRef>
  byFamily: Map<string, FaceRef[]>
}

/** How deep below a font directory the system scan looks (fonts sit in vendor and family folders). */
export const FONT_SCAN_DEPTH = 6

function canonicalDir(dir: string): string {
  try {
    return typeof fs.realpathSync === 'function' ? fs.realpathSync(dir) : resolve(dir)
  } catch {
    return resolve(dir)
  }
}

function* fontFiles(
  dir: string,
  depth: number,
  visited: Set<string> = new Set(),
  onDir?: (dir: string) => void,
): Generator<string> {
  // a symlink back up the tree would otherwise be walked until the depth runs out
  const canonical = canonicalDir(dir)
  if (visited.has(canonical)) return
  visited.add(canonical)
  onDir?.(dir)
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const full = join(dir, e.name)
    let isDir = e.isDirectory()
    let isFile = e.isFile()
    if (e.isSymbolicLink()) {
      try {
        const st = statSync(full)
        isDir = st.isDirectory()
        isFile = st.isFile()
      } catch {
        continue
      }
    }
    if (isDir && depth > 0) yield* fontFiles(full, depth - 1, visited, onDir)
    else if (isFile && FONT_FILE_RE.test(e.name)) yield full
  }
}

/**
 * Every font file under the platform's font directories, and on Windows the files the
 * registry lists (shortcut installs, other programs' fonts). Each file once. `onDir` hears
 * of every folder whose listing decides the result, before it is read: those walked (the
 * font directories too, present or not) and those holding a file the registry lists.
 */
export function* systemFontFiles(onDir?: (dir: string) => void): Generator<string> {
  const caseless = process.platform === 'win32'
  const seen = new Set<string>()
  const fresh = (path: string): boolean => {
    const key = caseless ? path.toLowerCase() : path
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }
  const visited = new Set<string>()
  for (const dir of fontDirs()) {
    for (const file of fontFiles(dir, FONT_SCAN_DEPTH, visited, onDir)) {
      if (fresh(file)) yield file
    }
  }
  if (process.platform === 'win32') {
    for (const file of windowsRegistryFontFiles(windowsFontsDir())) {
      if (!fresh(file)) continue
      // by hand: the phone's stand-in for node:path has no Windows flavour to import
      onDir?.(file.slice(0, Math.max(file.lastIndexOf('\\'), file.lastIndexOf('/'))))
      yield file
    }
  }
}

let extraDirs: readonly string[] = []
let dirsGeneration = 0

/**
 * Folders of fonts the app itself ships (e.g. the design templates' set), which no
 * system folder holds. Only two lookups see them: vertical metrics
 * (familyVerticalMetrics, used by the Word editor) and the pickers' family info
 * (familyInfoFor, used by the Word, Excel and PowerPoint editors) read
 * getAppFontIndex / scannedFontFiles. The installed-font lookups (findSystemFont,
 * findFontCovering, isFamilyInstalled, advanceWidths) keep reading getFontIndex, the
 * system folders alone: the process is shared by every editor in the shell, and the
 * PDF editor must not embed, or pdf2docx pick, a font the PC does not have.
 * Scanned flat and after the system folders, so a lookup an installed font already
 * answered keeps its answer. Replaces any earlier list and drops the scans built with
 * it; an empty list restores the system-only behavior.
 */
export function configureExtraFontDirs(dirs: readonly string[]): void {
  extraDirs = [...dirs]
  appIndex = null
  dirsGeneration++
}

/** Bumped by configureExtraFontDirs: per-process scans made under an older value are stale. */
export const fontDirsGeneration = (): number => dirsGeneration

/** Every system font file, then the app's own font folders */
export function* scannedFontFiles(): Generator<string> {
  yield* systemFontFiles()
  for (const dir of extraDirs) yield* fontFiles(dir, 0)
}

/** Offsets of every face's offset table within the file (many for .ttc, [0] otherwise) */
export function faceOffsets(fd: number): number[] {
  if (readAt(fd, 0, 4).readUInt32BE(0) !== TTC_TAG) return [0]
  const n = readAt(fd, 8, 4).readUInt32BE(0)
  if (n > 64) return []
  const o = readAt(fd, 12, 4 * n)
  return Array.from({ length: n }, (_, i) => o.readUInt32BE(4 * i))
}

function indexFile(path: string, index: FontIndex): void {
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return
  }
  try {
    for (const offset of faceOffsets(fd)) {
      let names: FaceNames | null
      try {
        names = readFaceNames(fd, offset)
      } catch {
        names = null
      }
      if (!names) continue
      const face: FaceRef = {
        path,
        offset,
        style: norm([...names.families, ...names.subfamilies].join(' ')),
      }
      for (const p of names.ps) if (!index.byPs.has(norm(p))) index.byPs.set(norm(p), face)
      for (const f of names.families) {
        const k = norm(f)
        index.byFamily.set(k, [...(index.byFamily.get(k) ?? []), face])
      }
    }
  } catch {
    /* unreadable or malformed file: skip */
  } finally {
    closeSync(fd)
  }
}

let index: FontIndex | null = null
let appIndex: FontIndex | null = null

/** The installed fonts: the platform's font directories only */
export function getFontIndex(): FontIndex {
  if (!index) {
    index = { byPs: new Map(), byFamily: new Map() }
    for (const path of systemFontFiles()) indexFile(path, index)
  }
  return index
}

/**
 * The installed fonts, then the app's own font folders (configureExtraFontDirs); the
 * same index as getFontIndex while none is named. Built on a copy of the system index:
 * indexFile replaces the per-family lists it extends, so the system index is untouched.
 */
export function getAppFontIndex(): FontIndex {
  if (extraDirs.length === 0) return getFontIndex()
  if (!appIndex) {
    const system = getFontIndex()
    appIndex = { byPs: new Map(system.byPs), byFamily: new Map(system.byFamily) }
    for (const dir of extraDirs) for (const path of fontFiles(dir, 0)) indexFile(path, appIndex)
  }
  return appIndex
}

// "bolditalic" deliberately has no atomic alternative: a BoldItalic face must yield
// ['bold', 'italic'] so it can score against each want separately (a keep-original
// bold toggle on an italic run wants both tokens; an atomic token would score zero).
// "oblique" folds into "italic": families like Helvetica name their slanted faces
// Oblique, and an italic want must still count them as hits.
// "demibold"/"demi" fold the same way and must precede "bold": otherwise 'demibold'
// contains 'bold' and a Demibold face tokenizes as Bold, tying it on a bold want.
export const styleTokens = (ps: string): string[] =>
  (
    norm(ps).match(
      /semibold|extrabold|demibold|demi|bold|italic|oblique|light|thin|medium|heavy|black|regular|w\d/g,
    ) ?? []
  ).map((t) => (t === 'oblique' ? 'italic' : t === 'demi' ? 'demibold' : t))

const REGULARISH = ['regular', 'medium', 'w3', 'w4']
const BOLDISH = ['bold', 'semibold', 'demibold', 'extrabold']

/**
 * Token-level style score of a face against wanted tokens, not substring: a
 * wanted "bold" must not also credit Semibold/ExtraBold faces (the tokenizer
 * consumes the longest alternative first), and unmatched face tokens push
 * style variants below the exact face instead of tying with it (BoldItalic
 * loses to Bold on a bold-only want via the extras penalty, but beats both
 * single-style faces when both are wanted). With no wanted tokens, Regular-ish
 * tokens count as wanted so the Regular face outranks untagged subfamilies.
 */
export function styleScore(face: FaceRef, want: string[]): number {
  const have = styleTokens(face.style)
  const wanted = want.length > 0 ? want : REGULARISH
  const hits = want.filter((t) => have.includes(t)).length
  // A heavier-than-regular want with no exact face still prefers a neighbouring
  // weight (Demibold want -> Bold face) over falling all the way back to Regular.
  const nearWeight =
    want.some((t) => BOLDISH.includes(t) && !have.includes(t)) &&
    have.some((t) => BOLDISH.includes(t) && !want.includes(t))
      ? 1
      : 0
  const extras = have.filter(
    (t) => !wanted.includes(t) && !(nearWeight && BOLDISH.includes(t)),
  ).length
  const regularBonus = want.length === 0 && have.some((t) => REGULARISH.includes(t)) ? 1 : 0
  return hits * 4 + nearWeight * 2 - extras + regularBonus
}
