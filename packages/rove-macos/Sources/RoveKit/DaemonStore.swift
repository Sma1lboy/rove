import Foundation

public struct Notice: Sendable {
    public var title: String
    public var body: String?
    public var taskId: String?
}

public struct EngineChoice: Equatable, Sendable {
    public var id: String
    public var name: String
    public var models: [(id: String, label: String)]
    public static func == (a: Self, b: Self) -> Bool { a.id == b.id && a.name == b.name && a.models.map(\.id) == b.models.map(\.id) }
}

/// The daemon's sessions, kept current over one socket: replies and pushes only, no polling.
@MainActor
public final class DaemonStore {
    public enum Phase: Equatable, Sendable {
        case connecting, starting, slow, online, notInstalled
        case refused(String)
    }

    public private(set) var phase: Phase = .connecting { didSet { if phase != oldValue { onPhase() } } }
    public private(set) var sessions: [Session] = []
    public var onPhase: () -> Void = {}
    /// Sessions, tabs or statuses moved. Carries what they were.
    public var onChange: ([Session]) -> Void = { _ in }
    public var onNotice: (Notice) -> Void = { _ in }

    private let paths: RuntimePaths
    private var socket: FramedSocket!
    private var rows: [Session] = []
    private var seq: Int?
    private var status: [String: JSON] = [:]
    private var tabs: [String: [Tab]] = [:]
    private var attempt = 0
    private var startedProgram = false
    private var retry: DispatchWorkItem?
    private var viewing: JSON = ["taskId": NSNull()]

    public init(paths: RuntimePaths = RuntimePaths()) {
        self.paths = paths
        socket = FramedSocket(label: "rove.daemon", onEvent: { [weak self] name, payload in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.receive(name, payload) } }
        }, onClose: { [weak self] in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.dropped() } }
        })
    }

    // MARK: Connection

    public func connect() {
        retry?.cancel()
        socket.connect(to: paths.socket(.daemon)) { [weak self] ok in
            DispatchQueue.main.async { MainActor.assumeIsolated { ok ? self?.greet() : self?.startProgram() } }
        }
    }

    private func greet() {
        send("hello", ["protocolVersion": 5, "minProtocolVersion": 2]) { [weak self] result in
            guard let self else { return }
            if case .failure(let error) = result {
                if error != .closed { phase = .refused(error.message) }
                return
            }
            subscribe()
        }
    }

    private func subscribe() {
        seq = nil
        let channels = ["task.snapshot", "row.status", "tabs.changed", "notice.event"]
        send("subscribe", ["role": "gui", "taskDelta": true, "channels": channels]) { _ in }
        // The replayed `tabs.changed` is one task's; the rest have to be asked for.
        send("tabs.list") { [weak self] result in
            guard let self, case .success(let payload) = result else { return }
            tabs = (payload["tasks"] as? [String: JSON] ?? [:]).mapValues(Self.tabs)
            attempt = 0
            startedProgram = false
            phase = .online
            publish()
            socket.request("ui.viewing", viewing)
        }
    }

    private func dropped() {
        if case .refused = phase {} else { phase = .connecting }
        again()
    }

    private func again() {
        let work = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.connect() } }
        retry = work
        DispatchQueue.main.asyncAfter(deadline: .now() + Backoff.delay(attempt: attempt), execute: work)
        attempt += 1
    }

    /// Someone asked for another try after a slow start.
    public func startAgain() {
        startedProgram = false
        connect()
    }

    /// Nobody listens on the socket: any CLI command that needs the daemon starts it.
    private func startProgram() {
        // A daemon that is restarting comes back by itself, so a lost connection waits a little first.
        guard !startedProgram, sessions.isEmpty || attempt >= 3 else { return again() }
        phase = .starting
        startedProgram = true
        // Most often macOS holding the command back until someone answers its question about a disk or folder.
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            MainActor.assumeIsolated { if self?.phase == .starting { self?.phase = .slow } }
        }
        Task.detached { [weak self] in
            guard let program = Program.find() else {
                await MainActor.run { [weak self] in
                    self?.startedProgram = false
                    self?.phase = .notInstalled
                }
                return
            }
            // Keep trying the socket meanwhile: the daemon may be up long before the command returns, or without it.
            await MainActor.run { [weak self] in
                self?.attempt = 0
                self?.again()
            }
            _ = Program.run(program, ["api", "list", "--fields", "id"], timeout: 30)
        }
    }

    // MARK: Pushes

    private func receive(_ name: String, _ payload: JSON) {
        switch name {
        case "task.snapshot":
            rows = (payload["tasks"] as? [JSON] ?? []).compactMap { Session($0) }
            seq = payload["seq"] as? Int
        case "task.delta":
            guard let next = Self.apply(payload, to: rows, after: seq) else { return subscribe() }
            rows = next
            seq = payload["seq"] as? Int
        case "row.status":
            status = payload["tasks"] as? [String: JSON] ?? [:]
        case "tabs.changed":
            guard let id = payload["taskId"] as? String else { return }
            tabs[id] = (payload["state"] as? JSON).map(Self.tabs)
        case "notice.event":
            // The last notice is replayed on subscribe, however old it is.
            if let title = payload["title"] as? String, let at = payload["at"] as? Double,
               Date().timeIntervalSince1970 * 1000 - at < 10000 {
                onNotice(Notice(title: title, body: payload["body"] as? String, taskId: payload["taskId"] as? String))
            }
            return
        default: return
        }
        if phase == .online { publish() }
    }

    private func publish() {
        let next = rows.map { row -> Session in
            var row = row
            let entry = status[row.id] ?? [:]
            row.status = RowStatus(entry["task"] as? JSON ?? [:])
            row.tabStatus = (entry["tabs"] as? [String: JSON] ?? [:]).mapValues(RowStatus.init)
            row.tabs = tabs[row.id] ?? []
            return row
        }
        guard next != sessions else { return }
        let before = sessions
        sessions = next
        onChange(before)
    }

    private static func tabs(_ state: JSON) -> [Tab] {
        (state["tabs"] as? [JSON] ?? []).compactMap(Tab.init)
    }

    /// `applyTaskDelta` (daemon/tasks/task-delta.ts). nil = a push was missed; ask for the whole list again.
    nonisolated static func apply(_ delta: JSON, to rows: [Session], after seq: Int?) -> [Session]? {
        guard let seq, delta["seq"] as? Int == seq + 1 else { return nil }
        let upsert = (delta["upsert"] as? [JSON] ?? []).compactMap { Session($0) }
        let remove = delta["remove"] as? [String] ?? []
        var byId = Dictionary(rows.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let order = delta["order"] as? [String]
        if order == nil, !remove.isEmpty || upsert.contains(where: { byId[$0.id] == nil }) { return nil }
        for id in remove { byId[id] = nil }
        for row in upsert { byId[row.id] = row }
        let next = (order ?? rows.map(\.id)).map { byId[$0] }
        return next.contains(nil) ? nil : next.compactMap { $0 }
    }

    // MARK: Requests

    private func send(_ name: String, _ payload: JSON = [:], reply: @escaping @MainActor (Result<JSON, WireError>) -> Void) {
        socket.request(name, payload) { result in
            DispatchQueue.main.async { MainActor.assumeIsolated { reply(result) } }
        }
    }

    /// One `rove api` verb, run inside the daemon.
    public func invoke(_ verb: String, _ params: JSON = [:]) async throws -> JSON {
        let payload: JSON = try await withCheckedThrowingContinuation { done in
            send("api.invoke", ["verb": verb, "params": params]) { done.resume(with: $0) }
        }
        if payload["ok"] as? Bool == true { return payload["result"] as? JSON ?? [:] }
        let error = payload["error"] as? JSON
        throw WireError(name: error?["code"] as? String ?? "ERROR", message: error?["message"] as? String ?? "")
    }

    public func engines() async throws -> [EngineChoice] {
        (try await invoke("engine-list")["engines"] as? [JSON] ?? []).compactMap { engine in
            guard let id = engine["id"] as? String else { return nil }
            let models = (engine["models"] as? [JSON] ?? []).compactMap { model in
                (model["id"] as? String).map { (id: $0, label: model["label"] as? String ?? $0) }
            }
            return EngineChoice(id: id, name: engine["name"] as? String ?? id, models: models)
        }
    }

    /// Starts a session and returns its id. An empty message opens the engine with nothing typed.
    public func newSession(repo: String, engine: String?, model: String?, message: String) async throws -> String {
        var params: JSON = ["repo": repo]
        if let engine { params["command"] = engine }
        if let model { params["model"] = model }
        if message.isEmpty { params["start"] = true } else { params["prompt"] = message }
        let result = try await invoke("add", params)
        guard let id = result["taskId"] as? String else { throw WireError(name: "ERROR", message: "add: no taskId") }
        return id
    }

    /// What this window shows, so a finished session on screen does not stay unread anywhere.
    public func setViewing(task: String?, tab: String?) {
        viewing = ["viewer": "rove-macos-\(getpid())", "taskId": task ?? NSNull(), "surface": "web", "local": true]
        if let tab { viewing["tabId"] = tab }
        if phase == .online { socket.request("ui.viewing", viewing) }
    }

    public func answered(task: String, tab: String) {
        socket.request("activity.answered", ["taskId": task, "tabId": tab])
    }
}

/// Which sessions just started waiting on a person, or finished (rove-core notify-state.ts).
public enum Alerts {
    public static func between(_ before: [Session], _ after: [Session]) -> [Session] {
        // Nothing before = the first list of this run, where every state is old news.
        guard !before.isEmpty else { return [] }
        let old = Dictionary(before.map { ($0.id, $0.status) }, uniquingKeysWith: { a, _ in a })
        return after.filter { session in
            guard !session.hidden, let was = old[session.id], was.look != session.status.look else { return false }
            return session.status.needsPerson && session.status.reason != "restored" || session.status.kind == .unseen
        }
    }
}
