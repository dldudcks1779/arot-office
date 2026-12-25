//! Deterministic page-turn auto-capture state machine shared by Android and iOS
//! book cameras (spec §5.3, §14).
//!
//! Guards against false captures on stationary devices by requiring:
//! 1. Sustained large scene change or page occlusion (hand passing / page turning)
//!    above `PAGE_TURN_SCENE_CHANGE_THRESHOLD` for at least `PAGE_TURN_MIN_MOTION_MS`
//!    and `PAGE_TURN_MIN_MOTION_FRAMES` consecutive frames before watching for settle.
//! 2. Pre-capture duplicate confirmation via `confirm_capture`, suppressing capture
//!    and returning to `WaitingForTurn` when the settled frame matches the previously
//!    captured page fingerprint.

use crate::tuning::{
    PAGE_TURN_CAPTURE_COOLDOWN_MS, PAGE_TURN_MIN_MOTION_FRAMES, PAGE_TURN_MIN_MOTION_MS,
    PAGE_TURN_MIN_STABILITY, PAGE_TURN_REQUIRED_STABLE_FRAMES, PAGE_TURN_SCENE_CHANGE_THRESHOLD,
};
use crate::{
    LiveGuidance, PageFingerprint, PageTurnAction, PageTurnConfirmResult, PageTurnDecision,
    PageTurnFrameInput, PageTurnPhase, PageTurnState,
};

pub(crate) fn state_after_capture(now_ms: u64) -> PageTurnState {
    PageTurnState {
        phase: PageTurnPhase::WaitingForTurn,
        stable_frames: 0,
        turn_motion_started_ms: None,
        turn_motion_frames: 0,
        cooldown_until_ms: now_ms.saturating_add(PAGE_TURN_CAPTURE_COOLDOWN_MS),
    }
}

pub(crate) fn evaluate(state: &PageTurnState, input: &PageTurnFrameInput) -> PageTurnDecision {
    let mut next = state.clone();
    if input.now_ms < next.cooldown_until_ms {
        next.stable_frames = 0;
        next.turn_motion_started_ms = None;
        next.turn_motion_frames = 0;
        return PageTurnDecision {
            action: PageTurnAction::None,
            next_state: next,
        };
    }

    let is_steady = input.has_page
        && input.guidance == LiveGuidance::Ready
        && input.stability.is_finite()
        && input.stability >= PAGE_TURN_MIN_STABILITY;

    let is_turn_motion = !input.has_page
        || (input.scene_change.is_finite()
            && input.scene_change >= PAGE_TURN_SCENE_CHANGE_THRESHOLD);

    match next.phase {
        PageTurnPhase::AwaitingFirstStable => {
            next.turn_motion_started_ms = None;
            next.turn_motion_frames = 0;
            if is_steady {
                next.stable_frames = next.stable_frames.saturating_add(1);
                if next.stable_frames >= PAGE_TURN_REQUIRED_STABLE_FRAMES {
                    next.stable_frames = 0;
                    if input.has_previous_capture {
                        return PageTurnDecision {
                            action: PageTurnAction::CheckDuplicateThenCapture,
                            next_state: next,
                        };
                    }
                    return PageTurnDecision {
                        action: PageTurnAction::Capture,
                        next_state: state_after_capture(input.now_ms),
                    };
                }
            } else {
                next.stable_frames = 0;
            }
        }

        PageTurnPhase::WaitingForTurn => {
            next.stable_frames = 0;
            if is_turn_motion {
                match next.turn_motion_started_ms {
                    Some(started_ms) => {
                        next.turn_motion_frames = next.turn_motion_frames.saturating_add(1);
                        let elapsed_ms = input.now_ms.saturating_sub(started_ms);
                        if next.turn_motion_frames >= PAGE_TURN_MIN_MOTION_FRAMES
                            && elapsed_ms >= PAGE_TURN_MIN_MOTION_MS
                        {
                            next.phase = PageTurnPhase::TurnDetected;
                            next.turn_motion_started_ms = None;
                            next.turn_motion_frames = 0;
                            next.stable_frames = 0;
                        }
                    }
                    None => {
                        next.turn_motion_started_ms = Some(input.now_ms);
                        next.turn_motion_frames = 1;
                    }
                }
            } else {
                next.turn_motion_started_ms = None;
                next.turn_motion_frames = 0;
            }
        }

        PageTurnPhase::TurnDetected => {
            next.turn_motion_started_ms = None;
            next.turn_motion_frames = 0;
            if is_steady {
                next.stable_frames = next.stable_frames.saturating_add(1);
                if next.stable_frames >= PAGE_TURN_REQUIRED_STABLE_FRAMES {
                    next.stable_frames = 0;
                    if input.has_previous_capture {
                        return PageTurnDecision {
                            action: PageTurnAction::CheckDuplicateThenCapture,
                            next_state: next,
                        };
                    }
                    return PageTurnDecision {
                        action: PageTurnAction::Capture,
                        next_state: state_after_capture(input.now_ms),
                    };
                }
            } else {
                next.stable_frames = 0;
            }
        }
    }

    PageTurnDecision {
        action: PageTurnAction::None,
        next_state: next,
    }
}

pub(crate) fn confirm_capture(
    state: &PageTurnState,
    last_captured: &PageFingerprint,
    current_preview: &PageFingerprint,
    now_ms: u64,
) -> PageTurnConfirmResult {
    let dup = crate::compare_page_fingerprints(last_captured, current_preview);
    let next_state = if dup.is_possible_duplicate {
        PageTurnState {
            phase: PageTurnPhase::WaitingForTurn,
            stable_frames: 0,
            turn_motion_started_ms: None,
            turn_motion_frames: 0,
            cooldown_until_ms: state.cooldown_until_ms,
        }
    } else {
        state_after_capture(now_ms)
    };
    PageTurnConfirmResult {
        should_capture: !dup.is_possible_duplicate,
        is_duplicate: dup.is_possible_duplicate,
        similarity: dup.similarity,
        next_state,
    }
}
