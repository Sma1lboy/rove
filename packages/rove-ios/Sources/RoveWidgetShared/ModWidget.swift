import CryptoKit
import Foundation

/// A widget a mod on a paired computer draws, as the page hands it over (rove-web `widget-feed.ts`, `keptOnPhone`).
/// The layout's rules live in rove-mod-sdk `widget.ts`; the computer has already checked them and left out every
/// field this phone was not allowed.
struct ModWidget: Codable, Equatable {
    /// The computer's random name for "this widget on this phone".
    var id: String
    var title: String
    /// The mod changed what it runs or shows, and waits to be allowed again.
    var paused = false
    /// Epoch milliseconds; nil until the computer has read it once.
    var at: Double?
    var expiresAt: Double?
    var home: Face?
    var lock: Face?
    var lockOn = false

    struct Face: Codable, Equatable {
        var layouts: [String: Node]
        var values: [String: Value]

        init(layouts: [String: Node], values: [String: Value]) {
            self.layouts = layouts
            self.values = values
        }

        /// A layout from a newer Rove may hold shapes this build can't read: that size asks for an update, the rest still draws.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            layouts = try c.decode([String: Lenient<Node>].self, forKey: .layouts).mapValues { $0.value ?? Node(type: "unreadable") }
            values = try c.decode([String: Lenient<Value>].self, forKey: .values).compactMapValues(\.value)
        }
    }

    struct Node: Codable, Equatable {
        var type: String
        var direction: String?
        var gap: Int?
        var align: String?
        var children: [Node]?
        var text: String?
        var value: String?
        var bold: Bool?
        var size: String?
        var tone: String?
        var unit: String?
        var name: String?
        var style: String?
        var shape: String?
        var label: String?
        /// `progress`: a field's name or a fixed number. `list`: how many rows.
        var max: Value?

        static let symbols = [
            "check": "checkmark", "star": "star.fill", "heart": "heart.fill", "bell": "bell", "calendar": "calendar",
            "clock": "clock", "drop": "drop", "leaf": "leaf", "flame": "flame", "run": "figure.run", "book": "book",
            "cart": "cart", "gift": "gift",
        ]
        private static let pieces: Set = ["stack", "spacer", "divider", "text", "metric", "symbol", "date", "list", "progress"]

        /// Every piece is one this build draws.
        var known: Bool {
            Self.pieces.contains(type) && (type != "symbol" || Self.symbols[name ?? ""] != nil) && (children ?? []).allSatisfy(\.known)
        }

        func contains(_ match: (Node) -> Bool) -> Bool { match(self) || (children ?? []).contains { $0.contains(match) } }
    }

    enum Value: Codable, Equatable {
        case number(Double), text(String), list([String])

        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let n = try? c.decode(Double.self) { self = .number(n) }
            else if let s = try? c.decode(String.self) { self = .text(s) }
            else { self = .list(try c.decode([String].self)) }
        }

        func encode(to encoder: Encoder) throws {
            var c = encoder.singleValueContainer()
            switch self {
            case .number(let n): try c.encode(n)
            case .text(let s): try c.encode(s)
            case .list(let l): try c.encode(l)
            }
        }
    }

    private struct Lenient<T: Codable>: Codable {
        var value: T?
        init(from decoder: Decoder) throws { value = try? T(from: decoder) }
        func encode(to encoder: Encoder) throws { try value?.encode(to: encoder) }
    }

    enum Size: String { case small, medium, lock }

    /// What one widget on the screen shows at one moment.
    enum Shown: Equatable {
        case face(Node, [String: Value])
        case stale, waiting, paused, lockOff, mediumOnly, updateRove, gone, choose, noneYet
    }

    func shown(_ size: Size, at now: Date) -> Shown {
        if paused { return .paused }
        if size == .lock, !lockOn { return .lockOff }
        guard at != nil, let face = size == .lock ? lock : home else { return .waiting }
        // An author may draw one Home Screen size: the small one also fits the medium frame, never the other way round.
        guard let node = face.layouts[size.rawValue] ?? (size == .medium ? face.layouts["small"] : nil) else {
            return size == .lock ? .lockOff : .mediumOnly
        }
        if let expiresAt, now.timeIntervalSince1970 * 1000 >= expiresAt { return .stale }
        return node.known ? .face(node, face.values) : .updateRove
    }

    /// When what is drawn changes without a sync: each midnight (days left), every so often for "in 2 hours", and
    /// the moment the data gets too old.
    func moments(from now: Date, calendar: Calendar = .current) -> [Date] {
        guard !paused, let expiresAt else { return [now] }
        let end = Date(timeIntervalSince1970: expiresAt / 1000)
        guard end > now else { return [now] }
        var out: Set<Date> = [now, end]
        var day = now
        while let next = calendar.nextDate(after: day, matching: DateComponents(hour: 0, minute: 0, second: 0), matchingPolicy: .nextTime),
              next < end {
            out.insert(next)
            day = next
        }
        let relative = [home, lock].compactMap { $0 }.flatMap(\.layouts.values)
            .contains { $0.contains { $0.type == "date" && ($0.style ?? "relative") == "relative" } }
        if relative {
            let step = Swift.max(600, end.timeIntervalSince(now) / 60)
            out.formUnion(stride(from: step, to: end.timeIntervalSince(now), by: step).map { now.addingTimeInterval($0) })
        }
        return out.sorted()
    }
}

/// A widget and the computer it came from. `computer` is a hash: the id it is made from holds a relay pairing code.
struct KeptModWidget: Codable, Equatable {
    var computer: String
    /// The computer's name, for telling two of the same widget apart in the picker.
    var source: String
    var widget: ModWidget

    static func key(_ computerId: String) -> String {
        SHA256.hash(data: Data(computerId.utf8)).prefix(12).map { String(format: "%02x", $0) }.joined()
    }
}

/// Every mod widget this phone keeps, in the App Group beside the sessions snapshot.
enum ModWidgetStore {
    static let key = "rove.widget.mods"
    static let homeKind = "RoveModWidget"
    static let lockKind = "RoveModLockWidget"

    static func load(from d: UserDefaults = RoveWidgetStore.defaults) -> [KeptModWidget] {
        d.data(forKey: key).flatMap { try? JSONDecoder().decode([KeptModWidget].self, from: $0) } ?? []
    }

    static func save(_ kept: [KeptModWidget], to d: UserDefaults = RoveWidgetStore.defaults) {
        if let data = try? JSONEncoder().encode(kept) { d.set(data, forKey: key) }
    }

    /// The page's message is everything one computer gives this phone: a widget it leaves out was turned off there.
    /// One the computer has not read yet (it just started) keeps what the phone had.
    static func merged(_ fresh: [ModWidget], computer: String, source: String, into kept: [KeptModWidget]) -> [KeptModWidget] {
        let old = Dictionary(kept.filter { $0.computer == computer }.map { ($0.widget.id, $0.widget) }, uniquingKeysWith: { a, _ in a })
        return kept.filter { $0.computer != computer } + fresh.map { widget in
            var w = widget
            if w.paused {
                (w.home, w.lock, w.at, w.expiresAt) = (nil, nil, nil, nil)
            } else if w.at == nil, let had = old[w.id] {
                (w.home, w.at, w.expiresAt) = (had.home, had.at, had.expiresAt)
                w.lock = w.lockOn ? had.lock : nil
            }
            return KeptModWidget(computer: computer, source: source, widget: w)
        }
    }

    static func parse(_ message: String) -> [ModWidget]? {
        try? JSONDecoder().decode([ModWidget].self, from: Data(message.utf8))
    }
}

/// `rove://widget/<id>`: a mod widget's tap, opened on its switches in Settings → Widgets.
enum ModWidgetLink {
    static func url(_ id: String) -> URL? { RoveLink.url("widget", id) }
    static func widgetId(_ url: URL) -> String? { RoveLink.id("widget", url) }
}
