// The desktop and mobile tools share image inspection and page layout.
export {
  composeRotationWithExif,
  imagesToPdfBytes,
  isSupportedWebImageBytes,
  orientedImageMatrix,
  readImageInfo,
} from '@genoffice/pdf-ops'
export type {
  ImageInfo,
  ImageKind,
  ImagePaperOrientation,
  ImageRotation,
  ImagesToPdfOptions,
  WebImageKind,
} from '@genoffice/pdf-ops'
