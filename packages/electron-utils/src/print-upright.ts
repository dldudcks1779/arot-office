/// The paper rules of a page sent straight to a printer, for editors whose pages are
/// finished sheets (Hangul, diagrams, whiteboards). A printer job has one paper and one
/// orientation, so a sheet wider than tall is turned clockwise onto upright paper, as the
/// arranged print turns its face images.

export interface UprightPage {
  /** name of the page's own `@page` */
  page: string
  /** selector of the box that fills the paper */
  paper: string
  /** selector of the sheet inside it, drawn at its full size */
  sheet: string
  /** the sheet's size in `unit` */
  width: number
  height: number
  unit: 'mm' | 'in'
}

/**
 * The box on the paper is cut this much short: a driver rounds the paper to its own dots,
 * and a box a hair taller than the paper would spill onto a blank page.
 */
const SLACK = { mm: 0.25, in: 0.01 } as const
const PT_PER_UNIT = { mm: 72 / 25.4, in: 72 } as const

const short = (value: number): number => Math.round(value * 10_000) / 10_000

/** The upright paper a sheet of this size is printed on. */
export function uprightPaper(sheet: { width: number; height: number }): {
  width: number
  height: number
  turned: boolean
} {
  const { width, height } = sheet
  return width > height
    ? { width: height, height: width, turned: true }
    : { width, height, turned: false }
}

/** That paper in points, for the printer's own paper setting. */
export function uprightPaperPt(
  sheet: { width: number; height: number },
  unit: UprightPage['unit'],
): { widthPt: number; heightPt: number } {
  const paper = uprightPaper(sheet)
  return { widthPt: paper.width * PT_PER_UNIT[unit], heightPt: paper.height * PT_PER_UNIT[unit] }
}

/** The CSS rules of one page: its paper, the box on it, and the sheet turned if need be. */
export function uprightPageRules(of: UprightPage): string[] {
  const paper = uprightPaper(of)
  const size = (value: number): string => `${short(value)}${of.unit}`
  const sheet = `width: ${size(of.width)}; height: ${size(of.height)};`
  return [
    `@page ${of.page} { size: ${size(paper.width)} ${size(paper.height)}; margin: 0; }`,
    `${of.paper} { page: ${of.page}; position: relative; overflow: hidden; ` +
      `width: ${size(paper.width)}; height: ${size(Math.max(SLACK[of.unit], paper.height - SLACK[of.unit]))}; }`,
    paper.turned
      ? `${of.sheet} { ${sheet} position: absolute; top: 0; left: ${size(paper.width)}; ` +
        'transform-origin: 0 0; transform: rotate(90deg); }'
      : `${of.sheet} { ${sheet} }`,
  ]
}
