import Foundation

/// Decides whether a path the Rust side sent lies inside one of the app's own directories.
///
/// On a real iPhone the same container has two spellings: `$HOME` (what Rust's cache directory is
/// built from) starts with `/private/var/mobile/…`, FileManager answers `/var/mobile/…`. Foundation
/// strips `/private` only from a path that already exists, so `standardizedFileURL` does not make a
/// copy that is still to be written comparable with its folder. The Simulator has one spelling
/// only and never shows this.
enum AppLocalPath {
    /// The file URL for `path` when it is strictly inside one of `roots`, or nil.
    static func file(_ path: String, inside roots: [URL]) -> URL? {
        let file = URL(fileURLWithPath: path).standardizedFileURL.resolvingSymlinksInPath()
        let real = realPath(file)
        return roots.contains(where: { real.hasPrefix(realPath($0) + "/") }) ? file : nil
    }

    /// Voice notes are copied to `voice/open` in the app's data and not to its caches, which the system
    /// may empty: for a moment such a copy is the only place where all of a note is. Nothing else in the
    /// data may be written over by a document, or written into one. `NOTE_COPIES` in `src/fs.rs` is the
    /// same rule.
    static func noteCopy(_ path: String, data: URL) -> URL? {
        let folder = data.appendingPathComponent("voice/open", isDirectory: true)
        guard let file = file(path, inside: [folder]), file.pathExtension == "voicenote",
            realPath(file.deletingLastPathComponent()) == realPath(folder)
        else { return nil }
        return file
    }

    /// `realpath(3)` of the nearest folder above `url` that exists (or of `url` itself), with the
    /// steps that do not exist yet put back behind it.
    static func realPath(_ url: URL) -> String {
        var existing = url.standardizedFileURL
        var missing: [String] = []
        while existing.path != "/" {
            if let resolved = realpath(existing.path, nil) {
                defer { free(resolved) }
                return ([String(cString: resolved)] + missing.reversed()).joined(separator: "/")
            }
            missing.append(existing.lastPathComponent)
            existing.deleteLastPathComponent()
        }
        return "/" + missing.reversed().joined(separator: "/")
    }
}
