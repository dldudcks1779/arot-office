import CIeumVoice
import Foundation

/// Why something did not happen, as one of the words the screens know.
public struct VoiceRefusal: Error, Equatable {
    public let word: String

    public init(_ word: String) {
        self.word = word
    }
}

typealias Json = [String: Any]

enum VoiceJson {
    static func text(_ json: Json) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: json) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }

    static func orNull(_ value: Any?) -> Any { value ?? NSNull() }

    static func read(_ text: String) -> Json? {
        (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? Json
    }
}

/// A recording in the Rust core. Its functions may be called from any thread.
final class VoiceCore {
    private let id: Int64

    /// `resume` is why the folder's last recorder is gone, nil for a new recording.
    init(folder: URL, microphone: String?, resume: String?) throws {
        let settings: Json = [
            "microphone": VoiceJson.orNull(microphone),
            "resume": VoiceJson.orNull(resume),
        ]
        var why: UnsafeMutablePointer<CChar>?
        id = ieum_voice_start(folder.path, VoiceJson.text(settings), &why)
        if id == 0 { throw VoiceRefusal(Self.take(why) ?? "damaged") }
    }

    deinit {
        ieum_voice_forget(id)
    }

    func sound(_ sound: VoiceSound, number: UInt64) {
        sound.samples.withUnsafeBufferPointer { samples in
            guard let first = samples.baseAddress else { return }
            ieum_voice_sound(
                id, number, first, samples.count, sound.rate, sound.channels, sound.bootMs)
        }
    }

    /// Passes on an event that is JSON already. False: not one of the core's.
    func pass(_ json: String) -> Bool {
        ieum_voice_event(id, json)
    }

    func tell(_ type: String, _ more: Json = [:]) {
        let known = pass(VoiceJson.text(more.merging(["type": type]) { $1 }))
        assert(known, "the core knows no \(type)")
    }

    /// Waits for the next line. Empty when none came in time, nil when there are no more.
    func next(waitMs: UInt64) -> String? {
        Self.take(ieum_voice_next(id, waitMs))
    }

    func status() -> Json? {
        Self.take(ieum_voice_status(id)).flatMap(VoiceJson.read)
    }

    static func recover(_ folder: URL) throws -> Json {
        var why: UnsafeMutablePointer<CChar>?
        guard let session = take(ieum_voice_recover(folder.path, &why)).flatMap(VoiceJson.read)
        else { throw VoiceRefusal(take(why) ?? "damaged") }
        return session
    }

    static var lowAtStart: UInt64 { ieum_voice_low_at_start() }

    static var bootMs: Int64 { ieum_voice_boot_ms() }

    private static func take(_ text: UnsafeMutablePointer<CChar>?) -> String? {
        guard let text else { return nil }
        defer { ieum_voice_free(text) }
        return String(cString: text)
    }
}
