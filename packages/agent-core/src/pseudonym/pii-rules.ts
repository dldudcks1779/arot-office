/**
 * Pure subpath entry point for the Korean PII detection rules.
 *
 * Re-exports `detectors-ko` unchanged so non-AI tools can share the same rules
 * (checksums, lookalike exclusions, placeholders) without copying them. This file
 * only re-exports: it holds no runtime dependencies and no logic of its own.
 */

export { detectKoreanPii, isValidKoreanBizNo, isValidKoreanRrn, isValidLuhn } from './detectors-ko'
export type { DetectPiiOptions, PiiKind, PiiSpan, PrivacyLevel } from './detectors-ko'
