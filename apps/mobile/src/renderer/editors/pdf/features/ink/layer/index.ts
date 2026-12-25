// The ink layer (spec S5, S6, S12): pages' settled strokes on canvases, the stroke being written,
// and the stroke list the eraser and the lasso pick from.
import './inkLayer.css'

export { InkPageCanvas, type InkPageCanvasProps } from './InkPageCanvas'
export { InkWriteLayer, type InkWriteLayerProps, type WrittenStroke } from './InkWriteLayer'
export {
  INK_HIGHLIGHTER_OPACITY,
  canvasInkItems,
  inkStrokeTargets,
  pageInkStrokes,
  pendingInkItems,
  savedInkItems,
  type InkStrokeItem,
  type InkStrokePainter,
  type PageInkInput,
} from './inkItems'
export { paintInkItem, type InkPaintContext, type InkPaintView } from './inkPaint'
export {
  INK_HOLD_MS,
  INK_HOLD_TOLERANCE_PX,
  InkStrokeSession,
  shapeDrawing,
  snapStroke,
  writtenInk,
  type InkDrawing,
  type InkPenStyle,
  type InkSample,
  type WrittenInkRequest,
} from './inkStroke'
export {
  createSavedInkStore,
  readSavedPages,
  savedInkStoreFor,
  takeRedrawNotice,
  type SavedInkStore,
} from './savedInk'
export { isOurSavedAnnot, useInkLayer, type InkLayerApi } from './useInkLayer'
export {
  commitWrittenStroke,
  useInkEngine,
  useInkWriting,
  type InkWritingSpec,
} from './useInkWriting'
