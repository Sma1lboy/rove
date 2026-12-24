import SwiftUI
import UIKit

// quill design language (quill-all/DESIGN.md) in rove-web's default `claude` palette:
// paper / ink, terracotta as the one accent. Matte surfaces; the phone's floating buttons
// take rove-web's glass recipe (src/ui/glass.ts) as solid fills.
//
// This file is the only place a color is spelled. Everything else uses these tokens
// (`scripts/lint-colors.sh` fails the build on a raw `Color(...)`, `.black`, `.white`,
// `UIColor(...)` or a material anywhere else).
enum Theme {
    /// Raw palette: rove-web's default `claude` theme (rove-core/src/theme/claude.json, as prefs-theme.ts maps
    /// it), so the native screens match the page they wrap. Tokens below pick from it.
    private enum Hex {
        static let paperLight: UInt32 = 0xFAF9F5, paperDark: UInt32 = 0x141413
        static let surfaceLight: UInt32 = 0xF0EEE6, surfaceDark: UInt32 = 0x1A1917
        static let insetLight: UInt32 = 0xEAE7DF, insetDark: UInt32 = 0x2B2A27
        static let lineLight: UInt32 = 0xD9D5CC, lineDark: UInt32 = 0x3A3835
        static let inkLight: UInt32 = 0x1A1917, inkDark: UInt32 = 0xEAE7DF
        static let mutedLight: UInt32 = 0x5E5953, mutedDark: UInt32 = 0xA9A39A
        static let accentLight: UInt32 = 0xB5532F, accentDark: UInt32 = 0xCC785C
    }

    private static func dyn(_ light: UInt32, _ dark: UInt32, alpha: CGFloat = 1) -> Color {
        Color(uiColor: UIColor { traits in
            UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light, alpha: alpha)
        })
    }

    /// The one page background per theme: every screen and every sheet body.
    static let paper = dyn(Hex.paperLight, Hex.paperDark)
    /// The one card / input fill per theme.
    static let surface = dyn(Hex.surfaceLight, Hex.surfaceDark)
    /// Read-only wells (code, tails, banners, footers) — never a card.
    static let inset = dyn(Hex.insetLight, Hex.insetDark)
    static let line = dyn(Hex.lineLight, Hex.lineDark)
    static let ink = dyn(Hex.inkLight, Hex.inkDark)
    static let muted = dyn(Hex.mutedLight, Hex.mutedDark)
    static let accent = dyn(Hex.accentLight, Hex.accentDark)
    static let accentSoft = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(hex: Hex.accentDark, alpha: 0.14) : UIColor(hex: Hex.accentLight, alpha: 0.10)
    })
    static let success = dyn(0x2E7C4C, 0x9ACA86)
    /// Failures only — terracotta never means error.
    static let error = dyn(0xAD2F36, 0xEC6F74)
    /// Quota at 75%+ and routine runs that were missed; palette `yellow` (packages/branding colors.ts).
    /// Not an error and not terracotta: it asks for a look, never for action.
    static let warning = dyn(0x8A6220, 0xE8C96B)

    /// The colour a mod widget's layout names (`WIDGET_TONES` in rove-mod-sdk).
    static func tone(_ name: String) -> Color {
        switch name {
        case "accent": accent
        case "muted": muted
        case "success": success
        case "warning": warning
        case "error": error
        default: ink
        }
    }

    /// rove-web's neutral glass (glass.ts) as a solid: inset at 60% over paper (opaque, so the shadow stays outside),
    /// an ink edge at 12%, `--shadow-popover`.
    static let glassFill = dyn(0xF0EEE8, 0x22211F)
    static let glassEdge = dyn(Hex.inkLight, Hex.inkDark, alpha: 0.12)
    static let glassShadow = Color(uiColor: UIColor(hex: 0x000000, alpha: 0.25))

    /// A CSS colour the page reports (`#rrggbb` or `rgb(r, g, b)`); nil for anything else or a transparent one.
    static func css(_ text: String) -> UIColor? {
        let t = text.trimmingCharacters(in: .whitespaces)
        if t.hasPrefix("#"), t.count == 7, let v = UInt32(t.dropFirst(), radix: 16) { return UIColor(hex: v) }
        guard t.hasPrefix("rgb") else { return nil }
        let n = t.split(whereSeparator: { !"0123456789.".contains($0) }).compactMap { Double($0) }
        guard n.count >= 3, n.count == 3 || n[3] > 0 else { return nil }
        return UIColor(red: n[0] / 255, green: n[1] / 255, blue: n[2] / 255, alpha: 1)
    }

    /// A colour the page reported, for SwiftUI.
    static func color(_ ui: UIColor) -> Color { Color(uiColor: ui) }

    /// Whether the page's reported background is light or dark, so native sheets follow the page's own theme.
    static func colorScheme(for ui: UIColor?) -> ColorScheme? {
        guard let ui else { return nil }
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        guard ui.getRed(&r, green: &g, blue: &b, alpha: &a) else { return nil }
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 0.5 ? .dark : .light
    }

    /// The one modal scrim, both themes: espresso ink at a fixed opacity (never the system dim,
    /// which is grey in light, black in dark and varies with the detent).
    static let scrim = Color(uiColor: UIColor(hex: Hex.inkLight, alpha: 0.32))
    /// Soft drop shadow under floating bars and toasts.
    static let shadow = Color(uiColor: UIColor(hex: Hex.inkLight, alpha: 0.08))
    /// Fully opaque fill for alpha masks (only the alpha channel matters).
    static let maskOpaque = Color(uiColor: UIColor(hex: Hex.inkLight))

    /// The terminal is espresso in both themes and shares the dark theme's tokens: in light mode it
    /// reads as an inset espresso panel, not a different black. Engines draw for a dark background
    /// and never learn ours (query replies are filtered).
    enum Terminal {
        static let backgroundUI = UIColor(hex: Hex.paperDark)
        static let foregroundUI = UIColor(hex: Hex.inkDark)
        static let caretUI = UIColor(hex: Hex.accentDark)
        static let background = Color(uiColor: backgroundUI)
        static let foreground = Color(uiColor: foregroundUI)
        /// Controls drawn on the terminal (tools chip, find row): dark inset / line.
        static let control = Color(uiColor: UIColor(hex: Hex.insetDark))
        static let controlLine = Color(uiColor: UIColor(hex: Hex.lineDark))
        /// ANSI 0–15: the claude-theme xterm palette the harness photographs
        /// (rove-harness/src/lib/harness-terminal.ts); color 0 is the terminal background.
        static let ansi: [UInt32] = [
            Hex.paperDark, 0xEC6F74, 0x9ACA86, 0xE8C96B, 0x61AAF2, 0x9B87F5, 0xD4967E, Hex.mutedDark,
            0x6B665F, 0xEC6F74, 0x9ACA86, 0xE8C96B, 0x61AAF2, 0x9B87F5, 0xE0AB96, Hex.inkDark,
        ]
    }

    /// UIKit backdrops that are not themed surfaces (the camera preview).
    static let cameraBackdropUI = UIColor(hex: 0x000000)
    /// Marks and words over the live camera, both themes.
    static let onCamera = Color(uiColor: UIColor(hex: Hex.paperLight))
    /// Behind the web shell while rove-web paints its first frame, so a launch doesn't flash white.
    static let paperUI = UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? Hex.paperDark : Hex.paperLight) }
    /// `ink` for UIKit text (the composer's text view).
    static let inkUI = UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? Hex.inkDark : Hex.inkLight) }
    /// `accent` for UIKit tints (the in-app Safari sheet's controls).
    static let accentUI = UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? Hex.accentDark : Hex.accentLight) }
    /// `muted`, for UIKit.
    static let mutedUI = UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? Hex.mutedDark : Hex.mutedLight) }

    /// The launch animation's wordmark: the logo's ink on light paper, its signal orange on dark (orange on paper
    /// is below contrast). Its ground is `paper`, as LaunchGround in the asset catalog is for the launch screen.
    static let launchMark = dyn(0x0E1116, 0xFF5A1F)

    static let radius: CGFloat = 8
    static let smallRadius: CGFloat = 6

    /// Pinned DESIGN.md sizes scale with Larger Text from that base; capped so fixed-height rows hold.
    static func scaled(_ size: CGFloat, cap: CGFloat = 1.6) -> CGFloat {
        min(UIFontMetrics(forTextStyle: .body).scaledValue(for: size), size * cap)
    }

    static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        dynamic(.monospacedSystemFont(ofSize: size, weight: uiWeight(weight)), size)
    }

    static func face(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        dynamic(.systemFont(ofSize: size, weight: uiWeight(weight)), size)
    }

    /// The pinned size as a Dynamic Type font: it follows the Larger Text setting, up to `scaled`'s cap.
    private static func dynamic(_ font: UIFont, _ size: CGFloat) -> Font {
        Font(UIFontMetrics(forTextStyle: .body).scaledFont(for: font, maximumPointSize: size * 1.6))
    }

    private static func uiWeight(_ weight: Font.Weight) -> UIFont.Weight {
        switch weight {
        case .medium: .medium
        case .semibold: .semibold
        case .bold: .bold
        default: .regular
        }
    }

    static func kicker(_ text: String, color: Color = muted) -> some View {
        Text(text.uppercased())
            .font(mono(11, .medium))
            .tracking(1.2)
            .foregroundStyle(color)
            .lineLimit(1)
    }

    /// Critically damped house spring; fades under Reduce Motion.
    @MainActor
    static var spring: Animation {
        UIAccessibility.isReduceMotionEnabled
            ? .easeOut(duration: 0.15)
            : .spring(response: 0.35, dampingFraction: 1.0)
    }
}

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255,
                  green: CGFloat((hex >> 8) & 0xFF) / 255,
                  blue: CGFloat(hex & 0xFF) / 255,
                  alpha: alpha)
    }
}
