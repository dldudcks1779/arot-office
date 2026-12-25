/**
 * Builds the Design Diversity slide styles from a checkout of the pack repository.
 *
 *   npx tsx tools/build-design-diversity-templates.mts prepare <checkout> <work dir>
 *     Converts the gallery slides of every pack (tools/import-design-diversity.mts),
 *     normalizes them through the page-spec parser and writes <work>/prep/<slug>.json:
 *     the Korean pages, their colors, fonts and effects, and the Korean strings that
 *     need an English rendering.
 *
 *   npx tsx tools/build-design-diversity-templates.mts extract <work dir>
 *     Writes <work>/en and <work>/styles back out of the files in the repository, so a
 *     rebuild starts from the shipped English text and style sheets.
 *
 *   npx tsx tools/build-design-diversity-templates.mts emit <work dir>
 *     Reads <work>/prep, <work>/en/<slug>.json (Korean string -> English) and
 *     <work>/styles/<slug>.json ({ styleSheet, description? }) and writes
 *     packages/pipelines/src/slides/template-samples/design-diversity/<slug>.ts and
 *     packages/pipelines/src/slides/templates/design-diversity/styles.ts.
 *
 * See docs/tracking/decisions/0199-design-diversity-original-slides.md.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { convertPack } from './import-design-diversity.mts'
import {
  parsePageSpec,
  SAMPLE_MAX_ELEMENTS,
  type PageSpec,
} from '../packages/pipelines/src/slides/page-spec.ts'
import { pageColors, pageEffects } from '../packages/pipelines/src/slides/stage-check.ts'

/** The slides each pack shows in the gallery: cover, body, and a table or diagram. */
export const GALLERY_SLIDES: Record<string, [number, number, number, 'table' | 'diagram']> = {
  'altezza-ultramodern-keynote': [1, 2, 8, 'table'],
  'archival-index-deck': [1, 3, 6, 'table'],
  'bain-results-deck': [1, 2, 3, 'table'],
  'bauhaus-geometric': [1, 2, 14, 'table'],
  'bcg-exhibit-deck': [1, 2, 8, 'table'],
  'blueprint-schematic-deck': [1, 3, 6, 'table'],
  'bold-block-infographic-deck': [1, 3, 17, 'table'],
  'botanical-organic': [1, 5, 18, 'table'],
  'cinematic-keynote-deck': [1, 18, 17, 'table'],
  'confident-color-block-deck': [1, 3, 12, 'table'],
  'consulting-precision-grid': [1, 2, 10, 'table'],
  'dark-luxury-keynote': [1, 2, 10, 'table'],
  'dark-tech': [1, 3, 13, 'table'],
  'data-infographic-heavy': [1, 3, 12, 'table'],
  'editorial-infographic-deck': [1, 2, 13, 'table'],
  'editorial-magazine': [1, 2, 16, 'table'],
  'editorial-product-deck': [1, 2, 12, 'table'],
  'engineered-dark-deck': [1, 2, 9, 'table'],
  'epoch-premium-keynote': [1, 2, 9, 'table'],
  'every-golden-grid-keynote': [1, 2, 8, 'table'],
  'expressive-material': [1, 2, 15, 'diagram'],
  'expressive-soundwave-deck': [1, 2, 14, 'table'],
  'folio-portfolio-keynote': [1, 2, 18, 'table'],
  glassmorphism: [1, 2, 17, 'table'],
  'goldman-ir-deck': [1, 4, 12, 'table'],
  'hand-drawn-sketch': [1, 2, 12, 'table'],
  'heritage-luxury-deck': [1, 2, 11, 'table'],
  'isometric-platform-deck': [1, 2, 19, 'table'],
  'keynote-minimal-fullbleed': [1, 4, 18, 'table'],
  'korea-policy-navy': [1, 3, 7, 'table'],
  'kula-minimalist-keynote': [1, 2, 15, 'table'],
  'luxury-editorial-serif': [1, 2, 16, 'table'],
  'mckinsey-ghost-deck': [1, 5, 15, 'table'],
  'memphis-retro-90s': [1, 2, 16, 'table'],
  'minimal-mono-note': [1, 3, 14, 'table'],
  'monochrome-infrastructure-deck': [1, 2, 7, 'table'],
  'monochrome-risk': [1, 3, 5, 'table'],
  'neo-brutalism': [1, 2, 18, 'table'],
  'pattern-bold-poster-keynote': [1, 2, 9, 'table'],
  'precision-fintech-deck': [1, 3, 14, 'table'],
  'print-first-newspaper': [1, 2, 17, 'table'],
  'prismatic-dark-deck': [1, 2, 8, 'table'],
  'soft-pastel-system-deck': [1, 2, 6, 'table'],
  'startup-pitch-colorful': [1, 2, 15, 'table'],
  'strategy-navy-deck': [1, 3, 10, 'table'],
  'swiss-editorial-bold': [1, 2, 17, 'table'],
  'vivid-gradient-future': [1, 2, 15, 'table'],
  'vivid-gradient-infographic-deck': [1, 3, 14, 'table'],
  'warm-hospitality-deck': [1, 2, 9, 'table'],
  'warm-minimal-diagram-deck': [1, 3, 19, 'table'],
}

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/

/** Pack text that talks about the pack itself; a gallery sample must read as a real slide. */
const KO_REWRITES: Record<string, string> = {
  '주: 쪽 번호는 이 템플릿의 슬라이드 번호다. 이 리포트의 도시·기관·인물·수치는 모두 가상이다.':
    '주: 이 리포트의 도시·기관·인물·수치는 모두 가상이다.',
}

function rewriteRuns(spec: Json): void {
  for (const el of spec.elements)
    for (const p of el.paragraphs ?? [])
      for (const r of p.runs) if (r.text in KO_REWRITES) r.text = KO_REWRITES[r.text]
}
type Json = Record<string, any>

/** Text cannot keep alpha: blend a translucent run color over the page background. */
function solidText(spec: Json): void {
  const bg =
    typeof spec.background === 'string'
      ? spec.background
      : (spec.background?.stops?.[0]?.color ?? '#FFFFFF')
  const base = bg.slice(1, 7)
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16)
  for (const el of spec.elements)
    for (const p of el.paragraphs ?? [])
      for (const r of p.runs) {
        if (typeof r.color !== 'string' || r.color.length !== 9) continue
        const a = parseInt(r.color.slice(7, 9), 16) / 255
        const fg = r.color.slice(1, 7)
        const mix = [0, 2, 4].map((i) =>
          Math.round(ch(fg, i) * a + ch(base, i) * (1 - a))
            .toString(16)
            .padStart(2, '0'),
        )
        r.color = '#' + mix.join('').toUpperCase()
      }
}

function fontsOf(spec: PageSpec): Map<string, number> {
  const out = new Map<string, number>()
  for (const el of spec.elements) {
    if (el.type === 'image' || el.type === 'table') continue
    for (const p of el.paragraphs ?? [])
      for (const r of p.runs)
        if (r.text.trim() && r.font)
          out.set(r.font, (out.get(r.font) ?? 0) + r.text.length * (r.sizePt ?? 12))
  }
  return out
}

async function prepare(checkout: string, work: string): Promise<void> {
  mkdirSync(join(work, 'prep'), { recursive: true })
  for (const [short, [cover, body, analysis, kind]] of Object.entries(GALLERY_SLIDES)) {
    const slug = `ppt-${short}`
    const slides = await convertPack(join(checkout, 'design-packs', slug, 'template.pptx'))
    const pages: Json = {}
    const colors = new Set<string>()
    const effects = new Set<string>()
    const weight = new Map<string, number>()
    const titleWeight = new Map<string, number>()
    const strings = new Set<string>()
    const warnings: string[] = []
    for (const [role, n] of [
      ['cover', cover],
      ['body', body],
      ['analysis', analysis],
    ] as const) {
      const raw = slides.find((s) => s.index === n)!.spec as Json
      solidText(raw)
      rewriteRuns(raw)
      const parsed = parsePageSpec(JSON.stringify(raw), 1280, 720, {
        maxElements: SAMPLE_MAX_ELEMENTS,
      })
      if (!parsed.ok) throw new Error(`${slug} ${role}: ${parsed.error}`)
      warnings.push(...parsed.warnings.map((w) => `${role}: ${w}`))
      // Round-trip once more so the stored page is a fixed point of the parser.
      const again = parsePageSpec(JSON.stringify(parsed.spec), 1280, 720, {
        maxElements: SAMPLE_MAX_ELEMENTS,
      })
      if (!again.ok) throw new Error(`${slug} ${role}: ${again.error}`)
      const spec = again.spec
      pages[role] = spec
      for (const c of pageColors(spec)) colors.add(c)
      for (const e of pageEffects(spec)) effects.add(e)
      for (const [f, w] of fontsOf(spec)) weight.set(f, (weight.get(f) ?? 0) + w)
      for (const el of spec.elements) {
        if (el.type === 'image' || el.type === 'table') continue
        for (const p of el.paragraphs ?? [])
          for (const r of p.runs) {
            if (HANGUL.test(r.text)) strings.add(r.text)
            if ((r.sizePt ?? 0) >= 28 && r.text.trim() && r.font)
              titleWeight.set(
                r.font,
                (titleWeight.get(r.font) ?? 0) + r.text.length * (r.sizePt ?? 0),
              )
          }
      }
    }
    const byUse = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([f]) => f)
    const fonts = byUse(weight)
    const titles = byUse(titleWeight)
    writeFileSync(
      join(work, 'prep', slug + '.json'),
      JSON.stringify(
        {
          slug,
          kind,
          slides: { cover, body, analysis },
          pages,
          colors: [...colors].sort(),
          effects: [...effects].sort(),
          fonts,
          titleFonts: titles,
          strings: [...strings],
          warnings,
        },
        null,
        1,
      ),
    )
    console.log(
      slug,
      'strings',
      strings.size,
      'fonts',
      fonts.join('/'),
      'effects',
      [...effects].join(','),
      warnings.length ? `warnings ${warnings.length}` : '',
    )
  }
}

const REPO = join(import.meta.dirname, '..')
const SAMPLES_DIR = join(REPO, 'packages/pipelines/src/slides/template-samples/design-diversity')
const STYLES_FILE = join(REPO, 'packages/pipelines/src/slides/templates/design-diversity/styles.ts')
const SOURCES = join(REPO, 'packages/pipelines/src/slides/templates/design-diversity-sources.ts')

const HEADER =
  '// Generated by tools/build-design-diversity-templates.mts from the Design Diversity pack\n// (see design-diversity-sources.ts for the commit). Do not edit by hand.\n'

function luminance(color: string): number {
  const h = color.replace('#', '').slice(0, 6)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function backgroundColor(page: Json): string {
  const bg = page.background
  if (typeof bg === 'string') return bg
  return bg?.stops?.[0]?.color ?? '#FFFFFF'
}

const LATIN_TITLE = [
  'Archivo Black',
  'Archivo',
  'Playfair Display',
  'Bebas Neue',
  'Poppins',
  'Source Serif 4',
  'Space Grotesk',
  'Geist Mono',
  'IBM Plex Mono',
]

function emit(work: string): void {
  mkdirSync(SAMPLES_DIR, { recursive: true })
  const names = new Map(
    [...readFileSync(SOURCES, 'utf8').matchAll(/slug: '([^']+)',\s*name: '([^']+)'/g)].map((m) => [
      m[1],
      m[2],
    ]),
  )
  const loaders: string[] = []
  const styles: string[] = []
  const missing: string[] = []
  // Display order is the roster order in design-diversity-sources.ts.
  for (const slug of names.keys()) {
    const short = slug.slice('ppt-'.length)
    if (!(short in GALLERY_SLIDES)) throw new Error(`no gallery slides chosen for ${slug}`)
    const prep = JSON.parse(readFileSync(join(work, 'prep', slug + '.json'), 'utf8'))
    const enFile = join(work, 'en', slug + '.json')
    const styleFile = join(work, 'styles', slug + '.json')
    if (!existsSync(enFile) || !existsSync(styleFile)) {
      missing.push(slug)
      continue
    }
    const en = JSON.parse(readFileSync(enFile, 'utf8')) as Record<string, string>
    const dictionary: Record<string, string> = {}
    for (const k of prep.strings) {
      if (typeof en[k] !== 'string') throw new Error(`${slug}: no English for ${JSON.stringify(k)}`)
      dictionary[k] = en[k]
    }
    const style = JSON.parse(readFileSync(styleFile, 'utf8')) as {
      styleSheet: string
      description: string
    }
    const id = `design-diversity-${slug}`
    const data = { kind: prep.kind, ko: prep.pages, en: dictionary }
    writeFileSync(
      join(SAMPLES_DIR, short + '.ts'),
      HEADER +
        "import type { PackSampleData } from '../index'\n\nexport const SAMPLES: PackSampleData = " +
        JSON.stringify(data) +
        '\n',
    )
    loaders.push(`  '${id}': () => import('./${short}'),`)

    // Fonts: body is the most used face; title the face of the big type; Latin title a Latin display face.
    const used: string[] = prep.fonts
    const body = used.includes('Pretendard') ? 'Pretendard' : used[0]
    const titles: string[] = prep.titleFonts
    const title = titles.find((f) => !LATIN_TITLE.includes(f)) ?? body
    const latinTitle = titles.find((f) => LATIN_TITLE.includes(f) && f !== title)
    const extra = used.filter((f) => f !== body && f !== title && f !== latinTitle)
    const fonts = {
      title,
      body,
      ...(latinTitle ? { latinTitle } : {}),
      ...(extra.length ? { extra } : {}),
    }
    const palette = new Set<string>(prep.colors.map((c: string) => c.toUpperCase()))
    for (const m of style.styleSheet.matchAll(/#([0-9A-Fa-f]{6})(?:[0-9A-Fa-f]{2})?\b/g))
      palette.add('#' + m[1].toUpperCase())
    palette.delete('#FFFFFF')
    palette.delete('#000000')
    const dark = (['cover', 'body', 'analysis'] as const).map(
      (r) => luminance(backgroundColor(prep.pages[r])) < 0.4,
    )
    const scheme = dark.every(Boolean) ? 'dark' : dark.some(Boolean) ? 'mixed' : 'light'
    styles.push(
      `  style(${JSON.stringify(slug)}, ${JSON.stringify(names.get(slug) ?? slug)}, {\n` +
        `    scheme: '${scheme}',\n` +
        `    description: ${JSON.stringify(style.description)},\n` +
        `    fonts: ${JSON.stringify(fonts)},\n` +
        `    palette: ${JSON.stringify([...palette].sort())},\n` +
        `    effects: ${JSON.stringify(prep.effects)},\n` +
        `    analysisKind: '${prep.kind}',\n` +
        `    styleSheet: ${JSON.stringify(style.styleSheet)},\n` +
        `  }),`,
    )
  }
  if (missing.length) throw new Error('missing English or style sheet for: ' + missing.join(', '))
  writeFileSync(
    join(SAMPLES_DIR, 'loaders.ts'),
    HEADER +
      "import type { PackSampleData } from '../index'\n\n" +
      '/** Each Design Diversity style id and the module holding its pack pages. */\n' +
      'export const DESIGN_DIVERSITY_SAMPLE_LOADERS: Readonly<\n  Record<string, () => Promise<{ SAMPLES: PackSampleData }>>\n> = {\n' +
      loaders.join('\n') +
      '\n}\n',
  )
  writeFileSync(
    STYLES_FILE,
    HEADER +
      "import type { SlideTemplate } from '../contract'\n" +
      "import { DESIGN_DIVERSITY_SOURCES } from '../design-diversity-sources'\n\n" +
      "type Fields = Pick<SlideTemplate, 'scheme' | 'description' | 'fonts' | 'palette' | 'effects' | 'analysisKind' | 'styleSheet'>\n\n" +
      'function style(slug: string, name: string, fields: Fields): SlideTemplate {\n' +
      '  const source = DESIGN_DIVERSITY_SOURCES.find((s) => s.slug === slug)\n' +
      '  if (!source || source.name !== name) throw new Error(`unknown Design Diversity pack ${slug}`)\n' +
      '  return { id: source.id, name, useCases: source.useCases, source: source.source, ...fields }\n' +
      '}\n\n' +
      "/** The Design Diversity styles: each pack's style sheet; its gallery pages load from template-samples. */\n" +
      'export const DESIGN_DIVERSITY_STYLES: readonly SlideTemplate[] = [\n' +
      styles.join('\n') +
      '\n]\n',
  )
  // The two small generated files follow the repository's formatting; the pack pages stay one line.
  execFileSync(
    process.execPath,
    [
      join(REPO, 'node_modules/prettier/bin/prettier.cjs'),
      '--write',
      STYLES_FILE,
      join(SAMPLES_DIR, 'loaders.ts'),
    ],
    { stdio: 'ignore' },
  )
  console.log('emitted', styles.length, 'styles')
}

async function extract(work: string): Promise<void> {
  const { DESIGN_DIVERSITY_STYLES } =
    await import('../packages/pipelines/src/slides/templates/design-diversity/styles.ts')
  const { DESIGN_DIVERSITY_SAMPLE_LOADERS } =
    await import('../packages/pipelines/src/slides/template-samples/design-diversity/loaders.ts')
  mkdirSync(join(work, 'en'), { recursive: true })
  mkdirSync(join(work, 'styles'), { recursive: true })
  for (const t of DESIGN_DIVERSITY_STYLES) {
    const slug = t.id.slice('design-diversity-'.length)
    const { SAMPLES } = await DESIGN_DIVERSITY_SAMPLE_LOADERS[t.id]!()
    writeFileSync(join(work, 'en', slug + '.json'), JSON.stringify(SAMPLES.en, null, 1))
    writeFileSync(
      join(work, 'styles', slug + '.json'),
      JSON.stringify({ styleSheet: t.styleSheet, description: t.description }, null, 1),
    )
  }
  console.log('extracted', DESIGN_DIVERSITY_STYLES.length)
}

const [mode, ...rest] = process.argv.slice(2)
if (mode === 'prepare') await prepare(rest[0], rest[1])
else if (mode === 'emit') emit(rest[0])
else if (mode === 'extract') await extract(rest[0])
else {
  console.error('usage: prepare <checkout> <work> | extract <work> | emit <work>')
  process.exit(2)
}
