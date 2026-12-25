/** Small choices of this phone. A phone that keeps nothing forgets them, and that is all. */
export function remembered(key: string): string | null {
  try {
    return localStorage.getItem(`voice.${key}`)
  } catch {
    return null
  }
}

export function remember(key: string, value: string): void {
  try {
    localStorage.setItem(`voice.${key}`, value)
  } catch {
    // private mode, or no room
  }
}
