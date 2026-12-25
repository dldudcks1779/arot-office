/**
 * The export of the video on screen: started by the editor's own Export button
 * or the app's menu, shown as one line over the timeline's corner.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement, RefObject } from 'react'
import { useI18n } from './i18n/locale'

type State =
  | { kind: 'idle' }
  | { kind: 'running'; done: number }
  | { kind: 'saved'; name: string }
  | { kind: 'failed'; error: string }

export function ExportStatus({
  frame,
}: {
  frame: RefObject<HTMLIFrameElement | null>
}): ReactElement | null {
  const { t } = useI18n()
  const [state, setState] = useState<State>({ kind: 'idle' })
  const running = useRef(false)

  const start = useCallback(async () => {
    if (running.current) return
    running.current = true
    try {
      const outcome = await window.videoApi.exportVideo()
      setState('saved' in outcome ? { kind: 'saved', name: outcome.saved } : { kind: 'idle' })
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      // the channel's own words in front of the reason say nothing to the person
      setState({
        kind: 'failed',
        error: why.replace(/^Error invoking remote method '[^']*': /, ''),
      })
    } finally {
      running.current = false
    }
  }, [])

  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.source === frame.current?.contentWindow && event.data === 'ieum-video-export') {
        void start()
      }
    }
    window.addEventListener('message', onMessage)
    const offRequest = window.videoApi.onExportRequest(() => void start())
    const offProgress = window.videoApi.onExportProgress((done) => {
      if (running.current) setState({ kind: 'running', done })
    })
    return () => {
      window.removeEventListener('message', onMessage)
      offRequest()
      offProgress()
    }
  }, [frame, start])

  if (state.kind === 'idle') return null
  const button = (label: string, onClick: () => void): ReactElement => (
    <button type="button" className="vd-button" onClick={onClick}>
      {label}
    </button>
  )
  return (
    <div className="vd-export" role="status">
      {state.kind === 'running' && (
        <>
          <span>{t('exporting', { percent: Math.floor(state.done * 100) })}</span>
          <progress value={state.done} max={1} />
          {button(t('btnCancel'), () => window.videoApi.stopExport())}
        </>
      )}
      {state.kind === 'saved' && (
        <>
          <span>{t('exportDone', { name: state.name })}</span>
          {button(t('exportShow'), () => window.videoApi.showExported())}
        </>
      )}
      {state.kind === 'failed' && <span>{t('exportFailed', { error: state.error })}</span>}
      {state.kind !== 'running' && (
        <button
          type="button"
          className="vd-close"
          aria-label={t('btnClose')}
          data-tip={t('btnClose')}
          onClick={() => setState({ kind: 'idle' })}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
    </div>
  )
}
