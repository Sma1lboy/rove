import XCTest

final class ClientsRouteTests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private var app: XCUIApplication!

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }
    private func find(_ format: String, _ arg: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label \(format) %@", arg)).firstMatch
    }
    private func need(_ e: XCUIElement, _ what: String, _ seconds: TimeInterval = 30) {
        if e.waitForExistence(timeout: seconds) { return print("PASS \(what)") }
        shot("failed")
        print("FAIL \(what)\n" + app.webViews.firstMatch.debugDescription.prefix(9000))
        XCTFail(what)
    }

    func testRoute() throws {
        guard let link = env["ROVE_LINK"], !link.isEmpty else { throw XCTSkip("ROVE_LINK not set") }
        continueAfterFailure = false
        let word = "ios-word"
        app = XCUIApplication()
        app.launchArguments = ["-resetPairing", "-pairLink", link]
        app.launch()
        need(find("CONTAINS[c]", "already-here"), "the session list shows", 60)
        shot("1-list")
        let new = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New session'")).firstMatch
        need(new, "New session is there")
        Thread.sleep(forTimeInterval: 2)
        new.tap()
        let field = app.webViews.textViews.firstMatch
        if !field.waitForExistence(timeout: 12) {
            shot("first-tap-did-nothing")
            print("NOTE the first tap on New session opened nothing")
            new.tap()
        }
        need(field, "the box is there")
        let folder = find("BEGINSWITH", "Choose folder")
        if folder.waitForExistence(timeout: 4) {
            folder.tap()
            let pick = find("BEGINSWITH", "acme-api")
            need(pick, "the folder is offered")
            shot("2-folder")
            pick.tap()
            Thread.sleep(forTimeInterval: 1)
        }
        let keys = app.keyboards.firstMatch
        let clock = { ISO8601DateFormatter.string(from: Date(), timeZone: TimeZone(identifier: "UTC")!, formatOptions: [.withInternetDateTime, .withFractionalSeconds]) }
        print("TAP 1 from \(clock())")
        field.tap()
        print("TAP 1 done \(clock())")
        if !keys.waitForExistence(timeout: 10) {
            shot("no-keyboard")
            let line = find("BEGINSWITH", "Reconnecting")
            for _ in 0..<30 where line.exists { Thread.sleep(forTimeInterval: 1) }
            Thread.sleep(forTimeInterval: 3)
            print("NOTE no keyboard after tap 1; reconnecting \(line.exists); TAP 2 from \(clock())")
            field.tap()
            let came = keys.waitForExistence(timeout: 15)
            print("NOTE TAP 2 done \(clock()); keyboard \(came)")
            shot("second-tap")
            if !came { return XCTFail("no keyboard after the second tap") }
        } else { print("PASS the keyboard came with tap 1") }
        field.typeText(word)
        shot("3-new")
        let start = app.webViews.buttons["Start session"].firstMatch
        need(start, "Start session is there")
        start.tap()
        need(find("CONTAINS", "Stand-in heard: \(word)"), "the agent's reply shows", 60)
        shot("4-reply")
        let view = app.webViews.buttons.matching(NSPredicate(format: "label IN {'Views', 'Chat', 'View'} OR label BEGINSWITH 'View'")).firstMatch
        need(view, "the views button is there")
        view.tap()
        let files = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == 'Files'")).firstMatch
        need(files, "Files is offered")
        files.tap()
        let open = app.webViews.buttons["Open a file"].firstMatch
        need(open, "Open a file is there")
        open.tap()
        let name = app.webViews.textFields["Open a file"].firstMatch
        need(name, "the name field is there")
        Thread.sleep(forTimeInterval: 1)
        name.tap()
        name.typeText("math.ts")
        Thread.sleep(forTimeInterval: 1)
        shot("5a-name")
        name.typeText("\n")
        need(find("CONTAINS", "export"), "a code file opens")
        shot("5-code")
        let edit = app.webViews.buttons["Edit"].firstMatch
        need(edit, "Edit is there")
        edit.tap()
        Thread.sleep(forTimeInterval: 1)
        app.webViews.textViews.firstMatch.tap()
        app.typeText("// \(word) ")
        need(find("CONTAINS", "Saved"), "it says Saved")
        shot("6-typed")
        app.terminate()
        app.launchArguments = []
        app.launch()
        need(find("CONTAINS", word), "opened again, the session is there", 60)
        Thread.sleep(forTimeInterval: 2)
        shot("7-again")
    }
}
