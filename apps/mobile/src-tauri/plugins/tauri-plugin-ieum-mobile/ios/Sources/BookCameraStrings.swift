import Foundation

/// Localized strings for the iOS book camera screen.
///
/// All 40 keys are bundled in `native-config/ios/<locale>.lproj/InfoPlist.strings` across the
/// 22 supported UI languages and verified 1-to-1 against `apps/mobile/src/renderer/i18n/scan/camera/`
/// by `tests/ios-book-camera.test.ts`.
internal enum BookCameraStrings {
    private static let missingSentinel = "__IEUM_BOOK_CAMERA_MISSING__"

    private static func text(_ key: String, fallback: String) -> String {
        let fromDedicated = Bundle.main.localizedString(
            forKey: key,
            value: missingSentinel,
            table: "BookCamera"
        )
        if fromDedicated != missingSentinel {
            return fromDedicated
        }
        let fromInfoPlist = Bundle.main.localizedString(
            forKey: key,
            value: missingSentinel,
            table: "InfoPlist"
        )
        if fromInfoPlist != missingSentinel {
            return fromInfoPlist
        }
        return fallback
    }

    static var title: String {
        text("ieum_book_camera_title", fallback: "Book scan")
    }

    static var close: String {
        text("ieum_book_camera_close", fallback: "Close")
    }

    static var done: String {
        text("ieum_book_camera_done", fallback: "Done")
    }

    static func capturedCount(_ count: Int) -> String {
        let fmt = text("ieum_book_camera_captured_count", fallback: "%1$d captured")
        return String(format: fmt, locale: Locale.current, Int32(count))
    }

    static var shutter: String {
        text("ieum_book_camera_shutter", fallback: "Capture")
    }

    static var guidePlaceBook: String {
        text("ieum_book_camera_guide_place_book", fallback: "Place the book inside the frame")
    }

    static var guideMoveFarther: String {
        text("ieum_book_camera_guide_move_farther", fallback: "Move a little farther")
    }

    static var guideMoveCloser: String {
        text("ieum_book_camera_guide_move_closer", fallback: "Move a little closer")
    }

    static var guideHoldSteady: String {
        text("ieum_book_camera_guide_hold_steady", fallback: "Hold steady")
    }

    static var guideReady: String {
        text("ieum_book_camera_guide_ready", fallback: "Ready to capture")
    }

    static var guideTurnPage: String {
        text("ieum_book_camera_guide_turn_page", fallback: "Turn to the next page")
    }

    static var layoutLabel: String {
        text("ieum_book_camera_layout_label", fallback: "Page layout")
    }

    static var layoutSingle: String {
        text("ieum_book_camera_layout_single", fallback: "Single page")
    }

    static var layoutSpread: String {
        text("ieum_book_camera_layout_spread", fallback: "Two pages")
    }

    static var layoutAuto: String {
        text("ieum_book_camera_layout_auto", fallback: "Auto")
    }

    static var modeLabel: String {
        text("ieum_book_camera_mode_label", fallback: "Capture mode")
    }

    static var modePageTurn: String {
        text("ieum_book_camera_mode_page_turn", fallback: "On page turn")
    }

    static var modeInterval: String {
        text("ieum_book_camera_mode_interval", fallback: "Interval")
    }

    static var modeManual: String {
        text("ieum_book_camera_mode_manual", fallback: "Manual")
    }

    static var intervalLabel: String {
        text("ieum_book_camera_interval_label", fallback: "Interval")
    }

    static func intervalSeconds(_ seconds: Int) -> String {
        let fmt = text("ieum_book_camera_interval_seconds", fallback: "%1$ds")
        return String(format: fmt, locale: Locale.current, Int32(seconds))
    }

    static var intervalStart: String {
        text("ieum_book_camera_interval_start", fallback: "Start")
    }

    static var intervalPause: String {
        text("ieum_book_camera_interval_pause", fallback: "Pause")
    }

    static var intervalResume: String {
        text("ieum_book_camera_interval_resume", fallback: "Resume")
    }

    static func intervalCountdown(_ seconds: Int) -> String {
        let fmt = text("ieum_book_camera_interval_countdown", fallback: "Capturing in %1$ds")
        return String(format: fmt, locale: Locale.current, Int32(seconds))
    }

    static var fingerLabel: String {
        text("ieum_book_camera_finger_label", fallback: "Remove fingers")
    }

    static var on: String {
        text("ieum_book_camera_on", fallback: "On")
    }

    static var off: String {
        text("ieum_book_camera_off", fallback: "Off")
    }

    static var orderLabel: String {
        text("ieum_book_camera_order_label", fallback: "Page order")
    }

    static var orderLeftFirst: String {
        text("ieum_book_camera_order_left_first", fallback: "Left first")
    }

    static var orderRightFirst: String {
        text("ieum_book_camera_order_right_first", fallback: "Right first")
    }

    static var flashLabel: String {
        text("ieum_book_camera_flash_label", fallback: "Flash")
    }

    static var settings: String {
        text("ieum_book_camera_settings", fallback: "Capture settings")
    }

    static var permissionTitle: String {
        text("ieum_book_camera_permission_title", fallback: "Camera permission needed")
    }

    static var permissionBody: String {
        text(
            "ieum_book_camera_permission_body",
            fallback: "Allow camera access to scan books. Captured photos stay on your device."
        )
    }

    static var openSettings: String {
        text("ieum_book_camera_open_settings", fallback: "Open Settings")
    }

    static var importPhotos: String {
        text("ieum_book_camera_import_photos", fallback: "Import from photos")
    }

    static var lowStorageTitle: String {
        text("ieum_book_camera_low_storage_title", fallback: "Not enough storage")
    }

    static var lowStorageBody: String {
        text(
            "ieum_book_camera_low_storage_body",
            fallback: "Stopped capturing because storage is low. Pages captured so far are kept."
        )
    }

    static var initError: String {
        text("ieum_book_camera_init_error", fallback: "Could not open the camera")
    }
}
