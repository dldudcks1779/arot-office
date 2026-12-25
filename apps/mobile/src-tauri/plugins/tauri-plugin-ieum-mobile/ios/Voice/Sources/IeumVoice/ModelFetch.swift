import Foundation

/// Fetches the models that are missing. What has come stays in `<file>.part` and is gone on with,
/// after a break of the network, after the app was in the background, as well as days later.
/// Everything here runs on `hands`.
final class ModelFetch: NSObject, URLSessionDataDelegate {
    private struct Model {
        let url: URL
        let part: URL
        let file: String
        let bytes: Int64
    }

    private(set) var bytes: Int64 = 0
    private(set) var have: Int64 = 0
    /// `wifi` or `network` while there is none.
    private(set) var waiting: String?

    private let hands: DispatchQueue
    private var wifiOnly: Bool
    private let changed: () -> Void
    private let ended: (String?) -> Void

    private var session: URLSession?
    /// Whatever another one says is out of date.
    private var task: URLSessionTask?
    private var model: Model?
    private var file: FileHandle?
    /// Of the model that is coming: what is in its file.
    private var at: Int64 = 0
    private var told: Int64 = 0
    private var lastCame = Date()
    /// Of the model named `placeOf`: whether what is there now went on from bytes that were there before.
    private var wentOn = false
    /// Which place of the model named `placeOf` is asked: the first, or the copy when it did not answer.
    private var place = 0
    private var placeOf: String?
    /// How many places the model that is coming has.
    private var places = 1
    private var over = false
    private var inFront: Bool

    private static let giveUp: TimeInterval = 10 * 60
    private static let pause: TimeInterval = 3
    private static let look: TimeInterval = 15
    /// Told anew after this many bytes.
    private static let tell: Int64 = 2_000_000
    /// Space that stays free beside the models: with less than 400 MB a recording warns, and with 200
    /// it ends.
    private static let room: Int64 = 500_000_000

    /// `ended` gets nil when everything is there, or `stopped`, `no-wifi`, `no-network`, `disk` or
    /// `damaged`.
    init(
        wifiOnly: Bool, inFront: Bool, hands: DispatchQueue, changed: @escaping () -> Void,
        ended: @escaping (String?) -> Void
    ) {
        self.wifiOnly = wifiOnly
        self.inFront = inFront
        self.hands = hands
        self.changed = changed
        self.ended = ended
    }

    func start() {
        guard !over else { return }
        let how = URLSessionConfiguration.ephemeral
        how.waitsForConnectivity = true
        how.timeoutIntervalForResource = Self.giveUp * 6
        how.timeoutIntervalForRequest = 30
        // The system's own name for the app tells the versions of both.
        how.httpAdditionalHeaders = ["Accept-Encoding": "identity", "User-Agent": "IeumOffice"]
        let queue = OperationQueue()
        queue.underlyingQueue = hands
        queue.maxConcurrentOperationCount = 1
        session = URLSession(configuration: how, delegate: self, delegateQueue: queue)
        HearCore.fetchBegins()
        next()
    }

    func stop() { end("stopped") }

    /// The person has answered anew. Holds at once, also in the middle of a file.
    func use(wifiOnly: Bool) {
        lastCame = Date()
        guard wifiOnly != self.wifiOnly else { return }
        self.wifiOnly = wifiOnly
        // Not begun yet: it begins that way.
        if session != nil { again() }
    }

    /// iOS lets nothing come while the app is behind. That time is nobody's fault, so it does not
    /// count, and coming back begins anew.
    func front(_ inFront: Bool) {
        guard inFront != self.inFront else { return }
        self.inFront = inFront
        guard inFront else { return }
        lastCame = Date()
        if waiting != nil { again() }
    }

    /// Drops what is under way. What has come is in the file.
    private func again() {
        let before = task
        task = nil
        before?.cancel()
        close()
        waiting = nil
        next()
    }

    private var patienceIsOver: Bool {
        inFront && Date().timeIntervalSince(lastCame) > Self.giveUp
    }

    private func end(_ why: String?) {
        guard !over else { return }
        over = true
        close()
        // It holds on to this object until then.
        session?.invalidateAndCancel()
        ended(why)
    }

    private func close() {
        try? file?.close()
        file = nil
    }

    private func next() {
        guard !over else { return }
        let models = HearCore.now()["models"] as? Json ?? [:]
        bytes = number(models["bytes"])
        have = number(models["have"])
        changed()
        guard let first = (models["missing"] as? [Json])?.first else { return end(nil) }
        let places = [first["url"], first["mirror"]].compactMap { $0 as? String }.filter { !$0.isEmpty }
        if placeOf != first["file"] as? String {
            placeOf = first["file"] as? String
            place = 0
            wentOn = number(first["have"]) > 0
        }
        guard !places.isEmpty, let url = URL(string: places[place % places.count]),
            let part = first["part"] as? String, let name = first["file"] as? String
        else { return end("damaged") }
        self.places = places.count
        let model = Model(
            url: url, part: URL(fileURLWithPath: part), file: name, bytes: number(first["bytes"]))
        self.model = model
        at = number(first["have"])
        told = at
        if at >= model.bytes { return check(model) }
        let space = try? model.part.deletingLastPathComponent()
            .resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity
        if let space, Int64(space) < bytes - have + Self.room { return end("disk") }
        var request = URLRequest(url: url)
        if at > 0 { request.setValue("bytes=\(at)-", forHTTPHeaderField: "Range") }
        request.allowsExpensiveNetworkAccess = !wifiOnly
        request.allowsConstrainedNetworkAccess = !wifiOnly
        task = session?.dataTask(with: request)
        task?.resume()
    }

    private func number(_ value: Any?) -> Int64 { (value as? NSNumber)?.int64Value ?? 0 }

    private func check(_ model: Model) {
        // The core counts, for each model as on a computer, and says what comes next.
        let next = HearCore.accept(model.file, wentOn: wentOn)
        wentOn = false
        switch next {
        case 0, 3:
            break
        case 1:
            place += 1
        case 2:
            return end("disk")
        default:
            return end("damaged")
        }
        self.next()
    }

    private func wait(for what: String) {
        guard waiting != what else { return }
        waiting = what
        changed()
    }

    // MARK: - URLSessionDataDelegate

    func urlSession(_ session: URLSession, taskIsWaitingForConnectivity task: URLSessionTask) {
        guard !over, task === self.task else { return }
        wait(for: wifiOnly ? "wifi" : "network")
        waitOn(task)
    }

    /// The system waits longer than anybody looks at a screen.
    private func waitOn(_ task: URLSessionTask) {
        hands.asyncAfter(deadline: .now() + Self.look) { [weak self] in
            guard let self, !self.over, self.waiting != nil, task === self.task else { return }
            guard self.patienceIsOver else { return self.waitOn(task) }
            self.end(self.wifiOnly ? "no-wifi" : "no-network")
        }
    }

    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard !over, dataTask === task, let model, let answer = response as? HTTPURLResponse else {
            return completionHandler(.cancel)
        }
        let range = answer.value(forHTTPHeaderField: "Content-Range") ?? ""
        let goesOn = answer.statusCode == 206 && range.hasPrefix("bytes \(at)-")
        guard goesOn || answer.statusCode == 200 else { return completionHandler(.cancel) }
        if goesOn && at > 0 { wentOn = true }
        do {
            if !goesOn {
                // The server gives the whole file: nothing goes on from before.
                wentOn = false
                have -= at
                at = 0
                told = 0
                try Data().write(to: model.part)
            }
            let file = try FileHandle(forWritingTo: model.part)
            try file.seekToEnd()
            self.file = file
        } catch {
            end("disk")
            return completionHandler(.cancel)
        }
        if waiting != nil {
            waiting = nil
            changed()
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard !over, dataTask === task, let file else { return }
        do {
            try file.write(contentsOf: data)
        } catch {
            return end("disk")
        }
        at += Int64(data.count)
        have += Int64(data.count)
        lastCame = Date()
        guard at - told >= Self.tell else { return }
        told = at
        changed()
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?
    ) {
        guard !over, task === self.task, let model else { return }
        close()
        if at >= model.bytes { return check(model) }
        // It broke off, or the server did not give it. What came is in the file. The next place is
        // asked at once, as on a computer (`packages/speech/src/store.ts`); only when each was asked
        // is there a pause.
        place = (place + 1) % max(places, 1)
        if place != 0 { return next() }
        wait(for: "network")
        if patienceIsOver { return end("no-network") }
        hands.asyncAfter(deadline: .now() + Self.pause) { [weak self] in
            // It may have begun anew meanwhile.
            if let self, task === self.task { self.next() }
        }
    }
}
