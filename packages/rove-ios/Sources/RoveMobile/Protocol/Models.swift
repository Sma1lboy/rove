import Foundation

/// Rank order (best-first) as defined by the bridge protocol.
enum TaskGroup: String, Codable, CaseIterable, Hashable {
    case waitingOnYou = "waiting-on-you"
    case landing
    case readyForReview = "ready-for-review"
    case working
    case idle
    case unknown

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = TaskGroup(rawValue: raw) ?? .unknown
    }

    var sortIndex: Int { Self.allCases.firstIndex(of: self) ?? Self.allCases.count }
}

struct TaskActivity: Codable, Hashable {
    var state: String
    var forMs: Double
}

struct TaskEngine: Codable, Hashable {
    var id: String?
    var name: String
}

struct TaskPR: Codable, Hashable {
    var number: Int?
    var url: String?
    var lifecycle: String
    var checkState: String
    var reviewDecision: String?
    /// Additive: GitHub `mergeable` (`CONFLICTING` …), absent on older bridges.
    var mergeable: String?
    /// Set on a PR the session opened (`sessionPrs`). Absent on the task's own branch PR and from older bridges.
    var title: String?
}

struct TaskReport: Codable, Hashable {
    var summary: String
    var at: String?
}

struct TaskMachine: Codable, Hashable { var id: String }

struct TaskRow: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    /// The name every client shows (`displayTitle`); `title` stays the stored one a rename edits. Absent from older bridges.
    var label: String?
    /// Set on a row another registered machine serves. Absent = this Mac's, and from older bridges.
    var machine: TaskMachine?
    var branch: String
    var repo: String
    var kind: String
    var status: String
    var group: TaskGroup
    var rank: Double
    var activity: TaskActivity?
    var engine: TaskEngine?
    var pr: TaskPR?
    var report: TaskReport?
    var deleting: Bool
    // Additive optional fields (docs: tasks-batch contract). Absent on older bridges.
    var pinned: Bool
    /// Index in the daemon's own task list: the TUI's `default` sort.
    var order: Int?
    var createdAt: String?
    var updatedAt: String?
    var changes: TaskChanges?
    var rowTokens: [RowTokenChip]
    /// `conflict` / `failing` / `passing` (row-chips.ts `prChip`), nil when the row draws no PR chip.
    var prChip: String?
    var prChipStale: Bool
    /// A routine's firing made this task: it lives on the Routines page, not in the list.
    var routine: Bool
    /// PRs the task's session opened anywhere (`rove api pr-attach`), newest last.
    var sessionPrs: [TaskPR] = []
    /// ISO time an unstarted task's engine starts by itself (`task.scheduleStart`); nil = nothing scheduled.
    var startsAt: String?

    init(id: String, title: String, branch: String = "", repo: String = "", kind: String = "task",
         status: String = "", group: TaskGroup, rank: Double = 0, activity: TaskActivity? = nil,
         engine: TaskEngine? = nil, pr: TaskPR? = nil, report: TaskReport? = nil, deleting: Bool = false,
         pinned: Bool = false, order: Int? = nil, createdAt: String? = nil, updatedAt: String? = nil,
         changes: TaskChanges? = nil, rowTokens: [RowTokenChip] = [], prChip: String? = nil, prChipStale: Bool = false, routine: Bool = false,
         label: String? = nil) {
        self.id = id; self.title = title; self.label = label; self.branch = branch; self.repo = repo; self.kind = kind
        self.status = status; self.group = group; self.rank = rank; self.activity = activity
        self.engine = engine; self.pr = pr; self.report = report; self.deleting = deleting
        self.pinned = pinned; self.order = order; self.createdAt = createdAt; self.updatedAt = updatedAt
        self.changes = changes; self.rowTokens = rowTokens; self.prChip = prChip; self.prChipStale = prChipStale
        self.routine = routine
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        label = try c.decodeIfPresent(String.self, forKey: .label)
        machine = try c.decodeIfPresent(TaskMachine.self, forKey: .machine)
        branch = try c.decodeIfPresent(String.self, forKey: .branch) ?? ""
        repo = try c.decodeIfPresent(String.self, forKey: .repo) ?? ""
        kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? "task"
        status = try c.decodeIfPresent(String.self, forKey: .status) ?? ""
        group = try c.decodeIfPresent(TaskGroup.self, forKey: .group) ?? .unknown
        rank = try c.decodeIfPresent(Double.self, forKey: .rank) ?? 0
        activity = try c.decodeIfPresent(TaskActivity.self, forKey: .activity)
        engine = try c.decodeIfPresent(TaskEngine.self, forKey: .engine)
        pr = try c.decodeIfPresent(TaskPR.self, forKey: .pr)
        report = try c.decodeIfPresent(TaskReport.self, forKey: .report)
        deleting = try c.decodeIfPresent(Bool.self, forKey: .deleting) ?? false
        pinned = try c.decodeIfPresent(Bool.self, forKey: .pinned) ?? false
        order = try c.decodeIfPresent(Int.self, forKey: .order)
        createdAt = try c.decodeIfPresent(String.self, forKey: .createdAt)
        updatedAt = try c.decodeIfPresent(String.self, forKey: .updatedAt)
        changes = try c.decodeIfPresent(TaskChanges.self, forKey: .changes)
        rowTokens = try c.decodeIfPresent([RowTokenChip].self, forKey: .rowTokens) ?? []
        prChip = try c.decodeIfPresent(String.self, forKey: .prChip)
        prChipStale = try c.decodeIfPresent(Bool.self, forKey: .prChipStale) ?? false
        routine = try c.decodeIfPresent(Bool.self, forKey: .routine) ?? false
        sessionPrs = try c.decodeIfPresent([TaskPR].self, forKey: .sessionPrs) ?? []
        startsAt = try c.decodeIfPresent(String.self, forKey: .startsAt)
    }

    var repoName: String { URL(fileURLWithPath: repo).lastPathComponent }
    /// The bridge's row name (engine conversation title, else stored title / branch / path); an older bridge sends none.
    var displayTitle: String {
        if let label, !label.isEmpty { return label }
        return title.isEmpty ? (branch.isEmpty ? id : branch) : title
    }
}

struct AttentionItem: Codable, Hashable {
    var taskId: String?
    var tabId: String?
    var state: String
    var unread: Bool
    var at: Double
    /// Rate-limited items: ISO time the daemon resumes the engine on its own. Absent from older bridges.
    var resumeAt: String?
    /// Routine items: the routine's name. Absent from older bridges.
    var label: String?
    /// `report_missing` items: the delivery id, the only key that can dismiss one. Absent from older bridges.
    var deliveryId: String?
    /// `decision_needed` items: the gate id, the key into `TasksPayload.gates`. A decision is answered, never dismissed.
    var gateId: String?
    /// `routine_failed` items: the routine, the only key that can dismiss one. Absent from older bridges.
    var automationId: String?
}

struct GateOption: Codable, Hashable {
    var key: String
    var label: String
    var detail: String?
}

/// A decision a task put to its owner: `open`, or `answered` with the engine not yet holding the answer.
struct GateRow: Codable, Hashable, Identifiable {
    var id: String
    var taskId: String
    var tabId: String?
    var question: String
    var options: [GateOption]
    var recommended: String?
    var context: String?
    var status: String
    var handoff: String?
    var createdAt: String
    /// The task's title.
    var label: String

    var isOpen: Bool { status == "open" }

    init(id: String, taskId: String, tabId: String? = nil, question: String, options: [GateOption] = [],
         recommended: String? = nil, context: String? = nil, status: String = "open", handoff: String? = nil,
         createdAt: String = "", label: String = "") {
        self.id = id; self.taskId = taskId; self.tabId = tabId; self.question = question; self.options = options
        self.recommended = recommended; self.context = context; self.status = status; self.handoff = handoff
        self.createdAt = createdAt; self.label = label
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        taskId = try c.decode(String.self, forKey: .taskId)
        tabId = try c.decodeIfPresent(String.self, forKey: .tabId)
        question = try c.decode(String.self, forKey: .question)
        options = try c.decodeIfPresent([GateOption].self, forKey: .options) ?? []
        recommended = try c.decodeIfPresent(String.self, forKey: .recommended)
        context = try c.decodeIfPresent(String.self, forKey: .context)
        status = try c.decodeIfPresent(String.self, forKey: .status) ?? "open"
        handoff = try c.decodeIfPresent(String.self, forKey: .handoff)
        createdAt = try c.decodeIfPresent(String.self, forKey: .createdAt) ?? ""
        label = try c.decodeIfPresent(String.self, forKey: .label) ?? ""
    }
}

struct TabRow: Codable, Hashable, Identifiable {
    var id: String
    var kind: String
    var title: String?
    var engineName: String?
    var alive: Bool?
    var engineAlive: Bool?

    var displayTitle: String { title ?? engineName ?? kind }
}

struct Engine: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var command: String
    var protocolName: String
    var builtin: Bool
    /// Additive: what the engine can name for `--model` (suggestions); nil = unknown or older bridge.
    var models: [EngineModel]?
    /// Additive: reasoning-effort levels the engine declares; nil/empty = takes none.
    var effortLevels: [String]?
    /// Additive: installed and (where Rove can read it) signed in. nil on older bridges = unknown.
    var ready: Bool?

    enum CodingKeys: String, CodingKey { case id, name, command, builtin, models, effortLevels, ready, protocolName = "protocol" }
}

struct DiffFile: Codable, Hashable, Identifiable {
    var path: String
    var status: String
    var added: Int?
    var deleted: Int?
    var scope: String
    var committed: Change?

    struct Change: Codable, Hashable {
        var status: String
        var added: Int?
        var deleted: Int?
    }

    var id: String { scope + ":" + path }

    static func rows(_ files: [DiffFile], in scope: String) -> [DiffFile] {
        if scope == "working" { return files.filter { $0.scope == "working" } }
        return files.compactMap { f in
            if f.scope == "branch" { return f }
            guard let c = f.committed else { return nil }
            return DiffFile(path: f.path, status: c.status, added: c.added, deleted: c.deleted, scope: "branch")
        }
    }
}

// MARK: - Result payloads

struct HelloResult: Codable, Equatable { var protocolVersion: Int; var roveVersion: String; var host: String
    enum CodingKeys: String, CodingKey { case protocolVersion = "protocol", roveVersion, host }
}
struct TasksPayload: Codable, Equatable {
    var tasks: [TaskRow]
    var attention: [AttentionItem]
    /// Open decisions, and answered ones the engine has not received. Absent from older bridges.
    var gates: [GateRow]
    /// Tasks hidden with `task.archive`; never in `tasks`. Absent from older bridges.
    var archived: [TaskRow]
    init(tasks: [TaskRow], attention: [AttentionItem], gates: [GateRow] = [], archived: [TaskRow] = []) {
        self.tasks = tasks; self.attention = attention; self.gates = gates; self.archived = archived
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        tasks = try c.decodeIfPresent([TaskRow].self, forKey: .tasks) ?? []
        attention = try c.decodeIfPresent([AttentionItem].self, forKey: .attention) ?? []
        gates = try c.decodeIfPresent([GateRow].self, forKey: .gates) ?? []
        archived = try c.decodeIfPresent([TaskRow].self, forKey: .archived) ?? []
    }
}
/// `gate.answer`: whether the engine took the answer now (false = it rides the task's next message).
struct GateAnswerResult: Decodable {
    var delivered: Bool
    init(from decoder: Decoder) throws {
        delivered = try decoder.container(keyedBy: CodingKeys.self).decodeIfPresent(Bool.self, forKey: .delivered) ?? false
    }
    enum CodingKeys: String, CodingKey { case delivered }
}
struct EnginesResult: Codable { var engines: [Engine] }
struct ReposResult: Codable { var repos: [String] }
struct TaskCreateResult: Codable { var taskId: String }
struct TaskDeleteResult: Codable { var status: String }
struct TaskLandResult: Codable { var landedOn: String; var commit: String }
struct TabsResult: Codable { var tabs: [TabRow] }
struct TabNewResult: Codable { var tabId: String }
struct EmptyResult: Codable { init() {}; init(from decoder: Decoder) throws {} }
struct TermAttachResult: Codable { var stream: String; var alive: Bool; var replay: String }
struct DiffFilesResult: Codable { var base: String?; var files: [DiffFile] }
struct DiffFileResult: Codable, Equatable {
    var kind: String
    var text: String?
    var message: String?
    /// Rename source (`diff`), image flag and size (`binary`/`patch-note`), hunkless-patch detail.
    var origPath: String?
    var image: Bool?
    var sizeBytes: Int?
    var note: PatchNote?
}
struct TermDataEvent: Codable { var stream: String; var data: String }
struct TermExitEvent: Codable { var stream: String; var code: Int? }
