#if IEUM_VOICE
import IeumVoice
import Tauri
import UIKit
import WebKit

private struct HearArgs: Decodable {
    let job: String?
    let wifiOnly: Bool?
}

private struct StopHearingArgs: Decodable {
    let session: String?
}

/// Writing notes down, for the web side (`src/transcribe.rs`). The work is in
/// `Voice/Sources/IeumVoice/HearService.swift`.
public final class IeumHearingPlugin: Plugin {
    private weak var webView: WKWebView?
    private var service: HearService?
    private var observers: [NSObjectProtocol] = []

    @objc public override func load(webview: WKWebView) {
        super.load(webview: webview)
        webView = webview
        guard service == nil,
            let support = FileManager.default.urls(
                for: .applicationSupportDirectory, in: .userDomainMask
            ).first,
            let bundle = Bundle.main.bundleIdentifier
        else { return }
        // The place `app_data_dir()` names in Rust.
        let root = support.appendingPathComponent("\(bundle)/voice", isDirectory: true)
        let service = HearService(root: root)
        // Says only that there is something new; the web side asks for it.
        service.changed = { [weak self] in
            self?.webView?.evaluateJavaScript(
                "window.dispatchEvent(new CustomEvent('ieum:voice-hearing'));",
                completionHandler: nil)
        }
        service.awake = { ScreenOn.set($0, for: "hearing") }
        self.service = service
        watch(service)
    }

    private func watch(_ service: HearService) {
        let center = NotificationCenter.default
        func on(_ name: Notification.Name, _ act: @escaping () -> Void) {
            observers.append(
                center.addObserver(forName: name, object: nil, queue: .main) { _ in act() })
        }
        on(UIApplication.willEnterForegroundNotification) { service.front(true) }
        on(UIApplication.didEnterBackgroundNotification) { service.front(false) }
        on(UIApplication.didReceiveMemoryWarningNotification) { service.give(up: "memory") }
        on(ProcessInfo.thermalStateDidChangeNotification) {
            if ProcessInfo.processInfo.thermalState == .critical { service.give(up: "hot") }
        }
    }

    private func answer(_ invoke: Invoke, _ work: () throws -> Void) {
        do {
            try work()
            invoke.resolve()
        } catch {
            invoke.reject((error as? VoiceRefusal)?.word ?? "failed")
        }
    }

    @objc public func state(_ invoke: Invoke) {
        invoke.resolve((service?.state() ?? ["available": false]) as JsonObject)
    }

    @objc public func hear(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(HearArgs.self)
        answer(invoke) {
            guard let service else { throw VoiceRefusal("not-available") }
            try service.hear(args.job, wifiOnly: args.wifiOnly)
        }
    }

    @objc public func stop(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(StopHearingArgs.self)
        answer(invoke) { service?.stop(args.session) }
    }

    @objc public func removeModels(_ invoke: Invoke) {
        answer(invoke) { try service?.removeModels() }
    }
}

@_cdecl("init_plugin_ieum_hearing")
func initPluginIeumHearing() -> Plugin {
    return IeumHearingPlugin()
}
#endif
