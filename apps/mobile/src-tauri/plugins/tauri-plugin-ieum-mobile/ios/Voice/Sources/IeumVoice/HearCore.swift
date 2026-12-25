import CIeumVoice
import Foundation

/// Writing notes down in Rust. There is one of it in the app.
enum HearCore {
    static var can: Bool { ieum_hear_can() }

    static func open(_ voice: URL) { ieum_hear_open(voice.path) }

    /// Nil, or the word that says why the note is not in the line.
    static func add(_ job: String) -> String? { take(ieum_hear_add(job)) }

    static func stop(_ session: String, _ why: String) { ieum_hear_stop(session, why) }

    static func rest(_ how: String) { ieum_hear_rest(how) }

    static func next(waitMs: UInt64) -> Json? {
        take(ieum_hear_next(waitMs)).flatMap(VoiceJson.read)
    }

    static func now() -> Json { take(ieum_hear_now()).flatMap(VoiceJson.read) ?? [:] }

    /// What to do after a fetch: 0 taken, 1 ask the next place, 2 the disk would not take it, 3 the
    /// same place once more from nothing, 4 it came wrong twice.
    static func accept(_ file: String, wentOn: Bool) -> Int32 { ieum_hear_accept(file, wentOn) }

    /// A download of the models begins: what came wrong before counts no more.
    static func fetchBegins() { ieum_hear_fetch_begins() }

    static func removeModels() -> Bool { ieum_hear_remove_models() }

    private static func take(_ text: UnsafeMutablePointer<CChar>?) -> String? {
        guard let text else { return nil }
        defer { ieum_hear_free(text) }
        return String(cString: text)
    }
}
