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
    private var palette: ModWidgetPalette { ModWidgetPalette(shown) }

    var body: some View {
        VStack(alignment: .leading, spacing: lock ? 1 : 6) {
            switch shown {
            case .face(let node, let values, _):
                Piece(node: node, values: values, lock: lock, now: now, palette: palette)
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
        text.font(.mod(lock ? 12 : 11)).foregroundStyle(lock ? AnyShapeStyle(.foreground) : AnyShapeStyle(palette.muted)).lineLimit(1)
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

/// The colours one widget draws with: Rove's, or the author's.
struct ModWidgetPalette {
    var ground = Theme.paper
    var ink = Theme.ink
    var accent = Theme.accent
    var muted = Theme.muted
    var line = Theme.line
    private var own: ModWidget.Colors?

    init(_ shown: ModWidget.Shown) {
        guard case .face(_, _, let colors?) = shown else { return }
        paint(colors)
    }

    private mutating func paint(_ colors: ModWidget.Colors) {
        guard let ground = Theme.css(colors.background), let ink = Theme.css(colors.text), let accent = Theme.css(colors.accent) else { return }
        own = colors
        self.ground = Theme.color(ground)
        self.ink = Theme.color(ink)
        self.accent = Theme.color(accent)
        muted = self.ink.opacity(0.75)
        line = self.ink.opacity(0.22)
    }

    /// Inside a `solid` panel: text and background trade places.
    var swapped: ModWidgetPalette? {
        guard let own else { return nil }
        var other = self
        other.paint(own.swapped)
        return other
    }

    /// An author's widget has only its three colours; the rest are Rove's.
    func tone(_ name: String?) -> Color {
        switch name {
        case "accent": accent
        case "muted": muted
        case let name? where own == nil: Theme.tone(name)
        default: ink
        }
    }
}

private struct Piece: View {
    var node: ModWidget.Node
    var values: [String: ModWidget.Value]
    var lock: Bool
    var now: Date
    var palette: ModWidgetPalette
    @Environment(\.widgetRenderingMode) private var rendering
    /// Inside a row, where a divider stands up.
    var inRow = false
    /// In a row that has a panel, whose stacks are all as wide as it.
    var beside = false

    var body: some View {
        switch node.type {
        case "stack": if beside, node.fill == nil { stack.frame(maxWidth: .infinity, alignment: .leading) } else { stack }
        case "spacer": Spacer(minLength: 0)
        case "divider": Rectangle().fill(palette.line).frame(width: inRow ? 1 : nil, height: inRow ? nil : 1)
        case "text": textPiece
        case "metric": measured(number(node.value).formatted(), node.unit)
        case "symbol":
            Image(systemName: ModWidget.Node.symbols[node.name ?? ""] ?? "circle").font(font).tone(node.tone, palette, lock: lock).accessibilityHidden(true)
        case "date": date
        case "list": list
        case "progress": if node.shape == "ring" { ring } else if node.shape == "dots" { dots } else { bar }
        default: EmptyView()
        }
    }

    @ViewBuilder private var stack: some View {
        let row = node.direction == "row"
        let gap: CGFloat = [0, 4, 8, 16][min(max(node.gap ?? 1, 0), 3)]
        // A tinted Home Screen paints everything one colour: text on a solid panel would vanish into it.
        let swapped = node.fill == "solid" && rendering == .fullColor && !lock ? palette.swapped : nil
        let filled = node.fill != nil && !lock
        let panels = row && !lock && (node.children ?? []).contains { $0.type == "stack" && $0.fill != nil }
        let pieces = ForEach(Array((node.children ?? []).enumerated()), id: \.offset) { _, child in
            Piece(node: child, values: values, lock: lock, now: now, palette: swapped ?? palette, inRow: row, beside: panels)
        }
        if row {
            let align: VerticalAlignment = node.align == "start" ? .top : node.align == "end" ? .bottom : .center
            HStack(alignment: align, spacing: gap) { pieces }.fixedSize(horizontal: false, vertical: true)
                .panel(filled, swapped?.ground ?? palette.ink.opacity(0.12), .leading)
        } else {
            let align: HorizontalAlignment = node.align == "center" ? .center : node.align == "end" ? .trailing : .leading
            VStack(alignment: align, spacing: gap) { pieces }
                .panel(filled, swapped?.ground ?? palette.ink.opacity(0.12), Alignment(horizontal: align, vertical: .center))
        }
    }

    @ViewBuilder private var textPiece: some View {
        let lines = node.lines ?? 1
        if let words = node.text {
            styled(Text(words), weight: node.bold == true ? .semibold : .regular, lines: lines)
        } else if case .text(let words)? = values[node.value ?? ""] {
            styled(Text(words), weight: node.bold == true ? .semibold : .regular, lines: lines).privacySensitive()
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
        var items: [ModWidget.Item] = []
        if case .list(let all)? = values[node.value ?? ""] { items = all }
        var rows = 3
        if case .number(let n)? = node.max { rows = Int(n) }
        return VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(items.prefix(rows).enumerated()), id: \.offset) { _, item in
                let end = node.note == "end"
                HStack(alignment: item.note != nil && !end ? .firstTextBaseline : .center, spacing: 8) {
                    marker
                    let words = Text(item.text).font(.mod(14, item.note == nil ? .regular : .semibold)).foregroundStyle(palette.ink).lineLimit(node.lines ?? 1)
                    let note = item.note.map { Text($0).font(.mod(12)).foregroundStyle(palette.muted).lineLimit(1) }
                    if end {
                        words
                        Spacer(minLength: 4)
                        note
                    } else {
                        VStack(alignment: .leading, spacing: 1) {
                            words
                            note
                        }
                    }
                }
                .privacySensitive()
            }
        }
    }

    @ViewBuilder private var marker: some View {
        switch node.marker ?? "dot" {
        case "none": EmptyView()
        case "circle":
            Circle().strokeBorder(palette.accent, lineWidth: 1.5).frame(width: 14, height: 14).widgetAccentable()
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
        default:
            Circle().fill(palette.accent).frame(width: 5, height: 5).widgetAccentable()
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] + 2 }
        }
    }

    private var top: Double {
        switch node.max {
        case .number(let n)?: n
        case .text(let field)?: number(field)
        default: 0
        }
    }

    private var share: Double {
        top > 0 ? min(1, max(0, number(node.value) / top)) : 0
    }

    private var bar: some View {
        Capsule().fill(.tint.opacity(0.18)).frame(height: 6)
            .overlay(alignment: .leading) {
                GeometryReader { g in Capsule().fill(.tint).frame(width: g.size.width * share).widgetAccentable() }
            }
            .clipShape(Capsule())
            .tint(lock ? Theme.maskOpaque : palette.tone(node.tone ?? "accent"))
            .accessibilityElement().accessibilityLabel(share.formatted(.percent.precision(.fractionLength(0))))
    }

    /// One dot per unit, a week to a line.
    private var dots: some View {
        let count = Int(min(42, max(0, top.rounded())))
        let full = share * Double(count)
        return VStack(alignment: .leading, spacing: 5) {
            ForEach(0..<(count + 6) / 7, id: \.self) { line in
                HStack(spacing: 5) {
                    ForEach(line * 7..<line * 7 + 7, id: \.self) { i in
                        Circle().fill(palette.tone(node.tone ?? "accent")).opacity(i >= count ? 0 : Double(i) < full ? 1 : 0.25)
                            .frame(width: 18, height: 18)
                    }
                }
            }
        }
        .widgetAccentable()
        .accessibilityElement().accessibilityLabel(share.formatted(.percent.precision(.fractionLength(0))))
    }

    private var ring: some View {
        ZStack {
            Circle().inset(by: 3.5).stroke(.tint.opacity(0.18), lineWidth: 7)
            Circle().inset(by: 3.5).trim(from: 0, to: share).stroke(.tint, style: StrokeStyle(lineWidth: 7, lineCap: .butt))
                .rotationEffect(.degrees(-90)).widgetAccentable()
            if let label = node.label {
                VStack(spacing: -1) {
                    Text(number(label).formatted()).font(.mod(21, .semibold)).foregroundStyle(palette.ink).contentTransition(.numericText())
                    if let unit = node.unit { Text(unit).font(.mod(10)).foregroundStyle(palette.muted) }
                }
                .lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, 9)
            }
        }
        .frame(width: 68, height: 68)
        .tint(palette.tone(node.tone ?? "accent"))
        .accessibilityElement(children: .combine)
    }

    private func number(_ field: String?) -> Double {
        if case .number(let n)? = values[field ?? ""] { return n }
        return 0
    }

    /// A number and the words after it: at the largest size the words stay small beside it.
    private func measured(_ value: String, _ unit: String?) -> some View {
        let big = !lock && node.size == "large"
        return HStack(alignment: .firstTextBaseline, spacing: unit?.hasPrefix("%") == true ? 0 : 5) {
            styled(Text(verbatim: value), weight: big || lock ? .semibold : .regular).contentTransition(.numericText())
            if let unit {
                if big { Text(unit).font(.mod(14)).foregroundStyle(palette.muted).lineLimit(1) }
                else { styled(Text(unit), weight: lock ? .semibold : .regular) }
            }
        }
    }

    private func styled(_ text: Text, weight: Font.Weight = .regular, lines: Int = 1) -> some View {
        text.font(lock ? .mod(15, weight) : .mod(Self.points[node.size ?? "body"] ?? 14, weight))
            .tone(node.tone, palette, lock: lock).lineLimit(lines).minimumScaleFactor(0.75)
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
    @ViewBuilder func tone(_ name: String?, _ palette: ModWidgetPalette, lock: Bool) -> some View {
        if lock { self }
        else if name == "accent" { foregroundStyle(palette.accent).widgetAccentable() }
        else { foregroundStyle(palette.tone(name)) }
    }

    /// A stack's panel takes the room its row has left, so two of them come out the same size.
    @ViewBuilder func panel(_ on: Bool, _ ground: Color, _ align: Alignment) -> some View {
        if on { padding(10).frame(maxWidth: .infinity, alignment: align).background(ground, in: RoundedRectangle(cornerRadius: 10)) }
        else { self }
    }
}
