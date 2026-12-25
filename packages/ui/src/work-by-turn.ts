interface Segment {
  role: string
  tools?: readonly { name?: string | undefined }[] | undefined
  isError?: boolean | undefined
  error?: unknown
  restored?: boolean | undefined
}

/** Keep message indices and question receipts intact. Only the visual timeline
 * moves to the first tool in a turn, so its disclosure stays mounted. */
export function workByTurn<T extends Segment>(
  chat: readonly T[],
  busy: boolean,
  isQuestion: (tool: { name: string }) => boolean,
  historic = false,
) {
  type Tool = NonNullable<T['tools']>[number]
  const rows = chat.map((entry) => ({
    entry,
    work: [] as Tool[],
    workBusy: false,
    workError: false,
  }))
  let anchor: (typeof rows)[number] | undefined
  let insertAt = 0
  for (const row of rows) {
    const { entry } = row
    if (entry.role !== 'assistant') {
      if (anchor) anchor.workBusy = false
      anchor = undefined
      continue
    }
    for (const tool of entry.tools ?? []) {
      if ((historic || entry.restored) && isQuestion({ name: tool.name ?? '' })) {
        row.work.push(tool as Tool)
        continue
      }
      if (!anchor) {
        anchor = row
        insertAt = row.work.length
      }
      anchor.work.splice(insertAt++, 0, tool as Tool)
    }
    if (anchor) {
      anchor.workBusy = busy
      anchor.workError ||= Boolean(entry.isError || entry.error)
    }
  }
  return rows
}
