// Main-process / worker side: gives PDFium the fonts installed on this PC.
//
// PDFium's WebAssembly build has no font folder to look in. Its built-in
// substitutes are Latin only, so text in a font the PDF names but does not carry
// ("Batang", "HYGoThic-Medium") drew nothing at all in Korean, Chinese and
// Japanese, while the screen (pdf.js) showed it with the installed font.

/** A font a PDF names but does not carry. */
export interface MissingFont {
  /** the name PDFium looks for, style words possibly cut off */
  name: string
  /** 100 to 900; 400 when the PDF does not say */
  weight: number
  italic: boolean
  serif: boolean
  /** Windows charset of the text, e.g. `HANGUL_CHARSET` */
  charset: number
}

/** Standalone sfnt bytes of an installed font to draw with, or null to leave it to PDFium. */
export type SystemFontSource = (font: MissingFont) => Uint8Array | null

export const SHIFTJIS_CHARSET = 128
export const HANGUL_CHARSET = 129
export const GB2312_CHARSET = 134
export const CHINESEBIG5_CHARSET = 136

/** The PDFium module members this needs (`@embedpdf/pdfium` 2.15 exports them all). */
export interface FontHookPdfium {
  HEAPU8: Uint8Array
  _malloc(size: number): number
  _FPDF_SetSystemFontInfo(info: number): void
  addFunction(fn: (...args: number[]) => number | void, signature: string): number
  setValue(ptr: number, value: number, type: 'i32'): void
}

/** FXFONT_FF_ROMAN in the pitch-and-family argument */
const PITCH_FAMILY_ROMAN = 0x10
const NAME_MAX = 256

/** A font name as PDFs write it: UTF-8, or the EUC-KR/CP949 bytes older Korean programs left. */
export function decodeFontName(bytes: Uint8Array): string {
  for (const encoding of ['utf-8', 'euc-kr']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes)
    } catch {
      /* not this one */
    }
  }
  return String.fromCharCode(...bytes)
}

/**
 * Answers PDFium's requests for fonts a document does not carry from `source`
 * (`FPDF_SetSystemFontInfo`). Call once, after the library is initialized. A
 * document that carries its fonts never asks, and a request `source` answers
 * with null is drawn with PDFium's own substitute, as before.
 */
export function installSystemFonts(m: FontHookPdfium, source: SystemFontSource): void {
  const open = new Map<number, Uint8Array>()
  let lastHandle = 0

  const nameAt = (ptr: number): string => {
    if (!ptr) return ''
    const end = m.HEAPU8.indexOf(0, ptr)
    return decodeFontName(m.HEAPU8.slice(ptr, Math.min(end < 0 ? ptr : end, ptr + NAME_MAX)))
  }

  const mapFont = (
    _self: number,
    weight: number,
    italic: number,
    charset: number,
    pitchFamily: number,
    face: number,
    exact: number,
  ): number => {
    if (exact) m.setValue(exact, 0, 'i32')
    let bytes: Uint8Array | null = null
    try {
      bytes = source({
        name: nameAt(face),
        weight: weight || 400,
        italic: italic !== 0,
        serif: (pitchFamily & PITCH_FAMILY_ROMAN) !== 0,
        charset,
      })
    } catch (err) {
      // an unreadable font file must not end the print job
      console.error('[print-layout] looking for an installed font failed:', err)
    }
    if (!bytes || bytes.length === 0) return 0
    lastHandle += 1
    open.set(lastHandle, bytes)
    return lastHandle
  }

  // Table 0 is the whole file. No other table is answered: the bytes are always
  // one face, so asking for a collection header ('ttcf') has nothing to find.
  const getFontData = (
    _self: number,
    handle: number,
    table: number,
    buffer: number,
    size: number,
  ): number => {
    const bytes = open.get(handle)
    if (!bytes || table !== 0) return 0
    if (buffer && size >= bytes.length) m.HEAPU8.set(bytes, buffer)
    return bytes.length
  }

  // FPDF_SYSFONTINFO: int version, then the callbacks in this order
  const callbacks: [(...args: number[]) => number | void, string][] = [
    [() => undefined, 'vi'], // Release
    [() => undefined, 'vii'], // EnumFonts: fonts are looked up when a document asks
    [mapFont, 'iiiiiiii'],
    [() => 0, 'iii'], // GetFont
    [getFontData, 'iiiiii'],
    [() => 0, 'iiiii'], // GetFaceName
    [() => 0, 'iii'], // GetFontCharset
    [(_self, handle) => void open.delete(handle!), 'vii'], // DeleteFont
  ]
  // the library keeps the pointer for as long as the module lives
  const info = m._malloc(4 * (callbacks.length + 1))
  if (!info) return
  m.setValue(info, 1, 'i32')
  callbacks.forEach(([fn, signature], i) =>
    m.setValue(info + 4 * (i + 1), m.addFunction(fn, signature), 'i32'),
  )
  m._FPDF_SetSystemFontInfo(info)
}
