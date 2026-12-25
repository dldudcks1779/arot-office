import Foundation
import GameController
import UIKit
import WebKit

/// Reads whether a screen reader is on and an external keyboard is attached, and tells the WebView
/// when either may have changed. Needs no permission and keeps no answer: the event carries no
/// data and the web side reads again. Use on the main thread.
final class InputAccessMonitor {
    private weak var webView: WKWebView?
    private var observers: [NSObjectProtocol] = []
    private var pending: DispatchWorkItem?

    deinit {
        pending?.cancel()
        observers.forEach { NotificationCenter.default.removeObserver($0) }
    }

    /// Starts listening, or only moves to another WebView when already listening.
    func start(_ target: WKWebView) {
        webView = target
        guard observers.isEmpty else { return }
        var names: [Notification.Name] = [
            UIAccessibility.voiceOverStatusDidChangeNotification,
            UIApplication.didBecomeActiveNotification
        ]
        if #available(iOS 14.0, *) {
            names.append(.GCKeyboardDidConnect)
            names.append(.GCKeyboardDidDisconnect)
        }
        observers = names.map { name in
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.announce()
            }
        }
    }

    /// Waits a moment so the state behind the notification has settled, and merges bursts.
    private func announce() {
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.webView?.evaluateJavaScript(
                "window.dispatchEvent(new CustomEvent('ieum:input-access'));",
                completionHandler: nil
            )
        }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1, execute: work)
    }

    static func screenReaderOn() -> Bool {
        UIAccessibility.isVoiceOverRunning
    }

    /// GCKeyboard stands for attached physical keyboards only, never the on-screen one.
    /// nil: this iOS version cannot tell.
    static func externalKeyboardAttached() -> Bool? {
        guard #available(iOS 14.0, *) else { return nil }
        return GCKeyboard.coalesced != nil
    }
}
