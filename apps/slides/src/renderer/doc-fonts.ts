/**
 * Office-private font registration. Layout (main process) may resolve run fonts to files
 * Chromium cannot see (PowerPoint's bundled DFonts, Office cloud fonts); glyph positions are
 * baked with those metrics, so the canvas must draw with the same faces. Main exposes the
 * referenced faces + extracted sfnt bytes; here they become document FontFaces. Canvas layers
 * redraw via the FontFaceSet 'loadingdone' listener in SlideCanvas.
 */

/** A private face this page registered: which file face (`src`) the id served at the time. */
interface RegisteredFace {
  src: string
  family: string
  face?: FontFace
}

declare global {
  interface Window {
    /** Set after each private-font sync completes; the fidelity harness waits on it before screenshots. */
    __genofficeDocFontsSynced?: boolean
    /** id -> registered face; shared with main's ground-truth refine script (shaped-metrics.ts) */
    __genofficePrivateFaces?: Map<string, RegisteredFace>
  }
}

function registry(): Map<string, RegisteredFace> {
  return (window.__genofficePrivateFaces ??= new Map())
}

/** Fetch and register any private faces not yet requested. Safe to call often (idempotent). */
export async function syncPrivateFonts(): Promise<void> {
  window.__genofficeDocFontsSynced = false
  let faces: Array<{
    id: string
    family: string
    bold: boolean
    italic: boolean
    weight?: string
    src?: string
  }>
  try {
    faces = await window.slidesApi.privateFontFaces()
  } catch {
    window.__genofficeDocFontsSynced = true
    return
  }
  // Test harnesses stub the bridge with null results
  if (!Array.isArray(faces)) {
    window.__genofficeDocFontsSynced = true
    return
  }
  const reg = registry()
  const added = await Promise.all(
    faces
      // An id whose source changed (the deck's subset replaced by an installed font) registers again
      .filter((f) => reg.get(f.id)?.src !== (f.src ?? ''))
      .map(async (f) => {
        const prev = reg.get(f.id)
        // Until the new face loads, the old one is what the page draws (and may delete later)
        const entry: RegisteredFace = { src: f.src ?? '', family: f.family, face: prev?.face }
        reg.set(f.id, entry)
        try {
          const data = await window.slidesApi.privateFontData(f.id)
          if (!data) return false
          const face = new FontFace(f.family, data, {
            weight: f.weight ?? (f.bold ? '700' : '400'),
            style: f.italic ? 'italic' : 'normal',
          })
          document.fonts.add(face)
          await face.load()
          // The old face of this id would keep winning glyphs it has (blank ones included)
          if (prev?.face) document.fonts.delete(prev.face)
          entry.face = face
          return true
        } catch {
          /* unparseable face: keep the CSS fallback chain */
          return false
        }
      }),
  )
  // ArrayBuffer-backed FontFaces parse synchronously in the constructor, so the set never
  // enters the loading state and never emits a real 'loadingdone' — canvases already
  // rastered with a fallback face would keep the stale pixels. Fire it by hand.
  if (added.some(Boolean)) {
    document.fonts.dispatchEvent(new Event('loadingdone'))
    // The listeners redraw Konva layers on the next animation frame; the fidelity
    // harness screenshots as soon as the synced flag flips, so hold it until the
    // redraw has actually presented (two rAFs = schedule + commit).
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  }
  window.__genofficeDocFontsSynced = true
}
