import { useEffect, useState } from 'react'
import type {
  VideoAddonApi,
  VideoAddonFailure,
  VideoAddonState,
} from '../../../../../video/src/shared/addon'
import { editorSettingsText, type EditorSettingsStringKey } from '../i18n/strings-editor-settings'
import { useI18n } from '../locale'

declare global {
  interface Window {
    aiOfficeVideoAddon?: VideoAddonApi
  }
}

const FAILED: Readonly<Record<VideoAddonFailure, EditorSettingsStringKey>> = {
  download: 'videoFailedDownload',
  file: 'videoFailedFile',
  disk: 'videoFailedDisk',
  open: 'videoFailedOpen',
  remove: 'videoFailedRemove',
}

/**
 * The video editor under the editors' switches (decision 0254). It is not in
 * the installer: the person adds it here, from the internet or from a file, and
 * deletes it here. Nothing shows where the app has none to offer.
 */
export function VideoAddonRow({ api }: { api: VideoAddonApi | undefined }) {
  const { lang } = useI18n()
  const [state, setState] = useState<VideoAddonState>({ kind: 'unavailable' })
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    if (!api) return
    let heard = false
    const unsubscribe = api.onChange((next) => {
      heard = true
      setState(next)
    })
    api.get().then(
      (next) => {
        if (!heard) setState(next)
      },
      () => undefined,
    )
    return unsubscribe
  }, [api])

  if (!api || state.kind === 'unavailable') return null
  const say = (key: EditorSettingsStringKey, params?: Record<string, string | number>) =>
    editorSettingsText(lang, key, params)
  const run = (work: Promise<VideoAddonState>) =>
    void work.then(setState, (error) => console.warn('video add-on', error))

  const working = state.kind === 'getting' || state.kind === 'unpacking'
  const hint = () => {
    switch (state.kind) {
      case 'none':
        return say('videoNone', { size: state.megabytes })
      case 'outdated':
        return say('videoOutdated', { size: state.megabytes })
      case 'getting':
        return say('videoGetting', { percent: Math.floor(state.done * 100) })
      case 'unpacking':
        return say('videoUnpacking', { percent: Math.floor(state.done * 100) })
      case 'ready':
        return say('videoReady', { size: state.megabytes })
      case 'removing':
        return say('videoRemoving')
    }
  }
  const failed = 'failed' in state && state.failed

  return (
    <div className="ec-row ec-row-ai" data-testid="video-addon" data-state={state.kind}>
      <div className="ec-row-text">
        <span className="ec-row-name">{say('videoName')}</span>
        <span className="ec-row-hint">{asking ? say('videoRemoveAsk') : hint()}</span>
        {working && (
          <progress className="es-progress" max={1} value={state.done} aria-label={hint()} />
        )}
        {failed && (
          <span className="ec-row-reason" role="status">
            {say(FAILED[failed])}
          </span>
        )}
      </div>
      <div className="set-btn-row">
        {(state.kind === 'none' || state.kind === 'outdated') && (
          <>
            <button type="button" className="set-btn" onClick={() => run(api.addFile())}>
              {say('videoAddFile')}
            </button>
            <button type="button" className="set-btn" onClick={() => run(api.add())}>
              {say(state.kind === 'none' ? 'videoAdd' : 'videoUpdate')}
            </button>
          </>
        )}
        {working && (
          <button type="button" className="set-btn" onClick={() => void api.cancel()}>
            {say('aiOffCancel')}
          </button>
        )}
        {state.kind === 'ready' && !asking && (
          <button type="button" className="set-btn" onClick={() => setAsking(true)}>
            {say('videoRemove')}
          </button>
        )}
        {state.kind === 'ready' && asking && (
          <>
            <button type="button" className="set-btn" onClick={() => setAsking(false)}>
              {say('aiOffCancel')}
            </button>
            <button
              type="button"
              className="set-btn"
              onClick={() => {
                setAsking(false)
                run(api.remove())
              }}
            >
              {say('videoRemove')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
