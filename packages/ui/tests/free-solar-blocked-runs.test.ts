// Every editor keeps the cause of a blocked run in a record of its own; each
// must keep free Solar's stop code, or the notice words every stop as "a
// temporary error" (seen in the Word AI panel before this was fixed).
import { describe, expect, it } from 'vitest'
import { blockedRunOf as diagram } from '../../../apps/diagram/src/renderer/ai/connection'
import { blockedRunOf as epub } from '../../../apps/epub/src/renderer/ai/connection'
import { blockedRunOf as html } from '../../../apps/html/src/renderer/ai/connection'
import { blockedRunOf as image } from '../../../apps/image/src/renderer/ai/connection'
import { blockedRunOf as mindmap } from '../../../apps/mindmap/src/renderer/ai/connection'
import { blockedRunOf as whiteboard } from '../../../apps/whiteboard/src/renderer/ai/connection'
import { blockedRunOf as hwp } from '../../../apps/hwp/src/renderer/ai/ai-connection'
import { blockedRunOf as markdown } from '../../../apps/markdown/src/renderer/ai/ai-connection'
import { aiBlockedRunOf as pdf } from '../../../apps/pdf/src/renderer/ai/ai-connection'
import { aiBlockedRunOf as sheets } from '../../../apps/sheets/src/renderer/ai/subscription-state'
import { blockedRunOf as slides } from '../../../apps/slides/src/renderer/ai/subscription'
import { askBlockedRunOf as shellAsk } from '../../../apps/shell/src/renderer/src/kb-ask-connection'

const failure = { kind: 'free-ai' as const, freeCode: 'off_topic', message: 'x' }

describe.each([
  ['diagram', diagram],
  ['epub', epub],
  ['html', html],
  ['image', image],
  ['mindmap', mindmap],
  ['whiteboard', whiteboard],
  ['hwp', hwp],
  ['markdown', markdown],
  ['pdf', pdf],
  ['sheets', sheets],
  ['slides', slides],
  ['shell ask', shellAsk],
] as const)('%s', (_name, of) => {
  it("keeps free Solar's stop code", () => {
    // some take the failure's text as well, to match it to the message
    const run = (
      of as (e: typeof failure, message: string) => { kind: string; freeCode?: string } | null
    )(failure, failure.message)
    expect(run).toMatchObject({ kind: 'free-ai', freeCode: 'off_topic' })
  })
})
