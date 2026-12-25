// Every track's build settings, merged for vite.config.ts and vitest.config.ts. This list is complete;
// tracks change only their own file.
import type { Plugin } from 'vite'
import { aiBuild } from './ai'
import { docxBuild } from './docx'
import { homeBuild } from './home'
import { mindmapBuild } from './mindmap'
import { pdfBuild } from './pdf'
import { pdfToolsBuild } from './pdfTools'
import { readersBuild } from './readers'
import { scanBuild } from './scan'
import { sheetsBuild } from './sheets'
import type { TrackBuild } from './types'
import { voiceBuild } from './voice'
import { webBuild } from './web'

const TRACKS: readonly TrackBuild[] = [
  sheetsBuild,
  pdfBuild,
  pdfToolsBuild,
  webBuild,
  readersBuild,
  homeBuild,
  aiBuild,
  docxBuild,
  mindmapBuild,
  scanBuild,
  voiceBuild,
]

export const trackPlugins: Plugin[] = TRACKS.flatMap((track) => [...(track.plugins ?? [])])
export const trackWorkerPlugins = (): Plugin[] =>
  TRACKS.flatMap((track) => [...(track.workerPlugins?.() ?? [])])
export const trackAlias: Record<string, string> = Object.assign(
  {},
  ...TRACKS.map((track) => track.alias ?? {}),
)
export const trackDefine: Record<string, string> = Object.assign(
  {},
  ...TRACKS.map((track) => track.define ?? {}),
)
export const trackTestSetupFiles: string[] = TRACKS.flatMap((track) => [
  ...(track.testSetupFiles ?? []),
])
