import Foundation

public struct VoiceMicrophone: Equatable {
    public let id: String
    public let name: String

    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }

    var json: Json { ["id": id, "name": name] }
}

/// A piece of sound, channels interleaved.
public struct VoiceSound {
    public let samples: [Int16]
    public let rate: UInt32
    public let channels: UInt16
    /// When the last sample was captured, on `VoiceCore.bootMs`.
    public let bootMs: Int64

    var isSilent: Bool { samples.allSatisfy { $0 == 0 } }

    public init(samples: [Int16], rate: UInt32, channels: UInt16, bootMs: Int64) {
        self.samples = samples
        self.rate = rate
        self.channels = channels
        self.bootMs = bootMs
    }
}

/// Why a microphone did not open.
public enum VoiceInputError: Error, Equatable {
    /// The person has not allowed it.
    case notAllowed
    /// It is not there any more.
    case missing
    /// iOS said no, with this number. The numbers do not tell what helps: the same refusal comes
    /// under several of them.
    case system(Int)
}

/// Where the sound comes from. An iPhone hears one microphone at a time, so there is one input, and
/// opening another microphone moves it there. Tests put their own in its place.
public protocol VoiceInput: AnyObject {
    /// Called from a thread of the input's own.
    var heard: ((VoiceSound) -> Void)? { get set }
    /// The route or the format changed, and the stream may have broken off: `isRunning` tells. Called
    /// from a thread of the system's.
    var stopped: (() -> Void)? { get set }
    var isRunning: Bool { get }
    /// Another app is playing something now.
    var othersPlay: Bool { get }

    /// Best first.
    func microphones(_ texts: VoiceTexts) -> [VoiceMicrophone]
    /// Opens this microphone, or moves to it, and returns the one that is heard now. `alone`: other
    /// apps' sound stops for it.
    func open(_ id: String?, _ texts: VoiceTexts, alone: Bool) throws -> VoiceMicrophone
    /// Lets other apps' sound go on beside the open microphone again.
    func share()
    func close()
    /// The system's sound service has started anew, and everything it was told is forgotten.
    func reset()
    /// Gives the sound system back to other apps.
    func release()
}
