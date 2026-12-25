import type { ReactElement } from 'react'
import type { OnboardingStepId } from './onboarding-steps'

/*
 * The picture at the top of each onboarding step: a small drawing of the app
 * itself, plain boxes and no text (DESIGN.md, "첫 실행 안내"). Colours come
 * from onboarding.css classes so both themes repaint it.
 *
 * All four drawings share one window frame (x 58–418) on a 476 × 170 canvas;
 * the window runs off the bottom edge of the rounded panel.
 */

const W = { x: 58, y: 20, w: 360, h: 160 }

/** title strip with tabs, and the ribbon row under it */
function Chrome({ ribbon = true, amber = false }: { ribbon?: boolean; amber?: boolean }) {
  const right = W.x + W.w
  return (
    <>
      <rect className="onb-art-win" x={W.x} y={W.y} width={W.w} height={W.h} rx="6" />
      <rect className="onb-art-bar" x={W.x + 1} y={W.y + 1} width={W.w - 2} height="14" rx="5" />
      <rect className="onb-art-win-fill" x={W.x + 8} y={W.y + 4} width="56" height="11" rx="2" />
      <rect className="onb-art-faint" x={W.x + 70} y={W.y + 7} width="40" height="5" rx="2" />
      {ribbon && (
        <>
          <rect className="onb-art-accent" x={W.x + 12} y={W.y + 27} width="24" height="2" rx="1" />
          <rect className="onb-art-faint" x={W.x + 44} y={W.y + 22} width="18" height="4" rx="2" />
          <rect className="onb-art-faint" x={W.x + 68} y={W.y + 22} width="18" height="4" rx="2" />
          {amber && (
            <rect
              className="onb-art-amber"
              x={right - 22}
              y={W.y + 19}
              width="10"
              height="10"
              rx="2"
            />
          )}
          <rect className="onb-art-rule" x={W.x + 1} y={W.y + 33} width={W.w - 2} height="1" />
        </>
      )}
    </>
  )
}

/** a document page on the gray canvas between `x0` and `x1` */
function Page({ x0, x1 }: { x0: number; x1: number }) {
  const top = W.y + 34
  const pageW = Math.min(170, x1 - x0 - 40)
  const px = x0 + (x1 - x0 - pageW) / 2
  return (
    <>
      <rect className="onb-art-canvas" x={x0} y={top} width={x1 - x0} height={W.h - 34} />
      <rect className="onb-art-page" x={px} y={top + 10} width={pageW} height={W.h} />
      <rect
        className="onb-art-line"
        x={px + 14}
        y={top + 24}
        width={pageW * 0.45}
        height="6"
        rx="3"
      />
      <rect
        className="onb-art-faint"
        x={px + 14}
        y={top + 38}
        width={pageW - 28}
        height="4"
        rx="2"
      />
      <rect
        className="onb-art-faint"
        x={px + 14}
        y={top + 48}
        width={pageW - 28}
        height="4"
        rx="2"
      />
      <rect
        className="onb-art-faint"
        x={px + 14}
        y={top + 58}
        width={pageW * 0.6}
        height="4"
        rx="2"
      />
    </>
  )
}

/** step 1: the window with tabs, a side list and the document being edited */
function WelcomeArt() {
  const side = W.x + 92
  return (
    <>
      <Chrome amber />
      <rect className="onb-art-soft" x={W.x + 10} y={W.y + 44} width="44" height="6" rx="3" />
      <rect className="onb-art-faint" x={W.x + 10} y={W.y + 58} width="72" height="4" rx="2" />
      <rect className="onb-art-faint" x={W.x + 10} y={W.y + 68} width="60" height="4" rx="2" />
      <rect
        className="onb-art-outline"
        x={W.x + 10.5}
        y={W.y + 82.5}
        width="72"
        height="14"
        rx="4"
      />
      <rect className="onb-art-rule" x={side} y={W.y + 34} width="1" height={W.h} />
      <Page x0={side + 1} x1={W.x + W.w - 1} />
    </>
  )
}

/** step 2: home with the grid of new-document tiles */
function PickArt() {
  const tiles: ReactElement[] = []
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const x = W.x + 24 + col * 80
      const y = W.y + 52 + row * 30
      const on = !(row === 2 && col === 3)
      tiles.push(
        <g key={`${row}-${col}`}>
          <rect className="onb-art-outline" x={x + 0.5} y={y + 0.5} width="72" height="22" rx="4" />
          <rect
            className={on ? 'onb-art-line' : 'onb-art-faint'}
            x={x + 7}
            y={y + 6}
            width="8"
            height="11"
            rx="1"
          />
          <rect className="onb-art-faint" x={x + 21} y={y + 9} width="34" height="4" rx="2" />
        </g>,
      )
    }
  }
  return (
    <>
      <Chrome ribbon={false} />
      <rect className="onb-art-line" x={W.x + 24} y={W.y + 30} width="96" height="7" rx="3" />
      {tiles}
    </>
  )
}

/** step 3: an editor with the AI panel open on the side */
function ConnectArt() {
  const panel = W.x + W.w - 112
  const right = W.x + W.w
  return (
    <>
      <Chrome />
      <Page x0={W.x + 1} x1={panel} />
      <rect
        className="onb-art-win-fill"
        x={panel}
        y={W.y + 34}
        width={right - panel - 1}
        height={W.h - 35}
      />
      <rect className="onb-art-rule" x={panel} y={W.y + 34} width="1" height={W.h} />
      <rect className="onb-art-soft" x={right - 66} y={W.y + 44} width="56" height="14" rx="6" />
      <rect className="onb-art-faint" x={panel + 10} y={W.y + 66} width="84" height="4" rx="2" />
      <rect className="onb-art-faint" x={panel + 10} y={W.y + 76} width="76" height="4" rx="2" />
      <rect className="onb-art-faint" x={panel + 10} y={W.y + 86} width="52" height="4" rx="2" />
      <rect
        className="onb-art-outline"
        x={panel + 8.5}
        y={W.y + 116.5}
        width="94"
        height="20"
        rx="6"
      />
      <rect className="onb-art-accent" x={right - 26} y={W.y + 121} width="10" height="10" rx="2" />
    </>
  )
}

/** step 4: home with the list of recent files */
function DoneArt() {
  const x = W.x + 24
  const w = W.w - 48
  const rows = [0, 1, 2, 3]
  return (
    <>
      <Chrome ribbon={false} />
      <rect className="onb-art-line" x={x} y={W.y + 30} width="96" height="7" rx="3" />
      {[0, 1, 2, 3].map((col) => (
        <rect
          key={col}
          className="onb-art-outline"
          x={x + col * 80 + 0.5}
          y={W.y + 48.5}
          width="72"
          height="16"
          rx="4"
        />
      ))}
      <rect className="onb-art-outline" x={x + 0.5} y={W.y + 76.5} width={w} height="96" rx="6" />
      {rows.map((i) => {
        const y = W.y + 77 + i * 22
        return (
          <g key={i}>
            {i === 0 && (
              <rect className="onb-art-soft" x={x + 1} y={y} width={w - 1} height="22" rx="5" />
            )}
            {i > 0 && <rect className="onb-art-rule" x={x + 1} y={y} width={w - 1} height="1" />}
            <rect
              className={i === 0 ? 'onb-art-accent' : 'onb-art-line'}
              x={x + 10}
              y={y + 6}
              width="8"
              height="11"
              rx="1"
            />
            <rect
              className="onb-art-faint"
              x={x + 26}
              y={y + 9}
              width={120 - i * 14}
              height="4"
              rx="2"
            />
            <rect className="onb-art-faint" x={x + w - 56} y={y + 9} width="44" height="4" rx="2" />
          </g>
        )
      })}
    </>
  )
}

const ART: Record<OnboardingStepId, () => ReactElement> = {
  welcome: WelcomeArt,
  pick: PickArt,
  connect: ConnectArt,
  done: DoneArt,
}

/** decorative: the step's title and text say what the picture shows */
export function OnboardingArt({ step }: { step: OnboardingStepId }) {
  const Drawing = ART[step]
  return (
    <div className="onb-art" data-art={step} aria-hidden="true">
      <svg viewBox="0 0 476 170" preserveAspectRatio="xMidYMin meet" focusable="false">
        <Drawing />
      </svg>
    </div>
  )
}
