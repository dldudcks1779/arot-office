import Foundation

/// What the app around the recorder can do for it.
public struct VoiceSurroundings {
    /// Asks iOS to let the app run for a while in the background. The returned function says that it
    /// is no longer needed. The one it is given is called, from any thread, when the time is over all
    /// the same; the app stops right after.
    public var stayAwake: (_ over: @escaping () -> Void) -> () -> Void

    public init(stayAwake: @escaping (_ over: @escaping () -> Void) -> () -> Void) {
        self.stayAwake = stayAwake
    }
}

/// The app's one recorder: begins recordings, remembers one that stopped without an end, and answers
/// the screens. May be called from any thread, but not from `changed`.
public final class VoiceService {
    /// Posted before a recording begins and when it has ended, with whether one runs. `HearService`
    /// makes way for it before its observer returns.
    static let recording = Notification.Name("ieum-voice-recording")

    /// There is something new to ask for. Called on the main thread.
    public var changed: (() -> Void)?

    private let hands = DispatchQueue(label: "com.ieumoffice.mobile.voice", qos: .userInitiated)
    private let root: URL
    private let makeInput: () -> VoiceInput
    private let board: VoiceBoard
    private let memory: UserDefaults
    private let device: String
    private let surroundings: VoiceSurroundings

    private var recorder: VoiceRecorder? {
        didSet {
            guard recorder == nil, oldValue != nil else { return }
            NotificationCenter.default.post(name: Self.recording, object: false)
        }
    }
    private var news: [Json] = []
    private var inFront = true
    private var meter: (input: VoiceInput, loudest: Locked<Int32>)?
    /// For the list of microphones while nothing is recorded.
    private lazy var idle = makeInput()

    private static let begun = "ieum-voice-begun"
    private static let language = "ieum-voice-language"
    private static let microphone = "ieum-voice-microphone"
    private static let mostNews = 50

    /// `root` is `voice` in the app's data. `device` is "iPhone" or "iPad".
    public init(
        root: URL, device: String, board: VoiceBoard, memory: UserDefaults,
        surroundings: VoiceSurroundings, makeInput: @escaping () -> VoiceInput
    ) {
        self.root = root
        self.device = device
        self.board = board
        self.memory = memory
        self.surroundings = surroundings
        self.makeInput = makeInput
    }

    /// A folder name and nothing else: it becomes part of a path.
    static func isSession(_ id: String) -> Bool {
        (1...64).contains(id.count)
            && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
    }

    private func folder(_ session: String) throws -> URL {
        guard Self.isSession(session) else { throw VoiceRefusal("damaged") }
        return root.appendingPathComponent("sessions/\(session)", isDirectory: true)
    }

    private var texts: VoiceTexts {
        VoiceTexts(language: memory.string(forKey: Self.language), device: device)
    }

    /// The recording that was begun and has not been heard to end. Outlives the app.
    private var begun: String? { memory.string(forKey: Self.begun) }

    private var interrupted: String? { recorder == nil ? begun : nil }

    /// Everything but the permission, which the caller knows.
    public func state() -> [String: Any] {
        hands.sync { () -> [String: Any] in
            var level: Any = NSNull()
            if let loudest = meter?.loudest {
                level = Double(loudest.value) / 32_768
                loudest.value = 0
            }
            let values = try? root.deletingLastPathComponent()
                .resourceValues(forKeys: [.volumeAvailableCapacityKey])
            let free = UInt64(max(0, values?.volumeAvailableCapacity ?? .max))
            defer { news = [] }
            return [
                "session": VoiceJson.orNull(recorder?.session),
                "status": VoiceJson.orNull(recorder?.status()),
                "interrupted": VoiceJson.orNull(interrupted),
                "news": news,
                "microphones": (meter?.input ?? idle).microphones(texts).map(\.json),
                "level": level,
                "lowSpace": free < VoiceCore.lowAtStart,
            ]
        }
    }

    /// Begins a recording, or goes on in an interrupted one. The microphone must be allowed by now.
    public func begin(
        session: String, microphone: String?, language: String?, resume: Bool
    ) throws {
        try hands.sync {
            memory.set(language, forKey: Self.language)
            memory.set(microphone, forKey: Self.microphone)
            try start(session, resume: resume)
        }
    }

    private func start(_ session: String, resume: Bool) throws {
        if let recorder {
            if recorder.session == session { return }
            throw VoiceRefusal("in-use")
        }
        let folder = try folder(session)
        stopMeter()
        try Self.prepare(root)
        board.take(["stopped", "ended"])
        NotificationCenter.default.post(name: Self.recording, object: true)
        do {
            recorder = try VoiceRecorder(
                session: session, folder: folder, microphone: memory.string(forKey: Self.microphone),
                resume: resume ? "system" : nil, inFront: inFront, input: makeInput(), board: board,
                texts: texts, surroundings: surroundings, hands: hands
            ) { [weak self] in self?.hear($0) }
        } catch {
            NotificationCenter.default.post(name: Self.recording, object: false)
            throw error
        }
        memory.set(session, forKey: Self.begun)
        tellChanged()
    }

    /// Recordings stay on this phone, and the models need no copy: backups leave them out. They must
    /// also be writable while the phone is locked.
    static func prepare(_ root: URL) throws {
        do {
            let files = FileManager.default
            let open: [FileAttributeKey: Any] = [
                .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication
            ]
            try files.createDirectory(
                at: root, withIntermediateDirectories: true, attributes: open)
            try files.setAttributes(open, ofItemAtPath: root.path)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            var marked = root
            try marked.setResourceValues(values)
        } catch {
            throw VoiceRefusal("disk")
        }
    }

    private func hear(_ line: Json) {
        switch line["type"] as? String {
        case "finished":
            recorder = nil
            memory.removeObject(forKey: Self.begun)
            remember(line)
        case "notify":
            if let notice = line["notice"] as? Json { remember(notice) }
        default:
            break
        }
        tellChanged()
    }

    private func remember(_ line: Json) {
        news.append(line)
        news.removeFirst(max(0, news.count - Self.mostNews))
    }

    private func tellChanged() {
        DispatchQueue.main.async { [weak self] in self?.changed?() }
    }

    /// Passes one of the core's events on. `src/recorder.rs` lets only a person's wishes through.
    public func send(_ event: String) throws {
        try hands.sync {
            guard let recorder, recorder.send(event) else { throw VoiceRefusal("not-recording") }
        }
    }

    /// Ends a folder that nobody records into any more, and returns its session.json.
    public func recover(_ session: String) throws -> [String: Any] {
        try hands.sync { () -> [String: Any] in
            let done = try VoiceCore.recover(try folder(session))
            if begun == session { memory.removeObject(forKey: Self.begun) }
            board.take(["stopped"])
            return done
        }
    }

    /// Measures the loudness while the start screen shows it.
    public func meter(on: Bool, microphone: String?) {
        hands.sync {
            stopMeter()
            guard on, recorder == nil else { return }
            let input = makeInput()
            let loudest = Locked<Int32>(0)
            input.heard = { sound in
                let peak = sound.samples.reduce(Int32(0)) { max($0, abs(Int32($1))) }
                loudest.value = max(loudest.value, peak)
            }
            let wanted = microphone ?? input.microphones(texts).first?.id
            guard (try? input.open(wanted, texts, alone: false)) != nil else { return input.release() }
            meter = (input, loudest)
        }
    }

    private func stopMeter() {
        meter?.input.release()
        meter = nil
    }

    /// `resume`: the session named by the notification that brought the app to the front.
    public func front(_ inFront: Bool, resume: String? = nil) {
        hands.async { [self] in
            self.inFront = inFront
            if !inFront { stopMeter() }
            if let resume, resume == interrupted {
                do {
                    try start(resume, resume: true)
                } catch {
                    // It had ended just before the app did.
                    if (error as? VoiceRefusal)?.word == "closed" {
                        memory.removeObject(forKey: Self.begun)
                    }
                    tellChanged()
                }
            }
            recorder?.front(inFront)
        }
    }

    /// Waits until it is done: iOS ends the app right after.
    public func appEnds() {
        hands.sync { recorder?.appEnds() }
    }
}
