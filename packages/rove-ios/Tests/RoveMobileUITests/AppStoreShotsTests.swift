import XCTest

final class AppStoreShotsTests: XCTestCase {
    private var app: XCUIApplication!
    private let dir = ProcessInfo.processInfo.environment["ROVE_SHOT_DIR"] ?? ""

    private func button(_ label: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ AND elementType != %d", label, XCUIElement.ElementType.webView.rawValue)).firstMatch
    }

    private func tap(_ label: String) {
        let e = button(label)
        if !e.waitForExistence(timeout: 15) { print(app.debugDescription) }
        XCTAssertTrue(e.exists, "no button \(label)")
        e.tap()
    }

    private func shot(_ name: String) {
        Thread.sleep(forTimeInterval: 2)
        let ready = (dir as NSString).appendingPathComponent(name + ".ready")
        let done = (dir as NSString).appendingPathComponent(name + ".done")
        FileManager.default.createFile(atPath: ready, contents: Data())
        let deadline = Date().addingTimeInterval(30)
        while Date() < deadline, !FileManager.default.fileExists(atPath: done) { Thread.sleep(forTimeInterval: 0.2) }
    }

    private func launchDemo() {
        app = XCUIApplication()
        app.launchArguments = ["-resetPairing", "-hideDemoStrip"]
        app.launch()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"]
        if allow.waitForExistence(timeout: 3) { allow.tap() }
        app.descendants(matching: .any)["demoButton"].firstMatch.tap()
        XCTAssertTrue(button("Codex Verify refund").waitForExistence(timeout: 15))
    }

    func testAppStoreShots() throws {
        try XCTSkipIf(dir.isEmpty, "set ROVE_SHOT_DIR")
        continueAfterFailure = false
        launchDemo()
        tap("Codex Verify refund")
        if !button("Views: Terminal").exists {
            tap("Views")
            app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Terminal'")).firstMatch.tap()
            Thread.sleep(forTimeInterval: 1)
        }
        app.terminate()

        launchDemo()
        shot("1-list")
        tap("Codex Verify refund")
        shot("2-session")
        tap("Views")
        tap("Diff")
        shot("3-diff")
        tap("Tasks")
        tap("inbox")
        shot("4-inbox")

        relaunch()
        tap("Routines")
        shot("5-routines")

        relaunch()
        tap("new session")
        let tip = app.buttons["Continue"]
        if tip.waitForExistence(timeout: 3) { tip.tap() }
        app.textViews.firstMatch.typeText("Add rate limiting to the refunds endpoint")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
        shot("6-new-task")
    }

    private func relaunch() {
        app.terminate()
        launchDemo()
    }
}
