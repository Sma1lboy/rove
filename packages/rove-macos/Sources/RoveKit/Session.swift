import Foundation

/// What the daemon's `row.status` says about a session or a tab (daemon/tasks/row-status.ts).
public struct RowStatus: Equatable, Sendable {
    public enum Kind: String, Sendable { case busy, attention, needsInput = "needs-input", running, unseen, idle }

    public var kind: Kind = .idle
    public var reason: String?
    public var since: Double = 0
    public var autoResumes = false
    /// Tabs only: a process runs in it.
    public var alive = false

    public init(kind: Kind = .idle, reason: String? = nil, since: Double = 0, autoResumes: Bool = false) {
        self.kind = kind
        self.reason = reason
        self.since = since
        self.autoResumes = autoResumes
    }

    init(_ json: JSON) {
        kind = (json["kind"] as? String).flatMap(Kind.init) ?? .idle
        reason = json["reason"] as? String
        since = json["since"] as? Double ?? 0
        autoResumes = json["autoResumes"] as? Bool ?? false
        alive = json["alive"] as? Bool ?? false
    }

    /// The dot every client draws for it (rove-core lib/pure/display/status-dots.ts).
    public enum Look: String, CaseIterable, Sendable { case working, waiting, paused, error, done, idle }

    public var look: Look {
        switch kind {
        case .busy, .running: .working
        case .needsInput: .waiting
        case .attention: isPaused ? .paused : .error
        case .unseen: .done
        case .idle: .idle
        }
    }

    private var isPaused: Bool { reason == "rate_limited" && autoResumes }

    /// Waiting on a person, as rail-glyphs.ts `needsPerson`.
    public var needsPerson: Bool { kind == .needsInput || (kind == .attention && !isPaused) }

    /// Lower shows first when a folded parent speaks for its children.
    var urgency: Double {
        switch kind {
        case .busy: 0
        case .attention: isPaused ? 3.5 : 1
        case .needsInput: 2
        case .running: 3
        case .unseen: 4
        case .idle: 5
        }
    }

    public static func mostUrgent(_ all: [RowStatus]) -> RowStatus {
        all.min { $0.urgency != $1.urgency ? $0.urgency < $1.urgency : $0.since > $1.since } ?? RowStatus()
    }

    /// Key into Localizable.strings; nil when the dot alone says it.
    public var word: String? {
        switch kind {
        case .needsInput: "state.needsInput"
        case .unseen: "state.done"
        case .running: "state.working"
        case .busy: reason == "deleting" ? "state.deleting" : "launch.starting"
        case .idle: nil
        case .attention:
            switch reason {
            case "rate_limited": "state.rateLimited"
            case "dead": "state.dead"
            case "restored": "state.restored"
            default: "state.error"
            }
        }
    }
}

public struct Tab: Equatable, Sendable {
    public var id: String
    public var kind: String
    public var title: String?

    init?(_ json: JSON) {
        guard let id = json["id"] as? String else { return nil }
        self.id = id
        kind = json["kind"] as? String ?? "engine"
        title = (json["title"] as? String ?? json["lastTitle"] as? String)?.nonEmpty
    }

    public init(id: String, kind: String = "engine", title: String? = nil) {
        self.id = id
        self.kind = kind
        self.title = title
    }
}

public struct Session: Equatable, Sendable {
    /// The phone's row model, so one search and one set of field names serve both apps.
    var row: TaskRow
    public var worktree: String
    public var parentId: String?
    public var connector: String?
    public var repoId: String?
    public var ungrouped: Bool
    public var hidden: Bool
    public var status = RowStatus()
    public var tabStatus: [String: RowStatus] = [:]
    public var tabs: [Tab] = []

    public var id: String { row.id }
    public var label: String { row.displayTitle }
    public var branch: String { row.branch }
    public var repo: String { row.repo }
    public var pinned: Bool { row.pinned }
    public var machine: String? { row.machine?.id }

    init?(_ json: JSON, home: String = NSHomeDirectory()) {
        guard let id = json["id"] as? String else { return nil }
        let kind = json["kind"] as? String ?? "task"
        let title = (json["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let repo = json["repo"] as? String ?? ""
        let branch = json["branch"] as? String ?? ""
        worktree = json["worktreePath"] as? String ?? ""
        parentId = json["parentTaskId"] as? String
        connector = json["connector"] as? String
        repoId = json["repoId"] as? String
        ungrouped = kind == "dir" && json["noProject"] as? Bool == true
        hidden = json["archived"] as? Bool == true || json["routine"] != nil
        row = TaskRow(
            id: id, title: title, branch: branch, repo: repo, kind: kind, status: json["status"] as? String ?? "",
            group: .unknown, pinned: json["pinned"] as? Bool ?? false, createdAt: json["createdAt"] as? String,
            updatedAt: json["updatedAt"] as? String,
            label: Self.label(title: title, kind: kind, repo: repo, branch: branch, path: worktree.nonEmpty ?? repo,
                              child: parentId != nil, home: home))
        if let origin = json["origin"] as? JSON, let machine = origin["machineId"] as? String, machine != "local" {
            row.machine = TaskMachine(id: machine)
        }
    }

    /// `worktreeRowLabel` (rove-client sidebar/tree-labels.ts). The daemon sends no label of its own.
    static func label(title: String, kind: String, repo: String, branch: String, path: String, child: Bool, home: String) -> String {
        let auto = title.range(of: #"^\S+-[0-9a-z]{4}$"#, options: .regularExpression) != nil
        let namedDir = kind == "dir" && title != (repo as NSString).lastPathComponent && !auto
        if !title.isEmpty, child || kind == "task" || namedDir { return title }
        if !branch.isEmpty { return branch }
        if kind != "dir", !title.isEmpty { return title }
        guard !path.isEmpty else { return title.nonEmpty ?? "scratch" }
        let short = path == home || path.hasPrefix(home + "/") ? "~" + path.dropFirst(home.count) : path
        return short.count > 24 ? "…" + short.suffix(23) : short
    }
}
