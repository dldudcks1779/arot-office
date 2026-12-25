/**
 * How the shell's pages (home, settings, the manual) learn that this run does
 * not offer the image editor (decision 0249): the main process adds this to
 * their address, so they know before they draw anything.
 */
export const IMAGE_EDITOR_OFF_QUERY = { images: 'off' } as const

export function imageEditorOffered(search: string = globalThis.location?.search ?? ''): boolean {
  return new URLSearchParams(search).get('images') !== IMAGE_EDITOR_OFF_QUERY.images
}
