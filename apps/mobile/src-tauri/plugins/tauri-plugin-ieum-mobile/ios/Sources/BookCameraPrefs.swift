import Foundation

/// Capture settings state for `BookCameraViewController` (spec section 5.2).
///
/// All settings except `flash` are persisted across sessions in `UserDefaults.standard`.
/// `flash` always starts off and is intentionally never persisted.
internal struct BookCameraSettingsState: Equatable {
    static let layoutSingle = "single"
    static let layoutSpread = "spread"
    static let layoutAuto = "auto"

    static let modePageTurn = "page-turn"
    static let modeInterval = "interval"
    static let modeManual = "manual"

    static let orderLeftFirst = "left-first"
    static let orderRightFirst = "right-first"

    static let defaultIntervalSec = 5
    static let intervalOptions: [Int] = [3, 5, 7, 10]

    var layout: String
    var captureMode: String
    var intervalSec: Int
    var fingerRemoval: Bool
    var spreadOrder: String
    var flash: Bool

    init(
        layout: String = BookCameraSettingsState.layoutSpread,
        captureMode: String = BookCameraSettingsState.modePageTurn,
        intervalSec: Int = BookCameraSettingsState.defaultIntervalSec,
        fingerRemoval: Bool = true,
        spreadOrder: String = BookCameraSettingsState.orderLeftFirst,
        flash: Bool = false
    ) {
        self.layout = Self.normalizeLayout(layout)
        self.captureMode = Self.normalizeCaptureMode(captureMode)
        self.intervalSec = Self.normalizeIntervalSec(intervalSec)
        self.fingerRemoval = fingerRemoval
        self.spreadOrder = Self.normalizeSpreadOrder(spreadOrder)
        self.flash = flash
    }

    init(args: BookCameraSettingsArgs?) {
        self.init(
            layout: Self.normalizeLayout(args?.layout),
            captureMode: Self.normalizeCaptureMode(args?.captureMode),
            intervalSec: Self.normalizeIntervalSec(args?.intervalSec ?? Self.defaultIntervalSec),
            fingerRemoval: args?.fingerRemoval ?? true,
            spreadOrder: Self.normalizeSpreadOrder(args?.spreadOrder),
            flash: false
        )
    }

    static func normalizeLayout(_ raw: String?) -> String {
        switch raw {
        case layoutSingle, layoutSpread, layoutAuto:
            return raw!
        default:
            return layoutSpread
        }
    }

    static func normalizeCaptureMode(_ raw: String?) -> String {
        switch raw {
        case modePageTurn, modeInterval, modeManual:
            return raw!
        default:
            return modePageTurn
        }
    }

    static func normalizeIntervalSec(_ raw: Int) -> Int {
        return intervalOptions.contains(raw) ? raw : defaultIntervalSec
    }

    static func normalizeSpreadOrder(_ raw: String?) -> String {
        switch raw {
        case orderLeftFirst, orderRightFirst:
            return raw!
        default:
            return orderLeftFirst
        }
    }
}

/// Persistence helper for iOS book camera capture settings (spec section 5.2).
internal enum BookCameraPrefs {
    private static let keyLayout = "ieum_book_camera_layout"
    private static let keyCaptureMode = "ieum_book_camera_capture_mode"
    private static let keyIntervalSec = "ieum_book_camera_interval_sec"
    private static let keyFingerRemoval = "ieum_book_camera_finger_removal"
    private static let keySpreadOrder = "ieum_book_camera_spread_order"

    static func load(fallback: BookCameraSettingsState) -> BookCameraSettingsState {
        let defaults = UserDefaults.standard
        let layout: String
        if let saved = defaults.string(forKey: keyLayout) {
            layout = BookCameraSettingsState.normalizeLayout(saved)
        } else {
            layout = BookCameraSettingsState.normalizeLayout(fallback.layout)
        }

        let captureMode: String
        if let saved = defaults.string(forKey: keyCaptureMode) {
            captureMode = BookCameraSettingsState.normalizeCaptureMode(saved)
        } else {
            captureMode = BookCameraSettingsState.normalizeCaptureMode(fallback.captureMode)
        }

        let intervalSec: Int
        if defaults.object(forKey: keyIntervalSec) != nil {
            intervalSec = BookCameraSettingsState.normalizeIntervalSec(
                defaults.integer(forKey: keyIntervalSec)
            )
        } else {
            intervalSec = BookCameraSettingsState.normalizeIntervalSec(fallback.intervalSec)
        }

        let fingerRemoval: Bool
        if defaults.object(forKey: keyFingerRemoval) != nil {
            fingerRemoval = defaults.bool(forKey: keyFingerRemoval)
        } else {
            fingerRemoval = fallback.fingerRemoval
        }

        let spreadOrder: String
        if let saved = defaults.string(forKey: keySpreadOrder) {
            spreadOrder = BookCameraSettingsState.normalizeSpreadOrder(saved)
        } else {
            spreadOrder = BookCameraSettingsState.normalizeSpreadOrder(fallback.spreadOrder)
        }

        // Flash is intentionally never persisted (spec section 5.2).
        return BookCameraSettingsState(
            layout: layout,
            captureMode: captureMode,
            intervalSec: intervalSec,
            fingerRemoval: fingerRemoval,
            spreadOrder: spreadOrder,
            flash: false
        )
    }

    static func save(_ state: BookCameraSettingsState) {
        let defaults = UserDefaults.standard
        defaults.set(BookCameraSettingsState.normalizeLayout(state.layout), forKey: keyLayout)
        defaults.set(
            BookCameraSettingsState.normalizeCaptureMode(state.captureMode),
            forKey: keyCaptureMode
        )
        defaults.set(
            BookCameraSettingsState.normalizeIntervalSec(state.intervalSec),
            forKey: keyIntervalSec
        )
        defaults.set(state.fingerRemoval, forKey: keyFingerRemoval)
        defaults.set(
            BookCameraSettingsState.normalizeSpreadOrder(state.spreadOrder),
            forKey: keySpreadOrder
        )
    }
}
