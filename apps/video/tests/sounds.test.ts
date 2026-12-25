import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the server process, without types
import * as sounds from '../host/sounds.mjs'

const LANGS = ['en', 'ko', 'ja', 'zh-CN', 'es']

interface Sound {
  slug: string
  group: string
  name: Record<string, string>
  tags?: string[]
  durationMs?: number
  title?: string
  author?: string
  page?: string
  archive?: string
}

describe('the list of sounds', () => {
  const list = sounds.soundList()
  const all: Sound[] = [...list.effects, ...list.music]

  it('names every sound and group in the languages of the kit', () => {
    for (const thing of [...all, ...list.groups.sound, ...list.groups.music]) {
      for (const lang of LANGS)
        expect(thing.name[lang], `${thing.slug ?? thing.id} ${lang}`).toBeTruthy()
    }
  })

  it('gives every sound a slug of its own, among effects and music together', () => {
    const slugs = all.map((s) => s.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  })

  it('puts every sound in a group that exists', () => {
    const groups = (kind: 'sound' | 'music') =>
      new Set(list.groups[kind].map((g: { id: string }) => g.id))
    for (const s of list.effects as Sound[]) expect(groups('sound').has(s.group), s.slug).toBe(true)
    for (const s of list.music as Sound[]) expect(groups('music').has(s.group), s.slug).toBe(true)
  })

  it('says where each piece of music came from', () => {
    for (const s of list.music as Sound[]) {
      expect(s.title && s.author, s.slug).toBeTruthy()
      expect(s.page).toMatch(/^https:\/\//)
      expect(s.archive).toMatch(/^https:\/\/web\.archive\.org\//)
    }
  })
})

describe('the library entries', () => {
  const made = {
    groups: { sound: [{ id: 'accent', name: {} }], music: [{ id: 'calm', name: {} }] },
    effects: [
      { slug: 'pop', group: 'accent', name: { en: 'Pop' }, durationMs: 220 },
      { slug: 'unmade', group: 'accent', name: { en: 'Not yet' } },
    ],
    music: [{ slug: 'tea', group: 'calm', name: { en: 'Tea' }, durationMs: 169000, author: 'A' }],
  }

  it('lists what is ready, under places the kit does not fetch from its maker', () => {
    const { items, groups } = sounds.soundEntries(made)
    expect(items.map((i: { id: string }) => i.id)).toEqual([
      'ieum-sounds/pop.ogg',
      'ieum-music/tea.ogg',
    ])
    expect(items[0]).toMatchObject({
      cat: 'sound',
      kind: 'sound',
      group: 'accent',
      durationMs: 220,
    })
    expect(items[1]).toMatchObject({ cat: 'music', kind: 'sound', by: 'A', license: 'CC0-1.0' })
    expect(groups.sound[0].id).toBe('accent')
    // the kit takes `sound/<slug>`, `music/<slug>`, `voices/` and `models/` as its maker's to fetch
    for (const { id } of items) expect(id).not.toMatch(/^(sound|music|voices|models)\//)
  })

  it('knows a clip of one of these sounds by its file', () => {
    expect(sounds.librarySoundOf('assets/pop.ogg', made)).toMatchObject({ kind: 'effect' })
    expect(sounds.librarySoundOf('assets/tea.ogg#t=0,30', made)).toMatchObject({ kind: 'music' })
    expect(sounds.librarySoundOf('assets/tea.mp3', made)).toBeNull()
    expect(sounds.librarySoundOf('assets/talk.mp4', made)).toBeNull()
  })

  it('finds a sound by its slug or its name in any language', () => {
    const list = {
      ...made,
      effects: [{ slug: 'pop', group: 'accent', name: { en: 'Pop', ko: '뿅' } }],
    }
    expect(sounds.findSound('effect', '뿅', list)?.slug).toBe('pop')
    expect(sounds.findSound('effect', 'POP', list)?.slug).toBe('pop')
    expect(sounds.findSound('music', 'tea', list)?.slug).toBe('tea')
    expect(sounds.findSound('effect', 'boom', list)).toBeNull()
  })
})
