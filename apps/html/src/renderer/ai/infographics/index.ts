/**
 * Static infographic figures for the HTML editor: one verified request in,
 * one self-contained <figure> (or a clear failure) out.
 */
export {
  renderInfographic,
  type RenderInfographicOptions,
  type RenderInfographicResult,
  type VerifiedInfographic,
} from './render'
export { infographicPhrases, INFOGRAPHIC_PHRASES, type InfographicPhrases } from './phrases'
export { estimateTextWidth, type MeasureText } from './text'
