import XCTest

@testable import IeumVoice

/// Everything there is, once: fetches the real models and writes a spoken sentence down. `test.sh`
/// makes the sound and names it; without that there is nothing to hear.
final class HearServiceTests: XCTestCase {
    private var service: HearService!
    private var ended: [String] = []
    private var last: [String: Any] = [:]

    private func wait(
        _ what: String, _ seconds: TimeInterval, line: UInt = #line,
        _ done: ([String: Any]) -> Bool
    ) {
        let end = Date() + seconds
        repeat {
            last = service.state()
            ended += (last["ended"] as! [[String: Any]]).map { $0["why"] as! String }
            if done(last) { return }
            Thread.sleep(forTimeInterval: 0.02)
        } while Date() < end
        XCTFail("never \(what): \(last) \(ended)", line: line)
    }

    private func have(_ state: [String: Any]) -> Int64 {
        ((state["models"] as! [String: Any])["have"] as! NSNumber).int64Value
    }

    private func step(_ state: [String: Any]) -> String? {
        (state["current"] as? [String: Any])?["step"] as? String
    }

    /// The app died while the engine was at work on a note: nobody told it, but there is the mark.
    /// Runs after the other test, by its name: the core keeps the folder it was opened with first.
    func testTellsOfTheNoteTheAppDiedOf() throws {
        let files = FileManager.default
        let root = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try files.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? files.removeItem(at: root) }
        let mark = root.appendingPathComponent("hearing-now.json")
        try #"{"session":"a","redo":true}"#.write(to: mark, atomically: true, encoding: .utf8)
        func told(_ service: HearService) -> [[String: Any]]? {
            service.state()["ended"] as? [[String: Any]]
        }
        let service = HearService(root: root)
        guard let first = told(service) else { throw XCTSkip("this phone cannot write notes down") }
        XCTAssertEqual(first.map { $0["session"] as? String }, ["a"])
        XCTAssertEqual(first.map { $0["why"] as? String }, ["died"])
        XCTAssertEqual(told(service)?.count, 0)
        XCTAssertFalse(files.fileExists(atPath: mark.path))
        XCTAssertEqual(told(HearService(root: root))?.count, 0)
    }

    func testFetchesTheModelsAndWritesANoteDown() throws {
        let environment = ProcessInfo.processInfo.environment
        guard let sound = environment["IEUM_HEAR_SOUND"],
            let length = environment["IEUM_HEAR_MS"].flatMap(Int.init)
        else { throw XCTSkip("no sound to hear") }
        let files = FileManager.default
        let data = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let folder = data.appendingPathComponent("voice/sessions/a")
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? files.removeItem(at: data) }
        try files.copyItem(
            at: URL(fileURLWithPath: sound), to: folder.appendingPathComponent("sound.wav"))
        service = HearService(root: data.appendingPathComponent("voice"))
        XCTAssertEqual(service.state()["available"] as? Bool, true)
        let job = VoiceJson.text([
            "session": "a", "run": "r1", "durationMs": length, "language": "en",
            "sounds": [
                ["file": "voice/sessions/a/sound.wav", "startMs": 0, "durationMs": length]
            ],
        ])

        XCTAssertThrowsError(try service.hear(job, wifiOnly: nil)) {
            XCTAssertEqual($0 as? VoiceRefusal, VoiceRefusal("no-model"))
        }
        try service.hear(job, wifiOnly: false)
        wait("fetched a part", 120) { have($0) > 20_000_000 }
        service.stop(nil)
        wait("stopped", 5) { _ in ended == ["stopped"] }
        let before = have(last)
        XCTAssertGreaterThan(before, 20_000_000)

        try service.hear(job, wifiOnly: false)
        wait("went on fetching", 60) { $0["fetch"] is [String: Any] && have($0) > before }
        wait("wrote", 600) { step($0) == "words" }
        // The app goes into the background, and a recording begins there.
        service.front(false)
        NotificationCenter.default.post(name: VoiceService.recording, object: true)
        wait("rested", 5) { $0["resting"] as? Bool == true }
        Thread.sleep(forTimeInterval: 2)
        XCTAssertFalse(ended.contains("done"))
        NotificationCenter.default.post(name: VoiceService.recording, object: false)
        service.front(true)
        wait("was done", 300) { _ in ended == ["stopped", "done"] }

        let text = try String(contentsOf: folder.appendingPathComponent("heard.json"), encoding: .utf8)
        let records = text.split(separator: "\n").compactMap { VoiceJson.read(String($0)) }
        XCTAssertEqual(records.prefix(2).map { $0["kind"] as? String }, ["start", "voices"])
        let pieces = records.filter { $0["kind"] as? String == "piece" }
        XCTAssertEqual((pieces.last?["endMs"] as? NSNumber)?.intValue, length)
        let words = pieces.compactMap { $0["text"] as? String }.joined(separator: " ").lowercased()
        print("heard: \(words)")
        XCTAssertTrue(words.contains("quick brown fox"), words)
        XCTAssertFalse((records[1]["stretches"] as? [Any] ?? []).isEmpty)

        try service.removeModels()
        XCTAssertEqual(have(service.state()), 0)
    }
}
