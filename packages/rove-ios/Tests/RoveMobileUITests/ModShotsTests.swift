import XCTest

final class ModShotsTests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private var app: XCUIApplication!

    private func element(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    private func shot(_ name: String, _ lang: String) {
        Thread.sleep(forTimeInterval: 2)
        let screen = XCUIScreen.main.screenshot()
        let kept = XCTAttachment(screenshot: screen)
        kept.name = "\(name)-\(lang)"
        kept.lifetime = .keepAlways
        add(kept)
        try? screen.pngRepresentation.write(to: URL(fileURLWithPath: "\(env["ROVE_SHOT_DIR"] ?? "/tmp/age-shots")/\(name)-\(lang).png"))
    }

    private func tap(_ id: String, until next: String) {
        for _ in 0..<4 where !element(next).exists {
            if element(id).waitForExistence(timeout: 20) { element(id).tap() }
            if element(next).waitForExistence(timeout: 8) { break }
        }
        XCTAssertTrue(element(next).exists, "\(id) did not open \(next)")
    }

    private func walk(_ lang: String) throws {
        let url = try XCTUnwrap(env["ROVE_FIXTURE_URL"])
        app = XCUIApplication()
        app.launchArguments = ["-nativeUI", "YES", "-resetPairing", "-AppleLanguages", "(\(lang))"]
        app.launch()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"]
        if allow.waitForExistence(timeout: 5) { allow.tap() }
        XCTAssertTrue(element("pairingField").waitForExistence(timeout: 30))
        element("pairingField").tap()
        element("pairingField").typeText(url)
        if element("keyboardDone").waitForExistence(timeout: 3) { element("keyboardDone").tap() }
        element("connectButton").tap()
        XCTAssertTrue(element("newTaskButton").waitForExistence(timeout: 40))

        tap("settingsButton", until: "settingsRow-plugins")
        shot("settings", lang)
        tap("settingsRow-plugins", until: "pluginRow-notes")
        shot("mods", lang)
        tap("pluginToggle-notes", until: "confirmAction")
        shot("confirm", lang)
        element("sheetClose").tap()
        Thread.sleep(forTimeInterval: 2)
        element("backButton").tap()
        Thread.sleep(forTimeInterval: 2)
        element("settingsRow-about").tap()
        Thread.sleep(forTimeInterval: 3)
        shot("about", lang)
    }

    func testEnglish() throws { try walk("en") }
    func testChinese() throws { try walk("zh-Hans") }
}
