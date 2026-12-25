/** What was heard, as the editing kit takes it: the text, and each word with its seconds. */
export interface HeardSpeech {
  text: string
  words: { token: string; start: number; end: number }[]
}

interface Piece {
  text: string
  words: readonly { text: string; startMs: number; endMs: number }[]
}

export const heardSpeech = (pieces: readonly Piece[]): HeardSpeech => ({
  text: pieces
    .map(({ text }) => text)
    .filter(Boolean)
    .join(' '),
  words: pieces.flatMap(({ words }) =>
    words.map(({ text, startMs, endMs }) => ({
      token: text,
      start: startMs / 1000,
      end: endMs / 1000,
    })),
  ),
})
