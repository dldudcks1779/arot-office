// The slice of fontkit 3 the PDF tools use (the package ships no types).
declare module 'fontkit' {
  export interface FontkitFont {
    createSubset(): { encode(): Uint8Array; encodeStream?: () => unknown }
  }
  export function create(buffer: Uint8Array): FontkitFont
}
