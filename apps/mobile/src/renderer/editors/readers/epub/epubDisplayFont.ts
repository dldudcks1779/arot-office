import { MOBILE_KOREAN_FONTS } from '../../../assets/fonts'
import gothicFontUrl from '../../../assets/fonts/GenOfficeGothicKR-Regular-subset.woff2?url'
import sansFontUrl from '../../../assets/fonts/GenOfficeSansKR-Regular-subset.woff2?url'
import serifFontUrl from '../../../assets/fonts/GenOfficeSerifKR-Regular-subset.woff2?url'

const sources: Readonly<Record<string, string>> = {
  'GenOffice Gothic KR': gothicFontUrl,
  'GenOffice Sans KR': sansFontUrl,
  'GenOffice Serif KR': serifFontUrl,
}

const fontBytes = new Map<string, Promise<ArrayBuffer>>()

/** Load trusted app assets in the parent, then add the face to the chapter's own font set. */
export async function loadEpubDisplayFont(family: string): Promise<FontFace | null> {
  const bundled = MOBILE_KOREAN_FONTS.find((entry) => entry.aliases.includes(family))
  if (!bundled || typeof FontFace === 'undefined') return null
  const url = sources[bundled.family]
  if (!url) return null
  let bytes = fontBytes.get(url)
  if (!bytes) {
    bytes = fetch(url).then((response) => {
      if (!response.ok) throw new Error('Cannot load bundled EPUB font')
      return response.arrayBuffer()
    })
    fontBytes.set(url, bytes)
    void bytes.catch(() => fontBytes.delete(url))
  }
  return new FontFace(`Ieum EPUB ${bundled.family}`, await bytes).load()
}

/** Keep code, text in illustrations and equations in their original faces. */
export function epubDisplayFontCss(face: FontFace): string {
  return `
    body, body :not(svg, svg *, math, math *, pre, pre *, code, code *, kbd, samp) {
      font-family: "${face.family}", serif !important;
    }
  `
}
