import CoreGraphics
import CoreMedia
import CoreVideo
import Darwin
import Foundation
import ImageIO

/// Centralized tunable parameters for iOS book camera capture and on-device analysis
/// (spec section 14).
internal enum BookCameraTuning {
    /// Cap still-capture resolution around 12 MP (covers standard 4032x3024 sensors while avoiding 48 MP).
    static let maxCapturePixels: Int64 = 12_500_000

    /// Long-edge pixel cap for single-pass downscaled decode used by layout and duplicate checks.
    static let captureAnalysisMaxLongSide: Int = 1024

    /// Long-edge pixel cap for real-time live preview frame analysis.
    static let livePreviewMaxLongSide: Int = 320

    /// Minimum interval between live preview frame analyses (ms).
    static let analysisMinIntervalMs: Int64 = 140

    /// Picks the highest supported photo dimensions at or below `maxCapturePixels`, falling back
    /// to the smallest reported dimensions if every option exceeds the cap.
    static func selectMaxPhotoDimensions(from supported: [CMVideoDimensions]) -> CMVideoDimensions? {
        guard !supported.isEmpty else { return nil }
        let withinCap = supported.filter { Int64($0.width) * Int64($0.height) <= maxCapturePixels }
        if let bestWithin = withinCap.max(by: {
            Int64($0.width) * Int64($0.height) < Int64($1.width) * Int64($1.height)
        }) {
            return bestWithin
        }
        return supported.min(by: {
            Int64($0.width) * Int64($0.height) < Int64($1.width) * Int64($1.height)
        })
    }
}

internal struct BookCameraNormalizedPoint {
    let x: CGFloat
    let y: CGFloat
}

internal struct BookCameraNormalizedQuad {
    let topLeft: BookCameraNormalizedPoint
    let topRight: BookCameraNormalizedPoint
    let bottomRight: BookCameraNormalizedPoint
    let bottomLeft: BookCameraNormalizedPoint
}

internal struct BookCameraNormalizedSpine {
    let topX: Double
    let bottomX: Double
}

internal struct BookCameraLivePreviewResult {
    let pages: [BookCameraNormalizedQuad]
    let spine: BookCameraNormalizedSpine?
    let detectedLayout: String
    let confidence: Double
    let stability: Double
    let sceneChange: Double
    let guidance: String
    let frameStateJson: String?
}

internal struct BookCameraLayoutClassificationResult {
    let layout: String
    let spine: BookCameraNormalizedSpine?
}

internal struct BookCameraCaptureSlot {
    let index: Int
    let tempJpeg: URL
    let finalJpeg: URL
    let tempMeta: URL
    let finalMeta: URL
}

internal struct BookCameraRgbFrame {
    let data: Data
    let width: Int
    let height: Int
}

internal struct BookCameraPageTurnDecisionResult {
    let action: String
    let nextStateJson: String
    let nextPhase: String
}

internal struct BookCameraPageTurnConfirmResult {
    let shouldCapture: Bool
    let nextStateJson: String
    let nextPhase: String
}

/// JSON envelope parsers for `ScanEngineBridge` responses.
internal enum BookCameraEngineJson {
    private static func parseDouble(_ value: Any?) -> Double? {
        guard let num = value as? NSNumber else { return nil }
        let d = num.doubleValue
        return d.isFinite ? d : nil
    }

    private static func parsePoint(_ raw: Any?) -> BookCameraNormalizedPoint? {
        guard let dict = raw as? [String: Any],
              let x = parseDouble(dict["x"]),
              let y = parseDouble(dict["y"])
        else {
            return nil
        }
        return BookCameraNormalizedPoint(
            x: CGFloat(max(0.0, min(1.0, x))),
            y: CGFloat(max(0.0, min(1.0, y)))
        )
    }

    private static func parseQuad(_ raw: Any?) -> BookCameraNormalizedQuad? {
        guard let dict = raw as? [String: Any],
              let tl = parsePoint(dict["topLeft"]),
              let tr = parsePoint(dict["topRight"]),
              let br = parsePoint(dict["bottomRight"]),
              let bl = parsePoint(dict["bottomLeft"])
        else {
            return nil
        }
        return BookCameraNormalizedQuad(topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl)
    }

    private static func parseSpine(_ raw: Any?) -> BookCameraNormalizedSpine? {
        guard let dict = raw as? [String: Any],
              let topX = parseDouble(dict["topX"]),
              let bottomX = parseDouble(dict["bottomX"])
        else {
            return nil
        }
        guard topX > 0.0, topX < 1.0, bottomX > 0.0, bottomX < 1.0 else {
            return nil
        }
        return BookCameraNormalizedSpine(topX: topX, bottomX: bottomX)
    }

    private static func encodeJsonObject(_ obj: Any?) -> String? {
        guard let obj, JSONSerialization.isValidJSONObject(obj),
              let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
              let str = String(data: data, encoding: .utf8)
        else {
            return nil
        }
        return str
    }

    private static func parseEnvelopeData(_ envelopeJson: String) -> [String: Any]? {
        guard let data = envelopeJson.data(using: .utf8),
              let env = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let ok = (env["ok"] as? NSNumber)?.boolValue, ok,
              let payload = env["data"] as? [String: Any]
        else {
            return nil
        }
        return payload
    }

    static func parseLivePreview(_ envelopeJson: String) -> BookCameraLivePreviewResult? {
        guard let data = parseEnvelopeData(envelopeJson) else { return nil }
        var pages: [BookCameraNormalizedQuad] = []
        if let pagesArr = data["pages"] as? [Any] {
            pages.reserveCapacity(min(pagesArr.count, 2))
            for item in pagesArr {
                if let quad = parseQuad(item) {
                    pages.append(quad)
                }
            }
        }
        let spine = parseSpine(data["spine"])
        let rawLayout = data["detectedLayout"] as? String
        let detectedLayout = rawLayout == BookCameraSettingsState.layoutSingle
            ? BookCameraSettingsState.layoutSingle
            : BookCameraSettingsState.layoutSpread
        let confidence = parseDouble(data["confidence"]) ?? 0.0
        let stability = parseDouble(data["stability"]) ?? 0.0
        let sceneChange = parseDouble(data["sceneChange"]) ?? 0.0
        let guidance = (data["guidance"] as? String) ?? "no-page"
        let frameStateJson = encodeJsonObject(data["frameState"])
        return BookCameraLivePreviewResult(
            pages: pages,
            spine: spine,
            detectedLayout: detectedLayout,
            confidence: confidence,
            stability: stability,
            sceneChange: sceneChange,
            guidance: guidance,
            frameStateJson: frameStateJson
        )
    }

    static func parseClassifyLayout(_ envelopeJson: String) -> BookCameraLayoutClassificationResult? {
        guard let data = parseEnvelopeData(envelopeJson) else { return nil }
        let rawLayout = data["layout"] as? String
        let layout: String
        switch rawLayout {
        case BookCameraSettingsState.layoutSingle:
            layout = BookCameraSettingsState.layoutSingle
        case BookCameraSettingsState.layoutSpread:
            layout = BookCameraSettingsState.layoutSpread
        default:
            return nil
        }
        return BookCameraLayoutClassificationResult(
            layout: layout,
            spine: parseSpine(data["spine"])
        )
    }

    static func parseFingerprintDataJson(_ envelopeJson: String) -> String? {
        guard let data = parseEnvelopeData(envelopeJson) else { return nil }
        return encodeJsonObject(data)
    }

    static func parseIsPossibleDuplicate(_ envelopeJson: String) -> Bool {
        guard let data = parseEnvelopeData(envelopeJson),
              let flag = (data["isPossibleDuplicate"] as? NSNumber)?.boolValue
        else {
            return false
        }
        return flag
    }

    static func parsePageTurnDecision(_ envelopeJson: String) -> BookCameraPageTurnDecisionResult? {
        guard let data = parseEnvelopeData(envelopeJson),
              let nextStateObj = data["nextState"] as? [String: Any],
              let nextStateJson = encodeJsonObject(nextStateObj)
        else {
            return nil
        }
        let action = (data["action"] as? String) ?? "none"
        let phase = (nextStateObj["phase"] as? String) ?? "awaiting-first-stable"
        return BookCameraPageTurnDecisionResult(
            action: action,
            nextStateJson: nextStateJson,
            nextPhase: phase
        )
    }

    static func parsePageTurnConfirm(_ envelopeJson: String) -> BookCameraPageTurnConfirmResult? {
        guard let data = parseEnvelopeData(envelopeJson),
              let nextStateObj = data["nextState"] as? [String: Any],
              let nextStateJson = encodeJsonObject(nextStateObj)
        else {
            return nil
        }
        let shouldCapture = (data["shouldCapture"] as? NSNumber)?.boolValue ?? false
        let phase = (nextStateObj["phase"] as? String) ?? "waiting-for-turn"
        return BookCameraPageTurnConfirmResult(
            shouldCapture: shouldCapture,
            nextStateJson: nextStateJson,
            nextPhase: phase
        )
    }

    static func parsePageTurnStateEnvelope(_ envelopeJson: String) -> (String, String)? {
        guard let data = parseEnvelopeData(envelopeJson),
              let stateJson = encodeJsonObject(data)
        else {
            return nil
        }
        let phase = (data["phase"] as? String) ?? "waiting-for-turn"
        return (stateJson, phase)
    }
}

/// State machine for page-turn auto-capture (spec section 5.3).
///
/// Delegates all threshold, sustained-motion, and pre-capture duplicate decisions
/// to the shared on-device Rust `scan-engine` via `ScanEngineBridge` so iOS and
/// Android enforce identical rules.
internal final class BookCameraPageTurnTrigger {
    enum Action {
        case none
        case checkDuplicateThenCapture
        case capture
    }

    private static let phaseAwaitingFirstStable = "awaiting-first-stable"
    private static let phaseWaitingForTurn = "waiting-for-turn"

    private let lock = NSLock()
    private var stateJson: String?
    private var phase: String = phaseAwaitingFirstStable

    var isWaitingForTurn: Bool {
        lock.lock()
        defer { lock.unlock() }
        return phase == Self.phaseWaitingForTurn
    }

    func reset() {
        lock.lock()
        stateJson = nil
        phase = Self.phaseAwaitingFirstStable
        lock.unlock()
    }

    func onManualCapture(nowMs: Int64) {
        lock.lock()
        applyAfterCaptureLocked(nowMs: nowMs)
        lock.unlock()
    }

    func onCaptureCommitted(nowMs: Int64) {
        lock.lock()
        applyAfterCaptureLocked(nowMs: nowMs)
        lock.unlock()
    }

    private func applyAfterCaptureLocked(nowMs: Int64) {
        let clampedNow = UInt64(max(0, nowMs))
        if let parsed = BookCameraEngineJson.parsePageTurnStateEnvelope(
            ScanEngineBridge.pageTurnAfterCapture(nowMs: clampedNow)
        ) {
            stateJson = parsed.0
            phase = parsed.1
        } else {
            phase = Self.phaseWaitingForTurn
        }
    }

    func onFrame(
        result: BookCameraLivePreviewResult,
        nowMs: Int64,
        hasPreviousCapture: Bool
    ) -> Action {
        let inputObj: [String: Any] = [
            "hasPage": !result.pages.isEmpty,
            "guidance": result.guidance,
            "stability": result.stability.isFinite ? result.stability : 0.0,
            "sceneChange": result.sceneChange.isFinite ? result.sceneChange : 0.0,
            "nowMs": UInt64(max(0, nowMs)),
            "hasPreviousCapture": hasPreviousCapture,
        ]
        guard let inputData = try? JSONSerialization.data(withJSONObject: inputObj, options: []),
              let inputJson = String(data: inputData, encoding: .utf8)
        else {
            return .none
        }

        lock.lock()
        defer { lock.unlock() }

        guard let parsed = BookCameraEngineJson.parsePageTurnDecision(
            ScanEngineBridge.evaluatePageTurn(stateJson: stateJson, inputJson: inputJson)
        ) else {
            return .none
        }
        stateJson = parsed.nextStateJson
        phase = parsed.nextPhase

        switch parsed.action {
        case "capture":
            return .capture
        case "check-duplicate-then-capture":
            return .checkDuplicateThenCapture
        default:
            return .none
        }
    }

    func confirmAfterDuplicateCheck(
        lastCapturedFpJson: String,
        currentPreviewFpJson: String,
        nowMs: Int64
    ) -> Bool {
        lock.lock()
        defer { lock.unlock() }

        guard let parsed = BookCameraEngineJson.parsePageTurnConfirm(
            ScanEngineBridge.confirmPageTurnCapture(
                stateJson: stateJson,
                lastFpJson: lastCapturedFpJson,
                currentFpJson: currentPreviewFpJson,
                nowMs: UInt64(max(0, nowMs))
            )
        ) else {
            return false
        }
        stateJson = parsed.nextStateJson
        phase = parsed.nextPhase
        return parsed.shouldCapture
    }
}

/// Checks remaining disk space before each capture (spec sections 5.3, 11, 14).
internal enum BookCameraStorageGuard {
    // Tunable minimum free space headroom to safely store a full-resolution JPEG + metadata.
    static let minFreeBytesForCapture: Int64 = 40 * 1024 * 1024

    static func availableBytes(for targetDir: URL) -> Int64 {
        let fm = FileManager.default
        var current = targetDir.standardizedFileURL
        while !fm.fileExists(atPath: current.path) {
            let parent = current.deletingLastPathComponent()
            if parent.path == current.path {
                break
            }
            current = parent
        }
        guard fm.fileExists(atPath: current.path) else {
            return 0
        }
        do {
            let values = try current.resourceValues(forKeys: [
                .volumeAvailableCapacityForImportantUsageKey,
                .volumeAvailableCapacityKey,
            ])
            if let important = values.volumeAvailableCapacityForImportantUsage, important >= 0 {
                return important
            }
            if let fallback = values.volumeAvailableCapacity, fallback >= 0 {
                return Int64(fallback)
            }
            return Int64.max
        } catch {
            return Int64.max
        }
    }

    static func hasEnoughStorage(for targetDir: URL) -> Bool {
        return availableBytes(for: targetDir) >= minFreeBytesForCapture
    }
}

/// Serializes sidecar metadata matching `draft_store.rs`'s `IncomingSidecarMeta` (`<stem>.meta.json`).
internal enum BookCameraMetadataBuilder {
    static let settingsFormatVersion = 1

    static func buildSidecarJson(
        resolvedLayout: String,
        split: BookCameraNormalizedSpine?,
        fingerRemoval: Bool,
        spreadOrder: String,
        possibleDuplicate: Bool
    ) -> String? {
        let layout = resolvedLayout == BookCameraSettingsState.layoutSingle
            ? BookCameraSettingsState.layoutSingle
            : BookCameraSettingsState.layoutSpread
        let order = BookCameraSettingsState.normalizeSpreadOrder(spreadOrder)

        let splitValue: Any
        if layout == BookCameraSettingsState.layoutSpread,
           let split,
           split.topX.isFinite,
           split.bottomX.isFinite,
           split.topX > 0.0,
           split.topX < 1.0,
           split.bottomX > 0.0,
           split.bottomX < 1.0
        {
            splitValue = [
                "topX": split.topX,
                "bottomX": split.bottomX,
            ]
        } else {
            splitValue = NSNull()
        }

        let settingsObj: [String: Any] = [
            "formatVersion": settingsFormatVersion,
            "kind": "book",
            "layout": layout,
            "split": splitValue,
            "finger": fingerRemoval,
            "order": order,
        ]
        let root: [String: Any] = [
            "origin": "book-camera",
            "settings": settingsObj,
            "possibleDuplicate": possibleDuplicate,
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: root, options: []),
              let str = String(data: data, encoding: .utf8)
        else {
            return nil
        }
        return str
    }
}

/// Writes each captured original and its `.meta.json` sidecar atomically into `incoming/`.
///
/// Crash safety (spec section 11):
/// 1. Full-resolution JPEG bytes are written and fsynced into `.shot-NNNN.jpg.tmp` (ignored and
///    swept by `ingest_incoming` if the process terminates mid-write).
/// 2. Sidecar metadata is written and fsynced into `.shot-NNNN.meta.json.tmp` and renamed to
///    `shot-NNNN.meta.json` first (orphaned sidecars without a paired image are cleaned by Rust).
/// 3. `.shot-NNNN.jpg.tmp` is renamed to `shot-NNNN.jpg` last, making the capture atomically visible.
internal final class BookCameraAtomicCaptureWriter {
    private static let shotRegex = try? NSRegularExpression(
        pattern: "^shot-(\\d+)\\.(jpg|jpeg|png)$",
        options: [.caseInsensitive]
    )

    private let incomingDir: URL
    private let lock = NSLock()
    private var nextIndex: Int

    init(incomingDir: URL) {
        self.incomingDir = incomingDir
        self.nextIndex = Self.scanStartingIndex(in: incomingDir)
    }

    func allocateSlot() -> BookCameraCaptureSlot {
        lock.lock()
        ensureIncomingDir()
        let index = nextIndex
        nextIndex += 1
        lock.unlock()

        let stem = String(format: "shot-%04d", index)
        return BookCameraCaptureSlot(
            index: index,
            tempJpeg: incomingDir.appendingPathComponent(".\(stem).jpg.tmp"),
            finalJpeg: incomingDir.appendingPathComponent("\(stem).jpg"),
            tempMeta: incomingDir.appendingPathComponent(".\(stem).meta.json.tmp"),
            finalMeta: incomingDir.appendingPathComponent("\(stem).meta.json")
        )
    }

    func writeTempJpeg(_ data: Data, to slot: BookCameraCaptureSlot) -> Bool {
        return Self.writeAndFsync(data: data, to: slot.tempJpeg)
    }

    func commit(slot: BookCameraCaptureSlot, sidecarMetaJson: String) -> Bool {
        guard let metaData = sidecarMetaJson.data(using: .utf8) else {
            cleanupTemp(slot)
            return false
        }
        guard Self.writeAndFsync(data: metaData, to: slot.tempMeta) else {
            cleanupTemp(slot)
            return false
        }
        guard Self.renameOrCopy(from: slot.tempMeta, to: slot.finalMeta) else {
            cleanupTemp(slot)
            return false
        }
        guard Self.renameOrCopy(from: slot.tempJpeg, to: slot.finalJpeg) else {
            try? FileManager.default.removeItem(at: slot.finalMeta)
            cleanupTemp(slot)
            return false
        }
        return true
    }

    func cleanupTemp(_ slot: BookCameraCaptureSlot) {
        try? FileManager.default.removeItem(at: slot.tempJpeg)
        try? FileManager.default.removeItem(at: slot.tempMeta)
    }

    /// Counts completed `shot-NNNN.(jpg|jpeg|png)` captures currently committed in `incoming/`.
    func countCompletedShots() -> Int {
        return Self.countCompletedShots(in: incomingDir)
    }

    private func ensureIncomingDir() {
        let fm = FileManager.default
        if !fm.fileExists(atPath: incomingDir.path) {
            try? fm.createDirectory(at: incomingDir, withIntermediateDirectories: true)
            var dirUrl = incomingDir
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? dirUrl.setResourceValues(values)
        }
    }

    private static func writeAndFsync(data: Data, to url: URL) -> Bool {
        let fm = FileManager.default
        if fm.fileExists(atPath: url.path) {
            try? fm.removeItem(at: url)
        }
        guard fm.createFile(atPath: url.path, contents: nil, attributes: nil) else {
            return false
        }
        do {
            let handle = try FileHandle(forWritingTo: url)
            defer { try? handle.close() }
            try handle.write(contentsOf: data)
            try handle.synchronize()
            return true
        } catch {
            try? fm.removeItem(at: url)
            return false
        }
    }

    private static func renameOrCopy(from src: URL, to dest: URL) -> Bool {
        if Darwin.rename(src.path, dest.path) == 0 {
            return true
        }
        let fm = FileManager.default
        do {
            if fm.fileExists(atPath: dest.path) {
                try fm.removeItem(at: dest)
            }
            try fm.moveItem(at: src, to: dest)
            return true
        } catch {
            try? fm.removeItem(at: dest)
            return false
        }
    }

    private static func countCompletedShots(in dir: URL) -> Int {
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path),
              let regex = shotRegex
        else {
            return 0
        }
        var count = 0
        for name in names {
            let ns = name as NSString
            let range = NSRange(location: 0, length: ns.length)
            if regex.firstMatch(in: name, options: [], range: range) != nil {
                count += 1
            }
        }
        return count
    }

    private static func scanStartingIndex(in dir: URL) -> Int {
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path),
              let regex = shotRegex
        else {
            return 1
        }
        var highest = 0
        for name in names {
            let ns = name as NSString
            let range = NSRange(location: 0, length: ns.length)
            guard let match = regex.firstMatch(in: name, options: [], range: range),
                  match.numberOfRanges >= 2
            else {
                continue
            }
            let digits = ns.substring(with: match.range(at: 1))
            if let n = Int(digits), n > highest {
                highest = n
            }
        }
        return highest + 1
    }
}

/// Decodes a captured JPEG once into a downscaled, EXIF-upright packed 8-bit RGB buffer so
/// auto-layout classification and duplicate fingerprinting share a single lightweight decode instead
/// of decoding a full-resolution photo twice.
internal enum BookCameraImageDecoder {
    static func decodeDownscaledUprightRgb(
        jpegData: Data,
        maxLongSide: Int = BookCameraTuning.captureAnalysisMaxLongSide
    ) -> BookCameraRgbFrame? {
        guard !jpegData.isEmpty, maxLongSide > 0,
              let source = CGImageSourceCreateWithData(jpegData as CFData, nil)
        else {
            return nil
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxLongSide,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            return nil
        }
        let width = cgImage.width
        let height = cgImage.height
        guard width > 0, height > 0 else { return nil }

        let bytesPerRow = width * 4
        var rgba = Data(count: height * bytesPerRow)
        let rendered: Bool = rgba.withUnsafeMutableBytes { rawBuf in
            guard let base = rawBuf.baseAddress else { return false }
            let colorSpace = CGColorSpaceCreateDeviceRGB()
            let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
            guard let ctx = CGContext(
                data: base,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: bytesPerRow,
                space: colorSpace,
                bitmapInfo: bitmapInfo
            ) else {
                return false
            }
            ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard rendered else { return nil }

        var rgb = Data(count: width * height * 3)
        rgba.withUnsafeBytes { srcRaw in
            rgb.withUnsafeMutableBytes { dstRaw in
                guard let src = srcRaw.bindMemory(to: UInt8.self).baseAddress,
                      let dst = dstRaw.bindMemory(to: UInt8.self).baseAddress
                else { return }
                let pixelCount = width * height
                var s = 0
                var d = 0
                for _ in 0..<pixelCount {
                    dst[d] = src[s]
                    dst[d + 1] = src[s + 1]
                    dst[d + 2] = src[s + 2]
                    s += 4
                    d += 3
                }
            }
        }
        return BookCameraRgbFrame(data: rgb, width: width, height: height)
    }
}

/// Converts a 32-bit BGRA `CVPixelBuffer` from `AVCaptureVideoDataOutput` into a downscaled
/// upright packed 8-bit RGB buffer for `ScanEngineBridge.detectLivePreviewRgb`.
internal enum BookCameraPixelBufferConverter {
    private static let maxPreviewLongSide = BookCameraTuning.livePreviewMaxLongSide

    static func toRgbFrame(pixelBuffer: CVPixelBuffer) -> BookCameraRgbFrame? {
        guard CVPixelBufferGetPixelFormatType(pixelBuffer) == kCVPixelFormatType_32BGRA else {
            return nil
        }
        let srcW = CVPixelBufferGetWidth(pixelBuffer)
        let srcH = CVPixelBufferGetHeight(pixelBuffer)
        guard srcW > 0, srcH > 0 else { return nil }

        let longest = max(srcW, srcH)
        let scale: Double = longest > maxPreviewLongSide
            ? Double(maxPreviewLongSide) / Double(longest)
            : 1.0
        let sampledW = max(16, Int((Double(srcW) * scale).rounded()))
        let sampledH = max(16, Int((Double(srcH) * scale).rounded()))

        let lockStatus = CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
        guard lockStatus == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }

        guard let baseAddress = CVPixelBufferGetBaseAddress(pixelBuffer) else {
            return nil
        }
        let bytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
        let srcPtr = baseAddress.assumingMemoryBound(to: UInt8.self)

        var outData = Data(count: sampledW * sampledH * 3)
        let xStep = Double(srcW) / Double(sampledW)
        let yStep = Double(srcH) / Double(sampledH)

        outData.withUnsafeMutableBytes { rawOut in
            guard let dstPtr = rawOut.bindMemory(to: UInt8.self).baseAddress else { return }
            var dstIdx = 0
            for sy in 0..<sampledH {
                let srcY = min(srcH - 1, Int(Double(sy) * yStep))
                let rowOffset = srcY * bytesPerRow
                for sx in 0..<sampledW {
                    let srcX = min(srcW - 1, Int(Double(sx) * xStep))
                    let pxOffset = rowOffset + srcX * 4
                    // kCVPixelFormatType_32BGRA memory order: B, G, R, A.
                    dstPtr[dstIdx] = srcPtr[pxOffset + 2]
                    dstPtr[dstIdx + 1] = srcPtr[pxOffset + 1]
                    dstPtr[dstIdx + 2] = srcPtr[pxOffset]
                    dstIdx += 3
                }
            }
        }
        return BookCameraRgbFrame(data: outData, width: sampledW, height: sampledH)
    }
}
