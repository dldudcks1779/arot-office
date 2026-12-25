/**
 * The Hangul editor's channel to build a document from a hangeul-gosu spec.
 * The shell supplies the runner (`setHwpGosuBuilder`: bundled Python, the
 * built-in skill, the page render command); this side checks the request's
 * shape, ties each run to its tab and token, and cancels it when asked, when
 * the tab goes away, or never at all otherwise (no time limit).
 *
 * Without a runner (the editor run on its own) every build answers
 * `unavailable`.
 */
import { ipcMain, type WebContents } from 'electron'
import {
  parseGosuBuildRequest,
  type GosuBuildRequest,
  type GosuBuildResult,
} from '../shared/gosu-build'
import { HWP_CHANNELS } from '../shared/ipc'

export interface HwpGosuBuilder {
  build(request: GosuBuildRequest, signal: AbortSignal): Promise<GosuBuildResult>
}

let builder: HwpGosuBuilder | null = null

export function setHwpGosuBuilder(next: HwpGosuBuilder | null): void {
  builder = next
}

/** running builds: tab id → token → its abort */
const runs = new Map<number, Map<string, AbortController>>()
const watched = new Set<number>()

function watchTab(sender: WebContents): void {
  if (watched.has(sender.id)) return
  watched.add(sender.id)
  const id = sender.id
  sender.once('destroyed', () => {
    watched.delete(id)
    for (const controller of runs.get(id)?.values() ?? []) controller.abort()
    runs.delete(id)
  })
}

/** Registers the two channels. Called once, with the editor's other channels. */
export function registerHwpGosuBuildIpc(): void {
  ipcMain.handle(HWP_CHANNELS.gosuBuild, async (e, raw: unknown): Promise<GosuBuildResult> => {
    const parsed = parseGosuBuildRequest(raw)
    if (!parsed.ok) return { ok: false, reason: 'invalid-request', messages: [parsed.message] }
    const { request } = parsed
    if (!builder) {
      return {
        ok: false,
        reason: 'unavailable',
        messages: ['document building is not available in this window'],
      }
    }
    const tabRuns = runs.get(e.sender.id) ?? new Map<string, AbortController>()
    if (tabRuns.has(request.token)) {
      return {
        ok: false,
        reason: 'invalid-request',
        messages: [`a build with token "${request.token}" is already running`],
      }
    }
    const controller = new AbortController()
    tabRuns.set(request.token, controller)
    runs.set(e.sender.id, tabRuns)
    watchTab(e.sender)
    try {
      return await builder.build(request, controller.signal)
    } finally {
      tabRuns.delete(request.token)
      if (tabRuns.size === 0 && runs.get(e.sender.id) === tabRuns) runs.delete(e.sender.id)
    }
  })

  ipcMain.handle(HWP_CHANNELS.gosuCancel, (e, token: unknown): boolean => {
    if (typeof token !== 'string') return false
    const controller = runs.get(e.sender.id)?.get(token)
    if (!controller) return false
    controller.abort()
    return true
  })
}
