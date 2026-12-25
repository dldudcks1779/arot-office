/**
 * Hangul widths of the fonts the engine has no widths for (vendor/rhwp-core patch 0095).
 *
 * The engine carries advance widths for the fonts Hancom ships and a few more. For any other
 * font it asked the canvas about letters, digits and marks but took every Hangul syllable as
 * one em wide. The syllables of many free fonts are narrower (강원교육모두 is about 0.80 em,
 * 강원교육튼튼 0.90 em), so a justified line came out too long and the excess was taken back
 * from its digits and spaces: "30초" was drawn with the 3 and the 0 on top of each other.
 *
 * The engine now asks once per font face (`hangulFaces` in its request batch) for the widths
 * of the syllables the document uses, and this module answers. Only a font that is really on
 * the PC is measured: the width of a stand-in is not the width the document was made with, so
 * for a missing font (every document font on a phone) the one-em width stays, as before.
 */

/** Module specifier the studio-hangul-faces patch imports; build-studio.mjs aliases it. */
export const HANGUL_FACES_MODULE = '@ieum/hangul-faces'

/** Lower case, without the quotes and the spacing CSS and font menus disagree on. */
const familyKey = (name) =>
  name
    .normalize('NFC')
    .replace(/["'\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/** Whether a canvas font descriptor still names the family (the studio drops missing ones). */
function namesFamily(descriptor, family) {
  const wanted = familyKey(family)
  const size = /\d(?:\.\d+)?px\s+/.exec(descriptor)
  const list = size ? descriptor.slice(size.index + size[0].length) : descriptor
  return list.split(',').some((name) => familyKey(name) === wanted)
}

/**
 * The engine's replies for a batch of faces: `{ id, advances }` in px at the asked size, in
 * the order of `text`, or `{ id }` alone when the PC does not have the font.
 *
 * @param {readonly { id: number, family: string, font: string, text: string }[]} faces
 * @param {() => { font: string, measureText(text: string): { width: number } } | null} createContext
 * @param {(family: string) => boolean} isInstalled
 * @returns {{ id: number, advances?: number[] }[]}
 */
export function measureHangulFaces(faces, createContext, isInstalled) {
  let context = null
  return faces.map((face) => {
    if (!isInstalled(face.family)) return { id: face.id }
    context ??= createContext()
    if (!context) return { id: face.id }
    // an invalid descriptor leaves the old font in place, so start from a known one
    context.font = '10px sans-serif'
    context.font = face.font
    if (!namesFamily(context.font, face.family)) return { id: face.id }
    const advances = Array.from(face.text, (ch) => context.measureText(ch).width)
    // one impossible width means the answer is not this font's: keep the engine's own widths
    const size = Number(/([\d.]+)px/.exec(face.font)?.[1])
    const sane = advances.every((width) => width > 0 && width <= size * 2)
    return sane ? { id: face.id, advances } : { id: face.id }
  })
}
