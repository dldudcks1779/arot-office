import AVFoundation
import CIeumVoice
import XCTest

@testable import IeumVoice

/// Remembers what would show, and when.
private final class TestBoard: VoiceBoard {
    struct Note: Equatable {
        let title: String
        let after: TimeInterval
        let loud: Bool
    }
    private let held = Locked<[String: Note]>([:])
    var notes: [String: Note] { held.value }

    func put(_ key: String, _ note: VoiceNote, after: TimeInterval, session: String) {
        XCTAssertFalse(note.title.isEmpty || note.text.isEmpty || note.text.contains("{}"), key)
        held.value[key] = Note(title: note.title, after: after, loud: note.loud)
    }

    func take(_ keys: [String]) {
        keys.forEach { held.value[$0] = nil }
    }
}

/// The system is played by these tests: they post its notifications and refuse its microphone.
final class VoiceServiceTests: XCTestCase {
    private let input = TestInput()
    private let board = TestBoard()
    private var root: URL!
    private var memory: UserDefaults!
    private var awake = Locked(0)
    /// What iOS calls when the time it gave is over.
    private var over = Locked<(() -> Void)?>(nil)
    private var service: VoiceService!
    private var news: [String] = []

    override func setUp() {
        root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        memory = UserDefaults(suiteName: UUID().uuidString)
        service = makeService(root)
        VoiceRecorder.lastChance = 2
        VoiceRecorder.callAfter = 3
    }

    override func tearDown() {
        // `test.sh` measures what is missing from these.
        if let kept = ProcessInfo.processInfo.environment["IEUM_VOICE_OUT"] {
            let sessions = root.appendingPathComponent("sessions")
            for name in (try? FileManager.default.contentsOfDirectory(atPath: sessions.path)) ?? [] {
                // A test run again keeps each of its notes.
                var (to, again) = (URL(fileURLWithPath: kept).appendingPathComponent(name), 1)
                while FileManager.default.fileExists(atPath: to.path) {
                    again += 1
                    to = URL(fileURLWithPath: kept).appendingPathComponent("\(name)-\(again)")
                }
                try? FileManager.default.copyItem(at: sessions.appendingPathComponent(name), to: to)
            }
        }
        try? FileManager.default.removeItem(at: root)
    }

    private func makeService(_ root: URL) -> VoiceService {
        let (awake, over) = (awake, over)
        return VoiceService(
            root: root, device: "iPhone", board: board, memory: memory,
            surroundings: VoiceSurroundings(stayAwake: {
                over.value = $0
                awake.value += 1
                return { awake.value -= 1 }
            }), makeInput: { [input] in input })
    }

    private func begin(_ session: String, resume: Bool = false) throws {
        try service.begin(session: session, microphone: nil, language: "ko", resume: resume)
    }

    private func status() -> [String: Any]? {
        let state = service.state()
        news += (state["news"] as! [[String: Any]]).map { $0["type"] as! String }
        let status = state["status"] as? [String: Any]
        // Whoever waits for the person has called them, or will before iOS stops the app.
        if status?["state"] as? String == "waiting-user" {
            let call = board.notes["stopped"]
            XCTAssertNotNil(call, "nobody is called")
            XCTAssertLessThanOrEqual(call?.after ?? 0, VoiceRecorder.callAfter)
            XCTAssertEqual(call?.loud, true)
        }
        return status
    }

    private func wait(
        _ what: String, _ seconds: TimeInterval = 8, line: UInt = #line, _ done: () -> Bool
    ) {
        let end = Date() + seconds
        while !done() {
            guard Date() < end else {
                return XCTFail("never \(what): \(status() ?? [:]) \(board.notes)", line: line)
            }
            Thread.sleep(forTimeInterval: 0.05)
        }
    }

    private func wait(state: String, line: UInt = #line) {
        wait(state, line: line) { status()?["state"] as? String == state }
    }

    private func record(_ seconds: TimeInterval) { Thread.sleep(forTimeInterval: seconds) }

    private func finish(_ session: String, line: UInt = #line) throws -> [String: Any] {
        try service.send(#"{"type":"finish","reason":"person"}"#)
        wait("finished", line: line) {
            _ = status()
            return news.contains("finished")
        }
        XCTAssertNil(board.notes["stopped"], line: line)
        let file = root.appendingPathComponent("sessions/\(session)/session.json")
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: file))
        return json as! [String: Any]
    }

    private func gaps(_ session: [String: Any]) -> [(reason: String, ms: Int)] {
        (session["gaps"] as! [[String: Any]]).map {
            ($0["reason"] as! String, $0["lengthMs"] as! Int)
        }
    }

    private func interruption(_ type: AVAudioSession.InterruptionType, reason: UInt? = nil) {
        var info: [String: Any] = [AVAudioSessionInterruptionTypeKey: type.rawValue]
        if let reason { info["AVAudioSessionInterruptionReasonKey"] = reason }
        NotificationCenter.default.post(
            name: AVAudioSession.interruptionNotification, object: nil, userInfo: info)
    }

    // MARK: -

    func testRecordsWholeAndEnds() throws {
        try begin("whole")
        wait(state: "recording")
        record(4)
        let now = try XCTUnwrap(status())
        XCTAssertGreaterThan(now["level"] as! Double, 0.2)
        XCTAssertEqual((now["microphone"] as! [String: Any])["id"] as! String, "phone")
        XCTAssertThrowsError(try begin("another")) {
            XCTAssertEqual($0 as? VoiceRefusal, VoiceRefusal("in-use"))
        }
        let session = try finish("whole")
        XCTAssertEqual(gaps(session).count, 0)
        XCTAssertGreaterThan(session["durationMs"] as! Int, 3_500)
        XCTAssertFalse(input.isOpen)
        XCTAssertNil(board.notes["ended"], "the screen ended it")
        XCTAssertTrue(service.state()["interrupted"] is NSNull)
        let values = try root.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(values.isExcludedFromBackup, true)
    }

    func testACallBecomesABreakAndRecordingGoesOn() throws {
        try begin("call")
        record(2)
        interruption(.began)
        wait(state: "waiting-microphone")
        XCTAssertFalse(input.isOpen)
        XCTAssertEqual(awake.value, 1, "iOS would stop the app before it can go on")
        wait("about the break") { board.notes["stopped"]?.after == VoiceRecorder.callAfter }
        record(2)
        interruption(.ended)
        wait(state: "recording")
        wait("no longer kept awake") { awake.value == 0 }
        record(2)
        let found = gaps(try finish("call"))
        XCTAssertEqual(found.map(\.reason), ["call"])
        XCTAssertEqual(Double(found.first?.ms ?? 0), 2_100, accuracy: 500)
    }

    func testASwitchedOffMicrophoneIsNoCall() throws {
        try begin("cover")
        record(1)
        interruption(.began, reason: 2)
        wait(state: "waiting-microphone")
        record(1)
        interruption(.ended)
        record(1)
        XCTAssertEqual(gaps(try finish("cover")).map(\.reason), ["microphone"])
    }

    /// What iOS is known to answer, and an exception of the engine, which has no number.
    func testEveryRefusalInTheBackgroundCallsThePerson() throws {
        let numbers = ["!pla": 561_015_905, "!rec": 561_145_187, "!int": 560_557_684,
            "!pri": 561_017_449, "what": 2_003_329_396, "exception": 0]
        for (name, number) in numbers {
            let session = "refused-\(number)"
            try begin(session)
            wait(state: "recording")
            record(0.3)
            service.front(false)
            interruption(.began)
            wait(state: "waiting-microphone")
            input.refusal = .system(number)
            interruption(.ended)
            wait("told of \(name)", 1) { board.notes["stopped"]?.after == 0 }
            XCTAssertNil(board.notes["no-microphone"], "it would not go on by itself")
            XCTAssertEqual(input.alone.suffix(2), [false, true], "both ways were tried")
            // Past the last chance, which fails too. The call stays.
            record(3.5)
            wait(state: "waiting-user")
            XCTAssertEqual(board.notes["stopped"]?.after, 0, name)
            XCTAssertNil(board.notes["open-app"], "one is enough")
            input.refusal = nil
            service.front(true)
            wait(state: "recording")
            wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
            record(0.3)
            XCTAssertEqual(gaps(try finish(session)).map(\.reason), ["call"], name)
            news = []
        }
    }

    func testSharesWithNobodyOnlyWhenRefusedAfterACall() throws {
        try begin("alone")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        input.refusesSharing = true
        interruption(.ended)
        wait(state: "recording")
        wait("no longer kept awake") { awake.value == 0 }
        XCTAssertEqual(input.alone, [false, false, true])
        service.front(true)
        wait("sharing again") { input.alone == [false, false, true, false] }
        record(1)
        XCTAssertEqual(board.notes["stopped"]?.after, VoiceRecorder.stoppedAfter)
        XCTAssertEqual(gaps(try finish("alone")).map(\.reason), ["call"])
    }

    func testNeverStopsWhatAnotherAppPlays() throws {
        try begin("others")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        input.refusesSharing = true
        input.othersPlay = true
        interruption(.ended)
        wait("called", 2) { board.notes["stopped"]?.after == 0 }
        XCTAssertFalse(input.alone.contains(true))
        input.refusesSharing = false
        service.front(true)
        wait(state: "recording")
        _ = try finish("others")
    }

    /// The earphones are pulled out while the screen is off, and somebody may be listening to music.
    func testGoesOnSharingAfterAnyOtherBreak() throws {
        let headset = VoiceMicrophone(id: "headset", name: "Earphones")
        let phone = VoiceMicrophone(id: "phone", name: "iPhone")
        input.present = [headset, phone]
        try begin("pulled")
        record(1)
        service.front(false)
        input.present = [phone]
        NotificationCenter.default.post(name: AVAudioSession.routeChangeNotification, object: nil)
        input.breakOff()
        wait("on the phone's own") { heard() == "phone" }
        NotificationCenter.default.post(
            name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        wait("opened anew") { input.opened.count > 3 }
        wait("no longer kept awake") { awake.value == 0 }
        XCTAssertFalse(input.alone.contains(true), "\(input.alone)")
        XCTAssertEqual(
            board.notes["stopped"]?.after, VoiceRecorder.stoppedAfter,
            "opened \(input.opened), told \(news), now \(status() ?? [:])")
        _ = try finish("pulled")
    }

    /// The call is longer than the time iOS gives, and then the microphone is refused.
    func testTheCallForThePersonOutlastsTheLastChance() throws {
        try begin("long-call")
        record(1)
        service.front(false)
        interruption(.began)
        input.refusal = .system(560_557_684)
        wait("called", 4) { board.notes["stopped"]?.after == 0 }
        record(2)
        interruption(.ended)
        record(4)
        wait(state: "waiting-user")
        XCTAssertEqual(board.notes["stopped"]?.after, 0)
        // iOS 27 says so long after it, and not always that the interruption has ended.
        input.refusal = nil
        NotificationCenter.default.post(
            name: .init("AVAudioSessionResumptionRecommendationNotification"), object: nil)
        wait(state: "recording")
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        XCTAssertEqual(gaps(try finish("long-call")).map(\.reason), ["call"])
    }

    func testACallDuringAPauseIsNoNews() throws {
        try begin("paused")
        record(1)
        try service.send(#"{"type":"pause"}"#)
        wait(state: "paused")
        wait("about the pause") { board.notes["stopped"]?.after == VoiceRecorder.longPause }
        interruption(.began)
        service.front(false)
        record(4)
        interruption(.ended)
        record(1)
        XCTAssertEqual(board.notes["stopped"]?.after, VoiceRecorder.longPause)
        XCTAssertEqual(awake.value, 0)
        service.front(true)
        try service.send(#"{"type":"resume"}"#)
        wait(state: "recording")
        record(0.5)
        _ = try finish("paused")
    }

    /// The notification only moves ahead, and the note grows.
    private func seeThatItGoesOn(_ when: String, line: UInt = #line) {
        let before = status()?["durationMs"] as? Int ?? 0
        record(4)
        XCTAssertEqual(
            board.notes["stopped"]?.after, VoiceRecorder.stoppedAfter, when, line: line)
        XCTAssertEqual(awake.value, 0, when, line: line)
        XCTAssertGreaterThan(status()?["durationMs"] as? Int ?? 0, before + 3_000, line: line)
        // And the next real break calls the person as ever.
        input.refusal = .system(561_015_905)
        service.front(false)
        interruption(.began)
        interruption(.ended)
        wait("called after \(when)", 2, line: line) { board.notes["stopped"]?.after == 0 }
        input.refusal = nil
        service.front(true)
        wait(state: "recording", line: line)
    }

    /// iOS may tell the end of an interruption when sound has long come back by itself.
    func testALateEndAfterTheLastChanceChangesNothing() throws {
        try begin("late-chance")
        record(1)
        service.front(false)
        interruption(.began)
        wait("armed again", 5) { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        interruption(.ended)
        seeThatItGoesOn("the last chance")
        _ = try finish("late-chance")
    }

    func testALateEndAfterTheAppCameChangesNothing() throws {
        try begin("late-front")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        service.front(true)
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        interruption(.ended)
        seeThatItGoesOn("the app came")
        _ = try finish("late-front")
    }

    /// Once the interruption has ended, a quiet moment is no part of it.
    func testZerosAfterALateEndAreNoCall() throws {
        try begin("late-zeros")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        service.front(true)
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        record(1)
        interruption(.ended)
        record(0.5)
        input.dead = "phone"
        record(4)
        XCTAssertEqual(status()?["state"] as? String, "recording")
        XCTAssertTrue(input.isOpen)
        input.dead = nil
        record(1)
        let session = try finish("late-zeros")
        XCTAssertEqual(gaps(session).map(\.reason), ["call"])
        XCTAssertGreaterThan(session["durationMs"] as! Int, 6_500)
    }

    func testALateEndAfterALostRouteChangesNothing() throws {
        try begin("late-route")
        record(1)
        service.front(false)
        interruption(.began, reason: 4)
        wait("opened anew") { input.opened.count == 2 }
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        interruption(.ended)
        seeThatItGoesOn("the route was lost")
        _ = try finish("late-route")
    }

    /// iOS gives the microphone back, but the call still has the sound.
    func testZerosAreNoSound() throws {
        try begin("zeros")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        input.dead = "phone"
        interruption(.ended)
        wait("only a while") { board.notes["stopped"]?.after == VoiceRecorder.zerosLater }
        let silent = VoiceTexts(language: "ko", device: "iPhone")("no-sound")
        XCTAssertEqual(board.notes["stopped"]?.title, silent)
        // Coming and going changes nothing about that.
        service.front(true)
        service.front(false)
        // The core says the same after ten seconds. It is told once, and nobody says it has stopped.
        record(11)
        XCTAssertEqual(board.notes["stopped"]?.after, VoiceRecorder.zerosLater)
        XCTAssertEqual(board.notes["stopped"]?.title, silent)
        XCTAssertNil(board.notes["no-sound"])
        input.dead = nil
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        _ = try finish("zeros")
    }

    func testAMicrophoneThatNeverGaveSoundGetsLessTime() throws {
        input.dead = "phone"
        try begin("deaf")
        wait("a shorter while") { board.notes["stopped"]?.after == VoiceRecorder.zerosAtFirst }
        input.dead = nil
        wait("armed") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        _ = try finish("deaf")
    }

    /// iOS does not always say that an interruption is over.
    func testTriesOnceMoreWhenNoEndIsTold() throws {
        try begin("no-end")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        XCTAssertEqual(awake.value, 1)
        wait("going on by itself", 4) { status()?["state"] as? String == "recording" }
        record(0.5)
        XCTAssertEqual(board.notes["stopped"]?.after, VoiceRecorder.stoppedAfter)
        XCTAssertEqual(gaps(try finish("no-end")).map(\.reason), ["call"])
    }

    func testCallsThePersonBeforeIOSStopsTheApp() throws {
        try begin("silent")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        input.refusal = .system(561_017_449)
        wait("called", 5) { board.notes["stopped"]?.after == 0 }
        wait("no longer kept awake", 3) { awake.value == 0 }
        // The call ends only now.
        input.refusal = nil
        interruption(.ended)
        wait(state: "recording")
        wait("no more calls") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        XCTAssertEqual(gaps(try finish("silent")).map(\.reason), ["call"])
    }

    /// iOS may give less time than the half minute.
    func testCallsThePersonWhenTheTimeIsOverSooner() throws {
        try begin("sooner")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        over.value?()
        XCTAssertEqual(board.notes["stopped"]?.after, 0)
        XCTAssertEqual(board.notes["stopped"]?.loud, true)
        interruption(.ended)
        wait(state: "recording")
        over.value?()
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        _ = try finish("sooner")
    }

    /// Neither of these is a call, and the app is stopped for them all the same.
    func testStaysAwakeForEveryBreak() throws {
        let breaks: [(String, () -> Void)] = [
            ("format", { [input] in input.breakOff() }),
            ("route", { [self] in interruption(.began, reason: 4) }),
            ("suspended", { [self] in interruption(.began, reason: 1) }),
            ("service", {
                NotificationCenter.default.post(
                    name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
            }),
        ]
        for (name, happens) in breaks {
            let session = "awake-\(name)"
            try begin(session)
            wait(state: "recording")
            wait("at rest") { awake.value == 0 }
            service.front(false)
            input.refusal = .system(561_015_905)
            happens()
            wait("kept awake for \(name)", 2) { awake.value == 1 }
            wait("told of \(name)", 5) { board.notes["stopped"]?.after == 0 }
            input.refusal = nil
            service.front(true)
            wait(state: "recording")
            wait("at rest again after \(name)") { awake.value == 0 }
            _ = try finish(session)
            news = []
        }
    }

    func testTellsOnLeavingWhatTheScreenSaid() throws {
        // The core tries again every three seconds, and its failure is to call the person here, not the
        // call that is due anyway.
        VoiceRecorder.callAfter = 6
        try begin("left")
        record(1)
        input.refusal = .system(561_017_449)
        interruption(.began)
        interruption(.ended)
        wait("a notice") { !((status()?["notices"] as? [Any]) ?? []).isEmpty }
        XCTAssertNil(board.notes["no-microphone"], "the screen shows it")
        service.front(false)
        wait("told") { board.notes["no-microphone"] != nil || board.notes["stopped"]?.after == 0 }
        wait("called", 5) { board.notes["stopped"]?.after == 0 }
        input.refusal = nil
        service.front(true)
        wait(state: "recording")
        _ = try finish("left")
    }

    func testTellsOnLeavingOnlyOnce() throws {
        VoiceRecorder.callAfter = 6
        try begin("once")
        record(1)
        input.refusal = .system(561_017_449)
        interruption(.began)
        interruption(.ended)
        wait("a notice") {
            let notices = status()?["notices"] as? [[String: Any]] ?? []
            return notices.contains { $0["type"] as? String == "no-microphone" }
        }
        service.front(false)
        // Answers only after the one before it is done.
        _ = service.state()
        XCTAssertNotNil(board.notes["no-microphone"], "the screen may have been lit for nobody")
        service.front(true)
        service.front(false)
        _ = service.state()
        XCTAssertNil(board.notes["no-microphone"], "it was told before")
        // Nothing is recorded in the background until the app is opened, so that is told all the same.
        wait("called", 8) { board.notes["stopped"]?.after == 0 }
        input.refusal = nil
        service.front(true)
        wait(state: "recording")
        _ = try finish("once")
    }

    func testTheNotificationForASuddenEndIsAlwaysDue() throws {
        try begin("sudden")
        wait("armed") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        XCTAssertEqual(board.notes["stopped"]?.loud, true)
        XCTAssertLessThan(VoiceRecorder.pushEvery * 2, VoiceRecorder.stoppedAfter)
        try service.send(#"{"type":"pause"}"#)
        wait(state: "paused")
        wait("about the pause") { board.notes["stopped"]?.after == VoiceRecorder.longPause }
        XCTAssertFalse(input.isOpen)
        try service.send(#"{"type":"resume"}"#)
        wait(state: "recording")
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        service.appEnds()
        XCTAssertEqual(board.notes["stopped"]?.after, 1)
        _ = try finish("sudden")
    }

    /// Leaves a recording as it lies there when the app is gone, as far as a copy of the folder can
    /// tell, and begins the app anew.
    private func endTheApp(while session: String) throws {
        let files = FileManager.default
        let copy = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try files.createDirectory(at: copy, withIntermediateDirectories: true)
        try files.copyItem(
            at: root.appendingPathComponent("sessions"), to: copy.appendingPathComponent("sessions"))
        try? files.removeItem(at: copy.appendingPathComponent("sessions/\(session)/recorder.lock"))
        _ = try finish(session)
        try files.removeItem(at: root)
        news = []
        root = copy
        memory.set(session, forKey: "ieum-voice-begun")
        service = makeService(copy)
        XCTAssertEqual(service.state()["interrupted"] as? String, session)
    }

    func testGoesOnWhereTheAppWasEnded() throws {
        try begin("ended")
        record(3)
        try endTheApp(while: "ended")
        service.front(true, resume: "another")
        XCTAssertEqual(service.state()["interrupted"] as? String, "ended")
        service.front(true, resume: "ended")
        wait(state: "recording")
        record(2)
        let session = try finish("ended")
        XCTAssertEqual((session["audio"] as! [Any]).count, 2)
        XCTAssertEqual(gaps(session).map(\.reason), ["system"])
    }

    func testEndsAnInterruptedOneAndKeepsItsSound() throws {
        try begin("given-up")
        record(3)
        try endTheApp(while: "given-up")
        let session = try service.recover("given-up")
        XCTAssertEqual(session["state"] as? String, "finished")
        XCTAssertGreaterThan(session["durationMs"] as! Int, 1_500)
        XCTAssertTrue(service.state()["interrupted"] is NSNull)
        // Asking again changes nothing.
        XCTAssertEqual(
            try service.recover("given-up")["durationMs"] as? Int, session["durationMs"] as? Int)
        for bad in ["", "../up", "a/b", String(repeating: "a", count: 65)] {
            XCTAssertThrowsError(try service.recover(bad))
            XCTAssertThrowsError(try begin(bad))
        }
    }

    func testANewFormatDoesNotBreakTheStream() throws {
        try begin("format")
        record(2)
        input.breakOff()
        record(2)
        // A change that leaves the stream running is none.
        input.stopped?()
        record(0.5)
        XCTAssertEqual(gaps(try finish("format")).count, 0)
        XCTAssertEqual(input.opened, ["phone", "phone"])
    }

    func testOpensAnewWhenTheSoundServiceWasReset() throws {
        try begin("reset")
        record(1)
        NotificationCenter.default.post(
            name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        wait("opened again") { input.opened.count == 2 }
        record(1)
        XCTAssertLessThan(gaps(try finish("reset")).map(\.ms).reduce(0, +), 600)
    }

    /// The sound service is reset while the microphone the core asked for after a break has given no
    /// sound yet. It was taken for one that does not work, and with no other left there was none for
    /// seconds.
    func testOpensAnewWhenTheServiceIsResetBeforeTheFirstSound() throws {
        input.present = [
            VoiceMicrophone(id: "headset", name: "Earphones"),
            VoiceMicrophone(id: "phone", name: "iPhone"),
        ]
        try begin("reset-early")
        record(1)
        input.present = [VoiceMicrophone(id: "phone", name: "iPhone")]
        NotificationCenter.default.post(name: AVAudioSession.routeChangeNotification, object: nil)
        input.firstSoundAfter = 0.5
        input.breakOff()
        wait("the phone's own asked for") { input.opened.last == "phone" }
        input.firstSoundAfter = 0.04
        NotificationCenter.default.post(
            name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        wait("opened again") { input.opened.filter { $0 == "phone" }.count == 2 }
        record(1)
        XCTAssertLessThan(gaps(try finish("reset-early")).map(\.ms).reduce(0, +), 1_000)
    }

    /// The last piece of the engine that a reset ended comes after the stream was opened again. It is
    /// older than the opening and left out: taken as the new stream's first sound it closed the break at
    /// once, and the sound lost while the engine started was not written down.
    func testALatePieceOfAnEngineThatIsGoneIsLeftOut() throws {
        try begin("late-piece")
        record(1)
        input.lateLastPiece = true
        input.openTakes = 0.15
        NotificationCenter.default.post(
            name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        wait("opened again") { input.opened.count == 2 }
        record(1)
        input.lateLastPiece = false
        input.openTakes = 0
        let lost = gaps(try finish("late-piece")).map(\.ms).reduce(0, +)
        XCTAssertGreaterThanOrEqual(lost, 140, "the time the engine took to start")
        XCTAssertLessThan(lost, 600)
    }

    private func heard() -> String? {
        (status()?["microphone"] as? [String: Any])?["id"] as? String
    }

    /// Records with earphones, pulls them out, and puts them in again a second later.
    private func pullEarphones(_ session: String) throws {
        let phone = VoiceMicrophone(id: "phone", name: "iPhone")
        let headset = VoiceMicrophone(id: "headset", name: "Earphones")
        func now(_ present: [VoiceMicrophone]) {
            input.present = present
            NotificationCenter.default.post(
                name: AVAudioSession.routeChangeNotification, object: nil)
        }
        input.present = [headset, phone]
        try begin(session)
        record(1)
        now([phone])
        input.breakOff()
        wait("on the phone's own") { heard() == "phone" }
        record(1)
        now([headset, phone])
    }

    func testGoesBackToTheEarphonesWhenTheyStay() throws {
        try pullEarphones("earphones")
        wait("back on the earphones", 16) { heard() == "headset" }
        record(1)
        XCTAssertLessThan(gaps(try finish("earphones")).map(\.ms).reduce(0, +), 500)
        XCTAssertEqual(news.filter { $0 == "switched" }.count, 2)
    }

    func testDoesNotStayOnEarphonesThatGiveNothing() throws {
        try pullEarphones("dead")
        input.dead = "headset"
        wait("a try of the earphones", 16) { input.opened.last == "headset" }
        wait("back on the phone's own") { input.opened.last == "phone" }
        record(1)
        XCTAssertEqual(heard(), "phone")
        let lost = gaps(try finish("dead")).map(\.ms).reduce(0, +)
        XCTAssertGreaterThan(lost, 1_500, "the time without sound is written down")
        XCTAssertLessThan(lost, 4_000)
    }

    func testMeasuresOnlyWhileNothingIsRecorded() throws {
        service.meter(on: true, microphone: nil)
        record(0.5)
        XCTAssertGreaterThan(service.state()["level"] as! Double, 0.2)
        try begin("meter")
        XCTAssertTrue(service.state()["level"] is NSNull)
        record(1)
        service.meter(on: true, microphone: nil)
        XCTAssertTrue(service.state()["level"] is NSNull)
        _ = try finish("meter")
    }

    func testWithoutPermissionTheMicrophoneStaysClosed() {
        // Nobody has allowed this test anything.
        XCTAssertThrowsError(
            try EngineInput().open(
                nil, VoiceTexts(language: "ko", device: "iPhone"), alone: false)
        ) { XCTAssertEqual($0 as? VoiceInputError, .notAllowed) }
    }

    func testOutlivesAnObjectiveCException() {
        XCTAssertTrue(ieum_survives {})
        XCTAssertFalse(
            ieum_survives { NSException(name: .genericException, reason: "test").raise() })
    }

    func testEveryLanguageHasEveryText() {
        XCTAssertEqual(VoiceTexts.tables.count, 22)
        for (language, table) in VoiceTexts.tables {
            XCTAssertEqual(Set(table.keys), Set(VoiceTexts.english.keys), language)
        }
        let texts = VoiceTexts(language: "ko-KR", device: "iPad")
        XCTAssertEqual(texts("mic-phone", texts.device), "iPad 마이크")
        XCTAssertTrue(texts.length(631_000).contains("10"))
        func ended(_ language: String) -> String { VoiceTexts(language: language, device: "iPhone")("ended") }
        XCTAssertEqual(ended("fr"), "Enregistrement terminé")
        XCTAssertEqual(ended("zh-Hant-TW"), "錄音已結束")
        // One the app does not have, such as a note's "auto", gets the phone's.
        let phone = VoiceTexts(language: nil, device: "iPhone")("ended")
        XCTAssertEqual(ended("fi"), phone)
        XCTAssertEqual(ended("auto"), phone)
        XCTAssertEqual(VoiceTexts(language: "auto", device: "iPhone").language,
                       VoiceTexts(language: nil, device: "iPhone").language)
    }
}
