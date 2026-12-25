import Foundation

/// Writes notes down inside the app, one after another, and fetches the models for it. iOS lets the
/// app do this only while it is in front, so in the background it rests and goes on from there. It
/// gives its memory back for a recording, which needs the app to stay alive. May be called from any
/// thread, but not from `changed`.
public final class HearService {
    /// There is something new to ask for. Called on the main thread.
    public var changed: (() -> Void)?
    /// Whether the screen should stay on, because in the dark the app stops. Called on the main thread.
    public var awake: ((Bool) -> Void)?

    private let hands = DispatchQueue(label: "com.ieumoffice.mobile.voice-hearing")
    private let root: URL
    private let available: Bool
    private var recording: NSObjectProtocol?

    private var inFront = true
    private let records = Locked(false)
    private var fetch: ModelFetch?
    /// The models were asked for by themselves, not for a note.
    private var fetchAlone = false
    /// Notes that wait for the models, as they came.
    private var pending: [(job: String, note: Json)] = []
    private var ended: [Json] = []
    private var isAwake = false
    /// Names the note that is being written down while the engine is at work on it. It is there at
    /// the start only when the app died of that: iOS does not say so, and `died` tells the screens
    /// not to go on by themselves, which could go on for ever.
    private let mark: URL
    private var marked: Json?

    /// An iPhone with 4 GB shows a little less. Those before iOS 16 are left out on purpose.
    private static let leastMemory: UInt64 = 3_500_000_000

    /// `root` is `voice` in the app's data.
    public init(root: URL) {
        self.root = root
        mark = root.appendingPathComponent("hearing-now.json")
        if #available(iOS 16, *) {
            available = ProcessInfo.processInfo.physicalMemory >= Self.leastMemory && HearCore.can
        } else {
            available = false
        }
        guard available else { return }
        HearCore.open(root)
        if let text = try? String(contentsOf: mark, encoding: .utf8) {
            if let note = VoiceJson.read(text) { end(note, "died") }
            try? FileManager.default.removeItem(at: mark)
        }
        recording = NotificationCenter.default.addObserver(
            forName: VoiceService.recording, object: nil, queue: nil
        ) { [weak self] told in
            let records = told.object as? Bool ?? false
            self?.records.value = records
            if records { Self.makeWay() }
            self?.hands.async { [weak self] in self?.rest() }
        }
        let thread = Thread { [weak self] in
            while self != nil {
                guard let line = HearCore.next(waitMs: 10_000) else { continue }
                self?.hands.async { [weak self] in self?.obey(line) }
            }
        }
        thread.name = "voice-hearing-lines"
        thread.start()
    }

    deinit {
        if let recording { NotificationCenter.default.removeObserver(recording) }
    }

    /// Waits until the engine has let go, so that nothing it does can end a recording that begins. The
    /// recording is worth more than certainty, so not for long.
    private static func makeWay() {
        HearCore.rest("let-go")
        let end = Date() + 1
        while HearCore.now()["working"] as? Bool == true, Date() < end {
            Thread.sleep(forTimeInterval: 0.02)
        }
    }

    private func obey(_ line: Json) {
        if line["type"] as? String == "ended" { ended.append(line) }
        tellChanged()
    }

    private func tellChanged() {
        let now = HearCore.now()
        // Comparing voices is nothing anybody waits for: the note has its text, so the screen may go
        // dark, and a death is nothing to tell of. `NoteDoc` counts how often it is tried.
        let writes = (now["resting"] as? Bool == false ? now["current"] as? Json : nil)
            .flatMap { $0["quiet"] as? Bool == true ? nil : $0 }
        remember(writes)
        // Not while it stands still for a recording, or for want of a network: that can take hours.
        let comes = fetch.map { $0.waiting == nil && !records.value } ?? false
        let awake = writes != nil || comes
        let turns = awake != isAwake
        isAwake = awake
        DispatchQueue.main.async { [weak self] in
            if turns { self?.awake?(awake) }
            self?.changed?()
        }
    }

    private func remember(_ writes: Json?) {
        let note = writes.map { ["session": $0["session"]!, "redo": $0["redo"]!] }
        guard (note == nil) != (marked == nil) || note?["session"] as? String != marked?["session"] as? String
            || note?["redo"] as? Bool != marked?["redo"] as? Bool
        else { return }
        marked = note
        if let note {
            try? VoiceJson.text(note).write(to: mark, atomically: true, encoding: .utf8)
        } else {
            try? FileManager.default.removeItem(at: mark)
        }
    }

    private func rest() {
        HearCore.rest(records.value ? "let-go" : inFront ? "" : "pause")
        tellChanged()
    }

    public func front(_ inFront: Bool) {
        hands.async { [self] in
            self.inFront = inFront
            fetch?.front(inFront)
            if available { rest() }
        }
    }

    /// The phone is too hot (`hot`), or iOS wants memory back (`memory`). What was heard stays.
    public func give(up why: String) {
        hands.async { [self] in
            if available, HearCore.now()["current"] is Json { HearCore.stop("", why) }
        }
    }

    public func state() -> [String: Any] {
        guard available else { return ["available": false] }
        return hands.sync { () -> [String: Any] in
            var state = HearCore.now()
            let waits = pending.map { ["session": $0.note["session"]!, "redo": $0.note["redo"]!] }
            state["available"] = true
            state["waiting"] = (state["waiting"] as? [Any] ?? []) + waits
            state["fetch"] = VoiceJson.orNull(
                fetch.map {
                    ["bytes": $0.bytes, "have": $0.have, "waiting": VoiceJson.orNull($0.waiting)]
                })
            state["ended"] = ended
            ended = []
            return state
        }
    }

    /// `job` is nil to fetch the models only, `wifiOnly` nil to fetch nothing.
    public func hear(_ job: String?, wifiOnly: Bool?) throws {
        guard available else { throw VoiceRefusal("not-available") }
        try VoiceService.prepare(root)
        try hands.sync {
            defer { tellChanged() }
            let refusal = job.map(HearCore.add) ?? "no-model"
            guard let refusal else { return }
            guard refusal == "no-model", let wifiOnly else { throw VoiceRefusal(refusal) }
            if let job {
                guard let note = VoiceJson.read(job) else { throw VoiceRefusal("damaged") }
                let named: Json = [
                    "session": note["session"] as? String ?? "",
                    "redo": note["redo"] as? Bool ?? false,
                ]
                pending.append((job, named))
            } else {
                fetchAlone = true
            }
            if let fetch { return fetch.use(wifiOnly: wifiOnly) }
            let fetch = ModelFetch(
                wifiOnly: wifiOnly, inFront: inFront, hands: hands,
                changed: { [weak self] in self?.tellChanged() },
                ended: { [weak self] in self?.fetched($0) })
            self.fetch = fetch
            // Not from in here: it may end at once.
            hands.async { fetch.start() }
        }
    }

    private func fetched(_ why: String?) {
        fetch = nil
        let waited = pending
        pending = []
        for (job, note) in waited {
            if let refusal = why ?? HearCore.add(job) { end(note, refusal) }
        }
        if fetchAlone { end(["session": NSNull(), "redo": false], why ?? "done") }
        fetchAlone = false
        tellChanged()
    }

    private func end(_ note: Json, _ why: String) {
        ended.append(note.merging(["type": "ended", "why": why]) { $1 })
    }

    /// Ends one note, or everything, fetching included.
    public func stop(_ session: String?) {
        guard available else { return }
        hands.sync {
            HearCore.stop(session ?? "", "stopped")
            let meant = { (note: Json) in session == nil || note["session"] as? String == session }
            pending.filter { meant($0.note) }.forEach { end($0.note, "stopped") }
            pending.removeAll { meant($0.note) }
            if session == nil || (pending.isEmpty && !fetchAlone) { fetch?.stop() }
            tellChanged()
        }
    }

    public func removeModels() throws {
        guard available else { throw VoiceRefusal("not-available") }
        stop(nil)
        if !HearCore.removeModels() { throw VoiceRefusal("disk") }
    }
}
