import AppIntents
import SwiftUI
import WidgetKit

// The widgets that mods draw. iOS fixes an app's widget kinds at build time, so there is one for the Home Screen and
// one for the Lock Screen, and the person picks which mod widget each one shows.

// MARK: - Picking one

struct ModWidgetEntity: AppEntity {
    var id: String
    var title: String
    var source: String

    /// What the picker's row reads while nothing is chosen.
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Choose a widget"
    static let defaultQuery = ModWidgetQuery()
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)", subtitle: "\(source)") }

    init(id: String, title: String, source: String) {
        self.id = id
        self.title = title
        self.source = source
    }

    init(_ kept: KeptModWidget) { self.init(id: kept.widget.id, title: kept.widget.title, source: kept.source) }
}

struct ModWidgetQuery: EntityQuery {
    /// One that was turned off still answers, as itself: dropped, the widget would fall back to showing another.
    func entities(for ids: [String]) async throws -> [ModWidgetEntity] {
        let kept = ModWidgetStore.load()
        return ids.map { id in kept.first { $0.widget.id == id }.map(ModWidgetEntity.init) ?? ModWidgetEntity(id: id, title: "–", source: "") }
    }

    func suggestedEntities() async throws -> [ModWidgetEntity] { ModWidgetStore.load().map(ModWidgetEntity.init) }
    func defaultResult() async -> ModWidgetEntity? { ModWidgetStore.load().first.map(ModWidgetEntity.init) }
}

/// Only what the person allowed on the Lock Screen.
struct LockWidgetOptions: DynamicOptionsProvider {
    func results() async throws -> [ModWidgetEntity] { ModWidgetStore.load().filter(\.widget.lockOn).map(ModWidgetEntity.init) }
    func defaultResult() async -> ModWidgetEntity? { try? await results().first }
}

protocol PicksModWidget: WidgetConfigurationIntent {
    var widget: ModWidgetEntity? { get }
}

struct PickHomeWidget: PicksModWidget {
    static let title: LocalizedStringResource = "Choose a widget"
    @Parameter(title: "Widget") var widget: ModWidgetEntity?
}

struct PickLockWidget: PicksModWidget {
    static let title: LocalizedStringResource = "Choose a widget"
    @Parameter(title: "Widget", optionsProvider: LockWidgetOptions()) var widget: ModWidgetEntity?
}

// MARK: - Timeline

struct ModWidgetEntry: TimelineEntry {
    var date: Date
    var picked: String?
    var kept: KeptModWidget?
    var any = true

    func shown(_ size: ModWidget.Size) -> ModWidget.Shown {
        kept?.widget.shown(size, at: date) ?? (picked != nil ? .gone : any ? .choose : .noneYet)
    }
}

/// The app reloads this when a computer sends something new; in between it only counts days and lets data expire.
struct ModWidgetProvider<Intent: PicksModWidget>: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> ModWidgetEntry { ModWidgetEntry(date: Date(), kept: .sample) }

    func snapshot(for intent: Intent, in context: Context) async -> ModWidgetEntry {
        context.isPreview ? placeholder(in: context) : entry(intent, Date())
    }

    func timeline(for intent: Intent, in context: Context) async -> Timeline<ModWidgetEntry> {
        let first = entry(intent, Date())
        let entries = (first.kept?.widget.moments(from: first.date) ?? [first.date]).map { date in
            var e = first
            e.date = date
            return e
        }
        return Timeline(entries: entries, policy: .never)
    }

    private func entry(_ intent: Intent, _ date: Date) -> ModWidgetEntry {
        let all = ModWidgetStore.load()
        return ModWidgetEntry(date: date, picked: intent.widget?.id, kept: all.first { $0.widget.id == intent.widget?.id }, any: !all.isEmpty)
    }
}

// MARK: - The two widgets

struct ModHomeWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: ModWidgetStore.homeKind, intent: PickHomeWidget.self, provider: ModWidgetProvider<PickHomeWidget>()) { entry in
            ModWidgetView(entry: entry).containerBackground(for: .widget) { ModWidgetGround(entry: entry) }
        }
        .configurationDisplayName(Text("From your mods"))
        .description(Text("A to-do list, a countdown, anything a mod on your computer draws."))
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct ModLockWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: ModWidgetStore.lockKind, intent: PickLockWidget.self, provider: ModWidgetProvider<PickLockWidget>()) { entry in
            ModWidgetView(entry: entry).containerBackground(for: .widget) { AccessoryWidgetBackground() }
        }
        .configurationDisplayName(Text("From your mods"))
        .description(Text("What you allowed on the Lock Screen in Rove, Settings, Widgets."))
        .supportedFamilies([.accessoryRectangular])
    }
}

private extension ModWidget.Size {
    init(_ family: WidgetFamily) {
        switch family {
        case .systemMedium: self = .medium
        case .systemLarge: self = .large
        case .accessoryRectangular: self = .lock
        default: self = .small
        }
    }
}

private struct ModWidgetGround: View {
    var entry: ModWidgetEntry
    @Environment(\.widgetFamily) private var family

    var body: some View { ModWidgetPalette(entry.shown(.init(family))).ground }
}

private struct ModWidgetView: View {
    var entry: ModWidgetEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let size = ModWidget.Size(family)
        ModWidgetCard(title: entry.kept?.widget.title ?? "", shown: entry.shown(size), size: size,
                      at: entry.kept?.widget.at.map { Date(timeIntervalSince1970: $0 / 1000) }, now: entry.date)
            // Nothing picked yet opens the Widgets page as well.
            .widgetURL(ModWidgetLink.url(entry.picked ?? "none"))
    }
}

extension KeptModWidget {
    /// The widget gallery's preview: made up, so the gallery never shows what a person keeps.
    static var sample: KeptModWidget {
        let now = Date().timeIntervalSince1970 * 1000
        func node(_ type: String, _ set: (inout ModWidget.Node) -> Void = { _ in }) -> ModWidget.Node {
            var n = ModWidget.Node(type: type)
            set(&n)
            return n
        }
        let title = node("text") { $0.text = String(localized: "Plants today"); $0.bold = true; $0.tone = "accent" }
        let small = node("stack") { $0.gap = 2; $0.children = [
            title,
            node("metric") { $0.value = "left"; $0.unit = String(localized: "to water"); $0.size = "large" },
            node("progress") { $0.value = "done"; $0.max = .text("total") },
        ] }
        let medium = node("stack") { $0.gap = 2; $0.children = [
            title,
            node("stack") { $0.direction = "row"; $0.gap = 3; $0.children = [
                node("progress") { $0.shape = "ring"; $0.value = "done"; $0.max = .text("total"); $0.label = "left"; $0.unit = String(localized: "to water") },
                node("divider"),
                node("list") { $0.value = "plants" },
            ] },
        ] }
        let lock = node("metric") { $0.value = "left"; $0.unit = String(localized: "plants to water") }
        let counts: [String: ModWidget.Value] = ["left": .number(3), "done": .number(2), "total": .number(5)]
        let plants = [String(localized: "Mint"), String(localized: "Basil"), String(localized: "Lemon tree")].map { ModWidget.Item($0) }
        return KeptModWidget(computer: "", source: "", widget: ModWidget(
            id: "", title: "", at: now, expiresAt: now + 3_600_000,
            home: .init(layouts: ["small": small, "medium": medium], values: counts.merging(["plants": .list(plants)]) { a, _ in a }),
            lock: .init(layouts: ["lock": lock], values: counts), lockOn: true))
    }
}
