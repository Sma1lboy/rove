import SwiftUI
import UIKit

/// `[ rove ]` — terracotta brackets, ink word, mono bold.
struct BracketChip: View {
    var size: CGFloat = 17

    var body: some View {
        HStack(spacing: 0) {
            Text("[").foregroundStyle(Theme.accent)
            Text(verbatim: " rove ").foregroundStyle(Theme.ink)
            Text("]").foregroundStyle(Theme.accent)
        }
        .font(Theme.mono(size, .bold))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: "rove"))
    }
}

/// Scale 0.97 on touch-down, critically damped; a dim under Reduce Motion.
struct PressableButtonStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1.0)
            .opacity(configuration.isPressed && reduceMotion ? 0.7 : 1.0)
            .animation(
                reduceMotion ? .easeOut(duration: 0.15) : .spring(response: 0.25, dampingFraction: 1.0),
                value: configuration.isPressed
            )
    }
}

extension ButtonStyle where Self == PressableButtonStyle {
    static var pressable: PressableButtonStyle { PressableButtonStyle() }
}

/// The TUI's braille spinner at 12.5 fps; static under Reduce Motion.
struct BrailleSpinner: View {
    var size: CGFloat = 11
    var tint: Color = Theme.accent

    private static let frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]
    @State private var frame = 0

    var body: some View {
        Text(Self.frames[frame])
            .font(Theme.mono(size, .semibold))
            .foregroundStyle(tint)
            .accessibilityHidden(true)
            .task {
                guard !UIAccessibility.isReduceMotionEnabled else { return }
                while !Task.isCancelled {
                    try? await Task.sleep(for: .milliseconds(80))
                    frame = (frame + 1) % Self.frames.count
                }
            }
    }
}

extension View {
    /// Surface fill + hairline border, continuous corners — cards and idle buttons.
    func tile(_ fill: Color = Theme.surface, radius: CGFloat = Theme.radius, border: Color = Theme.line) -> some View {
        background(fill, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(border))
    }

    /// A choose-one tile: accent wash and border when selected, plain tile otherwise.
    func selectableTile(_ on: Bool) -> some View {
        tile(on ? Theme.accentSoft : Theme.surface, border: on ? Theme.accent : Theme.line)
            .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// Mono label on a surface tile — the idle-button grammar.
struct TileLabel: View {
    var text: String
    var tint: Color = Theme.ink
    var size: CGFloat = 13

    var body: some View {
        Text(text)
            .font(Theme.mono(size, .medium))
            .foregroundStyle(tint)
            .lineLimit(1)
            .padding(.horizontal, 12)
            .frame(minHeight: 36)
            .tile()
    }
}

/// Mono text field on a surface tile. At least 44 pt: an empty TextField lays out a taller line until it is
/// first edited, so without the floor the box (and everything under it) shrinks 3 pt on first focus.
struct FieldBox<Field: View>: View {
    @ViewBuilder var field: Field

    var body: some View {
        field
            .font(Theme.mono(14))
            .foregroundStyle(Theme.ink)
            .tint(Theme.accent)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .padding(.horizontal, 12).padding(.vertical, 11)
            .frame(minHeight: 44)
            .tile()
    }
}

/// Screen header that replaces the system navigation bar (no glass): optional back chevron,
/// a leading title block, trailing controls. Solid paper so nothing scrolls through it.
struct ScreenHeader<Title: View, Trailing: View>: View {
    var back: (() -> Void)?
    @ViewBuilder var title: Title
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            if let back {
                Button(action: back) {
                    Image(systemName: "chevron.left")
                        .font(Theme.face(17, .semibold))
                        .foregroundStyle(Theme.ink)
                        .frame(width: 36, height: 36)
                }
                .buttonStyle(.pressable)
                .accessibilityLabel("Back")
                .accessibilityIdentifier("backButton")
            }
            title.frame(maxWidth: .infinity, alignment: .leading)
            trailing
        }
        .padding(.horizontal, back == nil ? 20 : 10)
        .padding(.trailing, back == nil ? 0 : 10)
        .frame(minHeight: 52)
        .background(Theme.paper)
    }
}

/// Header icon button: SF Symbol in muted ink, 36pt hit area.
struct HeaderIcon: View {
    var systemName: String
    var tint: Color = Theme.muted

    var body: some View {
        Image(systemName: systemName)
            .font(Theme.face(17))
            .foregroundStyle(tint)
            .frame(width: 36, height: 36)
    }
}

extension TaskGroup {
    /// The derived-group id, verbatim — the same words `rove api context` prints.
    var tag: String { rawValue }

    /// Accent only for what needs a person; error red is never a group colour.
    var tone: Color {
        switch self {
        case .waitingOnYou: Theme.accent
        case .landing: Theme.success
        case .readyForReview, .working: Theme.ink
        case .idle, .unknown: Theme.muted
        }
    }
}

/// Mono status tag; `working` breathes with the braille spinner. `unknown` (no engine signal yet)
/// draws nothing, as in the TUI.
struct StatusTag: View {
    var group: TaskGroup

    var body: some View {
        if group != .unknown {
            HStack(spacing: 4) {
                if group == .working { BrailleSpinner(size: 11, tint: Theme.accent) }
                Text(group.tag)
                    .font(Theme.mono(11, group == .waitingOnYou ? .bold : .medium))
                    .foregroundStyle(group.tone)
                    .lineLimit(1)
                    .fixedSize()
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("status-\(group.tag)")
        }
    }
}

/// Hidden navigation bars disable the edge swipe; keep it whenever there is somewhere to go back to.
extension UINavigationController: @retroactive UIGestureRecognizerDelegate {
    override open func viewDidLoad() {
        super.viewDidLoad()
        interactivePopGestureRecognizer?.delegate = self
    }

    public func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        viewControllers.count > 1
    }
}
