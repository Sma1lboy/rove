import ActivityKit
import Foundation

/// The Dynamic Island / Lock Screen activity: one per phone, for every session on the computer on screen.
struct RoveSessionActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var running: Int
        var needs: Int
        /// The first one or two of the snapshot's sessions.
        var top: [RoveWidgetSession]

        init(_ s: RoveWidgetSnapshot) {
            running = s.running
            needs = s.needs
            top = Array(s.top.prefix(2))
        }
    }
}

/// What to do with the activity for a new snapshot. Pure, so the start / update / end rules are tested without ActivityKit.
enum RoveActivityStep: Equatable {
    case start(RoveSessionActivityAttributes.ContentState)
    case update(RoveSessionActivityAttributes.ContentState)
    case end
    case none

    /// `current`: the running activity's state, nil when none is running.
    static func next(current: RoveSessionActivityAttributes.ContentState?, snapshot: RoveWidgetSnapshot) -> RoveActivityStep {
        let wanted = RoveSessionActivityAttributes.ContentState(snapshot)
        switch (current, snapshot.isIdle) {
        case (nil, true): return .none
        case (nil, false): return .start(wanted)
        case (.some, true): return .end
        case (.some(let now), false): return now == wanted ? .none : .update(wanted)
        }
    }
}
