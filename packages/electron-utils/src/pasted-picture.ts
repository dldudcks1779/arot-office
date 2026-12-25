/**
 * Whether a paste brings a picture and nothing else, such as a screenshot. A copied table or slide
 * carries a picture of itself beside its text: whoever pastes that means the text.
 */
export function isPastedPicture(
  data: Pick<DataTransfer, 'items' | 'types'> | null | undefined,
): boolean {
  if (!data || data.types.includes('text/plain')) return false
  return Array.from(data.items).some((item) => item.type.startsWith('image/'))
}
