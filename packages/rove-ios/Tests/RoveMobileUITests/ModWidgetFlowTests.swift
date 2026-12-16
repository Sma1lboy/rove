import XCTest

/// A mod's widget from a real `rove --web` to the Home Screen, through the system's own gallery. Skipped unless
/// ROVE_WIDGET_LINK is set: a link with its own device token (`rove --web --device <name>`) to a computer with one
/// widget mod linked. Screenshots go through scripts/shot-watcher.sh (ROVE_SHOT_DIR).
final class ModWidgetFlowTests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    private func checkpoint(_ name: String) {
        guard let dir = env["ROVE_SHOT_DIR"], !dir.isEmpty else { return }
        let done = (dir as NSString).appendingPathComponent(name + ".done")
        FileManager.default.createFile(atPath: (dir as NSString).appendingPathComponent(name + ".ready"), contents: Data())
        let deadline = Date().addingTimeInterval(30)
        while Date() < deadline, !FileManager.default.fileExists(atPath: done) { Thread.sleep(forTimeInterval: 0.2) }
    }

    @discardableResult
    private func tap(_ element: XCUIElement, _ what: String, timeout: TimeInterval = 10) -> XCUIElement {
        if !element.waitForExistence(timeout: timeout) {
            checkpoint("failed")
            print(springboard.debugDescription)
            XCTFail("no \(what)")
        }
        element.tap()
        return element
    }

    private func button(_ labels: String...) -> XCUIElement {
        springboard.buttons.matching(NSPredicate(format: "label IN %@", labels)).firstMatch
    }

    func testAModWidgetReachesTheHomeScreen() throws {
        guard let link = env["ROVE_WIDGET_LINK"], !link.isEmpty else { throw XCTSkip("ROVE_WIDGET_LINK not set") }
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-resetPairing", "-pairLink", link]
        app.launch()
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 20))
        Thread.sleep(forTimeInterval: 6)
        app.open(try XCTUnwrap(URL(string: "rove://widget/none")))

        let switches = app.webViews.switches
        XCTAssertTrue(switches.firstMatch.waitForExistence(timeout: 20), "the Widgets page")
        for i in 0..<3 {
            let one = switches.element(boundBy: i)
            XCTAssertTrue(one.waitForExistence(timeout: 5), "switch \(i)")
            if one.value as? String != "1" { one.tap() }
            Thread.sleep(forTimeInterval: 1)
        }
        checkpoint("w1-settings")

        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 1.5)
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2)
        tap(button("Edit", "编辑"), "Edit")
        tap(button("Add Widget", "添加小组件"), "Add Widget")
        let search = springboard.searchFields.firstMatch
        tap(search, "gallery search")
        search.typeText("Rove")
        Thread.sleep(forTimeInterval: 2)
        checkpoint("w2-search")
        // The gallery's result row reports its text as not hittable, so tap where it is.
        let result = springboard.staticTexts.matching(NSPredicate(format: "label == 'Rove'")).firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 10), "Rove in the gallery")
        result.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        Thread.sleep(forTimeInterval: 2)
        checkpoint("w3-gallery-small")
        springboard.swipeLeft()
        Thread.sleep(forTimeInterval: 1.5)
        checkpoint("w4-gallery-medium")
        tap(springboard.buttons.matching(NSPredicate(format: "label ENDSWITH 'Add Widget' OR label ENDSWITH '添加小组件'")).firstMatch, "Add Widget")
        Thread.sleep(forTimeInterval: 2)
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 3)
        checkpoint("w5-home")

        // A tap opens the app on the widget's page; what the computer sends while it is open reaches the Home Screen.
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10), "the app after a tap on the widget")
        XCTAssertTrue(switches.firstMatch.waitForExistence(timeout: 20), "the Widgets page after a tap")
        checkpoint("w6-tapped")
        Thread.sleep(forTimeInterval: 6)
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 3)
        checkpoint("w7-updated")
    }
}
