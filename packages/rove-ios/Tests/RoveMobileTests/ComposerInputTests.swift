import XCTest
@testable import RoveMobile

final class ComposerInputTests: XCTestCase {
    @MainActor
    func testReturnSendsOnlyCommittedText() {
        let field = ComposerTextView()
        var messages: [String] = []
        field.send = { messages.append(field.text) }
        field.insertText("hello")
        field.insertText("\n")
        XCTAssertEqual(messages, ["hello"])
        field.insertNewlineInDraft()
        field.setMarkedText("你好", selectedRange: NSRange(location: 2, length: 0))
        XCTAssertNotNil(field.markedTextRange)
        field.insertText("\n")
        XCTAssertNil(field.markedTextRange)
        XCTAssertEqual(messages, ["hello"])
        field.insertText("\n")
        XCTAssertEqual(messages, ["hello", "hello\n你好"])
        field.send = nil
    }
}
