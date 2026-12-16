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

    /// A widget nobody picked a content for shows the first one, so it must stay the first.
    func testWhatThePhoneHadKeepsItsPlace() throws {
        func rows(_ ids: String...) -> String { "[" + ids.map { #"{"id":"\#($0)","title":"","paused":false,"lockOn":false}"# }.joined(separator: ",") + "]" }
        let mac = try kept(rows("b"))
        let both = try kept(rows("deck"), into: mac, computer: "deck")
        XCTAssertEqual(try kept(rows("a", "b"), into: both).map(\.widget.id), ["b", "deck", "a"])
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

    func testAWidgetsOwnColoursNotesAndLargeSize() throws {
        let body = #"""
        [{"id":"a","title":"To-do","paused":false,"lockOn":false,"at":0,"home":{"values":{"items":[{"text":"QA","note":"To do"},"Docs"]},
          "colors":{"background":"#1a3fc4","text":"#ffffff","accent":"#ffd54a"},
          "layouts":{"medium":{"type":"list","value":"items","note":"end"},"small":{"type":"progress","value":"n","max":7,"shape":"spiral"}}}}]
        """#
        let w = try kept(body)[0].widget
        XCTAssertEqual(w.home?.values["items"], .list([.init("QA", note: "To do"), "Docs"]))
        guard case .face(let node, _, let colors?) = w.shown(.large, at: Date()) else { return XCTFail("the medium layout fits the large frame") }
        XCTAssertEqual(node.type, "list")
        XCTAssertEqual(colors.swapped.background, "#ffffff")
        XCTAssertEqual(w.shown(.small, at: Date()), .updateRove)
    }

    private static let frames: [(ModWidget.Size, CGSize)] = [
        (.small, .init(width: 170, height: 170)), (.medium, .init(width: 364, height: 170)), (.lock, .init(width: 172, height: 76)), (.large, .init(width: 364, height: 382)),
    ]

    @MainActor private func card(_ w: ModWidget, _ shown: ModWidget.Shown, _ size: ModWidget.Size, _ frame: CGSize) -> some View {
        let at = date(w.at ?? 0)
        return ModWidgetCard(title: w.title, shown: shown, size: size, at: at, now: at)
            .padding(size == .lock ? 8 : 16).frame(width: frame.width, height: frame.height)
            .background(ModWidgetPalette(shown).ground, in: RoundedRectangle(cornerRadius: size == .lock ? 10 : 24))
    }

    @MainActor private func draw(_ sheet: some View, _ name: String, _ scheme: ColorScheme, in dir: String) throws {
        let host = UIHostingController(rootView: sheet.padding(16).background(Theme.inset).environment(\.colorScheme, scheme))
        host.overrideUserInterfaceStyle = scheme == .dark ? .dark : .light
        let fit = host.sizeThatFits(in: CGSize(width: 1300, height: 6000))
        let window = UIWindow(frame: CGRect(origin: .zero, size: fit))
        window.rootViewController = host
        window.isHidden = false
        host.view.layoutIfNeeded()
        let png = UIGraphicsImageRenderer(size: fit).pngData { _ in host.view.drawHierarchy(in: CGRect(origin: .zero, size: fit), afterScreenUpdates: true) }
        try png.write(to: URL(fileURLWithPath: "\(dir)/\(name)-\(scheme == .dark ? "dark" : "light").png"))
    }

    /// Every widget of a page's message in `widgets.json`, and every state of the first, at the sizes an iPhone 17 Pro
    /// gives them, for looking at: set TEST_RUNNER_ROVE_SHOT_DIR.
    @MainActor
    func testDrawsEveryWidgetAndState() throws {
        guard let dir = ProcessInfo.processInfo.environment["ROVE_SHOT_DIR"], !dir.isEmpty else { throw XCTSkip("ROVE_SHOT_DIR not set") }
        let all = try kept(try String(contentsOfFile: dir + "/widgets.json", encoding: .utf8)).map(\.widget)
        let states: [ModWidget.Shown] = [.stale, .waiting, .paused, .updateRove, .gone, .choose, .noneYet]
        for scheme in [ColorScheme.light, .dark] {
            for (i, w) in all.enumerated() {
                try draw(HStack(alignment: .top, spacing: 12) {
                    ForEach(Self.frames, id: \.0) { size, frame in self.card(w, w.shown(size, at: self.date(w.at ?? 0)), size, frame) }
                }, "widget\(i)", scheme, in: dir)
            }
            try draw(VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(states.enumerated()), id: \.offset) { _, state in
                    HStack(spacing: 12) { ForEach(Self.frames.dropLast(), id: \.0) { size, frame in self.card(all[0], state, size, frame) } }
                }
            }, "states", scheme, in: dir)
        }
    }
}
