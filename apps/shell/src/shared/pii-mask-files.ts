/**
 * How many PDFs "Redact personal information" takes at once (decision 0243).
 *
 * The one switch: true opens the whole class of files in one job again, on the
 * screen and in the main process. It stays off until real documents have been
 * measured (the table at the end of the decision); the code and the tests of
 * the many-file job are kept for that day. The help topic `pdf-tools` says how
 * many files the tool takes in words, so it changes with this.
 */
export const PII_MASK_MANY_FILES: boolean = false

/** Whether one job may hold these inputs; the same input named twice is one file. */
export function piiJobTakes(inputIds: readonly string[], many = PII_MASK_MANY_FILES): boolean {
  return many || new Set(inputIds).size <= 1
}
