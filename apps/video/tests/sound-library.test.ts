// The app's sounds as the kit's library sees them at run time
// (host/sound-library.mjs): what its index gets, and where a file of them is.
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the server process, without types
import { soundLibrary } from '../host/sound-library.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { SOUNDS_DIR, soundEntries } from '../host/sounds.mjs'

interface Item {
  id: string
  cat: string
}
interface Index {
  version: number
  groups: Record<string, { id: string }[]>
  items: Item[]
}

const scratch = mkdtempSync(join(tmpdir(), 'video-sounds-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const musicDir = join(scratch, 'music')
mkdirSync(musicDir)
const library = soundLibrary({ soundsDir: SOUNDS_DIR, musicDir })
const own = soundEntries() as { groups: Record<string, { id: string }[]>; items: Item[] }
const firstEffect = own.items.find((item) => item.cat === 'sound')!.id
const firstMusic = own.items.find((item) => item.cat === 'music')!.id
const slugOf = (id: string) => id.slice(id.lastIndexOf('/') + 1, -'.ogg'.length)

describe("the kit's library index with the app's sounds", () => {
  const kit: Index = {
    version: 1,
    groups: { text: [{ id: 'text' }], sound: [{ id: 'kit-sound' }] },
    items: [{ id: 'text/text', cat: 'text' }],
  }

  it('has every effect and piece of music, and their groups, after its own', () => {
    const index: Index = library.index(kit)
    expect(index.version).toBe(1)
    expect(index.items[0]).toBe(kit.items[0])
    expect(index.items.map((item) => item.id)).toEqual([
      'text/text',
      ...own.items.map((item) => item.id),
    ])
    expect(index.items.filter((item) => item.cat === 'music')).toHaveLength(10)
    expect(index.groups.text).toEqual(kit.groups.text)
    expect(index.groups.sound!.map((g) => g.id)).toEqual([
      'kit-sound',
      ...own.groups.sound!.map((g) => g.id),
    ])
    expect(index.groups.music!.map((g) => g.id)).toEqual(own.groups.music!.map((g) => g.id))
  })

  it('is the same object while the kit reads the same index, so the kit keeps its merge', () => {
    expect(library.index(kit)).toBe(library.index(kit))
    expect(library.index({ ...kit })).not.toBe(library.index(kit))
  })

  it("names no maker, which the kit's page takes for a Community pack not added", () => {
    const index: Index = library.index(kit)
    expect(index.items.filter((item) => 'by' in item)).toEqual([])
  })

  it('keeps out of the places the kit fetches from its maker', () => {
    for (const { id } of own.items) expect(id).toMatch(/^ieum-(sounds|music)\/[\w-]+\.ogg$/)
  })

  it('leaves a thing of the kit of the same name as it is', () => {
    const twice: Index = { ...kit, items: [{ id: firstEffect, cat: 'kit' }] }
    const index: Index = library.index(twice)
    expect(index.items.filter((item) => item.id === firstEffect)).toEqual([
      { id: firstEffect, cat: 'kit' },
    ])
  })
})

describe('a file of the sounds', () => {
  it('is an effect, or its waveform, from the app', () => {
    expect(library.locate(firstEffect)).toBe(
      join(SOUNDS_DIR, 'effects', `${slugOf(firstEffect)}.ogg`),
    )
    const wave = firstEffect.replace(/([^/]+)\.[^./]+$/, 'waves/$1.png')
    expect(library.locate(wave)).toBe(
      join(SOUNDS_DIR, 'effects', 'waves', `${slugOf(firstEffect)}.png`),
    )
  })

  it("is a piece of music's waveform from the app, before the music is here", () => {
    const wave = firstMusic.replace(/([^/]+)\.[^./]+$/, 'waves/$1.png')
    expect(library.locate(wave)).toBe(
      join(SOUNDS_DIR, 'music', 'waves', `${slugOf(firstMusic)}.png`),
    )
    expect(library.locate(firstMusic)).toBeNull()
  })

  it('is a piece of music from the folder it is fetched into, once it is there', () => {
    const file = join(musicDir, `${slugOf(firstMusic)}.ogg`)
    writeFileSync(file, 'ogg')
    try {
      expect(library.locate(firstMusic)).toBe(file)
    } finally {
      rmSync(file)
    }
  })

  it('is no music where no folder of music is given', () => {
    expect(soundLibrary({ soundsDir: SOUNDS_DIR }).locate(firstMusic)).toBeNull()
  })

  it('is none that is not there', () => {
    expect(library.locate('ieum-sounds/no-such-sound.ogg')).toBeNull()
    expect(library.locate('ieum-sounds/waves')).toBeNull()
  })

  it('is never out of its folder', () => {
    for (const rel of [
      'ieum-sounds/../sounds.json',
      'ieum-sounds/waves/../../sounds.json',
      'ieum-music/../effects/pop.ogg',
      'ieum-music/waves/../../sounds.json',
      'ieum-sounds/..\\sounds.json',
      'ieum-sounds/./pop.ogg',
      'ieum-sounds//pop.ogg',
      'ieum-sounds/C:/Windows/win.ini',
      'ieum-sounds/pop.ogg\0',
      'ieum-music/a/b.ogg',
      'ieum-sounds/',
    ]) {
      expect(library.locate(rel), rel).toBeNull()
    }
  })

  it('is never through a link out of its folder', () => {
    const app = join(scratch, 'app')
    const outside = join(scratch, 'outside')
    mkdirSync(join(app, 'effects'), { recursive: true })
    mkdirSync(outside)
    writeFileSync(join(outside, 'secret.ogg'), 'x')
    // a junction needs no rights on Windows, a link elsewhere
    symlinkSync(outside, join(app, 'effects', 'out'), 'junction')
    symlinkSync(outside, join(musicDir, 'out.ogg'), 'junction')
    const linked = soundLibrary({ soundsDir: app, musicDir })
    expect(linked.locate('ieum-sounds/out/secret.ogg')).toBeNull()
    expect(linked.locate('ieum-music/out.ogg')).toBeNull()
  })

  it('is not asked of the sounds for any other place of the library', () => {
    for (const rel of [
      'text/text',
      'voices/a/b.m4a',
      'models/x',
      'community/x',
      'ieum-soundsx/a.ogg',
    ])
      expect(library.locate(rel), rel).toBeUndefined()
  })
})

describe("the kit's library, as the build changes it", () => {
  const kit = join(__dirname, '../out/kit/node_modules/openfilm/studio/server/library.mjs')
  // the kit is there after `npm run build -w @genoffice/video`; CI's unit tests run without it
  it.runIf(existsSync(kit))(
    'lists the sounds and finds their files through the hooks',
    async () => {
      process.env.OPENFILM_SHARED_HOME = join(scratch, 'shared')
      process.env.OPENFILM_HOME = join(scratch, 'home')
      const was = (globalThis as { ieumSounds?: object }).ieumSounds
      ;(globalThis as { ieumSounds?: object }).ieumSounds = library
      try {
        const kitLibrary = await import(/* @vite-ignore */ pathToFileURL(kit).href)
        const index: Index = kitLibrary.libraryIndex()
        const ids = new Set(index.items.map((item) => item.id))
        for (const { id } of own.items) expect(ids.has(id), id).toBe(true)
        expect(kitLibrary.libraryIndex()).toBe(index)
        const wave = firstEffect.replace(/([^/]+)\.[^./]+$/, 'waves/$1.png')
        expect(kitLibrary.libraryFile(wave)).toBe(library.locate(wave))
        expect(kitLibrary.libraryFile(firstEffect)).toBe(library.locate(firstEffect))
        expect(await kitLibrary.libraryFileFetched(firstMusic)).toBeNull()
        // music not here yet is fetched before it is put in; an effect comes with the app
        expect(kitLibrary.partsOf({ id: firstMusic })).toEqual([firstMusic])
        expect(kitLibrary.partsOf({ id: firstEffect })).toEqual([])
        expect(kitLibrary.notHere([firstMusic, firstEffect])).toEqual([firstMusic])
        expect(await kitLibrary.fetchItem(firstMusic)).toBe(false)
        expect(kitLibrary.libraryFile('ieum-sounds/../sounds.json')).toBeNull()
      } finally {
        ;(globalThis as { ieumSounds?: object }).ieumSounds = was
      }
    },
  )
})

describe('a piece of music not here yet', () => {
  const fetchDir = join(scratch, 'fetched')
  mkdirSync(fetchDir)
  const slug = slugOf(firstMusic)
  /** an app that writes the file when asked, after a moment */
  const appOf = (writes: boolean) => {
    const asked: unknown[] = []
    const fetchMusic = async (what: unknown) => {
      asked.push(what)
      await new Promise((later) => setTimeout(later, 5))
      if (writes) writeFileSync(join(fetchDir, `${slug}.ogg`), 'ogg')
      return writes ? { ok: true } : { ok: false, reason: 'offline' }
    }
    return {
      asked,
      sounds: soundLibrary({ soundsDir: SOUNDS_DIR, musicDir: fetchDir, fetchMusic }),
    }
  }

  it('is one the kit fetches before it is put in; an effect or a waveform is not', () => {
    expect(library.fetches(firstMusic)).toBe(true)
    for (const rel of [
      firstEffect,
      firstMusic.replace(/([^/]+)\.ogg$/, 'waves/$1.png'),
      'ieum-music/../x.ogg',
      'ieum-music/a/b.ogg',
      'voices/a/b.m4a',
      'community/x',
      7,
    ])
      expect(library.fetches(rel), String(rel)).toBe(false)
  })

  it('is fetched by the app, once for two asking at once, then found in its folder', async () => {
    const { asked, sounds } = appOf(true)
    try {
      const [one, two] = await Promise.all([sounds.fetch(firstMusic), sounds.fetch(firstMusic)])
      expect(one).toBe(join(fetchDir, `${slug}.ogg`))
      expect(two).toBe(one)
      expect(asked).toEqual([slug])
      // here now: not asked again
      expect(await sounds.fetch(firstMusic)).toBe(one)
      expect(asked).toEqual([slug])
    } finally {
      rmSync(join(fetchDir, `${slug}.ogg`), { force: true })
    }
  })

  it('is no file when the app could not fetch it, and is asked again next time', async () => {
    const { asked, sounds } = appOf(false)
    expect(await sounds.fetch(firstMusic)).toBeNull()
    expect(await sounds.fetch(firstMusic)).toBeNull()
    expect(asked).toEqual([slug, slug])
  })

  it('is no file where the app cannot fetch, and nothing is asked for any other place', async () => {
    expect(await library.fetch(firstMusic)).toBeNull()
    const { asked, sounds } = appOf(true)
    for (const rel of [firstEffect, 'voices/a/b.m4a', 'ieum-music/../x.ogg', 'text/text'])
      expect(sounds.fetch(rel), rel).toBeUndefined()
    expect(asked).toEqual([])
  })
})
