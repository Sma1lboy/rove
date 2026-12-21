import AppKit
import GhosttyTerminal
import RoveKit

/// Ghostty's view, plus what it leaves out: the text on screen for VoiceOver, and focus that follows the window.
final class Screen: AppTerminalView {
    var read: () -> String? = { nil }
    private var cache: (at: TimeInterval, text: ScreenText)?
    private var announcing = false

    /// Ghostty blinks its cursor while focused, and each blink holds some 200 MB of the graphics driver's memory.
    /// It takes a new surface, and a first responder, for focused even when the window is not in front.
    func matchFocusToWindow() {
        guard let window, !window.isKeyWindow else { return }
        perform(Selector(("windowDidResignKey:")), with: NSNotification(name: NSWindow.didResignKeyNotification, object: window))
    }

    override func becomeFirstResponder() -> Bool {
        defer { matchFocusToWindow() }
        return super.becomeFirstResponder()
    }

    /// VoiceOver asks row by row, so one read serves a burst of questions.
    private var screen: ScreenText {
        let now = ProcessInfo.processInfo.systemUptime
        if let cache, now - cache.at < 0.25 { return cache.text }
        let text = ScreenText(rows: read() ?? "")
        cache = (now, text)
        return text
    }

    /// New output: at most one announcement a second.
    func outputArrived() {
        guard !announcing else { return }
        announcing = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self else { return }
            announcing = false
            NSAccessibility.post(element: self, notification: .valueChanged)
        }
    }

    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .textArea }
    override func accessibilityValue() -> Any? { screen.text }
    override func accessibilityNumberOfCharacters() -> Int { screen.length }
    override func accessibilityVisibleCharacterRange() -> NSRange { NSRange(location: 0, length: screen.length) }
    override func accessibilityLine(for index: Int) -> Int { screen.line(at: index) }
    override func accessibilityRange(forLine line: Int) -> NSRange { screen.range(ofLine: line) }
    override func accessibilityString(for range: NSRange) -> String? { screen.substring(range) }
    override func accessibilityAttributedString(for range: NSRange) -> NSAttributedString? {
        screen.substring(range).map { NSAttributedString(string: $0) }
    }
}
