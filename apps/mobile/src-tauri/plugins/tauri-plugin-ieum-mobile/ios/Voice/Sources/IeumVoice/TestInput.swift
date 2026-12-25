#if DEBUG
import Foundation

/// A known sound in the microphone's place, so that a test can tell which part of it is missing from
/// a note. Debug builds only. The value of a sample depends only on when it is due: a tone that
/// climbs from 400 to 2000 Hz every ten seconds, the one of TestSound.kt on Android, which
/// `scripts/voice-test-sound.mjs` reads back.
public final class TestInput: VoiceInput {
    public var heard: ((VoiceSound) -> Void)? {
        get { listener.value }
        set { listener.value = newValue }
    }
    public var stopped: (() -> Void)?
    public var isRunning: Bool { isOpen && !broken }

    /// What there is to open, best first, and whether opening works.
    public var present = [VoiceMicrophone(id: "phone", name: "Test")]
    public var refusal: VoiceInputError?
    /// The id of a microphone that opens and gives nothing but zeros.
    public var dead: String? {
        get { deaf.value }
        set { deaf.value = newValue }
    }
    public private(set) var opened: [String?] = []
    public private(set) var isOpen = false
    /// Whether other apps' sound was stopped for it, at each opening and after `share`.
    public private(set) var alone: [Bool] = []
    /// iOS gives the microphone to nobody who shares it.
    public var refusesSharing = false
    public var othersPlay = false
    /// How long a stream that was just opened gives nothing.
    public var firstSoundAfter: TimeInterval = 0.04
    /// How long opening takes. Nothing is captured meanwhile.
    public var openTakes: TimeInterval = 0
    /// A reset leaves the engine's last piece to come after the next opening, as a tap callback that
    /// was under way may, instead of dropping it.
    public var lateLastPiece = false
    private var late: VoiceSound?
    private var broken = false
    private let listener = Locked<((VoiceSound) -> Void)?>(nil)

    private static let rate = 48_000
    private static let period = 10.0
    private let queue = DispatchQueue(label: "test-input", qos: .userInteractive)
    private var timer: DispatchSourceTimer?
    private var next: Int64 = 0
    private let deaf = Locked<String?>(nil)
    private var current = ""

    public init() {}

    public func microphones(_ texts: VoiceTexts) -> [VoiceMicrophone] { present }

    /// The system changes the route or the format, and the stream breaks off.
    public func breakOff() {
        broken = true
        stopped?()
    }

    public func share() { alone.append(false) }

    /// The sound service is gone, and with it what was captured and not given yet: AVAudioEngine drops
    /// the buffer it was filling.
    public func reset() {
        guard isOpen else { return }
        isOpen = false
        timer?.cancel()
        timer = nil
        if lateLastPiece { late = queue.sync { due() } }
    }

    public func open(
        _ id: String?, _ texts: VoiceTexts, alone: Bool
    ) throws -> VoiceMicrophone {
        close()
        opened.append(id)
        self.alone.append(alone)
        if let refusal { throw refusal }
        // !rec, what Apple documents for an app that mixes
        if refusesSharing, !alone { throw VoiceInputError.system(561_145_187) }
        guard let microphone = present.first(where: { id == nil || $0.id == id }) else {
            throw VoiceInputError.missing
        }
        if openTakes > 0 { Thread.sleep(forTimeInterval: openTakes) }
        isOpen = true
        broken = false
        current = microphone.id
        next = VoiceCore.bootMs * 48
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + firstSoundAfter, repeating: 0.04)
        timer.setEventHandler { [weak self] in self?.give() }
        timer.resume()
        self.timer = timer
        if let piece = late {
            late = nil
            queue.asyncAfter(deadline: .now() + 0.01) { [weak self] in self?.heard?(piece) }
        }
        return microphone
    }

    /// Everything that is due by now, however late the timer is.
    private func give() {
        if let sound = due() { heard?(sound) }
    }

    private func due() -> VoiceSound? {
        let now = VoiceCore.bootMs
        let count = Int(now * 48 - next)
        guard count > 0 else { return nil }
        let silent = current == dead
        let samples = (0..<count).map { silent ? 0 : Self.value(next + Int64($0)) }
        next += Int64(count)
        return VoiceSound(samples: samples, rate: UInt32(Self.rate), channels: 1, bootMs: now)
    }

    private static func value(_ sample: Int64) -> Int16 {
        let t = Double(sample % Int64(period * Double(rate))) / Double(rate)
        let turns = 400 * t + 1_600 * t * t / (2 * period)
        return Int16(sin(2 * .pi * turns) * 12_000)
    }

    public func close() {
        guard isOpen else { return }
        isOpen = false
        timer?.cancel()
        timer = nil
        // What is due by now was heard.
        queue.sync { give() }
    }

    public func release() { close() }
}
#endif
