import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SWIFT_PLUGIN = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src-tauri',
  'plugins',
  'tauri-plugin-ieum-mobile',
  'ios',
  'Sources',
  'IeumFilePlugin.swift',
)

describe('iOS IeumFilePlugin contracts', () => {
  const source = readFileSync(SWIFT_PLUGIN, 'utf8')

  it('hooks Tao AppDelegate and TaoSceneDelegate URL entry points into enqueueIncomingUrl', () => {
    expect(source).toContain('NSClassFromString("AppDelegate")')
    expect(source).toContain('UIApplicationDelegate.application(_:open:options:)')
    expect(source).toContain('NSClassFromString("TaoSceneDelegate")')
    expect(source).toContain('UISceneDelegate.scene(_:willConnectTo:options:)')
    expect(source).toContain('UISceneDelegate.scene(_:openURLContexts:)')
    expect(source).toContain('enqueueIncomingUrlCommand')
    expect(source).toContain('startAccessingSecurityScopedResource()')
    expect(source).toContain('ieum:incoming-document')
    expect(source).toContain('__ieumIncomingPending')
  })

  it('recreates and persists stale security-scoped bookmarks and returns refreshed URIs', () => {
    expect(source).toContain('bookmarkDataIsStale: &stale')
    expect(source).toContain('regenerateBookmark(for: url)')
    expect(source).toContain('ieum-refreshed-bookmarks.json')
    expect(source).toContain('payload["refreshedUri"] = resolved.bookmark')
    expect(source).toContain('"uri": location.token')
  })

  it('keeps the original URL scoped from before dispatch through the coordinated copy', () => {
    expect(source).toMatch(
      /func copyWhileScoped\(_ url: URL, [\s\S]+?let accessed = url\.startAccessingSecurityScopedResource\(\)[\s\S]+?DispatchQueue\.global\([\s\S]+?copyIncomingToCache\(url\)[\s\S]+?if accessed \{ url\.stopAccessingSecurityScopedResource\(\) \}[\s\S]+?completion\(copied\)/,
    )
    const cacheCopy = source.slice(
      source.indexOf('private func copyIncomingToCache('),
      source.indexOf('private func copyWhileScoped('),
    )
    expect(cacheCopy).toContain('NSFileCoordinator().coordinate(readingItemAt: url')
    expect(cacheCopy).toContain(
      'streamCoordinatedFile(from: coordinatedUrl, to: dest, maxBytes: nil)',
    )
    expect(source).toContain('copyWhileScoped(url) { copied in')
  })

  it('allows evicted iCloud Drive items in openPersistentUri and streams copies on a background queue', () => {
    const openPersistent = source.slice(
      source.indexOf('public func openPersistentUri('),
      source.indexOf('private func appLocalFile('),
    )
    expect(openPersistent).toContain('.isUbiquitousItemKey')
    expect(openPersistent).toContain('ubiquitousPlaceholderUrl(for: location.url)')
    expect(openPersistent).toContain('values?.isWritable')

    const copyUri = source.slice(
      source.indexOf('public func copyUriToFile('),
      source.indexOf('public func writeUriFromFile('),
    )
    expect(copyUri).toContain('DispatchQueue.global(qos: .userInitiated).async')
    expect(copyUri).toContain('self.streamCoordinatedFile(')
    expect(copyUri).toContain(
      'self.isPermissionOrMissingError(err) ? "PERMISSION_DENIED" : "IO_ERROR"',
    )
    expect(copyUri).not.toContain('copyItem(at: coordinatedUrl, to: dest)')

    const streamHelper = source.slice(
      source.indexOf('private func streamCoordinatedFile('),
      source.indexOf('private func isPermissionOrMissingError('),
    )
    expect(streamHelper).toContain('FileHandle(forReadingFrom: source)')
    expect(streamHelper).toContain('URLUbiquitousItemDownloadingStatus.notDownloaded')
    expect(streamHelper).toContain('CocoaError(.ubiquitousFileUnavailable)')
  })

  it('normalizes NFD filenames to NFC and bounds UTF-8 byte length in safeFileName', () => {
    const helper = source.slice(
      source.indexOf('private func safeFileName('),
      source.indexOf('private func isInsideAppTemp('),
    )
    expect(helper).toContain('precomposedStringWithCanonicalMapping')
    expect(helper).toContain('clampUtf8FileName(cleaned, maxBytes: 200)')
  })

  it('opens an unbookmarked external picker file from an ephemeral cache copy', () => {
    const picker = source.slice(
      source.indexOf('public func pickOpenFile('),
      source.indexOf('public func createSaveFile('),
    )
    expect(picker).toContain('self.rememberLiveUrl(url, for: token)')
    expect(picker).toContain('"ephemeral": false')
    expect(picker).toContain('"uri": local.absoluteString')
    expect(picker).toContain('"writable": false')
    expect(picker).toContain('"ephemeral": true')
    expect(picker).toContain('if self.isInsideAppTemp(url)')
    expect(picker).toContain('self.copyWhileScoped(url, completion: resolveLocalCopy)')
    expect(picker).toContain(
      'invoke.reject("PERMISSION_DENIED: could not read the selected document")',
    )
  })

  it('compares app folders by their real paths, so a copy still to be written counts as inside', () => {
    // A real iPhone spells the container /private/var (Rust) and /var (FileManager); the behaviour
    // itself is checked on a Mac by ios/Checks/main.swift.
    const rule = source.slice(
      source.indexOf('private func appLocalFile('),
      source.indexOf('public func copyUriToFile('),
    )
    expect(rule).toContain('AppLocalPath.file(path, inside: [')
    expect(rule).not.toContain('hasPrefix')
    const helper = readFileSync(resolve(dirname(SWIFT_PLUGIN), 'AppLocalPath.swift'), 'utf8')
    expect(helper).toContain('realpath(existing.path, nil)')
    expect(helper).toContain('real.hasPrefix(realPath($0) + "/")')
  })

  it('pins WKWebView scrollView offset across KVO and iOS keyboard notifications', () => {
    expect(source).toContain('scrollView.contentInsetAdjustmentBehavior = .never')
    expect(source).toContain('scrollView.layer.removeAnimation(forKey: "bounds")')
    expect(source).toContain('UIResponder.keyboardWillShowNotification')
    expect(source).toContain('UIResponder.keyboardDidShowNotification')
    expect(source).toContain('UIResponder.keyboardWillChangeFrameNotification')
  })

  it('turns off scroll view safe-area insets before the first layout, not on a later main-queue turn', () => {
    // WebKit before iOS 26.4 (bug 302696) never sizes the page again when this changes later.
    const load = source.slice(source.indexOf('public override func load(webview: WKWebView)'))
    const setting = load.indexOf('webview.scrollView.contentInsetAdjustmentBehavior = .never')
    expect(setting).toBeGreaterThan(-1)
    expect(setting).toBeLessThan(load.indexOf('DispatchQueue.main.async'))
  })

  it('presents UIActivityViewController as a native sheet on iPhone and centered popover on iPad', () => {
    const start = source.indexOf('private func presentShareSheet(')
    expect(start).toBeGreaterThan(-1)
    const end = source.indexOf('\n    private func ', start + 1)
    const body = end > start ? source.slice(start, end) : source.slice(start)
    expect(body).toContain('UIDevice.current.userInterfaceIdiom != .phone')
    expect(body).toContain('popover.permittedArrowDirections = []')
  })
})
