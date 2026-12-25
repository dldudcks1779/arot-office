import UIKit

/// Keeps the screen on for as long as anybody asks for it: the person who reads, and notes that are
/// being written down. On the main thread only.
enum ScreenOn {
    private static var wanted: Set<String> = []

    static func set(_ on: Bool, for what: String) {
        if on { wanted.insert(what) } else { wanted.remove(what) }
        UIApplication.shared.isIdleTimerDisabled = !wanted.isEmpty
    }
}
