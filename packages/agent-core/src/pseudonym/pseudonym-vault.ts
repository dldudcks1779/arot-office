/**
 * Pure subpath entry point for the pseudonym vault and Korean particle agreement.
 *
 * Re-exports `vault` and `korean-particles` unchanged so non-AI tools get exactly the
 * same marker rules (`{{성명1}}`) and postposition handling as the Korean AI masking
 * path. This file only re-exports: it holds no runtime dependencies and no logic.
 */

export { PseudonymVault, UnknownPseudonymTagError } from './vault'
export type { VaultEntry, VaultSummaryItem } from './vault'
export { adjustFollowingParticle, codaOf } from './korean-particles'
