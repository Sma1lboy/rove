import XCTest
@testable import RoveMobile

/// The page's `sessions:` report → what the widget shows, and the link a row opens.
final class WidgetTests: XCTestCase {
    private func s(_ id: String, _ state: RoveWidgetSession.State) -> RoveWidgetSession {
        RoveWidgetSession(id: id, title: id, state: state, project: nil)
    }

    func testSnapshotCountsEveryStateAndPutsWhatNeedsYouFirst() {
        let snap = RoveWidgetSnapshot(sessions: [s("r1", .running), s("e1", .error), s("r2", .running), s("n1", .needs), s("n2", .needs)])
        XCTAssertEqual([snap.running, snap.needs, snap.errors], [2, 2, 1])
        XCTAssertEqual(snap.top.map(\.id), ["n1", "n2", "e1"])
    }

    func testPageMessageRoundTripsThroughTheAppGroup() throws {
        let body = #"[{"id":"a","title":"fix login","state":"needs","project":"web"},{"id":"b","title":"tests","state":"running"}]"#
        let snap = try XCTUnwrap(RoveWidgetSnapshot(message: body, at: Date(timeIntervalSince1970: 1000)))
        XCTAssertEqual(snap.top.first, RoveWidgetSession(id: "a", title: "fix login", state: .needs, project: "web"))
        XCTAssertNil(RoveWidgetSnapshot(message: #"{"oops":1}"#))

        let defaults = try XCTUnwrap(UserDefaults(suiteName: "WidgetTests"))
        defer { defaults.removePersistentDomain(forName: "WidgetTests") }
        XCTAssertEqual(RoveWidgetStore.load(from: defaults), .empty)
        RoveWidgetStore.save(snap, to: defaults)
        XCTAssertEqual(RoveWidgetStore.load(from: defaults), snap)
    }

    func testTaskLinkRoundTripsAndRejectsOtherRoveLinks() throws {
        let url = try XCTUnwrap(RoveTaskLink.url("01M91KC5 x"))
        XCTAssertEqual(url.absoluteString, "rove://task/01M91KC5%20x")
        XCTAssertEqual(RoveTaskLink.taskId(url), "01M91KC5 x")
        for other in ["rove://pair?url=http://h/", "rove://task/", "rove://task/a/b", "https://task/abc"] {
            XCTAssertNil(RoveTaskLink.taskId(try XCTUnwrap(URL(string: other))), other)
        }
    }
}
