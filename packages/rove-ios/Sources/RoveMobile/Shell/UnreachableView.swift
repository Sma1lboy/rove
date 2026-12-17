import SwiftUI

/// The paired computer doesn't answer. Asks again by itself every few seconds and opens the page once it does.
struct UnreachableView: View {
    var computer: ShellComputer
    var message: String
    var failedAt: Date?
    var lastLoaded: Date?
    var onRetry: () -> Void
    var onComputers: () -> Void
    @State private var open = false
    @State private var copied = false

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 12) {
                    ShellHero(symbol: "wifi.exclamationmark", title: String(localized: "Can't reach \(computer.display)"),
                              detail: Text("Check that `rove --web` is running there and this phone is on the same network."))
                    HStack(spacing: 8) {
                        BrailleSpinner(size: 13, tint: Theme.muted)
                        Text("Trying again…").font(Theme.face(14)).foregroundStyle(Theme.muted)
                    }
                    .frame(minHeight: 44)
                    if open { report.transition(.opacity) }
                }
                .padding(.horizontal, 20).padding(.top, 72).padding(.bottom, 24)
            }
            VStack(spacing: 8) {
                PhoneButton(label: String(localized: "Try again now"), primary: true, identifier: "retryButton", action: onRetry)
                PhoneButton(label: String(localized: "Computers"), identifier: "computersButton", action: onComputers)
                Button { Haptic.play(); withAnimation(Theme.spring) { open.toggle() } } label: {
                    Text(open ? String(localized: "Hide details") : String(localized: "Show details"))
                        .font(Theme.face(14)).foregroundStyle(Theme.muted).frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.pressable)
                .accessibilityIdentifier("failureDetailsButton")
            }
            .padding(.horizontal, 16).padding(.top, 8)
        }
        .background(Theme.paper.ignoresSafeArea())
        .task(id: computer.url) { await waitForAnswer() }
    }

    private var report: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(details).font(Theme.mono(12)).foregroundStyle(Theme.ink).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            PhoneButton(label: copied ? String(localized: "Copied") : String(localized: "Copy details"),
                        compact: true, identifier: "copyDetailsButton") {
                UIPasteboard.general.string = details
                copied = true
            }
        }
        .padding(14)
        .tile(radius: 12)
    }

    /// Any answer will do, an error page included: the page itself says what is wrong from there.
    private func waitForAnswer() async {
        var ask = URLRequest(url: computer.url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 5)
        ask.httpMethod = "HEAD"
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(3))
            if Task.isCancelled { return }
            if (try? await URLSession.shared.data(for: ask)) != nil { return onRetry() }
        }
    }

    /// Copyable for a report. The origin only: the paired link carries the token.
    private var details: String {
        let stamp = { (d: Date?) in d.map { ISO8601DateFormatter().string(from: $0) } }
        return [
            "\(String(localized: "Computer")): \(computer.origin)",
            "\(String(localized: "Error")): \(message)",
            "\(String(localized: "Failed at")): \(stamp(failedAt) ?? "-")",
            "\(String(localized: "Last loaded")): \(stamp(lastLoaded) ?? String(localized: "not since the app opened"))",
        ].joined(separator: "\n")
    }
}

/// The head of a shell screen: a symbol, what this is, and one sentence on what to do.
struct ShellHero: View {
    var symbol: String
    var title: String
    var detail: Text

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 52, weight: .regular))
                .symbolRenderingMode(.hierarchical)
                .foregroundStyle(Theme.accent)
                .frame(height: 72)
                .accessibilityHidden(true)
            Text(title).font(Theme.face(28, .bold)).foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
            detail.font(Theme.face(17)).foregroundStyle(Theme.muted)
        }
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity)
    }
}
