import Foundation

/// The rows on screen as one text with UTF-16 ranges, the form macOS accessibility asks for.
public struct ScreenText: Equatable, Sendable {
    public let text: String
    private let rows: [NSRange]

    /// `rows` as Ghostty reads them: one line per row, blank ones included.
    public init(rows source: String) {
        var lines = source.components(separatedBy: "\n").map { line in
            String(line.reversed().drop { $0 == " " }.reversed())
        }
        while lines.count > 1, lines.last?.isEmpty == true { lines.removeLast() }
        text = lines.joined(separator: "\n")
        var at = 0
        rows = lines.enumerated().map { index, line in
            let length = line.utf16.count + (index < lines.count - 1 ? 1 : 0)
            defer { at += length }
            return NSRange(location: at, length: length)
        }
    }

    public var length: Int { text.utf16.count }

    public func line(at index: Int) -> Int { max(0, (rows.firstIndex { $0.location > index } ?? rows.count) - 1) }

    public func range(ofLine line: Int) -> NSRange { rows.indices.contains(line) ? rows[line] : NSRange(location: NSNotFound, length: 0) }

    public func substring(_ range: NSRange) -> String? { Range(range, in: text).map { String(text[$0]) } }
}
