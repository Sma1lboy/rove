import Foundation

public struct Workspace: Equatable, Sendable {
    public enum Name: Equatable, Sendable { case ungrouped, bots, connector(String), folder(String) }

    public var key: String
    public var name: Name
    public var repo: String
    public var roots: [SessionNode]
}

public struct SessionNode: Equatable, Sendable {
    public var session: Session
    public var children: [SessionNode]

    public var flattened: [Session] { [session] + children.flatMap(\.flattened) }
}

/// The rail's default view (rove-web rail.ts): one group per workspace, newest first, pinned on top, children under their parent.
public enum SessionList {
    /// A parent with more children than this starts folded.
    public static let autoFoldChildren = 5

    public static func build(_ sessions: [Session], query: String = "") -> [Workspace] {
        let shown = sessions.filter { !$0.hidden }
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let byId = Dictionary(shown.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var children: [String: [Session]] = [:]
        var roots: [Session] = []
        for session in shown {
            if let parent = session.parentId, byId[parent] != nil, !loops(session, byId) {
                children[parent, default: []].append(session)
            } else {
                roots.append(session)
            }
        }
        func node(_ session: Session, inherited: Bool) -> SessionNode? {
            let hit = inherited || query.isEmpty || RowSearch.score(query, session.row) != nil
            let kids = ordered(children[session.id] ?? []).compactMap { node($0, inherited: hit) }
            return hit || !kids.isEmpty ? SessionNode(session: session, children: kids) : nil
        }
        var groups: [String: [Session]] = [:]
        for root in roots { groups[key(root), default: []].append(root) }
        let names = groups.mapValues { name($0[0]) }
        return groups.compactMap { key, members -> (Workspace, Double)? in
            let nodes = ordered(members).compactMap { node($0, inherited: false) }
            guard !nodes.isEmpty, var name = names[key] else { return nil }
            if case .folder(let base) = name,
               names.contains(where: { $0.key != key && $0.value == .folder(base) }) {
                name = .folder((members[0].repo as NSString).pathComponents.suffix(2).joined(separator: "/"))
            }
            let newest = members.map(created).max() ?? 0
            return (Workspace(key: key, name: name, repo: members[0].repo, roots: nodes), newest)
        }
        .sorted { a, b in
            let (x, y) = (rank(a.0.name), rank(b.0.name))
            return x != y ? x < y : (a.1 != b.1 ? a.1 > b.1 : a.0.key < b.0.key)
        }
        .map(\.0)
    }

    private static func ordered(_ sessions: [Session]) -> [Session] {
        sessions.sorted { a, b in
            if a.pinned != b.pinned { return a.pinned }
            let (x, y) = (created(a), created(b))
            return x != y ? x > y : a.id > b.id
        }
    }

    private static func created(_ session: Session) -> Double {
        session.row.createdAt.flatMap(timestamp) ?? 0
    }

    private static let formatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    static func timestamp(_ iso: String) -> Double? { formatter.date(from: iso)?.timeIntervalSince1970 }

    private static func key(_ session: Session) -> String {
        if session.ungrouped { return "~scratch" }
        if session.connector == "bot" { return "~bots" }
        return session.repoId ?? session.repo
    }

    private static func name(_ session: Session) -> Workspace.Name {
        if session.ungrouped { return .ungrouped }
        if session.connector == "bot" { return .bots }
        if let connector = session.connector, ["weixin", "lark", "inbox"].contains(connector) { return .connector(connector) }
        return .folder((session.repo as NSString).lastPathComponent)
    }

    private static func rank(_ name: Workspace.Name) -> Int {
        switch name {
        case .bots: 0
        case .ungrouped: 1
        case .folder: 2
        case .connector: 3
        }
    }

    private static func loops(_ session: Session, _ byId: [String: Session]) -> Bool {
        var seen: Set = [session.id]
        var at = session.parentId
        while let id = at, let parent = byId[id] {
            if !seen.insert(id).inserted { return true }
            at = parent.parentId
        }
        return false
    }

    /// The next session waiting on a person after `current`, in list order, wrapping round.
    public static func nextNeedingPerson(_ workspaces: [Workspace], after current: String?) -> Session? {
        let all = workspaces.flatMap { $0.roots.flatMap(\.flattened) }
        let start = current.flatMap { id in all.firstIndex { $0.id == id } }.map { $0 + 1 } ?? 0
        return (all[start...] + all[..<start]).first { $0.status.needsPerson && $0.id != current }
    }
}
