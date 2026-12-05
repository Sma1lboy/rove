import ActivityKit
import SwiftUI
import WidgetKit

@main
struct RoveWidgets: WidgetBundle {
    var body: some Widget {
        RoveSessionsWidget()
        RoveSessionLiveActivity()
    }
}

// MARK: - Home Screen

struct SnapshotEntry: TimelineEntry {
    var date: Date
    var snapshot: RoveWidgetSnapshot
}

/// The app reloads the timeline whenever the page's sessions change; the widget never asks on its own.
struct SnapshotProvider: TimelineProvider {
    func placeholder(in context: Context) -> SnapshotEntry { SnapshotEntry(date: Date(), snapshot: .sample) }

    func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : SnapshotEntry(date: Date(), snapshot: RoveWidgetStore.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
        completion(Timeline(entries: [SnapshotEntry(date: Date(), snapshot: RoveWidgetStore.load())], policy: .never))
    }
}

struct RoveSessionsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: RoveWidgetStore.widgetKind, provider: SnapshotProvider()) { entry in
            SessionsWidgetView(snapshot: entry.snapshot)
                .containerBackground(Theme.paper, for: .widget)
        }
        .configurationDisplayName(Text("Rove sessions"))
        .description(Text("How many sessions are running, and which ones are waiting on you."))
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct SessionsWidgetView: View {
    var snapshot: RoveWidgetSnapshot
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if family == .systemMedium { medium } else { small }
    }

    private var small: some View {
        VStack(alignment: .leading, spacing: 6) {
            Theme.kicker(String(localized: "rove"))
            Spacer(minLength: 0)
            CountLine(count: snapshot.running, label: String(localized: "running"), tint: Theme.ink)
            CountLine(count: snapshot.needs, label: String(localized: "needs you"), tint: snapshot.needs > 0 ? Theme.accent : Theme.muted)
            CountLine(count: snapshot.errors, label: String(localized: "errors"), tint: snapshot.errors > 0 ? Theme.error : Theme.muted)
            Spacer(minLength: 0)
            if let first = snapshot.top.first {
                Text(first.title).font(Theme.mono(11)).foregroundStyle(Theme.muted).lineLimit(1)
            } else {
                Updated(snapshot: snapshot)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(snapshot.top.first.flatMap { RoveTaskLink.url($0.id) })
    }

    private var medium: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 14) {
                Theme.kicker(String(localized: "rove"))
                Spacer(minLength: 0)
                CountChip(count: snapshot.running, label: String(localized: "running"), tint: Theme.ink)
                CountChip(count: snapshot.needs, label: String(localized: "needs you"), tint: snapshot.needs > 0 ? Theme.accent : Theme.muted)
                CountChip(count: snapshot.errors, label: String(localized: "errors"), tint: snapshot.errors > 0 ? Theme.error : Theme.muted)
            }
            if snapshot.top.isEmpty {
                Spacer(minLength: 0)
                Text("no sessions need you").font(Theme.mono(13)).foregroundStyle(Theme.muted)
                Updated(snapshot: snapshot)
                Spacer(minLength: 0)
            } else {
                ForEach(snapshot.top, id: \.id) { session in
                    if let url = RoveTaskLink.url(session.id) {
                        Link(destination: url) { SessionRow(session: session) }
                    }
                }
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

private struct CountLine: View {
    var count: Int
    var label: String
    var tint: Color

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(verbatim: "\(count)").font(Theme.mono(20, .semibold)).foregroundStyle(tint).contentTransition(.numericText())
            Text(label).font(Theme.mono(11)).foregroundStyle(Theme.muted).lineLimit(1)
        }
    }
}

private struct CountChip: View {
    var count: Int
    var label: String
    var tint: Color

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(verbatim: "\(count)").font(Theme.mono(15, .semibold)).foregroundStyle(tint)
            Text(label).font(Theme.mono(10)).foregroundStyle(Theme.muted).lineLimit(1)
        }
    }
}

private struct SessionRow: View {
    var session: RoveWidgetSession

    var body: some View {
        HStack(spacing: 8) {
            StateMark(state: session.state)
            Text(session.title).font(Theme.mono(13, .medium)).foregroundStyle(Theme.ink).lineLimit(1)
            Spacer(minLength: 4)
            if let project = session.project {
                Text(project).font(Theme.mono(11)).foregroundStyle(Theme.muted).lineLimit(1)
            }
        }
        .padding(.horizontal, 8).frame(minHeight: 26)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.smallRadius))
    }
}

/// The row's state: needs you in the accent, a failure in red, running in ink.
private struct StateMark: View {
    var state: RoveWidgetSession.State

    var body: some View {
        Text(verbatim: glyph).font(Theme.mono(12, .semibold)).foregroundStyle(tint).frame(width: 12)
            .accessibilityLabel(label)
    }

    private var glyph: String {
        switch state {
        case .needs: "!"
        case .error: "×"
        case .running: "●"
        }
    }

    private var tint: Color {
        switch state {
        case .needs: Theme.accent
        case .error: Theme.error
        case .running: Theme.success
        }
    }

    private var label: String {
        switch state {
        case .needs: String(localized: "needs you")
        case .error: String(localized: "error")
        case .running: String(localized: "running")
        }
    }
}

private struct Updated: View {
    var snapshot: RoveWidgetSnapshot

    var body: some View {
        if snapshot.updatedAt == .distantPast {
            Text("open Rove to connect").font(Theme.mono(11)).foregroundStyle(Theme.muted).lineLimit(1)
        } else {
            Text("updated \(Text(snapshot.updatedAt, style: .relative)) ago")
                .font(Theme.mono(11)).foregroundStyle(Theme.muted).lineLimit(1)
        }
    }
}

// MARK: - Live Activity

struct RoveSessionLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RoveSessionActivityAttributes.self) { context in
            ActivityLockScreen(state: context.state)
                .activityBackgroundTint(Theme.paper)
                .widgetURL(context.state.top.first.flatMap { RoveTaskLink.url($0.id) })
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    CountLine(count: state.running, label: String(localized: "running"), tint: Theme.ink)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    CountLine(count: state.needs, label: String(localized: "needs you"),
                              tint: state.needs > 0 ? Theme.accent : Theme.muted)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 4) {
                        ForEach(state.top, id: \.id) { session in
                            if let url = RoveTaskLink.url(session.id) {
                                Link(destination: url) { SessionRow(session: session) }
                            }
                        }
                    }
                }
            } compactLeading: {
                Text(verbatim: "● \(state.running)").font(Theme.mono(13, .semibold)).foregroundStyle(Theme.success)
            } compactTrailing: {
                Text(verbatim: "! \(state.needs)").font(Theme.mono(13, .semibold))
                    .foregroundStyle(state.needs > 0 ? Theme.accent : Theme.muted)
            } minimal: {
                Text(verbatim: state.needs > 0 ? "!\(state.needs)" : "\(state.running)").font(Theme.mono(12, .semibold))
                    .foregroundStyle(state.needs > 0 ? Theme.accent : Theme.success)
            }
            .widgetURL(state.top.first.flatMap { RoveTaskLink.url($0.id) })
            .keylineTint(state.needs > 0 ? Theme.accent : Theme.success)
        }
    }
}

private struct ActivityLockScreen: View {
    var state: RoveSessionActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 14) {
                Theme.kicker(String(localized: "rove"))
                Spacer(minLength: 0)
                CountChip(count: state.running, label: String(localized: "running"), tint: Theme.ink)
                CountChip(count: state.needs, label: String(localized: "needs you"), tint: state.needs > 0 ? Theme.accent : Theme.muted)
            }
            ForEach(state.top, id: \.id) { SessionRow(session: $0) }
        }
        .padding(14)
    }
}

extension RoveWidgetSnapshot {
    /// The widget gallery's preview.
    static let sample = RoveWidgetSnapshot(sessions: [
        RoveWidgetSession(id: "a", title: String(localized: "fix login redirect"), state: .needs, project: "web"),
        RoveWidgetSession(id: "b", title: String(localized: "add retry to uploads"), state: .running, project: "api"),
        RoveWidgetSession(id: "c", title: String(localized: "bump dependencies"), state: .running, project: "app"),
    ])
}
