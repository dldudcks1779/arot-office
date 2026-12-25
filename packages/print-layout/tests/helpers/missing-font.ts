/**
 * A one-page job whose text uses a Korean font it names but does not carry, as
 * PDFs made with "do not embed fonts" do. `encoded` is the text in the KS X 1001
 * code page (CP949) as hex.
 */
export function missingFontJob(baseFont: string, encoded: string): Uint8Array {
  const content = `BT /F1 48 Tf 20 40 Td <${encoded}> Tj ET`
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 120]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
    `<</Type/Font/Subtype/Type0/BaseFont/${baseFont}/Encoding/KSCms-UHC-H/DescendantFonts[6 0 R]>>`,
    `<</Type/Font/Subtype/CIDFontType2/BaseFont/${baseFont}/CIDSystemInfo<</Registry(Adobe)/Ordering(Korea1)/Supplement 2>>/DW 1000/FontDescriptor 7 0 R>>`,
    `<</Type/FontDescriptor/FontName/${baseFont}/Flags 4/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 858/Descent -148/CapHeight 700/StemV 80>>`,
  ]
  let pdf = '%PDF-1.7\n'
  const offsets = objects.map((body, i) => {
    const at = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const at of offsets) pdf += `${String(at).padStart(10, '0')} 00000 n \n`
  pdf += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  return new TextEncoder().encode(pdf)
}
