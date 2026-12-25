import Foundation

/// Why a copy into the app ended before its end. The text is what the Rust side is told.
enum CopyEnd: String, Error {
    case noRoom = "NO_ROOM: the copy would leave too little space"
    case stopped = "STOPPED: the copy was stopped"
}

/// The copies that run, by the path they go to, so that one can be stopped from another thread.
final class RunningCopies {
    private let lock = NSLock()
    private var running: [String: Int] = [:]
    /// With when it was asked for: one that comes before its copy has begun ends that copy.
    private var stopped: [String: Date] = [:]
    /// A stop for a path where nothing comes for this long is forgotten.
    static let waitsFor: TimeInterval = 30

    func begin(_ path: String) {
        lock.lock()
        defer { lock.unlock() }
        running[path, default: 0] += 1
        stopped = stopped.filter { Date().timeIntervalSince($0.value) < Self.waitsFor }
    }

    func end(_ path: String) {
        lock.lock()
        defer { lock.unlock() }
        let left = (running[path] ?? 1) - 1
        running[path] = left > 0 ? left : nil
        if left <= 0 { stopped[path] = nil }
    }

    /// Also for a copy that is still to begin there, as long as it comes soon.
    func stop(_ path: String, at now: Date = Date()) {
        lock.lock()
        defer { lock.unlock() }
        stopped[path] = now
    }

    func isStopped(_ path: String?) -> Bool {
        guard let path else { return false }
        lock.lock()
        defer { lock.unlock() }
        return stopped[path] != nil
    }
}
