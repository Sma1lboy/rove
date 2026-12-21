import Foundation

public typealias JSON = [String: Any]

public struct WireError: LocalizedError, Equatable {
    public var name: String
    public var message: String
    public var errorDescription: String? { message.isEmpty ? name : message }
    public static let closed = WireError(name: "CLOSED", message: "")
}

/// Splits a byte stream into newline-ended JSON objects. A line may arrive in any number of pieces.
struct LineBuffer {
    private var bytes = Data()
    private var scanned = 0

    mutating func append(_ chunk: Data) -> [JSON] {
        bytes.append(chunk)
        var out: [JSON] = []
        var start = bytes.startIndex
        var from = start + scanned
        while let end = bytes[from...].firstIndex(of: 0x0A) {
            if let object = try? JSONSerialization.jsonObject(with: bytes[start ..< end]) as? JSON { out.append(object) }
            start = end + 1
            from = start
        }
        if start > bytes.startIndex { bytes = Data(bytes[start...]) }
        scanned = bytes.count
        return out
    }
}

/// One connection to the daemon or the PTY host: `{type,id,name,payload}` requests, responses and events, one JSON per line.
/// Handlers run on `queue`; a slow one holds the socket back, which is the flow control.
public final class FramedSocket: @unchecked Sendable {
    public typealias Reply = (Result<JSON, WireError>) -> Void

    public let queue: DispatchQueue
    private let onEvent: (String, JSON) -> Void
    private let onClose: () -> Void
    private var fd: Int32 = -1
    private var reader: DispatchSourceRead?
    private var writer: DispatchSourceWrite?
    private var writing = false
    private var paused = false
    private var outgoing = Data()
    private var lines = LineBuffer()
    private var pending: [String: Reply] = [:]
    private var nextId = 0

    public init(label: String, onEvent: @escaping (String, JSON) -> Void, onClose: @escaping () -> Void) {
        queue = DispatchQueue(label: label, qos: .userInteractive)
        self.onEvent = onEvent
        self.onClose = onClose
    }

    /// Connects on `queue`. A local socket answers at once: listening, or nobody there.
    public func connect(to path: String, done: @escaping (Bool) -> Void) {
        queue.async { [self] in
            guard fd < 0 else { return done(true) }
            let handle = Self.open(path)
            guard handle >= 0 else { return done(false) }
            fd = handle
            lines = LineBuffer()
            outgoing = Data()
            paused = false
            let reader = DispatchSource.makeReadSource(fileDescriptor: handle, queue: queue)
            let writer = DispatchSource.makeWriteSource(fileDescriptor: handle, queue: queue)
            reader.setEventHandler { [weak self] in self?.readable() }
            writer.setEventHandler { [weak self] in self?.flush() }
            // The descriptor may close only after both sources let go of it.
            let group = DispatchGroup()
            for source in [reader as DispatchSourceProtocol, writer] {
                group.enter()
                source.setCancelHandler { group.leave() }
            }
            group.notify(queue: queue) { Darwin.close(handle) }
            self.reader = reader
            self.writer = writer
            writing = false
            reader.resume()
            done(true)
        }
    }

    private static func open(_ path: String) -> Int32 {
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { return -1 }
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
        let handle = socket(AF_UNIX, SOCK_STREAM, 0)
        guard handle >= 0 else { return -1 }
        var on: Int32 = 1
        setsockopt(handle, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        let connected = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(handle, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) == 0
            }
        }
        guard connected else {
            Darwin.close(handle)
            return -1
        }
        _ = fcntl(handle, F_SETFL, O_NONBLOCK)
        return handle
    }

    public func request(_ name: String, _ payload: JSON = [:], reply: Reply? = nil) {
        queue.async { [self] in
            guard fd >= 0 else {
                reply?(.failure(.closed))
                return
            }
            nextId += 1
            let id = String(nextId)
            guard var line = try? JSONSerialization.data(
                withJSONObject: ["type": "request", "id": id, "name": name, "payload": payload])
            else {
                reply?(.failure(WireError(name: "BAD_PAYLOAD", message: name)))
                return
            }
            line.append(0x0A)
            pending[id] = reply
            outgoing.append(line)
            flush()
        }
    }

    /// Stops reading until resumed, so the sender's own buffer fills instead of ours.
    public func setPaused(_ pause: Bool) {
        queue.async { [self] in
            guard let reader, pause != paused else { return }
            paused = pause
            if pause { reader.suspend() } else { reader.resume() }
        }
    }

    public func close() {
        queue.async { [self] in drop() }
    }

    private func readable() {
        var chunk = Data(count: 65_536)
        let count = chunk.withUnsafeMutableBytes { Darwin.read(fd, $0.baseAddress, $0.count) }
        if count < 0, errno == EAGAIN || errno == EINTR { return }
        guard count > 0 else { return drop() }
        for frame in lines.append(chunk.prefix(count)) { deliver(frame) }
    }

    private func deliver(_ frame: JSON) {
        let payload = frame["payload"] as? JSON ?? [:]
        switch frame["type"] as? String {
        case "event":
            if let name = frame["name"] as? String { onEvent(name, payload) }
        case "response":
            guard let id = frame["id"] as? String, let reply = pending.removeValue(forKey: id) else { return }
            if let error = frame["error"] as? JSON {
                reply(.failure(WireError(name: error["name"] as? String ?? "ERROR", message: error["message"] as? String ?? "")))
            } else {
                reply(.success(payload))
            }
        default: break
        }
    }

    private func flush() {
        while !outgoing.isEmpty, fd >= 0 {
            let count = outgoing.withUnsafeBytes { Darwin.write(fd, $0.baseAddress, $0.count) }
            if count < 0 {
                if errno == EINTR { continue }
                if errno == EAGAIN { return watchWrites(true) }
                return drop()
            }
            outgoing = Data(outgoing.dropFirst(count))
        }
        watchWrites(false)
    }

    private func watchWrites(_ on: Bool) {
        guard let writer, on != writing else { return }
        writing = on
        if on { writer.resume() } else { writer.suspend() }
    }

    private func drop() {
        guard fd >= 0 else { return }
        fd = -1
        // Cancelling a suspended source never runs its cancel handler.
        if paused { reader?.resume() }
        if !writing { writer?.resume() }
        reader?.cancel()
        writer?.cancel()
        reader = nil
        writer = nil
        let waiting = pending.values
        pending.removeAll()
        for reply in waiting { reply(.failure(.closed)) }
        onClose()
    }
}

/// Seconds to wait before the next connection attempt; the phone app uses the same steps.
enum Backoff {
    static func delay(attempt: Int) -> Double { [0.5, 1, 2, 4, 8, 15][min(max(attempt, 0), 5)] }
}
