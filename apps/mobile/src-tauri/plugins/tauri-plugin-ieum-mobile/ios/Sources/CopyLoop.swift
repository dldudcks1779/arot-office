import Foundation

/// The chunks of `copyUriToFile`. Apart from the plugin so that `Checks/copies` can run it on a Mac
/// without an app around it.
enum CopyLoop {
    static let chunk = 64 * 1024
    /// So much is copied between two looks at the space that is left.
    static let lookEvery: Int64 = 1024 * 1024

    /// Copies to the end, or `maxBytes`. Throws `CopyEnd` when `isStopped`, or when less than
    /// `keepFree` bytes would be left.
    static func copy(
        from input: FileHandle, to output: FileHandle, maxBytes: Int?, keepFree: Int64?,
        isStopped: () -> Bool, freeSpace: () -> Int64
    ) throws -> Int64 {
        var written: Int64 = 0
        // Where the space was looked at last: a read may give less than was asked for.
        var looked: Int64?
        var remaining = maxBytes
        let copyChunk = { () throws -> Bool in
            let size = remaining.map { min(chunk, $0) } ?? chunk
            if size <= 0 { return false }
            if isStopped() { throw CopyEnd.stopped }
            if let keepFree, looked.map({ written - $0 >= lookEvery }) ?? true {
                looked = written
                if freeSpace() < keepFree { throw CopyEnd.noRoom }
            }
            guard let bytes = try input.read(upToCount: size), !bytes.isEmpty else { return false }
            try output.write(contentsOf: bytes)
            written += Int64(bytes.count)
            remaining = remaining.map { $0 - bytes.count }
            return true
        }
        // Otherwise the chunks of a large file all stay in memory until the copy is over.
        while try autoreleasepool(invoking: copyChunk) {}
        return written
    }
}
