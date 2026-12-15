import SwiftUI

/// The dynamic wordmark on cold launch: the system launch screen shows the letters (LaunchWordmark on LaunchGround),
/// then the eight bars slide in from the left and stop short of the R. The image spans bars and letters, so the
/// whole mark is centred, not just the word. ShellRoot fades it out once
/// the page has painted. Bars are the designer's dynamic-wordmark trails, in its 608-wide letter units.
struct LaunchSplash: View {
    /// The launch image is the 798-unit dynamic mark with only its letters drawn; letters come out 200 pt wide.
    private static let unit: CGFloat = 200 / 608
    /// Left edge of each bar, rows top to bottom; every bar ends 14 units before the letters.
    private static let starts: [CGFloat] = [84, 28, 118, 0, 56, 102, 16, 72]
    private static let end: CGFloat = 176

    /// Reduce Motion: the bars fade in where they stop instead of sliding.
    private static var still: Bool { UIAccessibility.isReduceMotionEnabled }

    /// Set once the bars have landed and the page still isn't up: the computer being reached.
    var connecting: String?
    var onPlayed: () -> Void
    @State private var bars = false

    var body: some View {
        ZStack {
            Theme.paper
            Image("LaunchWordmark")
                // Below the mark, off its centre line, so the mark never moves when the line appears.
                .overlay(alignment: .bottom) {
                    if let connecting {
                        HStack(spacing: 8) {
                            BrailleSpinner(size: 13, tint: Theme.muted)
                            Text("connecting to \(connecting)").font(Theme.mono(13)).foregroundStyle(Theme.muted)
                                .lineLimit(1).truncationMode(.middle)
                        }
                        .fixedSize()
                        .offset(y: 44)
                        .transition(.opacity)
                    }
                }
                .animation(.easeOut(duration: 0.25), value: connecting == nil)
                .overlay(alignment: .topLeading) {
                    // Explicit: overlay's implicit stack would centre the bars on each other before offsetting them.
                    ZStack(alignment: .topLeading) {
                        ForEach(Self.starts.indices, id: \.self) { row in
                            let width = (Self.end - Self.starts[row]) * Self.unit
                            Rectangle()
                                .fill(Theme.launchMark)
                                .frame(width: width, height: 10 * Self.unit)
                                .offset(x: Self.starts[row] * Self.unit + (bars || Self.still ? 0 : -260),
                                        y: CGFloat(row) * 20 * Self.unit)
                                .opacity(bars ? 1 : 0)
                                .animation(Self.slide(row), value: bars)
                        }
                    }
                }
        }
        // The system launch screen centres on the whole screen, not the safe area; match it or the letters jump.
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(connecting == nil)
        .onAppear {
            bars = true
            // The last bar lands at 0.12 + 7 × 0.055 + 0.95 ≈ 1.46 s; the whole word then holds a beat.
            DispatchQueue.main.asyncAfter(deadline: .now() + (Self.still ? 0.6 : 1.75)) { onPlayed() }
        }
    }

    private static func slide(_ row: Int) -> Animation {
        if still { return .easeOut(duration: 0.2) }
        return .timingCurve(0.2, 0.7, 0.2, 1, duration: row.isMultiple(of: 2) ? 0.7 : 0.95)
            .delay(0.12 + Double(row) * 0.055)
    }
}
