import ActivityKit
import Foundation
import WidgetKit

/// Carries the page's `sessions:` reports to the widget. The page reports on every task change,
/// so writes wait for a quiet second: one App Group write and one timeline reload per burst.
@MainActor
final class WidgetSync {
    static let shared = WidgetSync()
    private var pending: Task<Void, Never>?
    private var written = RoveWidgetStore.load()

    private init() {
        // ponytail: ends the Live Activity builds before 2026-12-16 left running; delete with RoveSessionActivityAttributes once those phones have updated.
        Task { for activity in Activity<RoveSessionActivityAttributes>.activities { await activity.end(nil, dismissalPolicy: .immediate) } }
    }

    func report(_ body: String) {
        guard let snapshot = RoveWidgetSnapshot(message: body) else { return }
        pending?.cancel()
        pending = Task {
            try? await Task.sleep(for: .seconds(1))
            guard !Task.isCancelled else { return }
            apply(snapshot)
        }
    }

    private func apply(_ snapshot: RoveWidgetSnapshot) {
        let changed = !snapshot.sameContent(as: written)
        written = snapshot
        RoveWidgetStore.save(snapshot)
        if changed { WidgetCenter.shared.reloadTimelines(ofKind: RoveWidgetStore.widgetKind) }
    }
}

/// Carries the widgets a computer's mods draw (`widgets` channel) to the Home and Lock Screen. The computer already
/// waits for a quiet moment and sends only changes, so each message is one write and one reload.
enum ModWidgetSync {
    static func report(_ body: String, from computer: ShellComputer) {
        guard let fresh = ModWidgetStore.parse(body) else { return }
        replace { ModWidgetStore.merged(fresh, computer: KeptModWidget.key(computer.id), source: computer.display, into: $0) }
    }

    static func forget(_ computer: ShellComputer) {
        replace { $0.filter { $0.computer != KeptModWidget.key(computer.id) } }
    }

    private static func replace(_ change: ([KeptModWidget]) -> [KeptModWidget]) {
        let kept = ModWidgetStore.load()
        let next = change(kept)
        guard next != kept else { return }
        ModWidgetStore.save(next)
        WidgetCenter.shared.reloadTimelines(ofKind: ModWidgetStore.homeKind)
        WidgetCenter.shared.reloadTimelines(ofKind: ModWidgetStore.lockKind)
    }
}

/// The removed Live Activity's type, kept only so the cleanup above finds it: ActivityKit matches on this name.
struct RoveSessionActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {}
}
