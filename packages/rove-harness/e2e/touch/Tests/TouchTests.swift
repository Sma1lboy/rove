import XCTest

final class TouchTests: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let desk = ProcessInfo.processInfo.environment["DESK"] ?? "http://localhost:1"

    func testGhostty() { walk() }
    func testXterm() { walk() }

    @discardableResult
    func ask(_ path: String, _ more: [String: String] = [:]) -> String {
        var parts = URLComponents(string: "\(desk)/__desk/\(path)")!
        parts.queryItems = more.map { URLQueryItem(name: $0.key, value: $0.value) }
        var request = URLRequest(url: parts.url!)
        request.timeoutInterval = 150
        let done = DispatchSemaphore(value: 0)
        var answer = "no answer"
        URLSession.shared.dataTask(with: request) { data, _, error in
            answer = data.flatMap { String(data: $0, encoding: .utf8) } ?? "error \(String(describing: error))"
            done.signal()
        }.resume()
        _ = done.wait(timeout: .now() + 155)
        print("DESK \(path) \(more) -> \(answer.prefix(200))")
        return answer
    }

    var keyboard: XCUIElement { safari.keyboards.firstMatch }

    func keyboardUp() -> Bool {
        guard keyboard.waitForExistence(timeout: 8) else { return false }
        let go = safari.buttons["Continue"].firstMatch
        if go.exists && go.isHittable { go.tap() }
        return keyboard.frame.height > 100
    }

    func raise() -> String {
        for (name, x, y) in [("tap on the terminal", 0.5, 0.35), ("second tap on the terminal", 0.5, 0.35), ("tap on the message box", 0.35, 0.795)] {
            safari.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap()
            if keyboardUp() { return name }
        }
        return "keyboard never came up"
    }

    func lower() -> String {
        for label in ["Done", "done", "Hide keyboard", "Dismiss"] {
            let button = safari.buttons[label].firstMatch
            guard button.exists, button.isHittable else { continue }
            button.tap()
            if keyboard.waitForNonExistence(timeout: 6) { return "Safari's \(label) button" }
        }
        ask("blur")
        return keyboard.waitForNonExistence(timeout: 8) ? "blur from the page, no button did it" : "keyboard never went away"
    }

    func turn(_ to: UIDeviceOrientation) -> String {
        XCUIDevice.shared.orientation = to
        return "XCUIDevice orientation \(to.rawValue), now \(XCUIDevice.shared.orientation.rawValue)"
    }

    func step(_ name: String, _ want: String, _ act: () -> String) {
        ask("begin", ["step": name])
        let how = act()
        let keys = keyboard.exists ? "\(keyboard.frame)" : "none"
        ask("check", ["step": name, "want": want, "how": how, "keyboard": keys])
    }

    func walk() {
        continueAfterFailure = true
        XCUIDevice.shared.orientation = .portrait
        step("1-printed", "down") { self.ask("open") }
        step("2-keyboard-up", "up") { self.raise() }
        step("3-keyboard-down", "down") { self.lower() }
        step("4-landscape", "landscape") { self.turn(.landscapeLeft) }
        step("5-portrait", "down") { self.turn(.portrait) }
        step("6-much-output", "down") { self.ask("flood") }
        step("7-much-output-keyboard-up", "up") { self.raise() }
        step("8-output-ended", "up") { self.ask("ended") }
        ask("finished")
    }
}
