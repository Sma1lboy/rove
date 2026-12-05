import ActivityKit
import Foundation
import WidgetKit

/// Carries the page's `sessions:` reports to the widgets and the Live Activity. The page reports on every task change,
/// so writes wait for a quiet second: one App Group write and one timeline reload per burst.
@MainActor
final class WidgetSync {
    static let shared = WidgetSync()
    private var pending: Task<Void, Never>?
    private var written = RoveWidgetStore.load()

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
        Task { await updateActivity(snapshot) }
    }

    private func updateActivity(_ snapshot: RoveWidgetSnapshot) async {
        let running = Activity<RoveSessionActivityAttributes>.activities
        // ponytail: one activity per phone; extras (a crash between request and bookkeeping) are ended here.
        for extra in running.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
        let activity = running.first
        switch RoveActivityStep.next(current: activity?.content.state, snapshot: snapshot) {
        case .start(let state):
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
            _ = try? Activity.request(attributes: RoveSessionActivityAttributes(), content: content(state))
        case .update(let state):
            await activity?.update(content(state))
        case .end:
            await activity?.end(content(.init(snapshot)), dismissalPolicy: .immediate)
        case .none:
            break
        }
    }

    /// The app can't refresh it in the background, so it greys out after a while without news.
    private func content(_ state: RoveSessionActivityAttributes.ContentState) -> ActivityContent<RoveSessionActivityAttributes.ContentState> {
        ActivityContent(state: state, staleDate: Date().addingTimeInterval(15 * 60))
    }
}
