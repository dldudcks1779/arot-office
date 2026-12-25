import { useState } from 'react'

/**
 * What stands in a field whose text goes into the note letter by letter. The
 * note may keep it in another form, as without spaces around it. As soon as the
 * note says something else, as after an undo, that stands in the field.
 *
 * `type` gets what was typed and what the note holds after it.
 */
export function useTyped(
  kept: string,
): [shown: string, type: (text: string, kept: string) => void, leave: () => void] {
  const [typed, setTyped] = useState<{ text: string; kept: string } | null>(null)
  return [
    typed && typed.kept === kept ? typed.text : kept,
    (text, after) => setTyped({ text, kept: after }),
    () => setTyped(null),
  ]
}
