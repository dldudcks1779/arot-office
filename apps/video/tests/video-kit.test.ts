// The editing kit's intake (vendor/video-kit/bundle.mjs): the pin, what is
// left out, the shown name and the stand-ins. No network.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  isShipped,
  loadConfig,
  packageFiles,
  standIn,
  verifyIntegrity,
  withChanges,
  withProductName,
  // @ts-expect-error plain JavaScript of the build, without types
} from '../../../vendor/video-kit/bundle.mjs'
// @ts-expect-error plain JavaScript of the host, without types
import { ACCENT, knowOwnEdits } from '../host/editor-page.mjs'

/** code of the kit's page as the build changes it */
const withPageChanges = (text: string): string => withChanges('studio/ui/dist/assets/page.js', text)

/** one entry of a tar, as npm writes them */
function entry(name: string, text: string, type = '0'): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0)
  header.write(text.length.toString(8).padStart(11, '0'), 124)
  header.write(type, 156)
  const body = Buffer.alloc(Math.ceil(text.length / 512) * 512)
  body.write(text)
  return Buffer.concat([header, body])
}
const pack = (...entries: Buffer[]) => gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))
const files = (archive: Buffer) =>
  [...packageFiles(archive)].map((f: { path: string; bytes: Buffer }) => [
    f.path,
    f.bytes.toString(),
  ])

describe('the pinned package', () => {
  it('is refused when its bytes are not the pinned ones', () => {
    const bytes = Buffer.from('release')
    const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`
    expect(() => verifyIntegrity(bytes, integrity, 'kit')).not.toThrow()
    expect(() => verifyIntegrity(Buffer.from('other'), integrity, 'kit')).toThrow(/not the pinned/)
  })

  it('gives its files without the folder npm puts them in', () => {
    const long = `package/${'deep/'.repeat(30)}a.js`
    const record = ` path=${long}\n`
    const pax = `${record.length + 3}${record}`
    expect(
      files(pack(entry('package/a.js', 'one'), entry('x', pax, 'x'), entry('cut', 'two'))),
    ).toEqual([
      ['a.js', 'one'],
      [long.slice('package/'.length), 'two'],
    ])
  })

  it('is refused when an entry leaves its folder or is a link', () => {
    expect(() => files(pack(entry('package/../../a.js', 'x')))).toThrow(/unsafe path/)
    expect(() => files(pack(entry('package/a.js', '', '2')))).toThrow(/no file/)
  })
})

describe('what is shipped', () => {
  const config = loadConfig()
  it('keeps the editor, its server and the files of its default title', () => {
    for (const path of [
      'studio/server/server.mjs',
      'studio/ui/dist/index.html',
      'plugins/film/server/exports.mjs',
      'plugins/film/src/any.js',
      'library/index.json',
      'library/text/text/files/text.html',
      'LICENSE',
    ]) {
      expect(isShipped(path, config), path).toBe(true)
    }
  })

  it('leaves out other services, models and sample media', () => {
    for (const path of [
      'plugins/vimeo/plugin.json',
      'models/vision/models.json',
      'library/pairs/a.mp3',
      'plugins/cut/skills/cut/SKILL.md',
      'bin/openfilm.mjs',
    ]) {
      expect(isShipped(path, config), path).toBe(false)
    }
  })
})

describe('the shown name', () => {
  it('changes in texts, not in identifiers or keys', () => {
    expect(withProductName('title:"Sign in to OpenFilm"', 'Ours')).toBe('title:"Sign in to Ours"')
    const code = 'window.OpenFilm.run(), byOpenFilm:1, OpenFilmError, {OpenFilm: 1}, OpenFilm("x")'
    expect(withProductName(code, 'Ours')).toBe(code)
  })
})

describe('the stand-ins', () => {
  it('load by name, as the kit imports them, and refuse only when used', async () => {
    const url = `data:text/javascript,${encodeURIComponent(standIn('playwright-core'))}`
    const { chromium } = (await import(/* @vite-ignore */ url)) as {
      chromium: { launch(): Promise<unknown>; executablePath(): string }
    }
    expect(chromium.executablePath()).toBe('')
    await expect(chromium.launch()).rejects.toThrow('playwright-core is not part of this app')
  })
})

describe("the app's own saves", () => {
  const page = () => {
    const heard: ((event: { source: unknown; data: unknown }) => void)[] = []
    const win = {
      parent: {},
      addEventListener: (_type: string, handler: (typeof heard)[number]) => heard.push(handler),
    } as { parent: object; ieumOwnEdit?: (film: unknown) => boolean }
    knowOwnEdits(win, 2)
    const tell = (edit: unknown, source: unknown = win.parent) =>
      heard.forEach((handler) => handler({ source, data: { ieumVideoEdit: edit } }))
    return { own: (film: unknown) => win.ieumOwnEdit!(film), tell }
  }
  const film = (at: number) => ({ tracks: [{ clips: [{ id: 'a', at }] }] })

  it('are known while one is made and by the film it left', () => {
    const { own, tell } = page()
    expect(own(film(1))).toBe(false)
    tell({ begun: true })
    expect(own(film(1))).toBe(true)
    tell({ film: JSON.stringify(film(1)) })
    expect(own(film(1))).toBe(true)
    expect(own(film(2))).toBe(false)
  })

  it('end with an edit that failed, and are told by the app alone', () => {
    const { own, tell } = page()
    tell({ begun: true })
    tell({ film: undefined })
    expect(own(film(1))).toBe(false)
    tell({ begun: true }, {})
    expect(own(film(1))).toBe(false)
  })

  it('are left out of what the page takes for edits undone by others', () => {
    // the rule as the kit's built page has it: `seen` is the film compared with next time
    const rule =
      'const took=(d,h)=>{if(now=d,h==="server"){const O=Q9(Ce.current,d,0);said.push(O);Ce.current=d}}'
    const run = (own: boolean) =>
      new Function(
        'window',
        `let now;const said=[],Ce={current:"old"},Q9=(a,b)=>a+">"+b;${withPageChanges(rule)};took("new","server");return [said,Ce.current,now]`,
      )({ ieumOwnEdit: () => own })
    expect(run(false)).toEqual([['old>new'], 'new', 'new'])
    expect(run(true)).toEqual([[], 'new', 'new'])
    expect(withPageChanges('if(h==="server"){go()}')).toBe('if(h==="server"){go()}')
  })
})

describe("the app's sounds in the kit's library", () => {
  // the two places of studio/server/library.mjs, as the kit has them
  const kitLibrary = `
function located(/** @type {string} */ rel) {
  for (const root of roots) if (root[rel]) return root[rel];
  return null;
}
function libraryIndex() {
  const own = /** @type {{ version: number, groups?: Record<string, unknown[]>, items: unknown[] }} */ (read('index.json', { version: 1, groups: {}, items: [] }));
  return own;
}
export function fetchLibrary(/** @type {unknown} */ rel) {
  if (typeof rel !== 'string' || !rel) return Promise.resolve(null);
  if (isCommunity(rel)) return fetchCommunity(libraryCache(), rel);
  return Promise.resolve(located(rel));
}
export function partsOf(item) {
  const own = (isCommunity(item.id) && !SAID_ONLY.has(String(item.kind))) || PUBLISHED.some((part) => item.id.startsWith(part));
  return [...(own ? [item.id] : []), ...(typeof item.music === 'string' ? [item.music] : [])];
}
return { located, libraryIndex, fetchLibrary, partsOf };`
  const made = new Map<string, number>()
  const changed = withChanges('studio/server/library.mjs', kitLibrary, made)
  const kit = (roots: Record<string, string>[]) =>
    new Function(
      'roots',
      'read',
      'isCommunity',
      'fetchCommunity',
      'libraryCache',
      'SAID_ONLY',
      'PUBLISHED',
      changed.replaceAll('export function', 'function'),
    )(
      roots,
      () => ({ version: 1, groups: {}, items: [] }),
      (rel: string) => rel.startsWith('community/'),
      async (_cache: string, rel: string) => `/community/${rel}`,
      () => '/cache',
      new Set(['look']),
      ['voices/', 'models/'],
    )
  /** runs `run` with the app's sounds as given, till what it returns is settled */
  const withSounds = <T>(sounds: object | undefined, run: () => T): T => {
    const was = (globalThis as { ieumSounds?: object }).ieumSounds
    const back = () => void ((globalThis as { ieumSounds?: object }).ieumSounds = was)
    ;(globalThis as { ieumSounds?: object }).ieumSounds = sounds
    let ran: T
    try {
      ran = run()
    } catch (error) {
      back()
      throw error
    }
    if (ran instanceof Promise) return ran.finally(back) as T
    back()
    return ran
  }

  it('has one place for each of its hooks', () => {
    const names = [...made.keys()]
    expect(names).toHaveLength(4)
    for (const name of names) expect(made.get(name)).toBe(1)
    // the build stops unless each is found once in the real file, too
    expect(withChanges('studio/server/other.mjs', kitLibrary)).toBe(kitLibrary)
  })

  it('asks the app where a file is, and the kit only for what is not one of the sounds', () => {
    const roots = [{ 'text/text': '/kit/text', 'ieum-sounds/pop.ogg': '/kit/pop' }]
    const sounds = {
      locate: (rel: string) =>
        rel.startsWith('ieum-') ? (rel === 'ieum-sounds/pop.ogg' ? '/app/pop' : null) : undefined,
      index: (own: object) => own,
    }
    withSounds(sounds, () => {
      const { located } = kit(roots)
      expect(located('ieum-sounds/pop.ogg')).toBe('/app/pop')
      expect(located('ieum-music/tune.ogg')).toBeNull()
      expect(located('text/text')).toBe('/kit/text')
    })
    // a kit loaded without the app (tests of its own) is as it was
    withSounds(undefined, () => expect(kit(roots).located('ieum-sounds/pop.ogg')).toBe('/kit/pop'))
  })

  it('has the app fetch a piece of its music, and the kit any other place', async () => {
    const asked: string[] = []
    const sounds = {
      locate: () => undefined,
      index: (own: object) => own,
      fetch: (rel: string) => {
        if (!rel.startsWith('ieum-music/')) return undefined
        asked.push(rel)
        return Promise.resolve(`/app/${rel}`)
      },
    }
    await withSounds(sounds, async () => {
      const { fetchLibrary } = kit([{ 'text/text': '/kit/text' }])
      expect(await fetchLibrary('ieum-music/tune.ogg')).toBe('/app/ieum-music/tune.ogg')
      expect(await fetchLibrary('text/text')).toBe('/kit/text')
      expect(await fetchLibrary('community/x')).toBe('/community/community/x')
    })
    expect(asked).toEqual(['ieum-music/tune.ogg'])
    await withSounds(undefined, async () =>
      expect(await kit([]).fetchLibrary('ieum-music/tune.ogg')).toBeNull(),
    )
  })

  it("counts a piece of the app's music among what is fetched before it is put in", () => {
    const sounds = {
      locate: () => undefined,
      index: (own: object) => own,
      fetches: (id: string) => id.startsWith('ieum-music/'),
    }
    withSounds(sounds, () => {
      const { partsOf } = kit([])
      expect(partsOf({ id: 'ieum-music/tune.ogg' })).toEqual(['ieum-music/tune.ogg'])
      expect(partsOf({ id: 'ieum-sounds/pop.ogg' })).toEqual([])
      expect(partsOf({ id: 'voices/a/b.m4a' })).toEqual(['voices/a/b.m4a'])
      expect(partsOf({ id: 'text/text', music: 'ieum-music/tune.ogg' })).toEqual([
        'ieum-music/tune.ogg',
      ])
    })
    withSounds(undefined, () => expect(kit([]).partsOf({ id: 'ieum-music/tune.ogg' })).toEqual([]))
  })

  it("has the page fetch a piece of the app's music before it is heard or put in", () => {
    // the page's rule for what must be fetched first, as the kit's built page has it
    const rule =
      'const od=e=>e.id.startsWith("audio/")||e.id.startsWith("stickers/emoji/")||e.id.startsWith("community/")||!!e.music;return od'
    const fetchedFirst = new Function(withPageChanges(rule))()
    expect(fetchedFirst({ id: 'ieum-music/tune.ogg' })).toBe(true)
    expect(fetchedFirst({ id: 'community/x' })).toBe(true)
    expect(fetchedFirst({ id: 'ieum-sounds/pop.ogg' })).toBe(false)
    expect(fetchedFirst({ id: 'text/text' })).toBe(false)
    expect(withPageChanges(rule)).not.toBe(rule)
  })

  it("puts the app's sounds into the index it reads", () => {
    const sounds = {
      locate: () => undefined,
      index: (own: { items: unknown[] }) => ({ ...own, items: [...own.items, { id: 'ieum' }] }),
    }
    withSounds(sounds, () => expect(kit([]).libraryIndex().items).toEqual([{ id: 'ieum' }]))
    withSounds(undefined, () => expect(kit([]).libraryIndex().items).toEqual([]))
  })
})

describe('what the page cannot do here', () => {
  it('is not where the captions panel starts, nor among its tabs', () => {
    const maker =
      'const [a]=f.useState("speech"),i=[{id:"speech",label:r("plugin.cut.assetDrawer.captionsFromSpeech")},{id:"file"},{id:"hand"}];return [a,i.map((x)=>x.id)]'
    const panel = (ieumNoSpeech: boolean) =>
      new Function('window', 'f', 'r', withPageChanges(maker))(
        { ieumNoSpeech },
        { useState: (first: string) => [first] },
        String,
      )
    expect(panel(true)).toEqual(['hand', ['file', 'hand']])
    expect(panel(false)).toEqual(['speech', ['speech', 'file', 'hand']])
  })

  it('leaves the recorder of the tab of voices, under its own name', () => {
    expect(withPageChanges('Qc=t=>mn.group[t]??(t==="text"?ua:t==="captions"?"speech":"")')).toBe(
      'Qc=t=>mn.group[t]??(t==="voice"?"record":t==="text"?ua:t==="captions"?"speech":"")',
    )
    expect(withPageChanges('r?.title??r.id:n(`assetDrawer.cat_${a}`)}')).toBe(
      'r?.title??r.id:n(a==="voice"?"assetDrawer.voiceRecord":`assetDrawer.cat_${a}`)}',
    )
  })
})

describe('a Korean caption', () => {
  const kit = join(__dirname, '../out/kit/node_modules/openfilm/studio/server')
  // the kit is there after `npm run build -w @genoffice/video`; CI's unit tests run without it
  it.runIf(existsSync(kit))(
    'breaks between phrases, and never before a word that leans',
    async () => {
      const load = (file: string) => import(/* @vite-ignore */ pathToFileURL(join(kit, file)).href)
      const { spokenLines } = await load('transcripts.mjs')
      const { segmentLine } = await load('subtitle-segments.mjs')
      const said =
        '그는 도장 파는 사람 중 정말 몇 되지 않는 누구나 아는 이름의 소유자이다. 해당 문서는 국경 분쟁과 관련이 있을 것입니다.'
      // a quick, even speaker: no pause anywhere
      const words = said
        .split(' ')
        .map((token, i) => ({ token, startSec: i / 2, endSec: i / 2 + 0.5 }))
      const captions: string[] = spokenLines(said, words, words.length * 500)
        .flatMap((line: object) => segmentLine(line))
        .map((piece: { text: string }) => piece.text)
      expect(captions.join(' ')).toBe(said)
      expect(captions.every((text) => text.includes(' '))).toBe(true)
      expect(captions.some((text) => /^(중|것입니다|않는|있을)/.test(text))).toBe(false)
      expect(captions.length).toBeLessThan(8)
    },
  )
})

describe("the kit's page in the app", () => {
  it("has the accent of the app's other editors in both themes", () => {
    const tokens = readFileSync(join(__dirname, '../../../packages/ui/src/tokens.css'), 'utf8')
    const values = (name: string) =>
      [...tokens.matchAll(new RegExp(`--brand-${name}: (#[0-9a-f]+);`, 'g'))].map(([, hex]) => hex)
    expect([ACCENT.light.accent, ACCENT.dark.accent]).toEqual(values('accent').slice(0, 2))
    expect([ACCENT.light['on-accent'], ACCENT.dark['on-accent']]).toEqual(
      values('on-accent').slice(0, 2),
    )
  })
})
