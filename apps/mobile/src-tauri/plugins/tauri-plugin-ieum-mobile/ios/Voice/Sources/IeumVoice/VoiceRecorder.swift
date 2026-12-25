import AVFoundation
import Foundation
import os

/// One recording. The core decides; this opens the microphone, listens to the system, and tells the
/// person what they cannot see. Everything runs on `hands` unless it says otherwise.
///
/// iOS stops an app in the background as soon as it neither plays nor records, and ends it without a
/// word when the person swipes it away. Nothing here runs then. So the notifications for those cases
/// are put up ahead of time: while recording, one that says it has stopped is always due in less than
/// a minute and is pushed ahead again and again. Once nobody pushes, it shows.
///
/// The same holds for a break. In the background the app has about half a minute then. It tries to go
/// on, tries once more before the time is over, and the notification that calls the person is due right
/// after. It is shown at once when iOS refuses, and taken back only when sound has really come: from
/// the moment the sound breaks off until then, it is on the screen or due (`seek`, `found`).
final class VoiceRecorder {
    let session: String
    private let hands: DispatchQueue
    private let core: VoiceCore
    private let input: VoiceInput
    private let board: VoiceBoard
    private let texts: VoiceTexts
    private let surroundings: VoiceSurroundings
    private let told: (Json) -> Void

    /// The core's numbers for what is heard, read by the microphone's thread. There are two while the
    /// chosen microphone is given a try. The core expects the old one to run on beside it, which an
    /// iPhone cannot do. So what the new one hears counts for both, and nothing is lost meanwhile.
    private let numbers = Locked<[UInt64]>([])
    /// When the microphone was last opened, set once it is open and before the core is told. What comes
    /// after that and was captured before it came from an engine that is gone: its last piece may come
    /// late, and taken as the new stream's first sound it would close the break at once. What comes
    /// while it opens is the old stream's, and reaches the core before the break begins.
    private let openedAt = Locked<Int64>(0)
    private var device: String?
    /// The microphone to go back to when the try fails.
    private var before: String??
    /// The system has the microphone and will say when it gives it back.
    private var interrupted = false
    private var inFront: Bool
    private var state = "recording"
    private var timer: DispatchSourceTimer?
    private var observers: [NSObjectProtocol] = []

    /// Nothing is heard although it should be. Read by the system's thread too.
    private let seeking = Locked(false)
    /// The notification that calls the person is on the screen.
    private let called = Locked(false)
    /// What the microphone has given since it was opened, if nobody has acted on it yet.
    private let fresh = Locked(Fresh.known)
    private enum Fresh { case nothing, zeros, known }
    /// The microphones that have given real sound in this recording.
    private var sounded: Set<String?> = []
    /// The system took the microphone away, and nothing has been heard since.
    private var taken = false
    private var letSleep: (() -> Void)?
    private var chances: [DispatchWorkItem] = []
    /// Other apps' sound was stopped for the microphone, to get it back in the background.
    private var alone = false
    /// The notices that hold now, as the core lists them.
    private var notices: [Json] = []
    /// Those of them that were posted. Forgotten once they are no longer true.
    private var posted: Set<String> = []

    /// The screen ended it, so no notification has to say so.
    var endedByScreen = false

    static let pushEvery: TimeInterval = 20
    static let stoppedAfter: TimeInterval = 50
    static let longPause: TimeInterval = 30 * 60
    /// After so long without sound in the background it tries once more, and after so long it calls
    /// the person. iOS gives about 30 seconds. Tests do not wait that long.
    static var lastChance: TimeInterval = 18
    static var callAfter: TimeInterval = 22
    /// A microphone may give nothing but zeros for so long, as in the core: one that has given sound
    /// before may just be in a quiet room.
    static let zerosAtFirst: TimeInterval = 10
    static let zerosLater: TimeInterval = 60

    /// `told` hears the core's lines, and `finished` as the last one.
    init(
        session: String, folder: URL, microphone: String?, resume: String?, inFront: Bool,
        input: VoiceInput, board: VoiceBoard, texts: VoiceTexts, surroundings: VoiceSurroundings,
        hands: DispatchQueue, told: @escaping (Json) -> Void
    ) throws {
        self.session = session
        self.hands = hands
        self.input = input
        self.board = board
        self.texts = texts
        self.surroundings = surroundings
        self.inFront = inFront
        self.told = told
        let devices = input.microphones(texts)
        core = try VoiceCore(
            folder: folder, microphone: microphone ?? devices.first?.id, resume: resume)
        core.tell("devices", ["devices": devices.map(\.json)])

        let core = self.core
        let numbers = self.numbers
        let fresh = self.fresh
        let openedAt = self.openedAt
        input.heard = { [weak self] sound in
            guard sound.bootMs > openedAt.value else { return }
            let all = numbers.value
            // Zeros of a new microphone are no sound of the old one, but a break.
            let heard = all.count > 1 && sound.isSilent ? all.suffix(1) : all[...]
            for number in heard { core.sound(sound, number: number) }
            let before = fresh.value
            if before == .known || all.isEmpty { return }
            let now = sound.isSilent ? Fresh.zeros : .known
            if now == before { return }
            fresh.value = now
            hands.async { [weak self] in now == .known ? self?.found() : self?.foundZeros() }
        }
        input.stopped = { [weak self] in
            hands.async { [weak self] in
                guard let self, !self.input.isRunning else { return }
                self.reopen()
            }
        }
        listen()
        seek()
        let timer = DispatchSource.makeTimerSource(queue: hands)
        timer.schedule(deadline: .now() + Self.pushEvery, repeating: Self.pushEvery)
        timer.setEventHandler { [weak self] in self?.push() }
        timer.resume()
        self.timer = timer
        // Keeps the recorder alive until the core has nothing more to say.
        let thread = Thread { [self] in
            while let line = core.next(waitMs: 60_000) {
                guard let told = VoiceJson.read(line) else { continue }
                hands.async { self.obey(told) }
            }
        }
        thread.name = "voice-commands"
        thread.qualityOfService = .userInitiated
        thread.start()
    }

    func send(_ event: String) -> Bool {
        if let type = VoiceJson.read(event)?["type"] as? String,
            type == "finish" || type == "discard-and-finish"
        {
            endedByScreen = true
        }
        return core.pass(event)
    }

    func status() -> Json? { core.status() }

    func front(_ inFront: Bool) {
        self.inFront = inFront
        guard inFront else {
            if seeking.value { seek(anew: true) }
            // What still holds goes on being true when nobody looks at it any more, also what the
            // recording screen showed: it may have been lit with nobody there. Said once, and not each
            // time the app is left.
            return notices.filter { !posted.contains($0["type"] as? String ?? "") }.forEach(alert)
        }
        if alone {
            // Not while the app is in the background: if the sound broke off over it, it could not be
            // got back there.
            alone = false
            input.share()
        }
        board.take(Self.alerts)
        if seeking.value {
            called.value = false
            callLater()
        }
        core.tell("app-came")
    }

    /// The system is about to end the app. The recording is left as it is, so that it can go on.
    func appEnds() {
        put("stopped", "open-app", after: 1)
    }

    // MARK: - The core's commands

    private func obey(_ line: Json) {
        switch line["type"] as? String {
        case "open":
            guard let wanted = (line["number"] as? NSNumber)?.uint64Value else { return }
            open(
                wanted, line["device"] as? String, trying: line["keepCurrent"] as? Bool ?? false)
        case "close":
            close((line["number"] as? NSNumber)?.uint64Value)
        case "status":
            guard let status = line["status"] as? Json else { return }
            let now = status["state"] as? String ?? state
            let changed = now != state
            state = now
            // Nobody waits for sound then.
            if rests, seeking.value { settle() }
            if changed { push() }
            notices = status["notices"] as? [Json] ?? []
            let standing = Set(notices.compactMap { $0["type"] as? String })
            posted.formIntersection(standing)
            board.take(Self.standing.filter { !standing.contains($0) })
            told(line)
        case "notify":
            // In front the app tells it, on whichever of its screens the person is.
            if let notice = line["notice"] as? Json, !inFront { alert(notice) }
            told(line)
        case "finished":
            over(line)
        default:
            break
        }
    }

    private func open(_ wanted: UInt64, _ id: String?, trying: Bool) {
        if trying, !numbers.value.isEmpty {
            before = .some(device)
        } else {
            before = nil
            numbers.value = []
            input.close()
        }
        do {
            let microphone = try trying ? input.open(id, texts, alone: alone) : open(id)
            openedAt.value = VoiceCore.bootMs
            device = id
            fresh.value = .nothing
            numbers.value.append(wanted)
            interrupted = false
            core.tell("opened", ["number": wanted, "device": microphone.json])
        } catch {
            if !trying { seek() }
            let why = refusal(error, of: id)
            core.tell("open-failed", ["number": wanted, "why": why])
            if trying { back() }
            // The core tells it only the first time.
            if !trying, why == "needs-person" { call() }
        }
    }

    /// Other apps go on sounding beside it. Only after the system had taken the microphone, only when
    /// iOS refuses that, and only when nobody's sound would stop, it is opened without.
    private func open(_ id: String?) throws -> VoiceMicrophone {
        do {
            let microphone = try input.open(id, texts, alone: false)
            alone = false
            return microphone
        } catch VoiceInputError.system(let number)
            where !inFront && (taken || alone) && !input.othersPlay
        {
            log(number)
            let microphone = try input.open(id, texts, alone: true)
            alone = true
            return microphone
        }
    }

    /// Why a microphone did not open, in the core's words. In the background every refusal means that
    /// the person has to open the app, whatever number iOS gives it. In front the core tries again.
    private func refusal(_ error: Error, of id: String?) -> String {
        switch error as? VoiceInputError {
        case .notAllowed:
            return "not-allowed"
        case .missing where input.microphones(texts).contains { $0.id != id }:
            // The core goes on to another one at once.
            return "failed"
        case let why:
            if case .system(let number) = why { log(number) }
            return inFront ? "failed" : "needs-person"
        }
    }

    /// Only the number: it says nothing about the person.
    private func log(_ number: Int) {
        os_log("the microphone did not open: %d", log: Self.log, type: .error, number)
    }

    private static let log = OSLog(subsystem: "com.ieumoffice.mobile", category: "voice")

    private func close(_ which: UInt64?) {
        guard let which else {
            before = nil
            numbers.value = []
            input.close()
            // For a pause the core says so next.
            return seek()
        }
        let tried = numbers.value.count > 1 && which == numbers.value.last
        numbers.value.removeAll { $0 == which }
        if numbers.value.isEmpty {
            input.close()
        } else if tried {
            back()
        } else {
            // The new microphone has won.
            before = nil
        }
    }

    /// The microphone that was given a try did not work.
    private func back() {
        guard case .some(let old) = before else { return }
        before = nil
        device = old
        reopen()
    }

    /// Opens the same stream again after the system has stopped it: earphones were plugged in, or the
    /// format changed. The core hears only that the sound goes on, or that it is lost.
    private func reopen() {
        guard let current = numbers.value.last, !interrupted else { return }
        seek()
        do {
            let microphone = try input.open(device, texts, alone: alone)
            openedAt.value = VoiceCore.bootMs
            fresh.value = .nothing
            core.tell("opened", ["number": current, "device": microphone.json, "restarted": true])
        } catch {
            lost()
        }
    }

    private func lost() {
        guard let current = numbers.value.first else { return }
        before = nil
        numbers.value = []
        input.close()
        seek()
        core.tell("lost", ["number": current])
    }

    private func over(_ line: Json) {
        timer?.cancel()
        timer = nil
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        observers = []
        numbers.value = []
        input.release()
        input.heard = nil
        input.stopped = nil
        state = "finished"
        settle()
        board.take(Self.alerts + ["stopped"])
        if !endedByScreen {
            switch line["reason"] as? String {
            case "disk": put("ended", "ended-disk")
            case "person": put("ended", "ended")
            default:
                // The recorder gave up: nobody finished it. The words Android has for it.
                let note = VoiceNote(
                    title: texts("open-app"), text: texts("ended-disk-text"), loud: true)
                board.put("ended", note, after: 0, session: session)
            }
        }
        told(line)
    }

    // MARK: - What the system says

    private func listen() {
        let center = NotificationCenter.default
        func on(_ name: Notification.Name, _ act: @escaping (VoiceRecorder, Json) -> Void) {
            observers.append(
                center.addObserver(forName: name, object: nil, queue: nil) { [weak self] note in
                    guard let self else { return }
                    let info = note.userInfo as? Json ?? [:]
                    hands.async { act(self, info) }
                })
        }
        on(AVAudioSession.interruptionNotification) { $0.interruption($1) }
        on(AVAudioSession.routeChangeNotification) { recorder, _ in recorder.tellDevices() }
        on(AVAudioSession.mediaServicesWereResetNotification) { recorder, _ in
            // Everything the sound system had given is dead. The same stream is opened again, as when
            // the system stops it. Told as lost, a microphone that had not given sound yet counted as
            // one that does not work: the next was tried, and with none left nothing for seconds.
            recorder.interrupted = false
            recorder.input.reset()
            recorder.reopen()
        }
        // From iOS 27 on, also when no end of an interruption was told. By its name, because the
        // system this is built for does not know it yet.
        on(.init("AVAudioSessionResumptionRecommendationNotification")) { recorder, _ in
            recorder.goOn()
        }
    }

    private func tellDevices() {
        core.tell("devices", ["devices": input.microphones(texts).map(\.json)])
    }

    private func interruption(_ info: Json) {
        let type = info[AVAudioSessionInterruptionTypeKey] as? UInt
        guard type == AVAudioSession.InterruptionType.began.rawValue else {
            return goOn()
        }
        switch info["AVAudioSessionInterruptionReasonKey"] as? UInt {
        case 1, 4:
            // The app had been stopped for a while, or the microphone's route is gone. Nobody else
            // has the microphone, and no word will come that it is free. Opened again at once, as after
            // a reset: told as lost while the microphone had given no sound yet, it would count as one
            // that does not work. In a call it is lost as before: reopen() waits for the call.
            if interrupted { lost() } else { reopen() }
        case let reason:
            interrupted = true
            taken = true
            input.close()
            seek(anew: true)
            // 2: an iPad's cover has switched its microphone off. Otherwise it is a call, or one of
            // the few other things that iOS does not tell from one.
            core.tell("interrupted", ["reason": reason == 2 ? "microphone" : "call"])
        }
    }

    /// Whoever had the microphone may have given it back.
    private func goOn() {
        // Sound may have come back before anybody says so. Then nothing is missing, and nothing would
        // take back the call for the person. The core still has to hear it, or it takes the next zeros
        // for the same interruption.
        guard interrupted || seeking.value else { return core.tell("interruption-ended") }
        interrupted = false
        seek(anew: true)
        core.tell("interruption-ended")
    }

    /// The person has paused the recording, or it is over: silence is as it should be.
    private var rests: Bool { state == "paused" || state == "finished" }

    /// Nothing is heard from here on. Asks iOS not to stop the app meanwhile, and has the person called
    /// when the time is over. `anew`: something has changed, and the time begins again.
    private func seek(anew: Bool = false) {
        guard !rests, anew || !seeking.value else { return }
        seeking.value = true
        // The new time first, so that there is no moment without any.
        let before = letSleep
        letSleep = surroundings.stayAwake(Self.caller(board, texts, session, seeking, called))
        before?()
        forget()
        // That recording goes on without sound is no longer true.
        board.take(["no-sound"])
        callLater()
        after(Self.lastChance) { recorder in
            // Not every interruption is told to have ended.
            recorder.interrupted = false
            recorder.core.tell("interruption-ended")
        }
        after(Self.callAfter) { $0.rest() }
    }

    /// Has the system show the call when the time is over, whether the app still runs or not. A stream
    /// of zeros gets longer, because the app runs on with it, and other words: opening the app would
    /// not help.
    private func callLater() {
        guard !called.value else { return }
        if fresh.value == .zeros, !interrupted, input.isRunning {
            let time = sounded.contains(device) ? Self.zerosLater : Self.zerosAtFirst
            let note = Self.note(texts, "no-sound", loud: true)
            return board.put("stopped", note, after: time, session: session)
        }
        put("stopped", "open-app", after: Self.callAfter)
        after(Self.callAfter) { $0.called.value = true }
    }

    private func call() { Self.caller(board, texts, session, seeking, called)() }

    /// Calls the person now. Needs nothing of the recorder: the system's thread may not wait for it.
    private static func caller(
        _ board: VoiceBoard, _ texts: VoiceTexts, _ session: String, _ seeking: Locked<Bool>,
        _ called: Locked<Bool>
    ) -> () -> Void {
        {
            guard seeking.value, !called.value else { return }
            called.value = true
            board.put("stopped", note(texts, "open-app"), after: 0, session: session)
        }
    }

    /// Does it then, unless sound has come or the app is in front, where nothing stops it.
    private func after(_ time: TimeInterval, _ act: @escaping (VoiceRecorder) -> Void) {
        let chance = DispatchWorkItem { [weak self] in
            guard let self, self.seeking.value, !self.inFront else { return }
            act(self)
        }
        chances.append(chance)
        hands.asyncAfter(deadline: .now() + time, execute: chance)
    }

    /// Real sound has come from the microphone that was opened last.
    private func found() {
        guard !interrupted, input.isRunning else { return }
        sounded.insert(device)
        settle()
        push()
    }

    /// It gives zeros: a call may still have it, or the room is quiet. The app runs on meanwhile.
    private func foundZeros() {
        guard seeking.value, !interrupted, input.isRunning else { return }
        rest()
        forget()
        callLater()
    }

    /// Nobody waits for sound any more.
    private func settle() {
        seeking.value = false
        called.value = false
        taken = false
        forget()
        rest()
    }

    private func forget() {
        chances.forEach { $0.cancel() }
        chances = []
    }

    private func rest() {
        letSleep?()
        letSleep = nil
    }

    // MARK: - What the person is told

    private static let standing = [
        "ask-after-break", "not-recording", "no-microphone", "microphone-not-allowed", "open-app",
        "no-sound", "no-speech", "paused-long", "disk-low", "cannot-write",
    ]
    private static let alerts = standing + ["switched", "ended"]

    private func alert(_ notice: Json) {
        guard let type = notice["type"] as? String, Self.alerts.contains(type) else { return }
        let length = (notice["lengthMs"] as? NSNumber)?.int64Value ?? 0
        let name = (notice["device"] as? Json)?["name"] as? String
        // There is one notification for this, whoever finds out. It is never taken for posted: with the
        // app in the background nothing is recorded until the person opens it again.
        if type == "open-app" { return call() }
        if type == "no-sound", seeking.value { return }
        posted.insert(type)
        put(type, type, name ?? texts.length(length))
    }

    private func put(
        _ key: String, _ text: String, _ value: String = "", after: TimeInterval = 0
    ) {
        board.put(key, Self.note(texts, text, value), after: after, session: session)
    }

    private static func note(
        _ texts: VoiceTexts, _ text: String, _ value: String = "", loud: Bool = false
    ) -> VoiceNote {
        VoiceNote(
            title: texts(text), text: texts(text + "-text", value),
            loud: loud || text == "open-app" || text == "not-recording")
    }

    /// Puts off the notification that shows when this stops running. While sound is sought, it calls the
    /// person and stays.
    private func push() {
        guard !seeking.value, state != "finished" else { return }
        if state != "paused" {
            put("stopped", "open-app", after: Self.stoppedAfter)
        } else if pushedFor != "paused" {
            // Counts from when the pause began.
            put("stopped", "paused-long", after: Self.longPause)
        }
        pushedFor = state
    }

    private var pushedFor = ""
}

/// A value two threads use.
final class Locked<Value> {
    private let lock = NSLock()
    private var held: Value

    init(_ value: Value) { held = value }

    var value: Value {
        get {
            lock.lock()
            defer { lock.unlock() }
            return held
        }
        set {
            lock.lock()
            defer { lock.unlock() }
            held = newValue
        }
    }
}
