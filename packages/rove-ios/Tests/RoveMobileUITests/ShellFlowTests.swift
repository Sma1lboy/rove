import XCTest

/// The web shell against a real `rove --web`. Skipped unless ROVE_WEB_LINK is set (pass TEST_RUNNER_ROVE_WEB_LINK,
/// TEST_RUNNER_ROVE_WEB_TASK = a task title on that bridge, TEST_RUNNER_ROVE_SHOT_DIR for scripts/shot-watcher.sh).
final class ShellFlowTests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private var app: XCUIApplication!

    private func checkpoint(_ name: String) {
        guard let dir = env["ROVE_SHOT_DIR"], !dir.isEmpty else { return }
        let done = (dir as NSString).appendingPathComponent(name + ".done")
        try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: (dir as NSString).appendingPathComponent(name + ".ready"), contents: Data())
        let deadline = Date().addingTimeInterval(30)
        while Date() < deadline, !FileManager.default.fileExists(atPath: done) { Thread.sleep(forTimeInterval: 0.2) }
    }

    func testPasteLinkOpensRoveWeb() throws {
        guard let link = env["ROVE_WEB_LINK"], !link.isEmpty else { throw XCTSkip("ROVE_WEB_LINK not set") }
        let task = env["ROVE_WEB_TASK"] ?? "Repo purpose overview"
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-resetPairing"]
        app.launch()

        let paste = app.buttons["pasteLinkButton"]
        XCTAssertTrue(paste.waitForExistence(timeout: 10))
        checkpoint("01-pairing")
        paste.tap()
        let field = app.descendants(matching: .any)["pairingField"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(link)
        app.descendants(matching: .any)["connectButton"].firstMatch.tap()

        let row = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label ENDSWITH %@", task)).firstMatch
        if !row.waitForExistence(timeout: 30) {
            checkpoint("02-failed")
            print(app.debugDescription)
            XCTFail("rove-web's session list")
        }
        Thread.sleep(forTimeInterval: 1)
        checkpoint("02-sessions")

        row.tap()
        Thread.sleep(forTimeInterval: 4)
        checkpoint("03-terminal")

        // Hold-to-talk: WebKit asks for the mic, then iOS shows its own prompt.
        let mic = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH[c] 'Hold to talk'")).firstMatch
        guard mic.waitForExistence(timeout: 5) else { return print(app.debugDescription) }
        mic.press(forDuration: 2.5)
        checkpoint("04-mic")
        mic.tap()
        Thread.sleep(forTimeInterval: 1.5)
        checkpoint("05-keyboard")
    }

    /// A computer that doesn't answer shows the native failure screen, whose computer list pairs another.
    func testUnreachableComputerOffersTheList() {
        app = XCUIApplication()
        app.launchArguments = ["-resetPairing", "-pairLink", "http://127.0.0.1:5562/#token=x"]
        app.launch()
        let computers = app.buttons["computersButton"]
        XCTAssertTrue(computers.waitForExistence(timeout: 20))
        checkpoint("06-unreachable")
        computers.tap()
        XCTAssertTrue(app.staticTexts["127.0.0.1:5562"].waitForExistence(timeout: 5))
        checkpoint("07-computers")
        app.buttons["pairAnotherButton"].tap()
        XCTAssertTrue(app.buttons["pairCodeButton"].waitForExistence(timeout: 5))
        checkpoint("07-pair-another")
    }

    /// Forgetting a computer drops the only copy of its link: it asks first, and the last one leads back to pairing.
    func testForgettingAComputerAsksFirst() {
        app = XCUIApplication()
        app.launchArguments = ["-resetPairing", "-pairLink", "http://127.0.0.1:5562/#token=x"]
        app.launch()
        let computers = app.buttons["computersButton"]
        XCTAssertTrue(computers.waitForExistence(timeout: 20))
        computers.tap()
        let row = app.staticTexts["127.0.0.1:5562"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.swipeLeft()
        app.buttons["Forget"].firstMatch.tap()
        let ask = app.alerts.firstMatch
        XCTAssertTrue(ask.waitForExistence(timeout: 5))
        checkpoint("07-forget")
        ask.buttons["Cancel"].tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.swipeLeft()
        app.buttons["Forget"].firstMatch.tap()
        XCTAssertTrue(ask.waitForExistence(timeout: 5))
        ask.buttons["Forget"].tap()
        XCTAssertTrue(app.buttons["scanButton"].waitForExistence(timeout: 5))
    }

    /// "enter a pairing code" opens the code form. With ROVE_PAIR_CODE (a code a `rove --web` on the hosted relay is
    /// showing; someone has to allow the phone there) it goes on to that computer's session list.
    func testPairingByCode() throws {
        app = XCUIApplication()
        app.launchArguments = ["-resetPairing"]
        app.launch()
        let enter = app.buttons["pairCodeButton"]
        XCTAssertTrue(enter.waitForExistence(timeout: 10))
        checkpoint("08-pairing")
        enter.tap()
        let field = app.webViews.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        checkpoint("09-code-form")
        guard let code = env["ROVE_PAIR_CODE"], !code.isEmpty else { return }
        field.tap()
        field.typeText(code)
        checkpoint("10-code-typed")
        app.webViews.buttons.firstMatch.tap()
        XCTAssertTrue(app.webViews.staticTexts.matching(NSPredicate(format: "label MATCHES %@", "[0-9]{3} [0-9]{3}")).firstMatch
            .waitForExistence(timeout: 30))
        checkpoint("11-code-waiting")
        XCTAssertTrue(enter.waitForNonExistence(timeout: 90))
        Thread.sleep(forTimeInterval: 6)
        checkpoint("12-paired")
        // The computer is in the list, from where a second one pairs the same way.
        app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Switch computer'")).firstMatch.tap()
        XCTAssertTrue(app.buttons["pairAnotherButton"].waitForExistence(timeout: 10))
        checkpoint("13-computers")
        app.buttons["pairAnotherButton"].tap()
        XCTAssertTrue(enter.waitForExistence(timeout: 5))
        checkpoint("14-pair-another")
        enter.tap()
        XCTAssertTrue(app.webViews.textFields.firstMatch.waitForExistence(timeout: 10))
        checkpoint("15-code-form-again")
    }
}
