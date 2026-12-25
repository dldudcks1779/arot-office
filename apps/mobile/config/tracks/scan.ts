// Build settings of mobile v2 track V2 scan. Owned by that track.
import type { TrackBuild } from './types'

/**
 * Gates Book mode on iOS until TestFlight verification completes (spec section 10).
 * Flipped to `true` in a dedicated one-line change after iOS device verification.
 */
export const bookScanIos = false

export const scanBuild: TrackBuild = {
  define: {
    __IEUM_BOOK_SCAN_IOS__: JSON.stringify(bookScanIos),
  },
}
