/** commands the slide rail carries out while one of its thumbnails has focus */
export type RailCommand =
  | { kind: 'pick'; to: 'prev' | 'next' | 'first' | 'last' }
  | { kind: 'delete' }
  | { kind: 'duplicate' }
  | { kind: 'move'; dir: -1 | 1 }
  | { kind: 'add' }
  | { kind: 'menu' }

export interface RailKeyInput {
  key: string
  code?: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

/**
 * Maps a key pressed on a thumbnail to what the rail should do. Plain arrows, page keys and
 * Home/End move the selection; Delete, Enter and the Ctrl/Cmd chords manage slides. Alt
 * chords and other modified keys are left to the rest of the app.
 */
export function railKeyCommand(input: RailKeyInput): RailCommand | null {
  const {
    key,
    code = '',
    ctrlKey = false,
    metaKey = false,
    altKey = false,
    shiftKey = false,
  } = input
  if (altKey) return null
  if (key === 'ContextMenu') return { kind: 'menu' }
  const letter = (c: string) => key.toLowerCase() === c || code === `Key${c.toUpperCase()}`
  if (!ctrlKey && !metaKey) {
    if (shiftKey) return key === 'F10' ? { kind: 'menu' } : null
    switch (key) {
      case 'ArrowUp':
      case 'ArrowLeft':
      case 'PageUp':
        return { kind: 'pick', to: 'prev' }
      case 'ArrowDown':
      case 'ArrowRight':
      case 'PageDown':
        return { kind: 'pick', to: 'next' }
      case 'Home':
        return { kind: 'pick', to: 'first' }
      case 'End':
        return { kind: 'pick', to: 'last' }
      case 'Delete':
      case 'Backspace':
        return { kind: 'delete' }
      case 'Enter':
        return { kind: 'add' }
      default:
        return null
    }
  }
  if (shiftKey) {
    if (key === 'ArrowUp') return { kind: 'move', dir: -1 }
    if (key === 'ArrowDown') return { kind: 'move', dir: 1 }
    return null
  }
  if (letter('d')) return { kind: 'duplicate' }
  if (letter('m')) return { kind: 'add' }
  return null
}
