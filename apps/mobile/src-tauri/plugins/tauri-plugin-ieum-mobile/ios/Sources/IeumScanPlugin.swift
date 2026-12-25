import AVFoundation
import Foundation
import Tauri
import UIKit
import Vision
import VisionKit

struct LaunchScannerArgs: Decodable {
    let destDir: String
    let startIndex: Int
}

struct RecognizeTextArgs: Decodable {
    let imagePath: String
    let preferredLangs: [String]?
}

/**
 * iOS document scanner (VisionKit VNDocumentCameraViewController) and on-device OCR
 * (Vision VNRecognizeTextRequest). Uses Apple system frameworks only; no external SDK or
 * telemetry is included.
 */
public final class IeumScanPlugin: Plugin, VNDocumentCameraViewControllerDelegate {
    private static let maxScanLongEdge: CGFloat = 2480
    private static let scanJpegQuality: CGFloat = 0.88
    private static let thumbLongEdge: CGFloat = 320
    private static let thumbJpegQuality: CGFloat = 0.80

    private let workQueue = DispatchQueue(label: "com.ieumoffice.mobile.scan", qos: .userInitiated)
    private var pendingInvoke: Invoke?
    private var pendingDestDir: String?
    private var pendingStartIndex: Int = 1

    @objc public func checkCapability(_ invoke: Invoke) {
        let auth = AVCaptureDevice.authorizationStatus(for: .video)
        let hasCamera = AVCaptureDevice.default(for: .video) != nil
        let cameraSupported = VNDocumentCameraViewController.isSupported
        var unavailableReason: String? = nil
        if auth == .denied || auth == .restricted {
            unavailableReason = "permissionDenied"
        } else if !cameraSupported {
            unavailableReason = "noCamera"
        }

        let koreanSupported: Bool
        if #available(iOS 16.0, *) {
            koreanSupported = true
        } else {
            koreanSupported = false
        }

        var payload: [String: Any] = [
            "platform": "ios",
            "scannerSupported": unavailableReason == nil,
            "ocrSupported": true,
            "koreanOcrSupported": koreanSupported,
            "usesMlKit": false,
            "hasCamera": hasCamera,
        ]
        if let reason = unavailableReason {
            payload["unavailableReason"] = reason
        }
        invoke.resolve(payload)
    }

    @objc public func launchScanner(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(LaunchScannerArgs.self)
        guard !args.destDir.isEmpty else {
            invoke.reject("INVALID_ARGUMENT: destDir is required")
            return
        }
        guard VNDocumentCameraViewController.isSupported else {
            invoke.reject("UNSUPPORTED: VNDocumentCameraViewController is not supported on this device")
            return
        }

        let auth = AVCaptureDevice.authorizationStatus(for: .video)
        switch auth {
        case .authorized:
            presentScanner(invoke: invoke, args: args)
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                if granted {
                    self.presentScanner(invoke: invoke, args: args)
                } else {
                    invoke.reject("PERMISSION_DENIED: camera access was denied")
                }
            }
        case .denied, .restricted:
            invoke.reject("PERMISSION_DENIED: camera access is denied or restricted")
        @unknown default:
            invoke.reject("PERMISSION_DENIED: camera access is unavailable")
        }
    }

    private func topmostPresenter(from root: UIViewController) -> UIViewController {
        var top = root
        while let presented = top.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }

    private func presentScanner(invoke: Invoke, args: LaunchScannerArgs) {
        DispatchQueue.main.async {
            guard self.pendingInvoke == nil else {
                invoke.reject("INTERNAL_ERROR: a document scan is already active")
                return
            }
            guard let root = self.manager.viewController else {
                invoke.reject("INTERNAL_ERROR: no active view controller")
                return
            }
            let presenter = self.topmostPresenter(from: root)
            guard presenter.presentedViewController == nil, presenter.view.window != nil else {
                invoke.reject("INTERNAL_ERROR: unable to present document scanner while another screen is transitioning")
                return
            }
            self.pendingInvoke = invoke
            self.pendingDestDir = args.destDir
            self.pendingStartIndex = max(1, args.startIndex)

            let controller = VNDocumentCameraViewController()
            controller.delegate = self
            presenter.present(controller, animated: true)

            if presenter.presentedViewController !== controller {
                let stale = self.takePendingInvoke()
                stale?.reject("INTERNAL_ERROR: unable to present document scanner")
            }
        }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true) {
            let invoke = self.takePendingInvoke()
            invoke?.reject("USER_CANCELLED: document scanner cancelled")
        }
    }

    public func documentCameraViewController(
        _ controller: VNDocumentCameraViewController,
        didFailWithError error: Error
    ) {
        controller.dismiss(animated: true) {
            let invoke = self.takePendingInvoke()
            invoke?.reject("INTERNAL_ERROR: \(error.localizedDescription)")
        }
    }

    public func documentCameraViewController(
        _ controller: VNDocumentCameraViewController,
        didFinishWith scan: VNDocumentCameraScan
    ) {
        let destDir = pendingDestDir ?? ""
        let startIndex = pendingStartIndex
        let invoke = takePendingInvoke()

        controller.dismiss(animated: true) {
            guard let invoke else { return }
            let count = scan.pageCount
            guard count > 0 else {
                invoke.reject("USER_CANCELLED: no pages scanned")
                return
            }
            self.workQueue.async {
                do {
                    let dirUrl = URL(fileURLWithPath: destDir, isDirectory: true)
                    try FileManager.default.createDirectory(
                        at: dirUrl,
                        withIntermediateDirectories: true
                    )
                    var pages: [[String: Any]] = []
                    pages.reserveCapacity(count)
                    for i in 0..<count {
                        try autoreleasepool {
                            let raw = scan.imageOfPage(at: i)
                            let scaled = Self.resizeImage(raw, maxLongEdge: Self.maxScanLongEdge)
                            guard let jpegData = scaled.jpegData(compressionQuality: Self.scanJpegQuality) else {
                                throw NSError(
                                    domain: "IeumScanPlugin",
                                    code: 1,
                                    userInfo: [NSLocalizedDescriptionKey: "failed to encode scanned JPEG"]
                                )
                            }
                            let fileName = String(format: "page-%03d.jpg", startIndex + i)
                            let fileUrl = dirUrl.appendingPathComponent(fileName)
                            try jpegData.write(to: fileUrl, options: .atomic)

                            let thumbImg = Self.resizeImage(scaled, maxLongEdge: Self.thumbLongEdge)
                            let thumbBase64 = thumbImg.jpegData(compressionQuality: Self.thumbJpegQuality)?
                                .base64EncodedString() ?? ""
                            let width = Int((scaled.size.width * scaled.scale).rounded())
                            let height = Int((scaled.size.height * scaled.scale).rounded())
                            pages.append([
                                "fileName": fileName,
                                "width": max(1, width),
                                "height": max(1, height),
                                "thumbBase64": thumbBase64,
                            ])
                        }
                    }
                    invoke.resolve(["pages": pages])
                } catch {
                    invoke.reject("IO_ERROR: \(error.localizedDescription)")
                }
            }
        }
    }

    @objc public func recognizeText(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(RecognizeTextArgs.self)
        guard !args.imagePath.isEmpty else {
            invoke.reject("INVALID_ARGUMENT: imagePath is required")
            return
        }
        let imageUrl = URL(fileURLWithPath: args.imagePath)
        workQueue.async {
            guard FileManager.default.fileExists(atPath: imageUrl.path) else {
                invoke.reject("IO_ERROR: scan image file not found")
                return
            }
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            if #available(iOS 16.0, *) {
                request.revision = VNRecognizeTextRequestRevision3
                let supported = (try? request.supportedRecognitionLanguages()) ?? []
                var langs: [String] = []
                for preferred in (args.preferredLangs ?? []) {
                    if supported.contains(preferred) && !langs.contains(preferred) {
                        langs.append(preferred)
                    }
                }
                for fallback in ["ko-KR", "en-US"] {
                    if (supported.isEmpty || supported.contains(fallback)) && !langs.contains(fallback) {
                        langs.append(fallback)
                    }
                }
                request.recognitionLanguages = langs.isEmpty ? ["ko-KR", "en-US"] : langs
            } else {
                // iOS 15 Vision supports Latin/English accurate recognition; Korean requires iOS 16+.
                request.recognitionLanguages = ["en-US"]
            }

            let handler = VNImageRequestHandler(url: imageUrl, options: [:])
            do {
                try handler.perform([request])
                let observations = request.results ?? []
                var lines: [[String: Any]] = []
                lines.reserveCapacity(observations.count)
                for obs in observations {
                    guard let candidate = obs.topCandidates(1).first else { continue }
                    let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
                    if text.isEmpty { continue }
                    let b = obs.boundingBox
                    let x0 = max(0.0, min(1.0, Double(b.minX)))
                    let y0 = max(0.0, min(1.0, Double(b.minY)))
                    let x1 = max(0.0, min(1.0, Double(b.maxX)))
                    let y1 = max(0.0, min(1.0, Double(b.maxY)))
                    if x1 <= x0 || y1 <= y0 { continue }
                    lines.append([
                        "text": text,
                        "box": [
                            "x0": x0,
                            "y0": y0,
                            "x1": x1,
                            "y1": y1,
                        ],
                        "confidence": Double(candidate.confidence),
                    ])
                }
                invoke.resolve(["lines": lines])
            } catch {
                invoke.reject("INTERNAL_ERROR: \(error.localizedDescription)")
            }
        }
    }

    private func takePendingInvoke() -> Invoke? {
        let current = pendingInvoke
        pendingInvoke = nil
        pendingDestDir = nil
        pendingStartIndex = 1
        return current
    }

    @objc public func launchBookCamera(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(LaunchBookCameraArgs.self)
        guard !args.draftId.isEmpty else {
            invoke.reject("INVALID_ARGUMENT: draftId is required")
            return
        }
        guard !args.incomingDir.isEmpty else {
            invoke.reject("INVALID_ARGUMENT: incomingDir is required")
            return
        }
        guard AVCaptureDevice.default(for: .video) != nil else {
            invoke.reject("UNSUPPORTED: device has no camera")
            return
        }

        let incomingUrl = URL(fileURLWithPath: args.incomingDir, isDirectory: true)
        let initialSettings = BookCameraSettingsState(args: args.settings)

        DispatchQueue.main.async {
            guard self.pendingInvoke == nil else {
                invoke.reject("INTERNAL_ERROR: a document scan is already active")
                return
            }
            guard let root = self.manager.viewController else {
                invoke.reject("INTERNAL_ERROR: no active view controller")
                return
            }
            let presenter = self.topmostPresenter(from: root)
            guard presenter.presentedViewController == nil, presenter.view.window != nil else {
                invoke.reject("INTERNAL_ERROR: unable to present book camera while another screen is transitioning")
                return
            }
            self.pendingInvoke = invoke

            let controller = BookCameraViewController(
                incomingDir: incomingUrl,
                initialSettings: initialSettings
            ) { [weak self] completion in
                guard let pending = self?.takePendingInvoke() else { return }
                switch completion {
                case .importPhotos:
                    pending.reject("PERMISSION_DENIED: import_photos")
                case .finished(let capturedCount, let cancelled):
                    let count = max(0, capturedCount)
                    pending.resolve([
                        "capturedCount": count,
                        "cancelled": count > 0 ? false : cancelled,
                    ])
                }
            }
            presenter.present(controller, animated: true)

            if presenter.presentedViewController !== controller {
                let stale = self.takePendingInvoke()
                stale?.reject("INTERNAL_ERROR: unable to present book camera")
            }
        }
    }

    private static func resizeImage(_ image: UIImage, maxLongEdge: CGFloat) -> UIImage {
        let pxW = image.size.width * image.scale
        let pxH = image.size.height * image.scale
        let longest = max(pxW, pxH)
        guard longest > maxLongEdge, longest > 0 else {
            if image.scale == 1.0 && image.imageOrientation == .up {
                return image
            }
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1.0
            let targetSize = CGSize(width: max(1, pxW.rounded()), height: max(1, pxH.rounded()))
            return UIGraphicsImageRenderer(size: targetSize, format: format).image { _ in
                image.draw(in: CGRect(origin: .zero, size: targetSize))
            }
        }
        let ratio = maxLongEdge / longest
        let targetSize = CGSize(
            width: max(1, (pxW * ratio).rounded()),
            height: max(1, (pxH * ratio).rounded())
        )
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        return UIGraphicsImageRenderer(size: targetSize, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
    }
}

@_cdecl("init_plugin_ieum_scan")
func initPluginIeumScan() -> Plugin {
    return IeumScanPlugin()
}
