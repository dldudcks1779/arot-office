export function clearOsRecentFiles(app: { clearRecentDocuments(): void }, platform: string): void {
  if (platform === 'win32' || platform === 'darwin') app.clearRecentDocuments()
}

export function applyOsRecentFileSetting(
  app: { clearRecentDocuments(): void; setJumpList(categories: [] | null): string },
  platform: string,
  record: boolean,
): void {
  clearOsRecentFiles(app, platform)
  // Windows can populate the default Jump List when Explorer opens an associated file.
  if (platform === 'win32') {
    const result = app.setJumpList(record ? null : [])
    if (result !== 'ok') throw new Error(`Could not update the Windows Jump List: ${result}`)
  }
}
