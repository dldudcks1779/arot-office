import Foundation
import ObjectiveC
import PDFKit
import Tauri
import UIKit
import UniformTypeIdentifiers
import WebKit

struct PickOpenArgs: Decodable {
    let exts: [String]
}

struct ClipboardTextArgs: Decodable {
    let text: String?
}

struct CreateSaveArgs: Decodable {
    let suggestedName: String
    let mime: String
}

struct ReadUriArgs: Decodable {
    let uri: String
}

/// A document and a local file inside the app's own directories (bytes travel through the file).
struct UriPathArgs: Decodable {
    let maxBytes: Int?
    /// The copy ends with `NO_ROOM` before less than this many bytes are left on the phone.
    let keepFree: Int64?
    let uri: String
    let path: String
}

struct StopCopyArgs: Decodable {
    /// As it was given to `copyUriToFile`.
    let path: String
}

struct SharePathArgs: Decodable {
    let path: String
    let suggestedName: String
    let mime: String
}

struct FolderListArgs: Decodable {
    let uri: String
    let subPath: [String]
}

struct WalkFolderTreeArgs: Decodable {
    let uri: String
    let subPath: [String]
    let exts: [String]
}

struct PathOnlyArgs: Decodable {
    let path: String
}

struct NameArgs: Decodable {
    let uri: String
    let newName: String
}

struct UrisArgs: Decodable {
    let uris: [String]
}

struct KeepScreenOnArgs: Decodable {
    let on: Bool
}

struct AppThemeArgs: Decodable {
    let theme: String
}

struct UrlArgs: Decodable {
    let url: String
}

struct EnqueueUrlArgs: Decodable {
    let url: String
    let openInPlace: Bool
}

struct PrintPathArgs: Decodable {
    let path: String
    let jobName: String
}

struct RenderPdfThumbArgs: Decodable {
    let srcPath: String
    let destPath: String
    let maxPx: Int
}

/// A resolved document location plus the security scope held while using it. For documents
/// under a linked folder the scope is the folder's; otherwise it is the document's own.
private final class ScopedLocation {
    let url: URL
    let root: URL
    let token: String
    let treeBookmark: String?
    let relativePath: String?
    let accessed: Bool

    init(url: URL, root: URL, token: String, treeBookmark: String?, relativePath: String?) {
        self.url = url
        self.root = root
        self.token = token
        self.treeBookmark = treeBookmark
        self.relativePath = relativePath
        self.accessed = root.startAccessingSecurityScopedResource()
    }

    func stop() {
        if accessed { root.stopAccessingSecurityScopedResource() }
    }
}

private struct ResolvedBookmark {
    let url: URL
    let bookmark: String
    let refreshed: Bool
}

/// Retains a document or folder picker's delegate until the user picks or cancels.
private final class DocumentPickerDelegate: NSObject, UIDocumentPickerDelegate {
    private let done: (URL?) -> Void

    init(done: @escaping (URL?) -> Void) {
        self.done = done
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        done(urls.first)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        done(nil)
    }
}

/**
 * iOS UIDocumentPicker, security-scoped bookmark, NSFileCoordinator, and UIActivityViewController bridge.
 *
 * Documents under a linked folder are addressed by `ieum-tree:<folder bookmark>#<relative path>`
 * tokens, so one folder bookmark covers every document inside it.
 */
public final class IeumFilePlugin: Plugin {
    private static let treePrefix = "ieum-tree:"
    private static let scanShortcutType = "com.ieumoffice.mobile.shortcut.scan"
    private static let maxLiveUrlCache = 32
    private static let dedupWindowSeconds: TimeInterval = 2.5
    private static let hookLock = NSLock()
    private static weak var activeInstance: IeumFilePlugin?
    private static var earlyIncomingUrls: [(url: URL, openInPlace: Bool)] = []
    private static var earlyShortcutSeq: Int = 0
    private static var hookedAppDelegate = false
    private static var hookedAppShortcut = false
    private static var hookedSceneConnect = false
    private static var hookedSceneOpen = false
    private static var hookedSceneShortcut = false

    private var pendingOpenUrls: [[String: Any]] = []
    private var pendingScanShortcutSeq: Int = 0
    private let copies = RunningCopies()
    private var recentlyEnqueuedPaths: [String: TimeInterval] = [:]
    private var refreshedBookmarks: [String: String] = [:]
    private let lock = NSLock()
    private var activePickerDelegate: DocumentPickerDelegate?
    private var scrollOffsetObservation: NSKeyValueObservation?
    private var keyboardObservers: [NSObjectProtocol] = []
    private var isPinningScrollOffset = false
    private weak var activeWebView: WKWebView?
    private var appTheme: String = "system"
    private var liveUrlsByToken: [String: URL] = [:]
    private var liveUrlOrder: [String] = []
    private let inputAccessMonitor = InputAccessMonitor()

    public override init() {
        super.init()
        loadRefreshedBookmarks()
        Self.attachInstance(self)
        Self.installOpenUrlHooksIfNeeded()
    }

    deinit {
        scrollOffsetObservation?.invalidate()
        for observer in keyboardObservers {
            NotificationCenter.default.removeObserver(observer)
        }
    }

    private static func attachInstance(_ instance: IeumFilePlugin) {
        hookLock.lock()
        activeInstance = instance
        let queued = earlyIncomingUrls
        earlyIncomingUrls.removeAll()
        let queuedShortcut = earlyShortcutSeq
        earlyShortcutSeq = 0
        hookLock.unlock()
        for item in queued {
            instance.enqueueIncomingUrl(item.url, openInPlace: item.openInPlace)
        }
        if queuedShortcut > 0 {
            instance.enqueueScanShortcut()
        }
    }

    @discardableResult
    private static func receiveShortcutItem(_ item: UIApplicationShortcutItem) -> Bool {
        guard item.type == Self.scanShortcutType else { return false }
        hookLock.lock()
        let instance = activeInstance
        if instance == nil {
            earlyShortcutSeq += 1
        }
        hookLock.unlock()
        instance?.enqueueScanShortcut()
        return true
    }

    private static func receiveDelegateUrl(_ url: URL, openInPlace: Bool) {
        guard url.isFileURL else { return }
        hookLock.lock()
        let instance = activeInstance
        if instance == nil {
            earlyIncomingUrls.append((url: url, openInPlace: openInPlace))
        }
        hookLock.unlock()
        instance?.enqueueIncomingUrl(url, openInPlace: openInPlace)
    }

    /// Hooks Tao's AppDelegate and TaoSceneDelegate URL-opening methods once so cold-launch
    /// (`scene:willConnectToSession:options:`) and warm-launch (`application:openURL:options:` /
    /// `scene:openURLContexts:`) file URLs preserve their live security-scoped NSURL and
    /// `openInPlace` flag before Tao strips them down to URL strings.
    private static func installOpenUrlHooksIfNeeded() {
        hookLock.lock()
        defer { hookLock.unlock() }

        if !hookedAppDelegate,
           let appDelegateClass: AnyClass = NSClassFromString("AppDelegate") {
            let selector = #selector(UIApplicationDelegate.application(_:open:options:))
            if let method = class_getInstanceMethod(appDelegateClass, selector) {
                typealias OrigImp = @convention(c) (AnyObject, Selector, UIApplication, NSURL, NSDictionary?) -> Bool
                let origImp = method_getImplementation(method)
                let origFn = unsafeBitCast(origImp, to: OrigImp.self)
                let block: @convention(block) (AnyObject, UIApplication, NSURL, NSDictionary?) -> Bool = {
                    target, app, nsUrl, options in
                    let url = nsUrl as URL
                    let key = UIApplication.OpenURLOptionsKey.openInPlace.rawValue
                    let openInPlace = (options?[key] as? NSNumber)?.boolValue
                        ?? (options?[key] as? Bool)
                        ?? false
                    IeumFilePlugin.receiveDelegateUrl(url, openInPlace: openInPlace)
                    return origFn(target, selector, app, nsUrl, options)
                }
                method_setImplementation(method, imp_implementationWithBlock(block))
                hookedAppDelegate = true
            }
            if !hookedAppShortcut {
                let selector = #selector(UIApplicationDelegate.application(_:performActionFor:completionHandler:))
                if let method = class_getInstanceMethod(appDelegateClass, selector) {
                    typealias OrigImp = @convention(c) (AnyObject, Selector, UIApplication, UIApplicationShortcutItem, @escaping (Bool) -> Void) -> Void
                    let origImp = method_getImplementation(method)
                    let origFn = unsafeBitCast(origImp, to: OrigImp.self)
                    let block: @convention(block) (AnyObject, UIApplication, UIApplicationShortcutItem, @escaping (Bool) -> Void) -> Void = {
                        target, app, item, completion in
                        if IeumFilePlugin.receiveShortcutItem(item) {
                            completion(true)
                            return
                        }
                        origFn(target, selector, app, item, completion)
                    }
                    method_setImplementation(method, imp_implementationWithBlock(block))
                } else {
                    let block: @convention(block) (AnyObject, UIApplication, UIApplicationShortcutItem, @escaping (Bool) -> Void) -> Void = {
                        _, _, item, completion in
                        completion(IeumFilePlugin.receiveShortcutItem(item))
                    }
                    class_addMethod(appDelegateClass, selector, imp_implementationWithBlock(block), "v@:@@@")
                }
                hookedAppShortcut = true
            }
        }

        if let sceneDelegateClass: AnyClass = NSClassFromString("TaoSceneDelegate") {
            if !hookedSceneConnect {
                let selector = #selector(UISceneDelegate.scene(_:willConnectTo:options:))
                if let method = class_getInstanceMethod(sceneDelegateClass, selector) {
                    typealias OrigImp = @convention(c) (AnyObject, Selector, UIScene, UISceneSession, UIScene.ConnectionOptions) -> Void
                    let origImp = method_getImplementation(method)
                    let origFn = unsafeBitCast(origImp, to: OrigImp.self)
                    let block: @convention(block) (AnyObject, UIScene, UISceneSession, UIScene.ConnectionOptions) -> Void = {
                        target, scene, session, connectionOptions in
                        for context in connectionOptions.urlContexts {
                            IeumFilePlugin.receiveDelegateUrl(context.url, openInPlace: context.options.openInPlace)
                        }
                        if let shortcut = connectionOptions.shortcutItem {
                            IeumFilePlugin.receiveShortcutItem(shortcut)
                        }
                        origFn(target, selector, scene, session, connectionOptions)
                    }
                    method_setImplementation(method, imp_implementationWithBlock(block))
                    hookedSceneConnect = true
                }
            }

            if !hookedSceneOpen {
                let selector = #selector(UISceneDelegate.scene(_:openURLContexts:))
                if let method = class_getInstanceMethod(sceneDelegateClass, selector) {
                    typealias OrigImp = @convention(c) (AnyObject, Selector, UIScene, NSSet) -> Void
                    let origImp = method_getImplementation(method)
                    let origFn = unsafeBitCast(origImp, to: OrigImp.self)
                    let block: @convention(block) (AnyObject, UIScene, NSSet) -> Void = {
                        target, scene, urlContexts in
                        for item in urlContexts {
                            if let context = item as? UIOpenURLContext {
                                IeumFilePlugin.receiveDelegateUrl(context.url, openInPlace: context.options.openInPlace)
                            }
                        }
                        origFn(target, selector, scene, urlContexts)
                    }
                    method_setImplementation(method, imp_implementationWithBlock(block))
                    hookedSceneOpen = true
                }
            }

            if !hookedSceneShortcut {
                let selector = #selector(UIWindowSceneDelegate.windowScene(_:performActionFor:completionHandler:))
                if let method = class_getInstanceMethod(sceneDelegateClass, selector) {
                    typealias OrigImp = @convention(c) (AnyObject, Selector, UIWindowScene, UIApplicationShortcutItem, @escaping (Bool) -> Void) -> Void
                    let origImp = method_getImplementation(method)
                    let origFn = unsafeBitCast(origImp, to: OrigImp.self)
                    let block: @convention(block) (AnyObject, UIWindowScene, UIApplicationShortcutItem, @escaping (Bool) -> Void) -> Void = {
                        target, windowScene, item, completion in
                        if IeumFilePlugin.receiveShortcutItem(item) {
                            completion(true)
                            return
                        }
                        origFn(target, selector, windowScene, item, completion)
                    }
                    method_setImplementation(method, imp_implementationWithBlock(block))
                } else {
                    let block: @convention(block) (AnyObject, UIWindowScene, UIApplicationShortcutItem, @escaping (Bool) -> Void) -> Void = {
                        _, _, item, completion in
                        completion(IeumFilePlugin.receiveShortcutItem(item))
                    }
                    class_addMethod(sceneDelegateClass, selector, imp_implementationWithBlock(block), "v@:@@@")
                }
                hookedSceneShortcut = true
            }
        }
    }

    private func pinWebViewScrollToTop(_ webview: WKWebView) {
        let scrollView = webview.scrollView
        guard scrollView.zoomScale <= 1.01 else { return }
        guard !isPinningScrollOffset else { return }
        isPinningScrollOffset = true
        defer { isPinningScrollOffset = false }
        scrollView.layer.removeAnimation(forKey: "bounds")
        if scrollView.contentInset.top != 0 {
            var inset = scrollView.contentInset
            inset.top = 0
            scrollView.contentInset = inset
        }
        if scrollView.contentOffset != .zero {
            scrollView.setContentOffset(.zero, animated: false)
        }
    }

    private func schedulePinWebViewScroll(_ webview: WKWebView) {
        pinWebViewScrollToTop(webview)
        DispatchQueue.main.async { [weak self, weak webview] in
            guard let self, let webview else { return }
            self.pinWebViewScrollToTop(webview)
        }
        for delay in [0.08, 0.28] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self, weak webview] in
                guard let self, let webview else { return }
                self.pinWebViewScrollToTop(webview)
            }
        }
    }

    /// Pins the root WKWebView scroll view so iOS keyboard focus does not scroll the
    /// fixed app header into the status bar or Dynamic Island; inner CSS containers scroll instead.
    @objc public override func load(webview: WKWebView) {
        super.load(webview: webview)
        // Has to happen now, before the first layout: WebKit before iOS 26.4 (bug 302696) does not
        // size the page again when this changes later, so the page stayed shorter than the window
        // by the safe areas and left a blank strip at the bottom until the window was resized.
        webview.scrollView.contentInsetAdjustmentBehavior = .never
        Self.installOpenUrlHooksIfNeeded()
        self.activeWebView = webview
        self.applyAppTheme(self.appTheme)
        DispatchQueue.main.async { [weak self, weak webview] in
            guard let self, let webview else { return }
            self.inputAccessMonitor.start(webview)
            let scrollView = webview.scrollView
            scrollView.isScrollEnabled = false
            scrollView.bounces = false
            self.pinWebViewScrollToTop(webview)
            self.scrollOffsetObservation = scrollView.observe(\.contentOffset, options: [.new]) { [weak self, weak webview] view, _ in
                guard let self, let webview, view.zoomScale <= 1.01, view.contentOffset != .zero else { return }
                self.pinWebViewScrollToTop(webview)
                DispatchQueue.main.async { [weak self, weak webview] in
                    guard let self, let webview else { return }
                    self.pinWebViewScrollToTop(webview)
                }
            }
            for observer in self.keyboardObservers {
                NotificationCenter.default.removeObserver(observer)
            }
            self.keyboardObservers.removeAll()
            let kbEvents: [Notification.Name] = [
                UIResponder.keyboardWillShowNotification,
                UIResponder.keyboardDidShowNotification,
                UIResponder.keyboardWillChangeFrameNotification,
                UIResponder.keyboardDidChangeFrameNotification,
                UIResponder.keyboardWillHideNotification
            ]
            for name in kbEvents {
                let token = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self, weak webview] _ in
                    guard let self, let webview else { return }
                    self.schedulePinWebViewScroll(webview)
                }
                self.keyboardObservers.append(token)
            }
            // Announce any cold-launch incoming document or quick action while the initial page boots.
            for delay in [0.0, 0.15, 0.4, 1.5] {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self, weak webview] in
                    guard let self, let webview else { return }
                    self.announcePendingDocument(webview)
                    self.announcePendingShortcut(webview)
                }
            }
        }
    }

    private func announcePendingDocument(_ webview: WKWebView) {
        lock.lock()
        let name = (pendingOpenUrls.first?["name"] as? String) ?? ""
        lock.unlock()
        guard !name.isEmpty,
              let data = try? JSONEncoder().encode(name),
              let rawQuoted = String(data: data, encoding: .utf8) else {
            return
        }
        let quoted = rawQuoted
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        let js = "window.__ieumIncomingPending=\(quoted);window.dispatchEvent(new CustomEvent('ieum:incoming-pending'));"
        webview.evaluateJavaScript(js, completionHandler: nil)
    }

    private func enqueueScanShortcut() {
        lock.lock()
        pendingScanShortcutSeq += 1
        lock.unlock()
        DispatchQueue.main.async { [weak self] in
            guard let self, let webview = self.activeWebView else { return }
            self.announcePendingShortcut(webview)
        }
    }

    private func announcePendingShortcut(_ webview: WKWebView) {
        lock.lock()
        let seq = pendingScanShortcutSeq
        lock.unlock()
        guard seq > 0 else { return }
        let js = "window.__ieumPendingShortcut={action:'scan',seq:\(seq)};window.dispatchEvent(new CustomEvent('ieum:shortcut',{detail:{action:'scan',seq:\(seq)}}));"
        webview.evaluateJavaScript(js, completionHandler: nil)
    }

    private func notifyIncomingDocument() {
        DispatchQueue.main.async { [weak self] in
            guard let self, let webview = self.activeWebView else { return }
            self.announcePendingDocument(webview)
            webview.evaluateJavaScript(
                "window.dispatchEvent(new CustomEvent('ieum:incoming-document'));",
                completionHandler: nil
            )
        }
    }

    private func copyIncomingToCache(_ url: URL) -> URL? {
        guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return nil
        }
        let dir = caches
            .appendingPathComponent("ieum-tmp", isDirectory: true)
            .appendingPathComponent("home", isDirectory: true)
            .appendingPathComponent("incoming", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        let dest = dir.appendingPathComponent(safeFileName(url.lastPathComponent))
        var coordinatorError: NSError?
        var copyError: Error?
        NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordinatorError) { coordinatedUrl in
            do {
                _ = try self.streamCoordinatedFile(from: coordinatedUrl, to: dest, maxBytes: nil)
            } catch {
                copyError = error
            }
        }
        if coordinatorError != nil || copyError != nil {
            try? FileManager.default.removeItem(at: dir)
            return nil
        }
        return dest
    }

    private func copyWhileScoped(_ url: URL, completion: @escaping (URL?) -> Void) {
        // Retain access on the original URL before returning to UIKit.
        let accessed = url.startAccessingSecurityScopedResource()
        DispatchQueue.global(qos: .userInitiated).async {
            let copied = self.copyIncomingToCache(url)
            if accessed { url.stopAccessingSecurityScopedResource() }
            completion(copied)
        }
    }

    @discardableResult
    public func enqueueIncomingUrl(_ url: URL, openInPlace: Bool) -> Bool {
        guard url.isFileURL else { return false }
        let standardizedPath = url.standardizedFileURL.resolvingSymlinksInPath().path
        let now = Date().timeIntervalSinceReferenceDate
        lock.lock()
        recentlyEnqueuedPaths = recentlyEnqueuedPaths.filter { now - $0.value < Self.dedupWindowSeconds }
        if let prev = recentlyEnqueuedPaths[standardizedPath], now - prev < Self.dedupWindowSeconds {
            lock.unlock()
            return false
        }
        recentlyEnqueuedPaths[standardizedPath] = now
        lock.unlock()

        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed { url.stopAccessingSecurityScopedResource() }
        }
        let bookmark = try? url.bookmarkData(
            options: [],
            includingResourceValuesForKeys: nil,
            relativeTo: nil
        )
        let values = try? url.resourceValues(forKeys: [.isWritableKey])
        let isWritable = values?.isWritable ?? true
        let uriToken: String
        let writable: Bool
        let ephemeral: Bool
        if let bookmark {
            let encoded = bookmark.base64EncodedString()
            rememberLiveUrl(url, for: encoded)
            uriToken = encoded
            writable = openInPlace && isWritable
            ephemeral = !openInPlace
        } else if accessed, !isInsideAppTemp(url) {
            copyWhileScoped(url) { copied in
                self.appendPendingOpen(
                    uri: copied?.absoluteString ?? url.absoluteString,
                    name: url.lastPathComponent,
                    writable: false,
                    ephemeral: true
                )
            }
            return true
        } else {
            uriToken = url.absoluteString
            writable = false
            ephemeral = true
        }
        appendPendingOpen(uri: uriToken, name: url.lastPathComponent, writable: writable, ephemeral: ephemeral)
        return true
    }

    private func appendPendingOpen(uri: String, name: String, writable: Bool, ephemeral: Bool) {
        let entry: [String: Any] = [
            "uri": uri,
            "name": name,
            "writable": writable,
            "ephemeral": ephemeral
        ]
        lock.lock()
        pendingOpenUrls.append(entry)
        lock.unlock()
        notifyIncomingDocument()
    }

    /// Fallback entry point invoked from Rust `RunEvent::Opened` when a file URL arrives
    /// without going through the ObjC delegate hooks. Duplicate paths are skipped automatically.
    @objc public func enqueueIncomingUrlCommand(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(EnqueueUrlArgs.self)
        guard let url = URL(string: args.url), url.isFileURL else {
            invoke.resolve(["queued": false])
            return
        }
        let queued = enqueueIncomingUrl(url, openInPlace: args.openInPlace)
        invoke.resolve(["queued": queued])
    }

    @objc public func takePendingOpenIntent(_ invoke: Invoke) {
        lock.lock()
        let next = pendingOpenUrls.isEmpty ? nil : pendingOpenUrls.removeFirst()
        lock.unlock()
        if let next {
            // The Rust side reads the picked file itself, not a wrapper object.
            let payload: JsonObject = next
            invoke.resolve(payload)
        } else {
            invoke.resolve([:])
        }
    }

    /// Received batches (several files or pictures) are Android-only in the first release.
    @objc public func takePendingIncomingBatch(_ invoke: Invoke) {
        invoke.resolve([:])
    }

    @objc public func openPersistentUri(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(ReadUriArgs.self)
        guard let location = resolveScoped(args.uri) else {
            invoke.reject("PERMISSION_DENIED: invalid bookmark or URL")
            return
        }
        defer { location.stop() }
        let path = location.url.path
        let values = try? location.url.resourceValues(forKeys: [
            .isReadableKey,
            .isWritableKey,
            .isUbiquitousItemKey,
            .ubiquitousItemDownloadingStatusKey
        ])
        let isCloudItem = (values?.isUbiquitousItem == true)
            || FileManager.default.fileExists(atPath: ubiquitousPlaceholderUrl(for: location.url).path)
        let readable = FileManager.default.isReadableFile(atPath: path)
            || (values?.isReadable == true)
            || isCloudItem
        guard readable else {
            invoke.reject("PERMISSION_DENIED: document is not readable")
            return
        }
        let writable: Bool
        if let resourceWritable = values?.isWritable {
            writable = resourceWritable
        } else if isCloudItem {
            writable = FileManager.default.isWritableFile(
                atPath: location.url.deletingLastPathComponent().path
            )
        } else {
            writable = FileManager.default.isWritableFile(atPath: path)
        }
        invoke.resolve([
            "uri": location.token,
            "name": location.url.lastPathComponent,
            "writable": writable,
            "ephemeral": false
        ])
    }

    /// A file URL inside the app's Caches or tmp directory, or nil for any other path.
    private func appLocalFile(_ path: String) -> URL? {
        AppLocalPath.file(path, inside: [
            FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
            FileManager.default.temporaryDirectory
        ].compactMap { $0 })
    }

    /// A file that a document may be copied into or written from: in Caches or tmp, or a voice note's.
    private func documentFile(_ path: String) -> URL? {
        if let file = appLocalFile(path) { return file }
        guard let support = FileManager.default.urls(
            for: .applicationSupportDirectory, in: .userDomainMask
        ).first, let bundle = Bundle.main.bundleIdentifier else { return nil }
        // The place `app_data_dir()` names in Rust.
        return AppLocalPath.noteCopy(path, data: support.appendingPathComponent(bundle, isDirectory: true))
    }

    /// Copies a document or its bounded prefix into a local file (replaced if it exists).
    /// Runs on a background queue so `NSFileCoordinator` can materialize iCloud Drive /
    /// FileProvider items without blocking the plugin dispatch thread.
    @objc public func copyUriToFile(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(UriPathArgs.self)
        guard let dest = documentFile(args.path) else {
            invoke.reject("INVALID_ARGUMENT: the copy must go into the app's own directories")
            return
        }
        copies.begin(args.path)
        DispatchQueue.global(qos: .userInitiated).async {
            defer { self.copies.end(args.path) }
            guard let location = self.resolveScoped(args.uri) else {
                invoke.reject("PERMISSION_DENIED: invalid bookmark or URL")
                return
            }
            defer { location.stop() }
            var coordinatorError: NSError?
            var copyError: Error?
            var copiedSize: Int64 = 0
            NSFileCoordinator().coordinate(readingItemAt: location.url, options: [], error: &coordinatorError) { coordinatedUrl in
                do {
                    copiedSize = try self.streamCoordinatedFile(
                        from: coordinatedUrl,
                        to: dest,
                        maxBytes: args.maxBytes,
                        keepFree: args.keepFree,
                        copy: args.path
                    )
                } catch {
                    copyError = error
                }
            }
            if let err = coordinatorError ?? copyError {
                try? FileManager.default.removeItem(at: dest)
                if let end = err as? CopyEnd {
                    invoke.reject(end.rawValue)
                    return
                }
                let prefix = self.isPermissionOrMissingError(err) ? "PERMISSION_DENIED" : "IO_ERROR"
                let ns = err as NSError
                NSLog("[IeumFilePlugin] copyUriToFile failed domain=%@ code=%ld", ns.domain, ns.code)
                invoke.reject("\(prefix): \(err.localizedDescription)")
                return
            }
            invoke.resolve(["size": copiedSize])
        }
    }

    /// Ends a `copyUriToFile` into this path at its next chunk; nothing of it is left then. A copy that
    /// waits for a cloud ends when the first of the file comes. One that is still to begin there ends when
    /// it begins, if that is soon (`RunningCopies.waitsFor`). No copy there is no error.
    @objc public func stopCopy(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(StopCopyArgs.self)
        copies.stop(args.path)
        invoke.resolve()
    }

    private static func freeSpace(at url: URL) -> Int64 {
        #if IEUM_VOICE
        let folder = url.deletingLastPathComponent().path
        let values = try? FileManager.default.attributesOfFileSystem(forPath: folder)
        // One that does not say how much is left does not end the copy; the write would fail.
        return (values?[.systemFreeSize] as? NSNumber)?.int64Value ?? .max
        #else
        // Only voice notes ask for it. Apple wants a reason from every app that could read this, and
        // the other builds give none (`voice-privacy-fragment.xcprivacy`).
        return .max
        #endif
    }

    /// Writes a local file over a document. Uses atomic replacement inside linked folders (where
    /// the folder's security scope covers sibling temp files), and direct coordinated writes for
    /// single-file security-scoped URLs where iOS denies creating temp files in the parent folder.
    @objc public func writeUriFromFile(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(UriPathArgs.self)
        guard let src = documentFile(args.path) else {
            invoke.reject("INVALID_ARGUMENT: the source must be in the app's own directories")
            return
        }
        guard let location = resolveScoped(args.uri) else {
            invoke.reject("INVALID_ARGUMENT: invalid bookmark or URL")
            return
        }
        defer { location.stop() }
        let data: Data
        do {
            data = try Data(contentsOf: src, options: .mappedIfSafe)
        } catch {
            invoke.reject("INTERNAL_ERROR: \(error.localizedDescription)")
            return
        }
        let hasFolderScope = location.treeBookmark != nil
        let coordOptions: NSFileCoordinator.WritingOptions = hasFolderScope ? .forReplacing : []
        let writeOptions: Data.WritingOptions = hasFolderScope ? .atomic : []
        var coordinatorError: NSError?
        var writeError: Error?
        NSFileCoordinator().coordinate(writingItemAt: location.url, options: coordOptions, error: &coordinatorError) { coordinatedUrl in
            do {
                try data.write(to: coordinatedUrl, options: writeOptions)
            } catch {
                writeError = error
            }
        }
        if let err = coordinatorError ?? writeError {
            let ns = err as NSError
            NSLog("[IeumFilePlugin] writeUriFromFile failed domain=%@ code=%ld folderScope=%d accessed=%d", ns.domain, ns.code, hasFolderScope ? 1 : 0, location.accessed ? 1 : 0)
            invoke.reject("READ_ONLY_URI: \(err.localizedDescription)")
            return
        }
        invoke.resolve(["size": data.count])
    }

    /// Shares one file the Rust side wrote into the share-out directory.
    @objc public func shareFileFromPath(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(SharePathArgs.self)
        guard let file = appLocalFile(args.path), FileManager.default.fileExists(atPath: file.path) else {
            invoke.reject("INVALID_ARGUMENT: nothing to share at this location")
            return
        }
        presentShareSheet(items: [file], invoke: invoke)
    }

    /// Restricts staged print paths to `<caches>/ieum-tmp/print/` so arbitrary cache files cannot be deleted.
    private func appPrintFile(_ raw: String) -> URL? {
        guard let candidate = appLocalFile(raw) else { return nil }
        guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return nil
        }
        let printRoot = caches
            .appendingPathComponent("ieum-tmp", isDirectory: true)
            .appendingPathComponent("print", isDirectory: true)
            .resolvingSymlinksInPath()
            .standardizedFileURL
        let resolved = candidate.resolvingSymlinksInPath().standardizedFileURL
        let prefix = printRoot.path.hasSuffix("/") ? printRoot.path : printRoot.path + "/"
        return resolved.path.hasPrefix(prefix) ? resolved : nil
    }

    /// Opens the iOS print sheet for a staged PDF file and deletes the temp file when finished.
    @objc public func printPdfFromPath(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(PrintPathArgs.self)
        guard let file = appPrintFile(args.path), FileManager.default.fileExists(atPath: file.path) else {
            invoke.reject("INVALID_ARGUMENT: nothing to print under the print cache folder")
            return
        }
        guard UIPrintInteractionController.canPrint(file) else {
            try? FileManager.default.removeItem(at: file)
            invoke.reject("INTERNAL_ERROR: this PDF cannot be printed")
            return
        }
        let jobName = args.jobName.trimmingCharacters(in: .whitespacesAndNewlines)
        DispatchQueue.main.async {
            let controller = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = jobName.isEmpty ? file.lastPathComponent : jobName
            controller.printInfo = info
            controller.printingItem = file
            let handler: UIPrintInteractionController.CompletionHandler = { _, completed, error in
                try? FileManager.default.removeItem(at: file)
                if let error {
                    invoke.reject("INTERNAL_ERROR: \(error.localizedDescription)")
                } else if !completed {
                    invoke.reject("USER_CANCELLED: user cancelled print")
                } else {
                    invoke.resolve(["ok": true])
                }
            }
            let presented: Bool
            if UIDevice.current.userInterfaceIdiom == .pad, let view = self.manager.viewController?.view {
                let rect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                presented = controller.present(from: rect, in: view, animated: true, completionHandler: handler)
            } else {
                presented = controller.present(animated: true, completionHandler: handler)
            }
            if !presented {
                try? FileManager.default.removeItem(at: file)
                invoke.reject("INTERNAL_ERROR: print dialog could not be presented")
            }
        }
    }

    /// Renders page 0 of a cached PDF into a white-backed PNG thumbnail via PDFKit.
    @objc public func renderPdfThumbnail(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(RenderPdfThumbArgs.self)
        guard let srcUrl = appLocalFile(args.srcPath),
              FileManager.default.fileExists(atPath: srcUrl.path),
              let destUrl = appLocalFile(args.destPath) else {
            invoke.reject("INVALID_ARGUMENT: paths must stay inside app cache directories")
            return
        }
        let maxPx = max(64, min(1024, args.maxPx))
        DispatchQueue.global(qos: .utility).async {
            guard let doc = PDFDocument(url: srcUrl),
                  !doc.isLocked,
                  doc.pageCount > 0,
                  let page = doc.page(at: 0) else {
                invoke.resolve(["rendered": false])
                return
            }
            let bounds = page.bounds(for: .mediaBox)
            let pw = max(bounds.width, 1)
            let ph = max(bounds.height, 1)
            let scale = CGFloat(maxPx) / max(pw, ph)
            let outSize = CGSize(
                width: max(1, min(1024, (pw * scale).rounded())),
                height: max(1, min(1024, (ph * scale).rounded()))
            )
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            let image = UIGraphicsImageRenderer(size: outSize, format: format).image { ctx in
                UIColor.white.setFill()
                ctx.fill(CGRect(origin: .zero, size: outSize))
                let thumb = page.thumbnail(of: outSize, for: .mediaBox)
                thumb.draw(in: CGRect(origin: .zero, size: outSize))
            }
            guard let png = image.pngData() else {
                invoke.resolve(["rendered": false])
                return
            }
            do {
                try FileManager.default.createDirectory(
                    at: destUrl.deletingLastPathComponent(),
                    withIntermediateDirectories: true
                )
                try png.write(to: destUrl, options: .atomic)
                invoke.resolve(["rendered": true])
            } catch {
                invoke.resolve(["rendered": false])
            }
        }
    }

    @objc public func pickOpenFile(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(PickOpenArgs.self)
        var types: [UTType] = []
        var fallbackAll = false
        for raw in args.exts {
            let ext = raw.trimmingCharacters(in: CharacterSet(charactersIn: ". \t")).lowercased()
            if ext.isEmpty { continue }
            if let ut = UTType(filenameExtension: ext) {
                if !types.contains(ut) { types.append(ut) }
            } else {
                fallbackAll = true
            }
        }
        let contentTypes: [UTType] = (types.isEmpty || fallbackAll) ? [.item] : types

        DispatchQueue.main.async {
            guard let presenter = self.manager.viewController else {
                invoke.reject("INTERNAL_ERROR: missing presenter")
                return
            }
            let picker = UIDocumentPickerViewController(
                forOpeningContentTypes: contentTypes,
                asCopy: false
            )
            picker.allowsMultipleSelection = false
            let delegate = DocumentPickerDelegate { [weak self] url in
                guard let self else {
                    invoke.reject("INTERNAL_ERROR: missing file plugin")
                    return
                }
                self.activePickerDelegate = nil
                guard let url else {
                    invoke.reject("USER_CANCELLED: user cancelled document picker")
                    return
                }
                let accessed = url.startAccessingSecurityScopedResource()
                defer {
                    if accessed { url.stopAccessingSecurityScopedResource() }
                }
                let bookmark = try? url.bookmarkData(
                    options: [],
                    includingResourceValuesForKeys: nil,
                    relativeTo: nil
                )
                if let bookmark {
                    let token = bookmark.base64EncodedString()
                    let values = try? url.resourceValues(forKeys: [.isWritableKey])
                    self.rememberLiveUrl(url, for: token)
                    invoke.resolve([
                        "uri": token,
                        "name": url.lastPathComponent,
                        "writable": values?.isWritable ?? true,
                        "ephemeral": false
                    ])
                    return
                }

                let resolveLocalCopy: (URL?) -> Void = { local in
                    guard let local else {
                        invoke.reject("PERMISSION_DENIED: could not read the selected document")
                        return
                    }
                    invoke.resolve([
                        "uri": local.absoluteString,
                        "name": url.lastPathComponent,
                        "writable": false,
                        "ephemeral": true
                    ])
                }
                if self.isInsideAppTemp(url) {
                    resolveLocalCopy(url)
                } else {
                    self.copyWhileScoped(url, completion: resolveLocalCopy)
                }
            }
            self.activePickerDelegate = delegate
            picker.delegate = delegate
            presenter.present(picker, animated: true)
        }
    }

    @objc public func createSaveFile(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(CreateSaveArgs.self)
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("ieum-save-export", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        let placeholder = tempDir.appendingPathComponent(safeFileName(args.suggestedName))
        do {
            try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
            try Data().write(to: placeholder, options: .atomic)
        } catch {
            try? FileManager.default.removeItem(at: tempDir)
            invoke.reject("IO_ERROR: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async {
            guard let presenter = self.manager.viewController else {
                try? FileManager.default.removeItem(at: tempDir)
                invoke.reject("INTERNAL_ERROR: missing presenter")
                return
            }
            // Move the placeholder (asCopy: false) so iOS grants persistent security-scoped
            // read/write access to the chosen destination URL for bookmarkData and writeUriFromFile.
            let picker = UIDocumentPickerViewController(forExporting: [placeholder], asCopy: false)
            let delegate = DocumentPickerDelegate { [weak self] url in
                self?.activePickerDelegate = nil
                try? FileManager.default.removeItem(at: tempDir)
                guard let url else {
                    invoke.reject("USER_CANCELLED: user cancelled save picker")
                    return
                }
                let accessed = url.startAccessingSecurityScopedResource()
                defer {
                    if accessed { url.stopAccessingSecurityScopedResource() }
                }
                do {
                    let bookmark = try url.bookmarkData(
                        options: [],
                        includingResourceValuesForKeys: nil,
                        relativeTo: nil
                    )
                    let token = bookmark.base64EncodedString()
                    self?.rememberLiveUrl(url, for: token)
                    invoke.resolve([
                        "uri": token,
                        "name": url.lastPathComponent,
                        "writable": true,
                        "ephemeral": false
                    ])
                } catch {
                    let ns = error as NSError
                    NSLog("[IeumFilePlugin] createSaveFile bookmark failed domain=%@ code=%ld accessed=%d", ns.domain, ns.code, accessed ? 1 : 0)
                    invoke.reject("PERMISSION_DENIED: \(error.localizedDescription)")
                }
            }
            self.activePickerDelegate = delegate
            picker.delegate = delegate
            presenter.present(picker, animated: true)
        }
    }

    @objc public func pickFolder(_ invoke: Invoke) {
        DispatchQueue.main.async {
            guard let presenter = self.manager.viewController else {
                invoke.reject("INTERNAL_ERROR: missing presenter")
                return
            }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
            picker.allowsMultipleSelection = false
            let delegate = DocumentPickerDelegate { [weak self] url in
                self?.activePickerDelegate = nil
                guard let url else {
                    invoke.reject("USER_CANCELLED: user cancelled folder picker")
                    return
                }
                let accessed = url.startAccessingSecurityScopedResource()
                defer {
                    if accessed { url.stopAccessingSecurityScopedResource() }
                }
                do {
                    let bookmark = try url.bookmarkData(
                        options: [],
                        includingResourceValuesForKeys: nil,
                        relativeTo: nil
                    )
                    let token = bookmark.base64EncodedString()
                    self?.rememberLiveUrl(url, for: token)
                    invoke.resolve([
                        "uri": token,
                        "name": url.lastPathComponent
                    ])
                } catch {
                    invoke.reject("PERMISSION_DENIED: \(error.localizedDescription)")
                }
            }
            self.activePickerDelegate = delegate
            picker.delegate = delegate
            presenter.present(picker, animated: true)
        }
    }

    /// The bookmark lives only in the app's own storage; dropping it there (plus any
    /// cached stale-bookmark refresh mapping) is enough.
    @objc public func releaseFolder(_ invoke: Invoke) {
        if let args = try? invoke.parseArgs(ReadUriArgs.self) {
            forgetRefreshedBookmark(for: args.uri)
        }
        invoke.resolve(["ok": true])
    }

    @objc public func checkFolderGrant(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(ReadUriArgs.self)
        guard let resolved = resolveBookmark(args.uri) else {
            invoke.resolve(["state": "missing"])
            return
        }
        let root = resolved.url
        let accessed = root.startAccessingSecurityScopedResource()
        defer {
            if accessed { root.stopAccessingSecurityScopedResource() }
        }
        if !accessed {
            invoke.resolve(["state": "revoked"])
            return
        }
        var isDir: ObjCBool = false
        let exists = FileManager.default.fileExists(atPath: root.path, isDirectory: &isDir)
        var payload: JsonObject = ["state": exists && isDir.boolValue ? "alive" : "missing"]
        if exists && isDir.boolValue && resolved.refreshed {
            payload["refreshedUri"] = resolved.bookmark
        }
        invoke.resolve(payload)
    }

    @objc public func listFolder(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(FolderListArgs.self)
        guard let resolved = resolveBookmark(args.uri) else {
            invoke.reject("PERMISSION_DENIED: folder missing")
            return
        }
        let root = resolved.url
        let activeBookmark = resolved.bookmark
        let accessed = root.startAccessingSecurityScopedResource()
        defer {
            if accessed { root.stopAccessingSecurityScopedResource() }
        }
        if !accessed {
            invoke.reject("PERMISSION_DENIED: folder grant lost")
            return
        }
        var dir = root
        for name in args.subPath {
            guard isValidName(name) else {
                invoke.reject("NOT_FOUND: invalid sub folder name")
                return
            }
            dir = dir.appendingPathComponent(name, isDirectory: true)
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: dir.path, isDirectory: &isDir), isDir.boolValue else {
                invoke.reject("NOT_FOUND: sub folder missing")
                return
            }
        }
        let keys: [URLResourceKey] = [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey]
        let contents: [URL]
        do {
            contents = try FileManager.default.contentsOfDirectory(
                at: dir,
                includingPropertiesForKeys: keys,
                options: [.skipsHiddenFiles]
            )
        } catch {
            invoke.reject("PERMISSION_DENIED: \(error.localizedDescription)")
            return
        }
        var entries: [[String: Any]] = []
        for item in contents {
            let values = try? item.resourceValues(forKeys: Set(keys))
            let isDir = values?.isDirectory ?? false
            let name = item.lastPathComponent
            let relative = (args.subPath + [name]).joined(separator: "/")
            var entry: [String: Any] = [
                "uri": treeToken(bookmark: activeBookmark, relativePath: relative),
                "name": name,
                "isDir": isDir
            ]
            if !isDir {
                if let mime = UTType(filenameExtension: item.pathExtension)?.preferredMIMEType {
                    entry["mime"] = mime
                }
                if let size = values?.fileSize {
                    entry["sizeBytes"] = size
                }
            }
            if let modified = values?.contentModificationDate {
                entry["modifiedMs"] = Int64(modified.timeIntervalSince1970 * 1000)
            }
            entries.append(entry)
        }
        invoke.resolve(["entries": entries])
    }

    /// Recursively walks a linked folder inside a single security-scoped access window.
    /// Skips hidden files, packages, symlinks, and reports non-downloaded iCloud items as
    /// `cloudOnly: true` without triggering background downloads.
    @objc public func walkFolderTree(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(WalkFolderTreeArgs.self)
        DispatchQueue.global(qos: .userInitiated).async {
            guard let resolved = self.resolveBookmark(args.uri) else {
                invoke.reject("PERMISSION_DENIED: folder missing")
                return
            }
            let root = resolved.url
            let activeBookmark = resolved.bookmark
            let accessed = root.startAccessingSecurityScopedResource()
            defer {
                if accessed { root.stopAccessingSecurityScopedResource() }
            }
            if !accessed {
                invoke.reject("PERMISSION_DENIED: folder grant lost")
                return
            }
            var startDir = root
            for name in args.subPath {
                guard self.isValidName(name) else {
                    invoke.reject("NOT_FOUND: invalid sub folder name")
                    return
                }
                startDir = startDir.appendingPathComponent(name, isDirectory: true)
                var isDir: ObjCBool = false
                guard FileManager.default.fileExists(atPath: startDir.path, isDirectory: &isDir), isDir.boolValue else {
                    invoke.reject("NOT_FOUND: sub folder missing")
                    return
                }
            }

            let wantedExts = Set(
                args.exts
                    .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: ". \t")).lowercased() }
                    .filter { !$0.isEmpty }
            )
            let resourceKeys: [URLResourceKey] = [
                .isDirectoryKey,
                .isSymbolicLinkKey,
                .fileSizeKey,
                .contentModificationDateKey,
                .isUbiquitousItemKey,
                .ubiquitousItemDownloadingStatusKey
            ]
            let keySet = Set(resourceKeys)
            let startStdPath = startDir.standardizedFileURL.path
            let startPrefix = startStdPath.hasSuffix("/") ? startStdPath : startStdPath + "/"
            let maxDepth = 64

            guard let enumerator = FileManager.default.enumerator(
                at: startDir,
                includingPropertiesForKeys: resourceKeys,
                options: [.skipsHiddenFiles, .skipsPackageDescendants]
            ) else {
                invoke.reject("PERMISSION_DENIED: unable to enumerate folder")
                return
            }

            var files: [[String: Any]] = []
            while let item = enumerator.nextObject() as? URL {
                autoreleasepool {
                    let values = try? item.resourceValues(forKeys: keySet)
                    if values?.isSymbolicLink == true {
                        enumerator.skipDescendants()
                        return
                    }
                    let itemPath = item.standardizedFileURL.path
                    guard itemPath.hasPrefix(startPrefix) else { return }
                    let relFull = String(itemPath.dropFirst(startPrefix.count))
                    let parts = relFull.split(separator: "/").map(String.init)
                    if parts.isEmpty || parts.contains(where: { $0.hasPrefix(".") }) {
                        if values?.isDirectory == true { enumerator.skipDescendants() }
                        return
                    }
                    if values?.isDirectory == true {
                        if parts.count >= maxDepth {
                            enumerator.skipDescendants()
                        }
                        return
                    }
                    if parts.count > maxDepth + 1 { return }

                    let name = item.lastPathComponent
                    if !wantedExts.isEmpty {
                        let ext = item.pathExtension.lowercased()
                        if ext.isEmpty || name.hasPrefix(".") || !wantedExts.contains(ext) {
                            return
                        }
                    }

                    let relDir = parts.count > 1 ? parts.dropLast().joined(separator: "/") : ""
                    let tokenRel = (args.subPath + parts).joined(separator: "/")
                    let isUbiquitous = values?.isUbiquitousItem ?? false
                    let cloudOnly = isUbiquitous
                        && values?.ubiquitousItemDownloadingStatus == URLUbiquitousItemDownloadingStatus.notDownloaded

                    var entry: [String: Any] = [
                        "uri": self.treeToken(bookmark: activeBookmark, relativePath: tokenRel),
                        "name": name,
                        "relativePath": relDir,
                        "cloudOnly": cloudOnly
                    ]
                    if let size = values?.fileSize {
                        entry["sizeBytes"] = size
                    }
                    if let modified = values?.contentModificationDate {
                        entry["modifiedMs"] = Int64(modified.timeIntervalSince1970 * 1000)
                    }
                    files.append(entry)
                }
            }
            invoke.resolve(["files": files])
        }
    }

    /// Extracts plain text page-by-page from a staged local PDF using PDFKit inside per-page
    /// autoreleasepools so native memory remains flat on large documents.
    @objc public func extractPdfPages(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(PathOnlyArgs.self)
        guard let srcUrl = appLocalFile(args.path), FileManager.default.fileExists(atPath: srcUrl.path) else {
            invoke.reject("INVALID_ARGUMENT: PDF path must stay inside app cache directories")
            return
        }
        DispatchQueue.global(qos: .utility).async {
            guard let doc = PDFDocument(url: srcUrl) else {
                invoke.resolve([
                    "status": "corrupt",
                    "pageCount": 0,
                    "pages": []
                ])
                return
            }
            if doc.isLocked {
                invoke.resolve([
                    "status": "encrypted",
                    "pageCount": doc.pageCount,
                    "pages": []
                ])
                return
            }
            var pages: [[String: Any]] = []
            pages.reserveCapacity(doc.pageCount)
            for idx in 0..<doc.pageCount {
                autoreleasepool {
                    let text = doc.page(at: idx)?.string ?? ""
                    pages.append([
                        "page": idx + 1,
                        "text": text
                    ])
                }
            }
            invoke.resolve([
                "status": "ok",
                "pageCount": doc.pageCount,
                "pages": pages
            ])
        }
    }

    /// Marks a local file or directory inside the app's own storage as excluded from iCloud/iTunes backup.
    @objc public func excludeFromBackup(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(PathOnlyArgs.self)
        let candidate = URL(fileURLWithPath: args.path).standardizedFileURL.resolvingSymlinksInPath()
        let allowedRoots = [
            FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first,
            FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
            FileManager.default.temporaryDirectory
        ].compactMap { $0?.standardizedFileURL.resolvingSymlinksInPath().path }
        guard allowedRoots.contains(where: { candidate.path == $0 || candidate.path.hasPrefix($0 + "/") }) else {
            invoke.reject("INVALID_ARGUMENT: path must stay inside app directories")
            return
        }
        do {
            var target = candidate
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try target.setResourceValues(values)
            invoke.resolve(["ok": true])
        } catch {
            invoke.reject("IO_ERROR: \(error.localizedDescription)")
        }
    }

    @objc public func renameDocument(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(NameArgs.self)
        guard isValidName(args.newName) else {
            invoke.reject("INVALID_ARGUMENT: invalid document name")
            return
        }
        guard let location = resolveHomeDocument(args.uri, invoke: invoke) else { return }
        defer { location.stop() }
        let parent = location.url.deletingLastPathComponent()
        if nameTaken(in: parent, name: args.newName, except: location.url.lastPathComponent) {
            invoke.reject("NAME_TAKEN: name already used in this folder")
            return
        }
        let destination = parent.appendingPathComponent(args.newName)
        var coordinatorError: NSError?
        var moveError: Error?
        let coordinator = NSFileCoordinator()
        coordinator.coordinate(
            writingItemAt: location.url,
            options: .forMoving,
            writingItemAt: destination,
            options: .forReplacing,
            error: &coordinatorError
        ) { source, target in
            do {
                coordinator.item(at: source, willMoveTo: target)
                try FileManager.default.moveItem(at: source, to: target)
                coordinator.item(at: source, didMoveTo: target)
            } catch {
                moveError = error
            }
        }
        if let err = coordinatorError ?? moveError {
            invoke.reject(homeFailure(err))
            return
        }
        invoke.resolve(["uri": siblingToken(location, name: args.newName)])
    }

    @objc public func copyDocument(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(NameArgs.self)
        guard isValidName(args.newName) else {
            invoke.reject("INVALID_ARGUMENT: invalid document name")
            return
        }
        guard let location = resolveHomeDocument(args.uri, invoke: invoke) else { return }
        defer { location.stop() }
        let parent = location.url.deletingLastPathComponent()
        if nameTaken(in: parent, name: args.newName, except: nil) {
            invoke.reject("NAME_TAKEN: name already used in this folder")
            return
        }
        let destination = parent.appendingPathComponent(args.newName)
        var coordinatorError: NSError?
        var copyError: Error?
        NSFileCoordinator().coordinate(
            readingItemAt: location.url,
            options: [],
            writingItemAt: destination,
            options: .forReplacing,
            error: &coordinatorError
        ) { source, target in
            do {
                try FileManager.default.copyItem(at: source, to: target)
            } catch {
                copyError = error
            }
        }
        if let err = coordinatorError ?? copyError {
            invoke.reject(homeFailure(err))
            return
        }
        invoke.resolve(["uri": siblingToken(location, name: args.newName)])
    }

    @objc public func deleteDocument(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(ReadUriArgs.self)
        guard let location = resolveHomeDocument(args.uri, invoke: invoke) else { return }
        defer { location.stop() }
        var coordinatorError: NSError?
        var trashError: Error?
        NSFileCoordinator().coordinate(
            writingItemAt: location.url,
            options: .forDeleting,
            error: &coordinatorError
        ) { target in
            do {
                try FileManager.default.trashItem(at: target, resultingItemURL: nil)
            } catch {
                trashError = error
            }
        }
        if let err = coordinatorError ?? trashError {
            invoke.reject(homeFailure(err))
            return
        }
        invoke.resolve(["ok": true])
    }

    @objc public func shareFiles(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(UrisArgs.self)
        guard !args.uris.isEmpty else {
            invoke.reject("INVALID_ARGUMENT: nothing to share")
            return
        }
        let batchDir = shareTempDirectory().appendingPathComponent(UUID().uuidString, isDirectory: true)
        var items: [URL] = []
        do {
            for (index, raw) in args.uris.enumerated() {
                let dir = batchDir.appendingPathComponent(String(index), isDirectory: true)
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                if raw.hasPrefix("/") {
                    // A received file copied into the app's own storage.
                    let source = URL(fileURLWithPath: raw)
                    guard isInsideAppTemp(source), FileManager.default.fileExists(atPath: source.path) else {
                        invoke.reject("NOT_FOUND: nothing to share at this location")
                        return
                    }
                    let target = dir.appendingPathComponent(safeFileName(source.lastPathComponent))
                    try FileManager.default.copyItem(at: source, to: target)
                    items.append(target)
                    continue
                }
                guard let location = resolveScoped(raw) else {
                    invoke.reject("NOT_FOUND: nothing to share at this location")
                    return
                }
                defer { location.stop() }
                let target = dir.appendingPathComponent(safeFileName(location.url.lastPathComponent))
                var coordinatorError: NSError?
                var copyError: Error?
                NSFileCoordinator().coordinate(readingItemAt: location.url, options: [], error: &coordinatorError) { source in
                    do {
                        _ = try self.streamCoordinatedFile(from: source, to: target, maxBytes: nil)
                    } catch {
                        copyError = error
                    }
                }
                if let err = coordinatorError ?? copyError {
                    throw err
                }
                items.append(target)
            }
        } catch {
            invoke.reject(homeFailure(error))
            return
        }
        presentShareSheet(items: items, invoke: invoke)
    }

    @objc public func setKeepScreenOn(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(KeepScreenOnArgs.self)
        DispatchQueue.main.async {
            ScreenOn.set(args.on, for: "reading")
            invoke.resolve(["ok": true])
        }
    }

    /// Overrides the iOS interface style on window, controller, and WKWebView so explicit
    /// light/dark choices stay locked regardless of the device's Dark Mode setting.
    private func applyAppTheme(_ theme: String) {
        let style: UIUserInterfaceStyle
        switch theme {
        case "light":
            style = .light
        case "dark":
            style = .dark
        default:
            style = .unspecified
        }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.activeWebView?.overrideUserInterfaceStyle = style
            self.manager.viewController?.overrideUserInterfaceStyle = style
            self.manager.viewController?.view.window?.overrideUserInterfaceStyle = style
        }
    }

    @objc public func setAppTheme(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(AppThemeArgs.self)
        let normalized = (args.theme == "light" || args.theme == "dark") ? args.theme : "system"
        self.appTheme = normalized
        self.applyAppTheme(normalized)
        invoke.resolve(["ok": true])
    }

    /// Read-only: is a screen reader on, is an external keyboard attached (a missing key is unknown).
    @objc public func inputAccess(_ invoke: Invoke) {
        DispatchQueue.main.async {
            var payload: JsonObject = ["screenReader": InputAccessMonitor.screenReaderOn()]
            if let attached = InputAccessMonitor.externalKeyboardAttached() {
                payload["hardwareKeyboard"] = attached
            }
            invoke.resolve(payload)
        }
    }

    /// The device's region (two letters), for the App Store lookup the app makes for a newer version.
    @objc public func storeRegion(_ invoke: Invoke) {
        let region: String?
        if #available(iOS 16, *) {
            region = Locale.current.region?.identifier
        } else {
            region = Locale.current.regionCode
        }
        var payload: JsonObject = [:]
        if let region, region.count == 2 {
            payload["region"] = region
        }
        invoke.resolve(payload)
    }

    @objc public func openExternalUrl(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(UrlArgs.self)
        guard isOpenableExternalUrl(args.url), let url = URL(string: args.url) else {
            invoke.reject("INVALID_ARGUMENT: only http, https, and mailto URLs are opened")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:]) { opened in
                if opened {
                    invoke.resolve(["ok": true])
                } else {
                    invoke.reject("NOT_SUPPORTED: no app can open the URL")
                }
            }
        }
    }

    @objc public func clipboardText(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(ClipboardTextArgs.self)
        DispatchQueue.main.async {
            if let text = args.text {
                UIPasteboard.general.string = text
                invoke.resolve(["text": ""])
            } else {
                invoke.resolve(["text": UIPasteboard.general.string ?? ""])
            }
        }
    }

    @objc public func getNativeDirs(_ invoke: Invoke) {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        invoke.resolve([
            "cacheDir": caches.path,
            "shareTempDir": shareTempDirectory().path
        ])
    }

    // MARK: - Helpers

    private func shareTempDirectory() -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("share-out", isDirectory: true)
    }

    private func presentShareSheet(items: [URL], invoke: Invoke) {
        DispatchQueue.main.async {
            guard let presenter = self.manager.viewController else {
                invoke.reject("INTERNAL_ERROR: missing presenter")
                return
            }
            let controller = UIActivityViewController(activityItems: items, applicationActivities: nil)
            // On iPhone (especially iOS 26+ Liquid Glass), configuring popoverPresentationController
            // with a sourceRect anchors the share sheet as a clipped side popover instead of the
            // full-width bottom sheet. Only configure the popover anchor on non-phone idioms (iPad),
            // centered with no arrow so it cannot clip against a screen edge.
            if UIDevice.current.userInterfaceIdiom != .phone,
               let popover = controller.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(
                    x: presenter.view.bounds.midX,
                    y: presenter.view.bounds.midY,
                    width: 0,
                    height: 0
                )
                popover.permittedArrowDirections = []
            }
            presenter.present(controller, animated: true) {
                invoke.resolve(["ok": true])
            }
        }
    }

    private func treeToken(bookmark: String, relativePath: String) -> String {
        let encoded = relativePath.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? relativePath
        return "\(Self.treePrefix)\(bookmark)#\(encoded)"
    }

    /// The token of `name` next to a document under a linked folder.
    private func siblingToken(_ location: ScopedLocation, name: String) -> String {
        var parts = (location.relativePath ?? "").split(separator: "/").map(String.init)
        if !parts.isEmpty { parts.removeLast() }
        parts.append(name)
        return treeToken(bookmark: location.treeBookmark ?? "", relativePath: parts.joined(separator: "/"))
    }

    private func rememberLiveUrl(_ url: URL, for token: String) {
        lock.lock()
        defer { lock.unlock() }
        if liveUrlsByToken[token] == nil {
            liveUrlOrder.append(token)
            if liveUrlOrder.count > Self.maxLiveUrlCache {
                let oldest = liveUrlOrder.removeFirst()
                liveUrlsByToken.removeValue(forKey: oldest)
            }
        }
        liveUrlsByToken[token] = url
    }

    private func cachedLiveUrl(for token: String) -> URL? {
        lock.lock()
        defer { lock.unlock() }
        return liveUrlsByToken[token]
    }

    private func refreshedBookmarksFileUrl() -> URL? {
        guard let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            return nil
        }
        return appSupport.appendingPathComponent("ieum-refreshed-bookmarks.json", isDirectory: false)
    }

    private func loadRefreshedBookmarks() {
        guard let url = refreshedBookmarksFileUrl(),
              let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode([String: String].self, from: data) else {
            return
        }
        lock.lock()
        refreshedBookmarks = decoded
        lock.unlock()
    }

    private func persistRefreshedBookmarksLocked() {
        guard let url = refreshedBookmarksFileUrl(),
              let data = try? JSONEncoder().encode(refreshedBookmarks) else {
            return
        }
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try? data.write(to: url, options: .atomic)
    }

    private func rememberRefreshedBookmark(old: String, new: String) {
        guard !old.isEmpty, !new.isEmpty, old != new else { return }
        lock.lock()
        // Collapse chains so earlier stale tokens point straight to the newest bookmark.
        for (key, value) in refreshedBookmarks where value == old {
            refreshedBookmarks[key] = new
        }
        refreshedBookmarks[old] = new
        persistRefreshedBookmarksLocked()
        lock.unlock()
    }

    private func forgetRefreshedBookmark(for token: String) {
        lock.lock()
        let hadKey = refreshedBookmarks.removeValue(forKey: token) != nil
        var removedValues = false
        for (key, value) in refreshedBookmarks where value == token {
            refreshedBookmarks.removeValue(forKey: key)
            removedValues = true
        }
        if hadKey || removedValues {
            persistRefreshedBookmarksLocked()
        }
        lock.unlock()
    }

    private func latestBookmark(for base64: String) -> String {
        lock.lock()
        defer { lock.unlock() }
        return refreshedBookmarks[base64] ?? base64
    }

    private func regenerateBookmark(for url: URL) -> String? {
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed { url.stopAccessingSecurityScopedResource() }
        }
        guard let freshData = try? url.bookmarkData(
            options: [],
            includingResourceValuesForKeys: nil,
            relativeTo: nil
        ) else {
            return nil
        }
        return freshData.base64EncodedString()
    }

    /// Resolves a base64 security-scoped bookmark, refreshing and persisting it whenever iOS
    /// reports the bookmark is stale, and falling back to the live picker URL when FileProvider
    /// has not finished indexing a freshly exported item yet.
    private func resolveBookmark(_ base64: String) -> ResolvedBookmark? {
        let current = latestBookmark(for: base64)
        let candidates = current == base64 ? [base64] : [current, base64]
        var lastError: NSError?
        for candidate in candidates {
            guard let data = Data(base64Encoded: candidate) else { continue }
            for attempt in 0..<3 {
                var stale = false
                do {
                    let url = try URL(
                        resolvingBookmarkData: data,
                        options: [],
                        relativeTo: nil,
                        bookmarkDataIsStale: &stale
                    )
                    // Some providers report every resolve as stale. Once this launch already
                    // refreshed the token for the same file, keep it instead of minting a new
                    // bookmark (and rewriting every stored document key) on each resolve.
                    let alreadyRefreshedSamePath = candidate != base64
                        && cachedLiveUrl(for: candidate)?.standardizedFileURL.path
                            == url.standardizedFileURL.path
                    if stale, !alreadyRefreshedSamePath, let fresh = regenerateBookmark(for: url) {
                        rememberRefreshedBookmark(old: base64, new: fresh)
                        rememberLiveUrl(url, for: fresh)
                        rememberLiveUrl(url, for: base64)
                        return ResolvedBookmark(url: url, bookmark: fresh, refreshed: fresh != base64)
                    }
                    return ResolvedBookmark(url: url, bookmark: candidate, refreshed: candidate != base64)
                } catch {
                    lastError = error as NSError
                    if attempt == 0, let cached = cachedLiveUrl(for: candidate) ?? cachedLiveUrl(for: base64) {
                        return ResolvedBookmark(url: cached, bookmark: candidate, refreshed: candidate != base64)
                    }
                    if attempt < 2 {
                        Thread.sleep(forTimeInterval: 0.15)
                    }
                }
            }
        }
        if let ns = lastError {
            NSLog("[IeumFilePlugin] resolveBookmark failed domain=%@ code=%ld", ns.domain, ns.code)
        }
        return nil
    }

    /// Resolves a token and starts its security scope; callers must call `stop()`.
    private func resolveScoped(_ token: String) -> ScopedLocation? {
        if token.hasPrefix(Self.treePrefix) {
            let body = token.dropFirst(Self.treePrefix.count)
            guard let hash = body.firstIndex(of: "#") else { return nil }
            let bookmark = String(body[..<hash])
            let encoded = String(body[body.index(after: hash)...])
            let relative = encoded.removingPercentEncoding ?? encoded
            guard let resolved = resolveBookmark(bookmark) else { return nil }
            let root = resolved.url
            let child = root.appendingPathComponent(relative)
            // Refuse paths that climb out of the linked folder.
            let rootPath = root.standardizedFileURL.path
            let childPath = child.standardizedFileURL.path
            guard childPath.hasPrefix(rootPath.hasSuffix("/") ? rootPath : rootPath + "/") else { return nil }
            let activeToken = treeToken(bookmark: resolved.bookmark, relativePath: relative)
            return ScopedLocation(
                url: child,
                root: root,
                token: activeToken,
                treeBookmark: resolved.bookmark,
                relativePath: relative
            )
        }
        if let direct = URL(string: token), direct.isFileURL {
            return ScopedLocation(url: direct, root: direct, token: token, treeBookmark: nil, relativePath: nil)
        }
        guard let resolved = resolveBookmark(token) else { return nil }
        return ScopedLocation(
            url: resolved.url,
            root: resolved.url,
            token: resolved.bookmark,
            treeBookmark: nil,
            relativePath: nil
        )
    }

    /// Resolves a document under a linked folder for rename/copy/delete, or rejects the invoke
    /// (`NOT_SUPPORTED` outside linked folders, `PERMISSION_DENIED` when the folder grant is
    /// gone, `NOT_FOUND` when the document is gone) and returns nil.
    private func resolveHomeDocument(_ token: String, invoke: Invoke) -> ScopedLocation? {
        guard token.hasPrefix(Self.treePrefix) else {
            invoke.reject("NOT_SUPPORTED: document is not under a linked folder")
            return nil
        }
        guard let location = resolveScoped(token) else {
            invoke.reject("PERMISSION_DENIED: folder missing")
            return nil
        }
        if !location.accessed {
            location.stop()
            invoke.reject("PERMISSION_DENIED: folder grant lost")
            return nil
        }
        guard FileManager.default.fileExists(atPath: location.url.path)
            || isUbiquitousOrPlaceholder(at: location.url) else {
            location.stop()
            invoke.reject("NOT_FOUND: document missing")
            return nil
        }
        return location
    }

    private func ubiquitousPlaceholderUrl(for url: URL) -> URL {
        url.deletingLastPathComponent()
            .appendingPathComponent(".\(url.lastPathComponent).icloud")
    }

    private func isUbiquitousOrPlaceholder(at url: URL) -> Bool {
        if let values = try? url.resourceValues(forKeys: [.isUbiquitousItemKey]),
           values.isUbiquitousItem == true {
            return true
        }
        return FileManager.default.fileExists(atPath: ubiquitousPlaceholderUrl(for: url).path)
    }

    /// Streams a coordinated source file into `dest` via `FileHandle` so iCloud Drive /
    /// FileProvider items materialize cleanly and macOS extended attributes or read-only
    /// permissions are never copied onto local working files.
    /// `copy` names it for `stopCopy`.
    private func streamCoordinatedFile(
        from source: URL, to dest: URL, maxBytes: Int?, keepFree: Int64? = nil, copy: String? = nil
    ) throws -> Int64 {
        try FileManager.default.createDirectory(
            at: dest.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        if FileManager.default.fileExists(atPath: dest.path) {
            try FileManager.default.removeItem(at: dest)
        }
        let input = try FileHandle(forReadingFrom: source)
        defer { try? input.close() }
        guard FileManager.default.createFile(atPath: dest.path, contents: nil) else {
            throw CocoaError(.fileWriteUnknown)
        }
        let output = try FileHandle(forWritingTo: dest)
        defer { try? output.close() }
        let written = try CopyLoop.copy(
            from: input, to: output, maxBytes: maxBytes, keepFree: keepFree,
            isStopped: { self.copies.isStopped(copy) }, freeSpace: { Self.freeSpace(at: dest) }
        )
        if written == 0 && maxBytes != 0 {
            let values = try? source.resourceValues(forKeys: [
                .isUbiquitousItemKey,
                .ubiquitousItemDownloadingStatusKey,
                .fileSizeKey
            ])
            let stillCloudOnly = values?.isUbiquitousItem == true
                && values?.ubiquitousItemDownloadingStatus == URLUbiquitousItemDownloadingStatus.notDownloaded
            let declaredSize = values?.fileSize ?? 0
            if stillCloudOnly || (values?.isUbiquitousItem == true && declaredSize > 0) {
                try? FileManager.default.removeItem(at: dest)
                throw CocoaError(.ubiquitousFileUnavailable)
            }
        }
        return written
    }

    private func isPermissionOrMissingError(_ error: Error) -> Bool {
        let ns = error as NSError
        if ns.domain == NSCocoaErrorDomain {
            switch ns.code {
            case NSFileReadNoPermissionError,
                 NSFileReadNoSuchFileError,
                 NSFileNoSuchFileError:
                return true
            default:
                break
            }
        }
        if ns.domain == NSPOSIXErrorDomain {
            switch ns.code {
            case Int(POSIXErrorCode.EACCES.rawValue),
                 Int(POSIXErrorCode.EPERM.rawValue),
                 Int(POSIXErrorCode.ENOENT.rawValue):
                return true
            default:
                break
            }
        }
        if let underlying = ns.userInfo[NSUnderlyingErrorKey] as? Error {
            return isPermissionOrMissingError(underlying)
        }
        return false
    }

    private func nameTaken(in folder: URL, name: String, except: String?) -> Bool {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return names.contains { existing in
            existing != except && existing.caseInsensitiveCompare(name) == .orderedSame
        }
    }

    private func isValidName(_ name: String) -> Bool {
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        return !trimmed.isEmpty && trimmed != "." && trimmed != ".." &&
            !name.contains("/") && !name.contains("\\") &&
            name.unicodeScalars.allSatisfy { !CharacterSet.controlCharacters.contains($0) }
    }

    private func safeFileName(_ raw: String) -> String {
        let normalized = raw.precomposedStringWithCanonicalMapping
        let cleaned = String(normalized.unicodeScalars.map { scalar -> Character in
            if scalar == "/" || scalar == "\\" || CharacterSet.controlCharacters.contains(scalar) {
                return "_"
            }
            return Character(scalar)
        }).trimmingCharacters(in: .whitespaces)
        if cleaned.isEmpty || cleaned == "." || cleaned == ".." {
            return "file"
        }
        return clampUtf8FileName(cleaned, maxBytes: 200)
    }

    /// Keeps a local cache or share filename within POSIX/APFS byte limits while preserving its extension.
    private func clampUtf8FileName(_ name: String, maxBytes: Int) -> String {
        if name.utf8.count <= maxBytes { return name }
        let ext: String
        let stem: String
        if let dot = name.lastIndex(of: "."), dot > name.startIndex {
            let candidateExt = String(name[dot...])
            if candidateExt.utf8.count <= 32 && candidateExt.utf8.count < maxBytes {
                ext = candidateExt
                stem = String(name[..<dot])
            } else {
                ext = ""
                stem = name
            }
        } else {
            ext = ""
            stem = name
        }
        let budget = max(1, maxBytes - ext.utf8.count)
        var kept = ""
        var used = 0
        for ch in stem {
            let bytes = String(ch).utf8.count
            if used + bytes > budget { break }
            kept.append(ch)
            used += bytes
        }
        return (kept.isEmpty ? "file" : kept) + ext
    }

    /// True for files inside the app's Caches or temporary directory.
    private func isInsideAppTemp(_ url: URL) -> Bool {
        let path = url.resolvingSymlinksInPath().standardizedFileURL.path
        var roots = [FileManager.default.temporaryDirectory]
        if let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first {
            roots.append(caches)
        }
        return roots.contains { root in
            let rootPath = root.resolvingSymlinksInPath().standardizedFileURL.path
            return path.hasPrefix(rootPath.hasSuffix("/") ? rootPath : rootPath + "/")
        }
    }

    private func isOpenableExternalUrl(_ raw: String) -> Bool {
        if raw.unicodeScalars.contains(where: {
            CharacterSet.whitespacesAndNewlines.contains($0) || CharacterSet.controlCharacters.contains($0)
        }) {
            return false
        }
        guard let components = URLComponents(string: raw),
              let scheme = components.scheme?.lowercased() else {
            return false
        }
        switch scheme {
        case "https", "http":
            guard let host = components.host, !host.isEmpty,
                  components.user == nil, components.password == nil else {
                return false
            }
            return true
        case "mailto":
            return !components.path.isEmpty
        default:
            return false
        }
    }

    private func homeFailure(_ error: Error) -> String {
        let ns = error as NSError
        if ns.domain == NSCocoaErrorDomain {
            switch ns.code {
            case NSFileNoSuchFileError, NSFileReadNoSuchFileError:
                return "NOT_FOUND: \(ns.localizedDescription)"
            case NSFileWriteFileExistsError:
                return "NAME_TAKEN: \(ns.localizedDescription)"
            case NSFeatureUnsupportedError, NSFileWriteVolumeReadOnlyError,
                 NSFileReadNoPermissionError, NSFileWriteNoPermissionError:
                return "NOT_SUPPORTED: \(ns.localizedDescription)"
            default:
                break
            }
        }
        return "INTERNAL_ERROR: \(ns.localizedDescription)"
    }

    private func resolveUrl(from token: String) -> URL? {
        if let direct = URL(string: token), direct.isFileURL {
            return direct
        }
        return resolveBookmark(token)?.url
    }
}

@_cdecl("init_plugin_ieum_file")
func initPluginIeumFile() -> Plugin {
    return IeumFilePlugin()
}
