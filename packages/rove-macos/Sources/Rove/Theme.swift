import AppKit
import GhosttyTerminal
import RoveKit

func L(_ key: String, _ args: CVarArg...) -> String {
    let text = NSLocalizedString(key, comment: "")
    return args.isEmpty ? text : String(format: text, arguments: args)
}

/// Rove's own colours, from the file every other client reads (rove-core theme/claude.json, copied into the app).
/// Used for status and the terminal. Everything else is the system's.
enum Theme {
    private static let table: (defs: [String: String], theme: [String: [String: String]]) = {
        guard let url = Bundle.main.url(forResource: "claude", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? JSON
        else { fatalError("claude.json is missing: build the app with scripts/build.sh") }
        return (json["defs"] as? [String: String] ?? [:], json["theme"] as? [String: [String: String]] ?? [:])
    }()

    static func hex(_ name: String, dark: Bool) -> String {
        let value = table.theme[name]?[dark ? "dark" : "light"] ?? "text"
        return table.defs[value] ?? value
    }

    static func color(_ name: String) -> NSColor {
        NSColor(name: nil) { appearance in
            let value = UInt32(hex(name, dark: appearance.isDark).dropFirst(), radix: 16) ?? 0
            return NSColor(srgbRed: CGFloat(value >> 16 & 255) / 255, green: CGFloat(value >> 8 & 255) / 255,
                           blue: CGFloat(value & 255) / 255, alpha: 1)
        }
    }

    static func color(_ look: RowStatus.Look) -> NSColor {
        switch look {
        case .working: color("info")
        case .waiting: color("warning")
        case .error: color("error")
        case .done: color("success")
        case .paused, .idle: color("textMuted")
        }
    }

    static func ptyColors(dark: Bool) -> PtyLink.Colors {
        .init(foreground: hex("text", dark: dark), background: hex("background", dark: dark))
    }

    /// The ANSI slots every Rove terminal uses (rove-web `xtermTheme`).
    static let terminal: TerminalTheme = {
        func half(_ dark: Bool) -> TerminalConfiguration {
            let names = ["background", "error", "success", "warning", "info", "syntaxType", "secondary", "textMuted",
                         "diffLineNumber", "error", "success", "warning", "info", "syntaxType", "secondary", "text"]
            return TerminalConfiguration { builder in
                builder.withBackground(hex("background", dark: dark))
                builder.withForeground(hex("text", dark: dark))
                builder.withCursorColor(hex("primary", dark: dark))
                builder.withSelectionBackground(hex("backgroundMenu", dark: dark))
                builder.withSelectionForeground(hex("text", dark: dark))
                for (slot, name) in names.enumerated() { builder.withPalette(slot, color: hex(name, dark: dark)) }
            }
        }
        return TerminalTheme(light: half(false), dark: half(true))
    }()
}

extension NSAppearance {
    var isDark: Bool { bestMatch(from: [.aqua, .darkAqua]) == .darkAqua }
}

/// Rove's status mark: nine dots, the same shapes and rhythm as every other client (rove-core status-dots.ts).
/// Movement is Core Animation's, so a working session costs this process nothing.
final class DotsView: NSView {
    private static let shapes: [RowStatus.Look: Set<Int>] = [
        .paused: [0, 3, 6, 2, 5, 8], .error: [0, 4, 8, 2, 6], .done: [3, 7, 5, 2], .idle: [1, 2, 5, 8, 7, 6, 3, 0],
    ]
    private let dots = (0 ..< 9).map { _ in CALayer() }
    var look: RowStatus.Look = .idle { didSet { if look != oldValue { paint() } } }

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        for (index, dot) in dots.enumerated() {
            dot.frame = CGRect(x: Double(index % 3) * 4, y: Double(2 - index / 3) * 4, width: 3, height: 3)
            dot.cornerRadius = 1.5
            layer?.addSublayer(dot)
        }
        setAccessibilityElement(false)
        paint()
    }

    required init?(coder: NSCoder) { fatalError() }
    override var intrinsicContentSize: NSSize { NSSize(width: 11, height: 11) }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        paint()
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        // Core Animation drops running animations when a layer leaves the screen.
        if window != nil { paint() }
    }

    private func paint() {
        var tint = NSColor.gray.cgColor
        effectiveAppearance.performAsCurrentDrawingAppearance { tint = Theme.color(look).cgColor }
        let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for (index, dot) in dots.enumerated() {
            dot.removeAllAnimations()
            dot.backgroundColor = tint
            let lit = Self.shapes[look]?.contains(index) ?? true
            dot.opacity = lit ? (look == .idle ? 0.6 : 1) : 0.12
            guard !still, look == .working || look == .waiting else { continue }
            let beat = CAKeyframeAnimation(keyPath: "opacity")
            beat.repeatCount = .infinity
            if look == .working {
                beat.values = [1, 0.35, 1]
                beat.timingFunctions = [CAMediaTimingFunction(name: .easeInEaseOut), CAMediaTimingFunction(name: .easeInEaseOut)]
                beat.duration = 1.2
                beat.timeOffset = 1.2 - hypot(Double(index % 3) - 1, Double(index / 3) - 1) * 0.3
            } else {
                beat.calculationMode = .discrete
                beat.values = [0.25, 1, 0.25, 1]
                beat.keyTimes = [0, 0.1, 0.2, 0.3, 1]
                beat.duration = 1.6
            }
            dot.add(beat, forKey: "beat")
        }
        CATransaction.commit()
    }
}
