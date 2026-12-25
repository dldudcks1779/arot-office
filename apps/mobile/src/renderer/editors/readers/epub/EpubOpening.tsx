// The opening screen of a book. Small on purpose: the kind file shows it while the reading
// screen's code is still loading, before any engine code is there.
import { ReaderOpening } from '../shared/ReaderOpening'

/** `since`: when the document started opening (Date.now()). */
export function EpubOpening({ since, label }: { readonly since: number; readonly label: string }) {
  return <ReaderOpening since={since} now={Date.now} label={label} testId="epub-reader-opening" />
}
