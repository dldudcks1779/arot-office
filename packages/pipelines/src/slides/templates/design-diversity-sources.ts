import type { SlideTemplate, SlideTemplateUseCase } from './contract'

export const DESIGN_DIVERSITY_SOURCE_REPO = 'epoko77-ai/design-diversity'
export const DESIGN_DIVERSITY_SOURCE_COMMIT = '4435fb31c22be72eaa52463ede159aef1c18125e'

export interface DesignDiversitySource {
  slug: string
  id: string
  name: string
  source: SlideTemplate['source']
  useCases: readonly SlideTemplateUseCase[]
  signature: string
  signatureReference: 'catalog.json#packs[].summary'
  slideCount: number
}

type PackReference = Omit<DesignDiversitySource, 'id' | 'source' | 'signatureReference'>

/**
 * The ordered PPT subset of the pinned catalog. The ten packs that mirror a named company's
 * or ministry's own reports are left out (decision 0199).
 */
const PACK_REFERENCES: readonly PackReference[] = [
  {
    slug: 'ppt-consulting-precision-grid',
    name: 'Precision Briefing',
    useCases: ['report', 'data'],
    signature:
      'A cobalt highlight interrupts an otherwise monochrome grid of exhibits and footnotes.',
    slideCount: 20,
  },
  {
    slug: 'ppt-keynote-minimal-fullbleed',
    name: 'Luminous Stage',
    useCases: ['intro'],
    signature:
      'A thin blue rim lights the edge of a dark disc on alternating dark and light stages.',
    slideCount: 20,
  },
  {
    slug: 'ppt-editorial-magazine',
    name: 'Sunline Editorial',
    useCases: ['intro', 'report'],
    signature: 'A vermilion sun and concentric hairlines accompany a full-width serif masthead.',
    slideCount: 20,
  },
  {
    slug: 'ppt-neo-brutalism',
    name: 'Offset Poster',
    useCases: ['intro'],
    signature:
      'Oversized type echoes in offset steps between primary blocks with heavy black outlines.',
    slideCount: 21,
  },
  {
    slug: 'ppt-glassmorphism',
    name: 'Layered Glass',
    useCases: ['intro'],
    signature:
      'Translucent lenses with gradient rims overlap colored radial halos behind rounded panels.',
    slideCount: 20,
  },
  {
    slug: 'ppt-korea-policy-navy',
    name: 'Policy Grid',
    useCases: ['report', 'data'],
    signature: 'A navy heading and four-by-three initiative grid emphasize selected cells in blue.',
    slideCount: 20,
  },
  {
    slug: 'ppt-dark-tech',
    name: 'Trace Rail',
    useCases: ['intro', 'data'],
    signature:
      'A stepped trace rail links cyan and violet spans across a charcoal technical brief.',
    slideCount: 20,
  },
  {
    slug: 'ppt-hand-drawn-sketch',
    name: 'Marker Notebook',
    useCases: ['lesson', 'report'],
    signature:
      'A looping coral marker stroke crosses irregular pen lines and mustard highlights on dotted paper.',
    slideCount: 21,
  },
  {
    slug: 'ppt-data-infographic-heavy',
    name: 'Unit Tile Analysis',
    useCases: ['report', 'data'],
    signature:
      'Unit tiles encode quantities with fixed category colors and compact numbered figures.',
    slideCount: 21,
  },
  {
    slug: 'ppt-monochrome-risk',
    name: 'Limit Line',
    useCases: ['report', 'data'],
    signature:
      'A strong limit rule and diagonal hatching distinguish exceptions on grayscale pages.',
    slideCount: 22,
  },
  {
    slug: 'ppt-memphis-retro-90s',
    name: 'Squiggle Festival',
    useCases: ['intro', 'lesson'],
    signature:
      'A looping ribbon, scattered primary shapes and hard offset shadows frame an exact grid.',
    slideCount: 19,
  },
  {
    slug: 'ppt-minimal-mono-note',
    name: 'Margin Notes',
    useCases: ['lesson', 'report'],
    signature:
      'Line numbers, checkbox marks and a cursor turn white pages into an annotated draft.',
    slideCount: 21,
  },
  {
    slug: 'ppt-botanical-organic',
    name: 'Botanical Paper',
    useCases: ['report', 'intro'],
    signature: 'Stem curves and pebble shapes frame muted earth-tone findings on a linen field.',
    slideCount: 21,
  },
  {
    slug: 'ppt-vivid-gradient-future',
    name: 'Spectrum Trajectory',
    useCases: ['intro', 'data'],
    signature:
      'A widening curved ribbon carries four spectrum colors through a technology roadmap.',
    slideCount: 18,
  },
  {
    slug: 'ppt-print-first-newspaper',
    name: 'Newsprint Columns',
    useCases: ['report', 'lesson'],
    signature:
      'A double-rule masthead, tightly spaced columns and editable halftone shapes evoke newsprint.',
    slideCount: 21,
  },
  {
    slug: 'ppt-swiss-editorial-bold',
    name: 'Modular Wayfinding',
    useCases: ['intro', 'lesson'],
    signature:
      'A right-angle wayfinding arrow intersects oversized type and a strict modular grid.',
    slideCount: 21,
  },
  {
    slug: 'ppt-bauhaus-geometric',
    name: 'Primary Geometry',
    useCases: ['lesson', 'data'],
    signature:
      'Blue circles, yellow triangles and red squares double as diagrams with construction lines.',
    slideCount: 21,
  },
  {
    slug: 'ppt-expressive-material',
    name: 'Soft Contours',
    useCases: ['intro', 'lesson'],
    signature: 'A soft-lobed silhouette gains corners between sections beside rounded data forms.',
    slideCount: 20,
  },
  {
    slug: 'ppt-luxury-editorial-serif',
    name: 'Windowlight Editorial',
    useCases: ['intro', 'report'],
    signature:
      'Diagonal windowlight crosses alternating charcoal and ivory pages with large serif headings.',
    slideCount: 20,
  },
  {
    slug: 'ppt-startup-pitch-colorful',
    name: 'Round-the-Clock Pitch',
    useCases: ['intro', 'data'],
    signature:
      'A twenty-four-hour dial joins chapter-colored fields from an indigo start to an amber close.',
    slideCount: 21,
  },
  {
    slug: 'ppt-precision-fintech-deck',
    name: 'Endpoint Metrics',
    useCases: ['report', 'data'],
    signature:
      'An indigo trace ends in a distinct ring beside oversized numerals on cool stepped panels.',
    slideCount: 20,
  },
  {
    slug: 'ppt-engineered-dark-deck',
    name: 'Instrument Sheet',
    useCases: ['report', 'data'],
    signature: 'Fine dimension lines and section hatching sit on a charcoal instrumentation grid.',
    slideCount: 20,
  },
  {
    slug: 'ppt-warm-hospitality-deck',
    name: 'Arch and Sun',
    useCases: ['intro', 'report'],
    signature:
      'Coral arches and a sun disc translate into arch-shaped bars and semicircular data rings.',
    slideCount: 20,
  },
  {
    slug: 'ppt-monochrome-infrastructure-deck',
    name: 'Infrastructure Profile',
    useCases: ['report', 'data'],
    signature: 'A black step profile doubles as a skyline and a chart above drafting-style labels.',
    slideCount: 21,
  },
  {
    slug: 'ppt-expressive-soundwave-deck',
    name: 'Waveform Review',
    useCases: ['intro', 'data'],
    signature: 'A two-tone mirrored wave encodes data alongside expressive typography on black.',
    slideCount: 20,
  },
  {
    slug: 'ppt-editorial-product-deck',
    name: 'Measured Product',
    useCases: ['intro', 'report'],
    signature:
      'Technical dimensions and exploded-view callouts surround a terracotta object on cream.',
    slideCount: 21,
  },
  {
    slug: 'ppt-cinematic-keynote-deck',
    name: 'Letterbox Stage',
    useCases: ['intro'],
    signature:
      'A horizontal amber slit lights a black letterbox stage paced by sparse title cards.',
    slideCount: 20,
  },
  {
    slug: 'ppt-confident-color-block-deck',
    name: 'Pixel Edge',
    useCases: ['intro', 'data'],
    signature:
      'Asymmetric cobalt, green and orange blocks break into square pixels at their seams.',
    slideCount: 21,
  },
  {
    slug: 'ppt-strategy-navy-deck',
    name: 'Horizon Strategy',
    useCases: ['report', 'data'],
    signature:
      'A low horizon arc connects navy dividers with serif conclusions and financial exhibits.',
    slideCount: 21,
  },
  {
    slug: 'ppt-heritage-luxury-deck',
    name: 'Sepia Archive',
    useCases: ['intro', 'report'],
    signature:
      'A gold rosette and fine double frame organize a centered chronology on sepia pages.',
    slideCount: 20,
  },
  {
    slug: 'ppt-isometric-platform-deck',
    name: 'Isometric Platform',
    useCases: ['intro', 'data'],
    signature:
      'Cobalt-tinted solids and outline-only wireframes distinguish existing and future components.',
    slideCount: 20,
  },
  {
    slug: 'ppt-mckinsey-ghost-deck',
    name: 'Hypothesis Frames',
    useCases: ['report', 'data'],
    signature:
      'Dashed contours and fine diagonal hatching mark hypotheses beneath sentence-style titles.',
    slideCount: 20,
  },
  {
    slug: 'ppt-blueprint-schematic-deck',
    name: 'Blueprint Axes',
    useCases: ['lesson', 'data'],
    signature: 'Cyan axis bubbles and dimension lines sit inside an indigo drafting frame.',
    slideCount: 19,
  },
  {
    slug: 'ppt-editorial-infographic-deck',
    name: 'Editorial Dots',
    useCases: ['report', 'data'],
    signature:
      'Equal-sized dots count units beneath serif article headings and a restrained red accent.',
    slideCount: 20,
  },
  {
    slug: 'ppt-vivid-gradient-infographic-deck',
    name: 'Gradient Capsule',
    useCases: ['intro', 'data'],
    signature: 'An oversized capsule and ripples carry the same violet-to-coral scale as the data.',
    slideCount: 20,
  },
  {
    slug: 'ppt-bold-block-infographic-deck',
    name: 'Interlocking Blocks',
    useCases: ['report', 'data'],
    signature: 'Notched arrow blocks lock together as tiles in a charcoal, amber and teal diagram.',
    slideCount: 20,
  },
  {
    slug: 'ppt-prismatic-dark-deck',
    name: 'Prismatic Dark',
    useCases: ['intro', 'data'],
    signature: 'A dark prism splits a white beam into glowing cyan, magenta and amber lines.',
    slideCount: 19,
  },
  {
    slug: 'ppt-soft-pastel-system-deck',
    name: 'Pastel Bloom',
    useCases: ['report', 'lesson'],
    signature:
      'Translucent lilac, mint and peach bubbles overlap rounded research cards with colored shadows.',
    slideCount: 21,
  },
  {
    slug: 'ppt-archival-index-deck',
    name: 'Index Drawer',
    useCases: ['report', 'lesson'],
    signature:
      'Tabbed index cards, folio numbers and hatched classifications resemble an archival drawer.',
    slideCount: 21,
  },
  {
    slug: 'ppt-warm-minimal-diagram-deck',
    name: 'Orbit Nodes',
    useCases: ['report', 'lesson'],
    signature: 'Fine concentric orbits connect hollow nodes with one terracotta conclusion marker.',
    slideCount: 20,
  },
  {
    slug: 'ppt-bcg-exhibit-deck',
    name: 'Numbered Exhibits',
    useCases: ['report', 'data'],
    signature:
      'Numbered exhibits use complete conclusion titles and one green mark to locate the evidence.',
    slideCount: 20,
  },
  {
    slug: 'ppt-bain-results-deck',
    name: 'Lift Line',
    useCases: ['report', 'data'],
    signature:
      'An upward red step line and delta symbols connect symmetric before-and-after panels.',
    slideCount: 20,
  },
  {
    slug: 'ppt-goldman-ir-deck',
    name: 'Goldline Finance',
    useCases: ['report', 'data'],
    signature: 'Gold hairlines bracket right-aligned tables and price corridors on deep navy.',
    slideCount: 22,
  },
  {
    slug: 'ppt-every-golden-grid-keynote',
    name: 'Golden Proportions',
    useCases: ['intro', 'lesson'],
    signature:
      'Nested golden rectangles and a subdued gold spiral set the proportions of the page.',
    slideCount: 20,
  },
  {
    slug: 'ppt-pattern-bold-poster-keynote',
    name: 'Pattern Quarters',
    useCases: ['intro', 'lesson'],
    signature: 'A corner quarter distinguishes sections using stripes, checks, dots and zigzags.',
    slideCount: 20,
  },
  {
    slug: 'ppt-altezza-ultramodern-keynote',
    name: 'Mint Diagonal',
    useCases: ['intro'],
    signature:
      'A mint edge and angle annotation trace a fifteen-degree diagonal across a dark field.',
    slideCount: 19,
  },
  {
    slug: 'ppt-kula-minimalist-keynote',
    name: 'Breath Rings',
    useCases: ['intro'],
    signature:
      'A fine terracotta ring expands inside warm rounded frames beside airy display numerals.',
    slideCount: 20,
  },
  {
    slug: 'ppt-epoch-premium-keynote',
    name: 'Era Ruler',
    useCases: ['intro', 'report'],
    signature: 'Steel ruler marks pace large outlined serif years along a dark chronology.',
    slideCount: 20,
  },
  {
    slug: 'ppt-folio-portfolio-keynote',
    name: 'Crop Mark Portfolio',
    useCases: ['intro'],
    signature: 'Fine crop marks and a huge index identify offset rectangular exhibit plates.',
    slideCount: 21,
  },
  {
    slug: 'ppt-dark-luxury-keynote',
    name: 'Stitched Materials',
    useCases: ['intro'],
    signature:
      'Gold stitches and fine outline numbers frame dark woven, grained and brushed surfaces.',
    slideCount: 20,
  },
]

export const DESIGN_DIVERSITY_SOURCES: readonly DesignDiversitySource[] = PACK_REFERENCES.map(
  (pack) => ({
    ...pack,
    id: `design-diversity-${pack.slug}`,
    source: {
      repo: DESIGN_DIVERSITY_SOURCE_REPO,
      commit: DESIGN_DIVERSITY_SOURCE_COMMIT,
      path: `design-packs/${pack.slug}`,
    },
    signatureReference: 'catalog.json#packs[].summary',
  }),
)
