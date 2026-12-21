import Foundation

/// One terminal's connection to the PTY host. Shows one tab's session at a time and never creates one.
/// Callbacks run on the link's own queue.
public final class PtyLink: @unchecked Sendable {
    public struct Target: Equatable, Sendable {
        public var task: String
        public var tab: String
        public var cwd: String
        public init(task: String, tab: String, cwd: String) {
            self.task = task
            self.tab = tab
            self.cwd = cwd
        }
        var key: String { "\(task)::\(tab)" }
    }

    public enum State: Equatable, Sendable {
        case opening, live, reconnecting
        /// No process: `restored` = the host brought its last screen back after a restart.
        case ended(restored: Bool)
        case missing
    }

    public struct Colors: Equatable, Sendable {
        public var foreground: String
        public var background: String
        public init(foreground: String, background: String) {
            self.foreground = foreground
            self.background = background
        }
        var json: JSON { ["foreground": foreground, "background": background] }
    }

    /// The whole screen again; whatever is drawn or queued is void.
    public var onReset: (Data) -> Void = { _ in }
    public var onOutput: (Data) -> Void = { _ in }
    public var onState: (Target, State) -> Void = { _, _ in }

    private let path: () -> String
    private var socket: FramedSocket!
    private var target: Target?
    private var grid: (cols: Int, rows: Int)?
    private var colors: Colors
    private var opened = false
    private var opening = 0
    private var offset: Double?
    private var pid: Int?
    private var early: [(offset: Double, data: Data)] = []
    private var attempt = 0

    public init(paths: RuntimePaths = RuntimePaths(), colors: Colors) {
        path = { paths.socket(.pty) }
        self.colors = colors
        socket = FramedSocket(label: "rove.pty", onEvent: { [weak self] in self?.receive($0, $1) },
                              onClose: { [weak self] in self?.dropped() })
    }

    private var queue: DispatchQueue { socket.queue }

    public func show(_ next: Target?) {
        queue.async { [self] in
            if let target, opened, target != next { socket.request("pty.detach", ["key": target.key]) }
            target = next
            opened = false
            offset = nil
            pid = nil
            attempt = 0
            open()
        }
    }

    /// The first size starts the session's replay: a replay for the wrong width wraps wrong.
    public func resize(cols: Int, rows: Int) {
        queue.async { [self] in
            guard cols > 1, rows > 1, grid?.cols != cols || grid?.rows != rows else { return }
            let first = grid == nil
            grid = (cols, rows)
            if first { return open() }
            if opened, let target { socket.request("pty.resize", ["key": target.key, "cols": cols, "rows": rows]) }
        }
    }

    public func write(_ data: Data) {
        queue.async { [self] in
            guard opened, let target else { return }
            let text = Self.withoutHostReplies(String(decoding: data, as: UTF8.self))
            if !text.isEmpty { socket.request("pty.write", ["key": target.key, "data": text]) }
        }
    }

    public func setColors(_ next: Colors) {
        queue.async { [self] in
            guard next != colors else { return }
            colors = next
            if opened, let target { socket.request("pty.colors", ["key": target.key, "defaultColors": next.json]) }
        }
    }

    public func setPaused(_ paused: Bool) { socket.setPaused(paused) }

    /// The PTY host answers these queries itself; a second answer would reach the shell as typed text.
    static func withoutHostReplies(_ text: String) -> String {
        guard text.contains("\u{1b}") else { return text }
        return text.replacingOccurrences(
            of: "\u{1b}\\[\\?[0-9;]*c|\u{1b}\\[\\??[0-9;]*\\$y|\u{1b}\\[\\?997;[12]n|\u{1b}\\](?:10|11);[^\u{07}\u{1b}]*(?:\u{07}|\u{1b}\\\\)",
            with: "", options: .regularExpression)
    }

    /// Whether in-band resize (private mode 2048) is on at the end of a replay.
    static func wantsSizeReports(_ replay: Data) -> Bool {
        String(decoding: replay, as: UTF8.self).matches(of: #/\u{1b}\[\?([0-9;]*)([hl])/#)
            .last { $0.1.split(separator: ";").contains("2048") }?.2 == "h"
    }

    // MARK: Opening

    private func open() {
        guard let target, grid != nil else { return }
        opening += 1
        let turn = opening
        early = []
        if offset == nil, attempt == 0 { onState(target, .opening) }
        socket.connect(to: path()) { [weak self] ok in
            guard let self, turn == self.opening else { return }
            if ok { return self.list(target, turn) }
            // No PTY host at all: nothing runs in any tab, and reopening one is what starts the host.
            if self.attempt >= 1 { self.onState(target, .missing) }
            self.again()
        }
    }

    private func list(_ target: Target, _ turn: Int) {
        socket.request("pty.list") { [weak self] result in
            guard let self, turn == opening, case .success(let list) = result else { return }
            let session = (list["sessions"] as? [JSON] ?? []).first { $0["key"] as? String == target.key }
            // Opening a key the host does not run would start a shell in its place.
            guard let session, session["alive"] as? Bool == true, let token = list["admissionToken"] as? String else {
                return showDead(target, session, turn)
            }
            attach(target, token, turn)
        }
    }

    private func attach(_ target: Target, _ token: String, _ turn: Int) {
        guard let grid else { return }
        var payload: JSON = ["key": target.key, "cwd": target.cwd, "cols": grid.cols, "rows": grid.rows,
                             "defaultColors": colors.json, "admissionToken": token]
        if let offset, let pid {
            payload["sinceOffset"] = offset
            payload["sincePid"] = pid
        }
        socket.request("pty.openChecked", payload) { [weak self] result in
            guard let self, turn == opening else { return }
            if case .failure(let error) = result {
                // A closed socket already has its own retry coming.
                return error == .closed ? () : again()
            }
            guard case .success(let reply) = result else { return }
            guard reply["kind"] as? String == "opened", let open = reply["open"] as? JSON else {
                return list(target, turn)
            }
            let replay = Self.bytes(open["replay"])
            let start = open["offset"] as? Double ?? 0
            if open["sinceValid"] as? Bool == true, offset != nil { onOutput(replay) } else { onReset(replay) }
            pid = open["pid"] as? Int
            offset = start
            opened = true
            attempt = 0
            // Ghostty says nothing during a replay, so a program that takes its size from the terminal and not from
            // the system (Neovim) would keep the old one. Setting the mode again makes Ghostty report it.
            if open["sinceValid"] as? Bool != true, Self.wantsSizeReports(replay) { onOutput(Data("\u{1b}[?2048h".utf8)) }
            for piece in early { take(piece.data, piece.offset) }
            early = []
            // The window may have changed size while this was on its way.
            if let now = self.grid, now != grid {
                socket.request("pty.resize", ["key": target.key, "cols": now.cols, "rows": now.rows])
            }
            onState(target, open["alive"] as? Bool == false ? .ended(restored: false) : .live)
        }
    }

    private func showDead(_ target: Target, _ session: JSON?, _ turn: Int) {
        guard session != nil else {
            onReset(Data())
            return onState(target, .missing)
        }
        socket.request("pty.peek", ["key": target.key, "preamble": true]) { [weak self] result in
            guard let self, turn == opening, case .success(let peek) = result else { return }
            onReset(Self.bytes(peek["data"]))
            onState(target, .ended(restored: session?["restored"] as? Bool ?? false))
        }
    }

    // MARK: Pushes

    private func receive(_ name: String, _ payload: JSON) {
        guard let target, payload["key"] as? String == target.key else { return }
        switch name {
        case "pty.data":
            let data = Self.bytes(payload["data"])
            let at = payload["offset"] as? Double ?? 0
            if opened { take(data, at) } else { early.append((at, data)) }
        case "pty.exit":
            opened = false
            offset = nil
            onState(target, .ended(restored: false))
        default: break
        }
    }

    /// `end` counts the stream up to and including this piece; the replay may already hold it.
    private func take(_ data: Data, _ end: Double) {
        if let offset, end <= offset { return }
        offset = end
        onOutput(data)
    }

    private func dropped() {
        opened = false
        guard let target else { return }
        onState(target, .reconnecting)
        again()
    }

    private func again() {
        let turn = opening
        queue.asyncAfter(deadline: .now() + Backoff.delay(attempt: attempt)) { [weak self] in
            guard let self, turn == opening, !opened else { return }
            open()
        }
        attempt += 1
    }

    static func bytes(_ value: Any?) -> Data {
        (value as? String).flatMap { Data(base64Encoded: $0) } ?? Data()
    }
}
