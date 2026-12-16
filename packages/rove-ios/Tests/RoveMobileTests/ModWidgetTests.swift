import SwiftUI
import XCTest
@testable import RoveMobile

/// The page's `widgets` message → what the phone keeps and what a widget shows at a given moment.
final class ModWidgetTests: XCTestCase {
    private let hour = 3_600_000.0
    private let synced = 1_800_000_000_000.0

    private func message(_ extra: String = "", id: String = "a", lockOn: Bool = true, small: String = #"{"type":"metric","value":"left"}"#) -> String {
        """
        [{"id":"\(id)","title":"To-do","paused":false,"lockOn":\(lockOn),"at":\(synced),"expiresAt":\(synced + hour),
          "home":{"layouts":{"small":\(small)},"values":{"left":2,"items":["Mint"],"note":"hi"}}
          \(lockOn ? #","lock":{"layouts":{"lock":{"type":"metric","value":"left"}},"values":{"left":2}}"# : "")\(extra)}]
        """
    }

    private func kept(_ body: String, into old: [KeptModWidget] = [], computer: String = "mac") throws -> [KeptModWidget] {
        ModWidgetStore.merged(try XCTUnwrap(ModWidgetStore.parse(body)), computer: computer, source: computer, into: old)
    }

    private func date(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }

    func testMessageRoundTripsThroughTheAppGroup() throws {
        let all = try kept(message())
        XCTAssertEqual(all[0].widget.home?.values, ["left": .number(2), "items": .list(["Mint"]), "note": .text("hi")])
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ModWidgetTests"))
        defer { defaults.removePersistentDomain(forName: "ModWidgetTests") }
        XCTAssertEqual(ModWidgetStore.load(from: defaults), [])
        ModWidgetStore.save(all, to: defaults)
        XCTAssertEqual(ModWidgetStore.load(from: defaults), all)
        XCTAssertNil(ModWidgetStore.parse(#"{"oops":1}"#))
    }

    func testAComputersMessageReplacesOnlyItsOwnWidgets() throws {
        let two = try kept(message(id: "b"), into: try kept(message()), computer: "deck")
        XCTAssertEqual(two.map(\.widget.id), ["a", "b"])
        XCTAssertEqual(try kept("[]", into: two).map(\.widget.id), ["b"])
    }

    func testNotReadYetKeepsTheLastContentButNotARevokedLockScreen() throws {
        let had = try kept(message())
        let starting = #"[{"id":"a","title":"To-do","paused":false,"lockOn":false}]"#
        let now = try kept(starting, into: had)[0].widget
        XCTAssertEqual(now.home, had[0].widget.home)
        XCTAssertNil(now.lock)
        XCTAssertEqual(now.shown(.lock, at: date(synced)), .lockOff)
    }

    func testPausedDropsTheContent() throws {
        let paused = #"[{"id":"a","title":"To-do","paused":true,"lockOn":true}]"#
        let now = try kept(paused, into: try kept(message()))[0].widget
        XCTAssertNil(now.home)
        XCTAssertNil(now.lock)
        XCTAssertEqual(now.shown(.small, at: date(synced)), .paused)
    }

    func testDataExpires() throws {
        let w = try kept(message())[0].widget
        guard case .face = w.shown(.small, at: date(synced + hour - 1)) else { return XCTFail("still fresh") }
        XCTAssertEqual(w.shown(.small, at: date(synced + hour)), .stale)
        XCTAssertEqual(w.moments(from: date(synced)).last, date(synced + hour))
    }

    func testALayoutFromANewerRoveAsksForAnUpdate() throws {
        for small in [#"{"type":"stack","children":[{"type":"chart","value":"left"}]}"#, #"{"type":"symbol","name":"rocket"}"#, #"{"type":7}"#] {
            let w = try kept(message(small: small))[0].widget
            XCTAssertEqual(w.shown(.small, at: date(synced)), .updateRove, small)
            guard case .face = w.shown(.lock, at: date(synced)) else { return XCTFail("the other sizes still draw") }
        }
    }

    func testDaysLeftRedrawsAtEachMidnight() throws {
        var w = try kept(message(small: #"{"type":"date","value":"left","style":"days"}"#))[0].widget
        w.expiresAt = synced + 72 * hour
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = try XCTUnwrap(TimeZone(identifier: "UTC"))
        // 2027-01-15 08:00 UTC: now, three midnights, then the end.
        XCTAssertEqual(w.moments(from: date(synced), calendar: utc).map { ($0.timeIntervalSince1970 - synced / 1000) / 3600 }, [0, 16, 40, 64, 72])
    }

    func testLinkRoundTripsAndIsNoTaskLink() throws {
        let url = try XCTUnwrap(ModWidgetLink.url("3eTm_x-Y"))
        XCTAssertEqual(url.absoluteString, "rove://widget/3eTm_x-Y")
        XCTAssertEqual(ModWidgetLink.widgetId(url), "3eTm_x-Y")
        XCTAssertNil(RoveTaskLink.taskId(url))
    }

    func testTheStoredComputerIsNotItsPairingCode() throws {
        let relay = try ShellLink.parse("https://relay.example/#code=SECRET&token=t")
        XCTAssertTrue(relay.id.contains("SECRET"))
        XCTAssertFalse(KeptModWidget.key(relay.id).contains("SECRET"))
    }

    /// Every state at the sizes an iPhone 17 Pro gives them, for looking at: set TEST_RUNNER_ROVE_SHOT_DIR.
    @MainActor
    func testDrawsEveryState() throws {
        guard let dir = ProcessInfo.processInfo.environment["ROVE_SHOT_DIR"], !dir.isEmpty else { throw XCTSkip("ROVE_SHOT_DIR not set") }
        let body = try String(contentsOfFile: dir + "/widget.json", encoding: .utf8)
        let w = try kept(body)[0].widget
        let at = try XCTUnwrap(w.at)
        let frames: [(ModWidget.Size, CGSize)] = [(.small, .init(width: 170, height: 170)), (.medium, .init(width: 364, height: 170)), (.lock, .init(width: 172, height: 76))]
        let states: [ModWidget.Shown?] = [nil, .stale, .waiting, .paused, .updateRove, .gone, .choose, .noneYet]
        for scheme in [ColorScheme.light, .dark] {
            let sheet = VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(states.enumerated()), id: \.offset) { _, state in
                    HStack(spacing: 12) {
                        ForEach(frames, id: \.0) { size, frame in
                            ModWidgetCard(title: w.title, shown: state ?? w.shown(size, at: self.date(at)), size: size, at: self.date(at), now: self.date(at))
                                .padding(size == .lock ? 8 : 16).frame(width: frame.width, height: frame.height)
                                .background(Theme.paper, in: RoundedRectangle(cornerRadius: size == .lock ? 10 : 24))
                        }
                    }
                }
            }
            .padding(16).background(Theme.inset).environment(\.colorScheme, scheme)
            let host = UIHostingController(rootView: sheet)
            host.overrideUserInterfaceStyle = scheme == .dark ? .dark : .light
            let fit = host.sizeThatFits(in: CGSize(width: 900, height: 4000))
            let window = UIWindow(frame: CGRect(origin: .zero, size: fit))
            window.rootViewController = host
            window.isHidden = false
            host.view.layoutIfNeeded()
            let png = UIGraphicsImageRenderer(size: fit).pngData { _ in host.view.drawHierarchy(in: CGRect(origin: .zero, size: fit), afterScreenUpdates: true) }
            try png.write(to: URL(fileURLWithPath: "\(dir)/states-\(scheme == .dark ? "dark" : "light").png"))
        }
    }
}
