// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { usePanelDocuments } from '../src/use-panel-documents'

it('keeps drafts out of runs, removes chips, isolates the queue and resets file access', async () => {
  const read = vi.fn(async () => ({ text: 'masked', total: 20 }))
  vi.stubGlobal('aiOfficeDocs', { read })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  let docs!: ReturnType<typeof usePanelDocuments>
  function Panel() {
    docs = usePanelDocuments('ko')
    return <>{docs.chips}</>
  }
  try {
    act(() => root.render(<Panel />))
    const skill = docs.skills[0]!
    const run = (index: number) =>
      skill.executeTool({ name: 'read_attachment', input: { index } } as Parameters<
        typeof skill.executeTool
      >[0])
    await act(async () => {
      await docs.docs!.attach(['/a/one.md', '/b/one.md', '/c/skip.md', '/c/skip.md'])
    })
    expect(host.querySelectorAll('button')).toHaveLength(3)
    act(() => host.querySelectorAll('button')[2]!.click())
    let queue!: typeof docs.attachments
    act(() => {
      queue = docs.take()
    })
    await act(async () => {
      await docs.docs!.attach(['/other.md'])
    })
    expect((await run(0)).isError).toBe(true)
    expect(read).not.toHaveBeenCalled()
    act(() => docs.commit(queue))
    expect(docs.attachments[0]?.path).toBe('/other.md')
    expect(await skill.buildContext?.()).toContain('@one.md(b)')
    expect((await run(1)).output).toContain('masked')
    expect(read).toHaveBeenCalledWith('/b/one.md', 0)
    expect((await run(2)).isError).toBe(true)
    act(() => docs.reset())
    expect((await run(0)).isError).toBe(true)
    expect(host.textContent).toBe('')
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
