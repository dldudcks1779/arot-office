// The chunks of copyUriToFile, on a Mac without Xcode projects or a device (see "Check the app
// folder rule" in the iOS workflows):
//   swiftc Sources/CopyLoop.swift Sources/RunningCopies.swift Checks/copies/main.swift -o check && ./check
import Foundation

#if os(Linux)
func autoreleasepool<T>(invoking body: () throws -> T) rethrows -> T { try body() }
#endif

var failures = 0
func check(_ name: String, _ ok: Bool) {
    print("\(ok ? "ok  " : "FAIL") \(name)")
    if !ok { failures += 1 }
}

let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: dir) }
let from = dir.appendingPathComponent("from")
let bytes = Data((0..<5_300_000).map { UInt8(truncatingIfNeeded: $0 &* 31 >> 3) })
try bytes.write(to: from)

/// What comes of one copy, and the bytes it wrote.
func copy(
    maxBytes: Int? = nil, keepFree: Int64? = nil, free: Int64 = .max, stopped: Bool = false,
    looked: (() -> Void)? = nil
) -> (Result<Int64, Error>, Data) {
    let to = dir.appendingPathComponent(UUID().uuidString)
    _ = FileManager.default.createFile(atPath: to.path, contents: nil)
    let result = Result {
        let input = try FileHandle(forReadingFrom: from)
        let output = try FileHandle(forWritingTo: to)
        defer { try? input.close(); try? output.close() }
        return try CopyLoop.copy(
            from: input, to: output, maxBytes: maxBytes, keepFree: keepFree,
            isStopped: { stopped }, freeSpace: { looked?(); return free })
    }
    return (result, (try? Data(contentsOf: to)) ?? Data())
}
func ended(_ result: Result<Int64, Error>) -> CopyEnd? {
    if case .failure(let error) = result { return error as? CopyEnd }
    return nil
}

let whole = copy()
check("all of it", (try? whole.0.get()) == Int64(bytes.count) && whole.1 == bytes)
let part = copy(maxBytes: 70_000)
check("as much as is asked for", (try? part.0.get()) == 70_000 && part.1 == bytes.prefix(70_000))
check("nothing", (try? copy(maxBytes: 0).0.get()) == 0)
check("as much space left as is kept free", (try? copy(keepFree: 10, free: 10).0.get()) != nil)
check("less space left", ended(copy(keepFree: 11, free: 10).0) == .noRoom)
check("stopped", ended(copy(stopped: true).0) == .stopped)
var looks = 0
_ = copy(keepFree: 1, looked: { looks += 1 })
check("the space is looked at every MB", looks == bytes.count / Int(CopyLoop.lookEvery) + 1)

let copies = RunningCopies()
copies.stop("a")
copies.begin("a")
check("a stop just before its copy begins ends it", copies.isStopped("a"))
copies.end("a")
copies.begin("a")
check("the next copy there is another", !copies.isStopped("a"))
copies.stop("a")
check("one that runs", copies.isStopped("a") && !copies.isStopped("b") && !copies.isStopped(nil))
copies.end("a")
copies.stop("old", at: Date() - RunningCopies.waitsFor - 1)
copies.begin("old")
check("a stop long before is forgotten", !copies.isStopped("old"))

if failures > 0 { print("\(failures) failed") }
exit(failures == 0 ? 0 : 1)
