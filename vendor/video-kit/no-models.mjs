/**
 * Stands in for the kit's vision-analyzer.mjs, which loads the models that find
 * people and faces as soon as it is read. The app carries none of them. Taking
 * a background out by its color is the compositor's, and asks for nothing found
 * in the picture; whatever does ask says that it cannot be done here.
 */
const BY_COLOR = 3

export async function analyzeFrame({ settings }) {
  if (settings.cutout && settings.mode === BY_COLOR) return { backend: 'WebGL' }
  throw new Error('finding people and faces is not part of this app')
}

export function clearFrameAnalysis() {}
