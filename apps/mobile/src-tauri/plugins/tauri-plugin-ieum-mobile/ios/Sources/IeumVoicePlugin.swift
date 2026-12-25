#if IEUM_VOICE
import AVFoundation
import IeumVoice
import Tauri
import UIKit
import UserNotifications
import WebKit

private struct BeginRecordingArgs: Decodable {
    let session: String
    let microphone: String?
    let language: String?
    let resume: Bool?
}

private struct RecorderEventArgs: Decodable {
    let event: String
}

private struct SessionArgs: Decodable {
    let session: String
}

private struct MeterArgs: Decodable {
    let on: Bool
    let microphone: String?
}

/// The voice recorder's door to the web side (`src/recorder.rs`). The recorder itself is in
/// `Voice/Sources/IeumVoice`. An app whose Info.plist gives no reason for the microphone would be
/// ended by iOS for asking, so there every answer is "not available".
public final class IeumVoicePlugin: Plugin, UNUserNotificationCenterDelegate {
    private weak var webView: WKWebView?
    private var service: VoiceService?
    private var observers: [NSObjectProtocol] = []

    @objc public override func load(webview: WKWebView) {
        super.load(webview: webview)
        webView = webview
        guard service == nil,
            // Not object(forInfoDictionaryKey:), which would also find a translation of it.
            Bundle.main.infoDictionary?["NSMicrophoneUsageDescription"] != nil,
            let support = FileManager.default.urls(
                for: .applicationSupportDirectory, in: .userDomainMask
            ).first,
            let bundle = Bundle.main.bundleIdentifier
        else { return }
        // The place `app_data_dir()` names in Rust.
        let root = support.appendingPathComponent("\(bundle)/voice", isDirectory: true)
        let service = VoiceService(
            root: root, device: UIDevice.current.model, board: SystemBoard(),
            memory: .standard, surroundings: VoiceSurroundings(stayAwake: Self.stayAwake),
            makeInput: {
                #if DEBUG
                let test = root.appendingPathComponent("test-sound").path
                if FileManager.default.fileExists(atPath: test) { return TestInput() }
                #endif
                return EngineInput()
            })
        // Says only that there is something new; the web side asks for it.
        service.changed = { [weak self] in
            self?.webView?.evaluateJavaScript(
                "window.dispatchEvent(new CustomEvent('ieum:voice-recorder'));",
                completionHandler: nil)
        }
        self.service = service
        UNUserNotificationCenter.current().delegate = self
        watch(service)
    }

    private func watch(_ service: VoiceService) {
        let center = NotificationCenter.default
        func on(_ name: Notification.Name, _ act: @escaping () -> Void) {
            observers.append(
                center.addObserver(forName: name, object: nil, queue: .main) { _ in act() })
        }
        on(UIApplication.didBecomeActiveNotification) { service.front(true) }
        on(UIApplication.didEnterBackgroundNotification) { service.front(false) }
        on(UIApplication.willTerminateNotification) { service.appEnds() }
    }

    private static func stayAwake(_ over: @escaping () -> Void) -> () -> Void {
        // Only the main thread touches it.
        var task = UIBackgroundTaskIdentifier.invalid
        let end = {
            guard task != .invalid else { return }
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        DispatchQueue.main.async {
            task = UIApplication.shared.beginBackgroundTask(withName: "voice-recorder") {
                over()
                // Before this returns, or iOS ends the app.
                end()
            }
        }
        return { DispatchQueue.main.async(execute: end) }
    }

    // MARK: - Notifications

    public func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let content = response.notification.request.content
        service?.front(true, resume: content.userInfo[SystemBoard.session] as? String)
        completionHandler()
    }

    /// In front the app shows it. How a recording ended by itself it says for a few seconds only, so
    /// that one is kept in the list.
    public func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler:
            @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        let ended = notification.request.identifier == SystemBoard.prefix + "ended"
        completionHandler(ended ? [.list] : [])
    }

    // MARK: - Commands

    private func available(_ invoke: Invoke) -> VoiceService? {
        if service == nil { invoke.reject("not-available") }
        return service
    }

    private func answer(_ invoke: Invoke, _ work: () throws -> Void) {
        do {
            try work()
        } catch {
            invoke.reject((error as? VoiceRefusal)?.word ?? "failed")
        }
    }

    @objc public func state(_ invoke: Invoke) {
        guard let service else { return invoke.resolve(["available": false] as JsonObject) }
        var state = service.state()
        state["available"] = true
        switch AVAudioSession.sharedInstance().recordPermission {
        case .granted: state["permission"] = "granted"
        case .denied: state["permission"] = "denied"
        default: state["permission"] = "prompt"
        }
        invoke.resolve(state as JsonObject)
    }

    /// Asks for the microphone, and once it records, for notifications; it works without them. iOS asks
    /// each only once.
    @objc public func begin(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(BeginRecordingArgs.self)
        guard let service = available(invoke) else { return }
        AVAudioSession.sharedInstance().requestRecordPermission { allowed in
            guard allowed else { return invoke.reject("not-allowed") }
            self.answer(invoke) {
                try service.begin(
                    session: args.session, microphone: args.microphone,
                    language: args.language, resume: args.resume ?? false)
                invoke.resolve()
                UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
            }
        }
    }

    @objc public func send(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(RecorderEventArgs.self)
        guard let service = available(invoke) else { return }
        answer(invoke) {
            try service.send(args.event)
            invoke.resolve()
        }
    }

    /// Ends a folder that nobody records into any more; all its sound is kept.
    @objc public func recover(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(SessionArgs.self)
        guard let service = available(invoke) else { return }
        answer(invoke) { invoke.resolve(try service.recover(args.session) as JsonObject) }
    }

    /// Measures the loudness while the start screen shows it. Needs the permission already.
    @objc public func meter(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(MeterArgs.self)
        guard let service = available(invoke) else { return }
        service.meter(on: args.on, microphone: args.microphone)
        invoke.resolve()
    }

    /// The app's page in the system settings, where a refused microphone can be allowed.
    @objc public func openSettings(_ invoke: Invoke) {
        DispatchQueue.main.async {
            guard let page = URL(string: UIApplication.openSettingsURLString) else { return }
            UIApplication.shared.open(page) { _ in invoke.resolve() }
        }
    }
}

@_cdecl("init_plugin_ieum_voice")
func initPluginIeumVoice() -> Plugin {
    return IeumVoicePlugin()
}
#endif
