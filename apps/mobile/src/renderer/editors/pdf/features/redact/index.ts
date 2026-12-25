import type { PdfFeature } from '../../edit/types'
import { useRedactFeature } from './useRedactFeature'

export const redactFeature: PdfFeature = {
  id: 'redact',
  useFeature: useRedactFeature,
}
