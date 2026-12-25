import Foundation

/// The recorder's own words: notifications and microphone names. They live in code because a static
/// library brings no resources into the app. English and Korean are written here, the other languages
/// in `VoiceTextsInOtherLanguages.swift`.
public struct VoiceTexts {
    /// The app's language, which need not be the phone's.
    public let language: String
    /// "iPhone" or "iPad".
    public let device: String
    private let table: [String: String]

    public init(language: String?, device: String) {
        // One the app has no texts in, such as "auto" (the language a note is spoken in, sent by
        // mistake), leaves the phone's; one the phone's is not in either gets English.
        let wanted = [language, Locale.preferredLanguages.first].compactMap { $0 }
            .first { Self.tables[Self.short($0)] != nil } ?? "en"
        self.language = wanted
        self.device = device
        table = Self.tables[Self.short(wanted)] ?? Self.english
    }

    /// "ko-KR" uses "ko". The phone writes "zh-Hant-TW" for what the app calls "zh-TW".
    static func short(_ language: String) -> String {
        let traditional = ["zh-Hant", "zh-TW", "zh-HK", "zh-MO"].contains { language.hasPrefix($0) }
        return traditional ? "zh-TW" : String(language.prefix { $0 != "-" })
    }

    func callAsFunction(_ key: String, _ value: String = "") -> String {
        (table[key] ?? Self.english[key] ?? "").replacingOccurrences(of: "{}", with: value)
    }

    /// "1 hour, 2 minutes"
    func length(_ ms: Int64) -> String {
        let formatter = DateComponentsFormatter()
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = Locale(identifier: language)
        formatter.calendar = calendar
        formatter.unitsStyle = .full
        formatter.allowedUnits = [.hour, .minute]
        return formatter.string(from: Double(max(60_000, ms)) / 1000) ?? ""
    }

    static let tables = [
        "en": english, "ko": korean, "zh": zh, "zh-TW": zhTW, "ja": ja, "fr": fr, "de": de, "es": es,
        "pt": pt, "it": italian, "nl": nl, "pl": pl, "cs": cs, "ru": ru, "tr": tr, "vi": vi,
        "id": indonesian, "ms": ms, "th": th, "hi": hi, "ar": ar, "he": he,
    ]

    static let english = [
        "mic-phone": "{} microphone",
        "mic-headset": "Headset microphone",
        "ask-after-break": "Keep the part after the break?",
        "ask-after-break-text":
            "Recording stopped for {} and is running again. Tap to choose. It keeps recording until you do.",
        "not-recording": "Nothing is being recorded",
        "not-recording-text": "Recording stopped {} ago. Open the app to go on.",
        "no-microphone": "No microphone works",
        "no-microphone-text": "Recording goes on as soon as one does.",
        "microphone-not-allowed": "The microphone is not allowed",
        "microphone-not-allowed-text": "Allow it in the settings to go on recording.",
        "open-app": "Recording has stopped",
        "open-app-text": "Tap to go on. What was recorded is safe.",
        "no-sound": "The microphone gives no sound",
        "no-sound-text": "Recording is still running.",
        "no-speech": "Still recording",
        "no-speech-text": "No one has spoken for 30 minutes.",
        "paused-long": "Recording is still paused",
        "paused-long-text": "It has been paused for 30 minutes.",
        "disk-low": "Little space left",
        "disk-low-text": "When it runs out, the recording is saved and ends.",
        "cannot-write": "The recording cannot be saved",
        "cannot-write-text": "Free some space. The sound is kept in memory until then.",
        "switched": "Microphone changed",
        "switched-text": "Recording goes on with: {}",
        "ended": "Recording finished",
        "ended-text": "Tap to save it.",
        "ended-disk": "Recording ended: no space left",
        "ended-disk-text": "Everything up to here is safe. Tap to save it.",
    ]

    static let korean = [
        "mic-phone": "{} 마이크",
        "mic-headset": "이어폰 마이크",
        "ask-after-break": "이어진 부분도 남길까요?",
        "ask-after-break-text":
            "{} 동안 끊겼다가 다시 녹음하고 있습니다. 눌러서 고르세요. 고르기 전까지 계속 녹음합니다.",
        "not-recording": "지금 녹음되지 않고 있습니다",
        "not-recording-text": "{} 전에 끊겼습니다. 앱을 열면 이어서 녹음합니다.",
        "no-microphone": "쓸 수 있는 마이크가 없습니다",
        "no-microphone-text": "마이크가 생기면 바로 이어서 녹음합니다.",
        "microphone-not-allowed": "마이크 사용이 허용되지 않았습니다",
        "microphone-not-allowed-text": "설정에서 허용하면 이어서 녹음합니다.",
        "open-app": "녹음이 멈췄습니다",
        "open-app-text": "눌러서 이어 가세요. 지금까지 녹음한 것은 남아 있습니다.",
        "no-sound": "마이크에서 소리가 들어오지 않습니다",
        "no-sound-text": "녹음은 계속하고 있습니다.",
        "no-speech": "아직 녹음하고 있습니다",
        "no-speech-text": "30분 동안 말소리가 없었습니다.",
        "paused-long": "녹음이 멈춘 채로 있습니다",
        "paused-long-text": "잠시 멈춘 지 30분이 지났습니다.",
        "disk-low": "저장 공간이 얼마 남지 않았습니다",
        "disk-low-text": "공간이 다 차면 거기까지 저장하고 마칩니다.",
        "cannot-write": "녹음을 저장하지 못하고 있습니다",
        "cannot-write-text": "저장 공간을 비워 주세요. 그때까지 소리를 메모리에 두고 있습니다.",
        "switched": "마이크가 바뀌었습니다",
        "switched-text": "지금 녹음하는 마이크: {}",
        "ended": "녹음을 마쳤습니다",
        "ended-text": "눌러서 저장하세요.",
        "ended-disk": "저장 공간이 다 차서 녹음을 마쳤습니다",
        "ended-disk-text": "여기까지 녹음한 것은 남아 있습니다. 눌러서 저장하세요.",
    ]
}
