import Foundation

/// What the page says about one session it wants a look at (`sessions:` on the shell channel, rove-web `ios-widget.ts`).
struct RoveWidgetSession: Codable, Equatable, Hashable {
    enum State: String, Codable { case needs, error, running }
    var id: String
    var title: String
    var state: State
    var project: String?
}

/// The widgets' and Live Activity's whole input, written by the app into the App Group.
struct RoveWidgetSnapshot: Codable, Equatable {
    var running: Int
    var needs: Int
    var errors: Int
    /// At most `topLimit`, needs input first, then errors, then running; page order within a state.
    var top: [RoveWidgetSession]
    var updatedAt: Date

    static let topLimit = 3
    static let empty = RoveWidgetSnapshot(running: 0, needs: 0, errors: 0, top: [], updatedAt: .distantPast)

    init(running: Int, needs: Int, errors: Int, top: [RoveWidgetSession], updatedAt: Date) {
        self.running = running
        self.needs = needs
        self.errors = errors
        self.top = top
        self.updatedAt = updatedAt
    }

    init(sessions: [RoveWidgetSession], at date: Date = Date()) {
        let count = { (s: RoveWidgetSession.State) in sessions.filter { $0.state == s }.count }
        let order: [RoveWidgetSession.State] = [.needs, .error, .running]
        self.init(running: count(.running), needs: count(.needs), errors: count(.error),
                  top: Array(order.flatMap { s in sessions.filter { $0.state == s } }.prefix(Self.topLimit)),
                  updatedAt: date)
    }

    /// The page's `sessions:` body; nil when it isn't a JSON list of sessions.
    init?(message body: String, at date: Date = Date()) {
        guard let list = try? JSONDecoder().decode([RoveWidgetSession].self, from: Data(body.utf8)) else { return nil }
        self.init(sessions: list, at: date)
    }

    /// Same sessions and counts, whenever they were seen.
    func sameContent(as other: RoveWidgetSnapshot) -> Bool {
        running == other.running && needs == other.needs && errors == other.errors && top == other.top
    }
}

/// The App Group both the app and the widget extension read. A build without the entitlement (an unsigned simulator
/// or test build) has no container, and the app's own defaults stand in: the widget then just shows nothing yet.
enum RoveWidgetStore {
    static let appGroup = "group.run.rove.app"
    static let key = "rove.widget.snapshot"
    static let widgetKind = "RoveSessionsWidget"

    static var defaults: UserDefaults {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) != nil
            ? UserDefaults(suiteName: appGroup) ?? .standard : .standard
    }

    static func load(from d: UserDefaults = defaults) -> RoveWidgetSnapshot {
        d.data(forKey: key).flatMap { try? JSONDecoder().decode(RoveWidgetSnapshot.self, from: $0) } ?? .empty
    }

    static func save(_ snapshot: RoveWidgetSnapshot, to d: UserDefaults = defaults) {
        if let data = try? JSONEncoder().encode(snapshot) { d.set(data, forKey: key) }
    }
}

/// `rove://task/<id>`: a widget row's tap, opened in the app on that session.
enum RoveTaskLink {
    static func url(_ id: String) -> URL? { RoveLink.url("task", id) }
    static func taskId(_ url: URL) -> String? { RoveLink.id("task", url) }
}

/// `rove://<kind>/<id>`, the links widgets open the app with.
enum RoveLink {
    static func url(_ kind: String, _ id: String) -> URL? {
        guard let enc = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/"])) else { return nil }
        return URL(string: "rove://\(kind)/\(enc)")
    }

    static func id(_ kind: String, _ url: URL) -> String? {
        guard url.scheme?.lowercased() == "rove", url.host?.lowercased() == kind else { return nil }
        let id = url.path.dropFirst()
        return id.isEmpty || id.contains("/") ? nil : String(id)
    }
}
