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
        var colors: Colors?

        init(layouts: [String: Node], values: [String: Value], colors: Colors? = nil) {
            self.layouts = layouts
            self.values = values
            self.colors = colors
        }

        /// A layout from a newer Rove may hold shapes this build can't read: that size asks for an update, the rest still draws.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            layouts = try c.decode([String: Lenient<Node>].self, forKey: .layouts).mapValues { $0.value ?? Node(type: "unreadable") }
            values = try c.decode([String: Lenient<Value>].self, forKey: .values).compactMapValues(\.value)
            colors = try? c.decodeIfPresent(Colors.self, forKey: .colors)
        }
    }

    /// The author's own colours, `#rrggbb`; without them the widget follows Rove's.
    struct Colors: Codable, Equatable {
        var background: String
        var text: String
        var accent: String

        /// What a `solid` panel draws with.
        var swapped: Colors { Colors(background: text, text: background, accent: background) }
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
        var fill: String?
        var lines: Int?
        var marker: String?
        var note: String?
        /// `progress`: a field's name or a fixed number. `list`: how many rows.
        var max: Value?

        static let symbols = [
            "check": "checkmark", "star": "star.fill", "heart": "heart.fill", "bell": "bell", "calendar": "calendar",
            "clock": "clock", "drop": "drop", "leaf": "leaf", "flame": "flame", "run": "figure.run", "book": "book",
            "cart": "cart", "gift": "gift", "mail": "envelope", "chat": "bubble.left", "pin": "mappin.circle", "trophy": "trophy",
        ]
        private static let shapes: Set = ["bar", "ring", "dots"]
        private static let pieces: Set = ["stack", "spacer", "divider", "text", "metric", "symbol", "date", "list", "progress"]

        /// Every piece is one this build draws.
        var known: Bool {
            Self.pieces.contains(type) && (type != "symbol" || Self.symbols[name ?? ""] != nil)
                && Self.shapes.contains(shape ?? "bar") && (children ?? []).allSatisfy(\.known)
        }

        func contains(_ match: (Node) -> Bool) -> Bool { match(self) || (children ?? []).contains { $0.contains(match) } }
    }

    /// A list's row: plain words, or words with a note beside them.
    struct Item: Codable, Equatable, ExpressibleByStringLiteral {
        var text: String
        var note: String?

        init(_ text: String, note: String? = nil) {
            self.text = text
            self.note = note
        }

        init(stringLiteral value: String) { self.init(value) }

        private enum CodingKeys: CodingKey { case text, note }

        init(from decoder: Decoder) throws {
            if let words = try? decoder.singleValueContainer().decode(String.self) { self.init(words) }
            else {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                self.init(try c.decode(String.self, forKey: .text), note: try c.decodeIfPresent(String.self, forKey: .note))
            }
        }
    }

    enum Value: Codable, Equatable {
        case number(Double), text(String), list([Item])

        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let n = try? c.decode(Double.self) { self = .number(n) }
            else if let s = try? c.decode(String.self) { self = .text(s) }
            else { self = .list(try c.decode([Item].self)) }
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

    enum Size: String {
        case small, medium, large, lock

        /// An author may draw one Home Screen size: a smaller layout also fits a bigger frame, never the other way round.
        fileprivate var fits: [Size] {
            switch self {
            case .large: [.large, .medium, .small]
            case .medium: [.medium, .small]
            case .small, .lock: [self]
            }
        }
    }

    /// What one widget on the screen shows at one moment.
    enum Shown: Equatable {
        case face(Node, [String: Value], Colors? = nil)
        case stale, waiting, paused, lockOff, mediumOnly, updateRove, gone, choose, noneYet
    }

    func shown(_ size: Size, at now: Date) -> Shown {
        if paused { return .paused }
        if size == .lock, !lockOn { return .lockOff }
        guard at != nil, let face = size == .lock ? lock : home else { return .waiting }
        guard let node = size.fits.lazy.compactMap({ face.layouts[$0.rawValue] }).first else {
            return size == .lock ? .lockOff : .mediumOnly
        }
        if let expiresAt, now.timeIntervalSince1970 * 1000 >= expiresAt { return .stale }
        return node.known ? .face(node, face.values, face.colors) : .updateRove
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
    ///
    /// What the phone had keeps its place and new ones go last. A widget nobody picked a content for shows the first
    /// (`defaultResult`), so another order would put something else on the Home Screen.
    static func merged(_ fresh: [ModWidget], computer: String, source: String, into kept: [KeptModWidget]) -> [KeptModWidget] {
        var new = fresh
        let stayed: [KeptModWidget] = kept.compactMap { had in
            guard had.computer == computer else { return had }
            guard let i = new.firstIndex(where: { $0.id == had.widget.id }) else { return nil }
            var w = new.remove(at: i)
            if w.at == nil, !w.paused {
                (w.home, w.at, w.expiresAt) = (had.widget.home, had.widget.at, had.widget.expiresAt)
                w.lock = w.lockOn ? had.widget.lock : nil
            }
            return KeptModWidget(computer: computer, source: source, widget: w)
        }
        return (stayed + new.map { KeptModWidget(computer: computer, source: source, widget: $0) }).map { one in
            var one = one
            if one.widget.paused { (one.widget.home, one.widget.lock, one.widget.at, one.widget.expiresAt) = (nil, nil, nil, nil) }
            return one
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
