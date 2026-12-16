import SwiftUI
import WidgetKit

/// One mod widget on the Home or Lock Screen: the author's layout, and under it the time Rove last synced it.
/// rove-web previews the same layouts in `ui/widgets/widget-face.tsx`.
struct ModWidgetCard: View {
    var title: String
    var shown: ModWidget.Shown
    var size: ModWidget.Size
    var at: Date?
    var now: Date

    private var lock: Bool { size == .lock }

    var body: some View {
        VStack(alignment: .leading, spacing: lock ? 1 : 6) {
            switch shown {
            case .face(let node, let values):
                Piece(node: node, values: values, lock: lock, now: now)
                    .frame(maxWidth: .infinity, maxHeight: lock ? nil : .infinity, alignment: .leading)
                if let synced { footer(Text("Synced \(synced)")) }
            case .stale:
                note(Text("Out of date"), Text("Open Rove to update"))
                if let synced { footer(Text("Last synced \(synced)")) }
            case .waiting: note(Text("Nothing yet"), Text("Open Rove while your computer is on"))
            case .paused: note(Text("The mod changed"), Text("Open Rove to allow it again"))
            case .lockOff: note(Text("Not on the Lock Screen"), Text("Allow it in Rove"))
            case .mediumOnly: note(Text("Medium size only"), Text("Add it again as a medium widget"))
            case .updateRove: note(Text("Update Rove"), Text("This widget needs a newer app"))
            case .gone: note(Text("No longer synced"), Text("Turn it on in Rove, or edit this widget"))
            case .choose: note(Text("Choose a widget"), Text("Touch and hold, then Edit Widget"))
            case .noneYet: note(Text("No widgets yet"), Text("Turn one on in Rove, Settings, Widgets"))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var synced: String? {
        at.map { $0.formatted(date: Calendar.current.isDate($0, inSameDayAs: now) ? .omitted : .abbreviated, time: .shortened) }
    }

    private func footer(_ text: Text) -> some View {
        text.font(.mod(lock ? 12 : 11)).foregroundStyle(lock ? AnyShapeStyle(.foreground) : AnyShapeStyle(Theme.muted)).lineLimit(1)
    }

    @ViewBuilder private func note(_ head: Text, _ what: Text) -> some View {
        if !lock, !title.isEmpty {
            Text(title).font(.mod(13)).foregroundStyle(Theme.muted).lineLimit(1)
            Spacer(minLength: 0)
        }
        head.font(.mod(15, .semibold)).foregroundStyle(lock ? AnyShapeStyle(.foreground) : AnyShapeStyle(Theme.ink)).lineLimit(2)
        what.font(.mod(lock ? 12 : 13)).foregroundStyle(lock ? AnyShapeStyle(.foreground) : AnyShapeStyle(Theme.muted)).lineLimit(lock ? 2 : 3)
            .minimumScaleFactor(0.8)
        if !lock { Spacer(minLength: 0) }
    }
}

private struct Piece: View {
    var node: ModWidget.Node
    var values: [String: ModWidget.Value]
    var lock: Bool
    var now: Date
    /// Inside a row, where a divider stands up.
    var inRow = false

    var body: some View {
        switch node.type {
        case "stack": stack
        case "spacer": Spacer(minLength: 0)
        case "divider": Rectangle().fill(Theme.line).frame(width: inRow ? 1 : nil, height: inRow ? nil : 1)
        case "text": textPiece
        case "metric": measured(number(node.value).formatted(), node.unit)
        case "symbol":
            Image(systemName: ModWidget.Node.symbols[node.name ?? ""] ?? "circle").font(font).tone(node.tone, lock: lock).accessibilityHidden(true)
        case "date": date
        case "list": list
        case "progress": if node.shape == "ring" { ring } else { bar }
        default: EmptyView()
        }
    }

    @ViewBuilder private var stack: some View {
        let row = node.direction == "row"
        let gap: CGFloat = [0, 4, 8, 16][min(max(node.gap ?? 1, 0), 3)]
        let pieces = ForEach(Array((node.children ?? []).enumerated()), id: \.offset) { _, child in
            Piece(node: child, values: values, lock: lock, now: now, inRow: row)
        }
        if row {
            let align: VerticalAlignment = node.align == "start" ? .top : node.align == "end" ? .bottom : .center
            HStack(alignment: align, spacing: gap) { pieces }.fixedSize(horizontal: false, vertical: true)
        } else {
            let align: HorizontalAlignment = node.align == "center" ? .center : node.align == "end" ? .trailing : .leading
            VStack(alignment: align, spacing: gap) { pieces }
        }
    }

    @ViewBuilder private var textPiece: some View {
        if let words = node.text {
            styled(Text(words), weight: node.bold == true ? .semibold : .regular)
        } else if case .text(let words)? = values[node.value ?? ""] {
            styled(Text(words), weight: node.bold == true ? .semibold : .regular).privacySensitive()
        }
    }

    private var date: some View {
        let day = Date(timeIntervalSince1970: number(node.value) / 1000)
        switch node.style ?? "relative" {
        case "days":
            let calendar = Calendar.current
            let left = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: day)).day ?? 0
            return AnyView(measured(left.formatted(), node.unit))
        case "date": return AnyView(styled(Text(day.formatted(.dateTime.month().day()))))
        case "time": return AnyView(styled(Text(day.formatted(date: .omitted, time: .shortened))))
        default:
            let words = RelativeDateTimeFormatter()
            words.dateTimeStyle = .named
            return AnyView(styled(Text(words.localizedString(for: day, relativeTo: now))))
        }
    }

    private var list: some View {
        var items: [String] = []
        if case .list(let all)? = values[node.value ?? ""] { items = all }
        var rows = 3
        if case .number(let n)? = node.max { rows = Int(n) }
        return VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(items.prefix(rows).enumerated()), id: \.offset) { _, item in
                HStack(spacing: 8) {
                    Circle().fill(Theme.accent).frame(width: 5, height: 5).widgetAccentable()
                    Text(item).font(.mod(14)).foregroundStyle(Theme.ink).lineLimit(1).privacySensitive()
                }
            }
        }
    }

    private var share: Double {
        let top: Double
        switch node.max {
        case .number(let n)?: top = n
        case .text(let field)?: top = number(field)
        default: top = 0
        }
        return top > 0 ? min(1, max(0, number(node.value) / top)) : 0
    }

    private var bar: some View {
        Capsule().fill(.tint.opacity(0.18)).frame(height: 6)
            .overlay(alignment: .leading) {
                GeometryReader { g in Capsule().fill(.tint).frame(width: g.size.width * share).widgetAccentable() }
            }
            .clipShape(Capsule())
            .tint(lock ? Theme.maskOpaque : Theme.tone(node.tone ?? "accent"))
            .accessibilityElement().accessibilityLabel(share.formatted(.percent.precision(.fractionLength(0))))
    }

    private var ring: some View {
        ZStack {
            Circle().inset(by: 3.5).stroke(.tint.opacity(0.18), lineWidth: 7)
            Circle().inset(by: 3.5).trim(from: 0, to: share).stroke(.tint, style: StrokeStyle(lineWidth: 7, lineCap: .butt))
                .rotationEffect(.degrees(-90)).widgetAccentable()
            if let label = node.label {
                VStack(spacing: -1) {
                    Text(number(label).formatted()).font(.mod(21, .semibold)).foregroundStyle(Theme.ink).contentTransition(.numericText())
                    if let unit = node.unit { Text(unit).font(.mod(10)).foregroundStyle(Theme.muted) }
                }
                .lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, 9)
            }
        }
        .frame(width: 68, height: 68)
        .tint(Theme.tone(node.tone ?? "accent"))
        .accessibilityElement(children: .combine)
    }

    private func number(_ field: String?) -> Double {
        if case .number(let n)? = values[field ?? ""] { return n }
        return 0
    }

    /// A number and the words after it: at the largest size the words stay small beside it.
    private func measured(_ value: String, _ unit: String?) -> some View {
        let big = !lock && node.size == "large"
        return HStack(alignment: .firstTextBaseline, spacing: 5) {
            styled(Text(verbatim: value), weight: big || lock ? .semibold : .regular).contentTransition(.numericText())
            if let unit {
                if big { Text(unit).font(.mod(14)).foregroundStyle(Theme.muted).lineLimit(1) }
                else { styled(Text(unit), weight: lock ? .semibold : .regular) }
            }
        }
    }

    private func styled(_ text: Text, weight: Font.Weight = .regular) -> some View {
        text.font(lock ? .mod(15, weight) : .mod(Self.points[node.size ?? "body"] ?? 14, weight))
            .tone(node.tone, lock: lock).lineLimit(1).minimumScaleFactor(0.75)
    }

    private var font: Font { .mod(lock ? 15 : Self.points[node.size ?? "body"] ?? 14) }
    private static let points: [String: CGFloat] = ["small": 12, "body": 14, "title": 18, "large": 36]
}

private extension Font {
    /// Follows Larger Text a little: a widget's frame is fixed, and the author's layout has to stay in it.
    static func mod(_ points: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .system(size: Theme.scaled(points, cap: 1.15), weight: weight)
    }
}

private extension View {
    /// The Lock Screen draws everything in its own one colour.
    @ViewBuilder func tone(_ name: String?, lock: Bool) -> some View {
        if lock { self }
        else if name == "accent" { foregroundStyle(Theme.accent).widgetAccentable() }
        else { foregroundStyle(name.map(Theme.tone) ?? Theme.ink) }
    }
}
