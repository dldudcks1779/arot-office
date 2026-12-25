// Runs on a Mac without Xcode projects or a device (see "Check the app folder rule" in the
// iOS workflows): swiftc Sources/AppLocalPath.swift Checks/main.swift -o check && ./check
// macOS has the same two spellings of one folder as a real iPhone: /var -> /private/var.
import Foundation

var failures = 0
func check(_ name: String, _ ok: Bool) {
    print("\(ok ? "ok  " : "FAIL") \(name)")
    if !ok { failures += 1 }
}

let id = UUID().uuidString
let short = URL(fileURLWithPath: "/var/tmp/ieum-check-\(id)", isDirectory: true)
let caches = short.appendingPathComponent("Library/Caches", isDirectory: true)
let outside = short.appendingPathComponent("Documents", isDirectory: true)
let work = caches.appendingPathComponent("com.ieumoffice.mobile/ieum-tmp/sheets", isDirectory: true)
let manager = FileManager.default
try manager.createDirectory(at: work, withIntermediateDirectories: true)
try manager.createDirectory(at: outside, withIntermediateDirectories: true)
try manager.createSymbolicLink(
    at: caches.appendingPathComponent("link"), withDestinationURL: outside)
defer { try? manager.removeItem(at: short) }

let longWork = "/private" + work.path
let roots = [caches]
func inside(_ path: String) -> Bool { AppLocalPath.file(path, inside: roots) != nil }

// The rule this replaced, kept to prove that this Mac shows the fault.
let old = URL(fileURLWithPath: longWork + "/f-new.xlsx").standardizedFileURL.resolvingSymlinksInPath()
let oldRoot = caches.standardizedFileURL.resolvingSymlinksInPath().path
check("the old rule refused a new copy under /private/var", !old.path.hasPrefix(oldRoot + "/"))

check("a new copy under /private/var is inside", inside(longWork + "/f-new.xlsx"))
check("a new copy under /var is inside", inside(work.path + "/f-new.xlsx"))
check("a new copy in a folder still to be made is inside", inside(longWork + "/d-new/f.xlsx"))
check("the /private/var spelling of the root works too",
      AppLocalPath.file(work.path + "/f.xlsx", inside: [URL(fileURLWithPath: "/private" + caches.path)]) != nil)
try Data("x".utf8).write(to: work.appendingPathComponent("f-old.xlsx"))
check("an existing file under /private/var is inside", inside(longWork + "/f-old.xlsx"))
check("an existing file under /var is inside", inside(work.path + "/f-old.xlsx"))

check("the root itself is not inside", !inside(caches.path))
check("a sibling folder is outside", !inside("/private" + outside.path + "/f.xlsx"))
check("a folder whose name only starts like the root is outside", !inside(caches.path + "2/f.xlsx"))
check("a path that climbs out is outside", !inside(longWork + "/../../../../../Documents/f.xlsx"))
check("a new file behind a link that leaves the root is outside", !inside(caches.path + "/link/f.xlsx"))

let data = short.appendingPathComponent("Library/Application Support/com.ieumoffice.mobile", isDirectory: true)
let notes = data.appendingPathComponent("voice/open", isDirectory: true)
func isNote(_ path: String) -> Bool { AppLocalPath.noteCopy(path, data: data) != nil }
check("a copy of a voice note whose folder is still to be made", isNote("/private" + notes.path + "/a.voicenote"))
try manager.createDirectory(at: notes, withIntermediateDirectories: true)
try Data("x".utf8).write(to: notes.appendingPathComponent("b.voicenote"))
check("a copy of a voice note under /private/var", isNote("/private" + notes.path + "/b.voicenote"))
check("a copy of a voice note under /var", isNote(notes.path + "/b.voicenote"))
check("another kind of file beside it", !isNote(notes.path + "/b.json"))
check("a folder below it", !isNote(notes.path + "/c/b.voicenote"))
check("the rest of the voice folder", !isNote(data.path + "/voice/places.voicenote"))
check("a path that climbs out of it", !isNote(notes.path + "/../sessions/b.voicenote"))
check("the app's data", !isNote(data.path + "/b.voicenote"))

if failures > 0 { print("\(failures) failed") }
try? manager.removeItem(at: short)
exit(failures == 0 ? 0 : 1)
