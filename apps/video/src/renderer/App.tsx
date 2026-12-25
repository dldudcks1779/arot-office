/**
 * The video tab: the editing frame (the local server's page) and the shared
 * AI panel beside it. The frame and the AI change the same project files; the
 * frame shows a change the AI made by itself.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { aiVisible, useAppChoice } from '@genoffice/ui'
import type { VideoProject } from '../shared/ipc'
import { VideoAiDock } from './ai/AiDock'
import { ExportStatus } from './ExportStatus'
import { SpeechStatus } from './SpeechStatus'
import type { VideoAiHost } from './ai/video-skill'
import { useI18n } from './i18n/locale'

type State = { url: string } | 'loading' | 'failed'

export default function App(): ReactElement {
  const { t } = useI18n()
  const [state, setState] = useState<State>('loading')
  const [project, setProject] = useState<VideoProject | null>(null)
  const [attempt, setAttempt] = useState(0)
  const ready = useRef(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const aiOn = aiVisible(useAppChoice(window.aiOfficeEditorChoice))

  useEffect(() => {
    let alive = true
    setState('loading')
    window.videoApi
      .start()
      .then(({ url, project: opened }) => {
        if (!alive) return
        ready.current = true
        setProject(opened)
        setState({ url })
      })
      .catch(() => {
        if (alive) setState('failed')
      })
    return () => {
      alive = false
    }
  }, [attempt])

  useEffect(() => window.videoApi.onProjectChanged(setProject), [])

  // the editing page asks for the color of a clip's background (editor-page.mjs)
  useEffect(() => {
    const hear = (event: MessageEvent): void => {
      const target = frame.current
      const asked = (event.data as { ieumBackground?: { id: number; clip: string } } | null)
        ?.ieumBackground
      if (!asked || !target || event.source !== target.contentWindow) return
      const answer = (color: string | null): void =>
        target.contentWindow?.postMessage(
          { ieumBackground: { id: asked.id, color } },
          new URL(target.src).origin,
        )
      window.videoApi.backgroundOf(asked.clip).then(answer, () => answer(null))
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [])

  // A dip of the app's own (music-fit.mjs) goes into the editing page's history; the page's undo and redo of it
  // come back here (editor-page.mjs ownSteps)
  useEffect(() => {
    const send = (message: unknown): void => {
      const target = frame.current
      if (target) target.contentWindow?.postMessage(message, new URL(target.src).origin)
    }
    const stop = window.videoApi.onMusicStep(({ token, film, project }) => {
      send({ ieumVideoEdit: { film } })
      send({ ieumOwnStep: { token, project } })
    })
    const hear = (event: MessageEvent): void => {
      const asked = (
        event.data as { ieumStepAsk?: { id: number; kind: string; token: string } } | null
      )?.ieumStepAsk
      if (!asked || event.source !== frame.current?.contentWindow) return
      const answer = (done: { film?: string; ok: boolean }): void => {
        if (done.film) send({ ieumVideoEdit: { film: done.film } })
        send({ ieumStepAnswer: { id: asked.id, why: done.ok ? null : t('musicStepChanged') } })
      }
      const run =
        asked.kind === 'undo'
          ? window.videoApi.undoVideoStep(asked.token).then((r) => ({ ...r, ok: r.undone }))
          : window.videoApi.redoVideoStep(asked.token).then((r) => ({ ...r, ok: r.redone }))
      send({ ieumVideoEdit: { begun: true } })
      run.then(answer, () => answer({ ok: false })).finally(() => send({ ieumVideoEdit: {} }))
    }
    window.addEventListener('message', hear)
    return () => {
      stop()
      window.removeEventListener('message', hear)
    }
  }, [t])

  const host = useMemo<VideoAiHost>(() => {
    // the editing page offers to put back what others' saves undo; these are not others' (editor-page.mjs)
    const tell = (edit: { begun: true } | { film?: string }): void => {
      const target = frame.current
      if (target) {
        target.contentWindow?.postMessage({ ieumVideoEdit: edit }, new URL(target.src).origin)
      }
    }
    const own = async <T extends { film?: string }>(change: () => Promise<T>): Promise<T> => {
      tell({ begun: true })
      let film: string | undefined
      try {
        const done = await change()
        film = done.film
        return done
      } finally {
        tell({ film })
      }
    }
    return {
      ready: () => ready.current,
      read: () => window.videoApi.readVideo(),
      apply: (ops) => own(() => window.videoApi.applyVideoOps(ops)),
      captionSpeech: (replace) => own(() => window.videoApi.captionSpeech(replace)),
      stopCaptionSpeech: () => window.videoApi.stopCaptionSpeech(),
      dipMusic: (clips) => own(() => window.videoApi.dipMusic(clips)),
      undo: async (token) => (await own(() => window.videoApi.undoVideoStep(token))).undone,
    }
  }, [])

  return (
    <div className="vd-body">
      <div className="vd-stage">
        {typeof state === 'object' ? (
          <iframe
            ref={frame}
            className="vd-frame"
            src={state.url}
            title={t('appName')}
            allow="fullscreen; microphone"
          />
        ) : (
          <div className="vd-progress" role="status">
            {state === 'loading' ? (
              <>
                <div className="vd-spinner" aria-hidden />
                <span>{t('loading')}</span>
              </>
            ) : (
              <>
                <span>{t('failEditor')}</span>
                <button
                  type="button"
                  className="vd-button"
                  onClick={() => setAttempt((n) => n + 1)}
                >
                  {t('btnRetry')}
                </button>
              </>
            )}
          </div>
        )}
        <div className="vd-notes">
          <SpeechStatus />
          <ExportStatus frame={frame} />
        </div>
      </div>
      {aiOn && <VideoAiDock host={host} projectPath={project?.path ?? null} />}
    </div>
  )
}
