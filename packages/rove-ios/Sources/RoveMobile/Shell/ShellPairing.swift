import SwiftUI

/// The first screen: scan the QR code the computer shows, type its code, paste its link, or look around without one.
struct ShellPairingView: View {
    var model: ShellModel
    /// Set when this is shown over a page: its own sheets are light or dark as that page is.
    var scheme: ColorScheme? = nil
    var onDone: (() -> Void)?
    /// First launch only: the way in without a computer.
    var onDemo: (() -> Void)?
    @State private var sheet: Way?
    /// A QR code that isn't a Rove link: said here once the camera has gone.
    @State private var error: String?

    private enum Way: String, Identifiable {
        case scan, code, link
        var id: String { rawValue }
    }

    private static let privacyPolicy = URL(string: "https://rove.run/privacy")!

    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { room in
                ScrollView {
                    VStack(spacing: 24) {
                        if onDemo != nil { BracketChip(size: 19).padding(.top, 12) }
                        Spacer(minLength: 12)
                        ShellHero(symbol: "laptopcomputer.and.iphone", title: String(localized: "Connect your computer"),
                                  detail: Text("Run `rove --web` on it, then scan the QR code it shows."))
                        Spacer(minLength: 24)
                        if let error { ErrorLine(text: error).accessibilityIdentifier("pairingError") }
                        ways
                    }
                    .padding(.horizontal, 16).padding(.bottom, 16)
                    .frame(minHeight: room.size.height)
                }
                .scrollBounceBehavior(.basedOnSize)
            }
            VStack(spacing: 4) {
                // Shown without a camera too: the scanner says why it can't scan.
                PhoneButton(label: String(localized: "Scan QR code"), primary: true, systemImage: "qrcode.viewfinder",
                            identifier: "scanButton") { show(.scan) }
                Link(destination: Self.privacyPolicy) {
                    Text("Privacy policy").font(Theme.face(13)).foregroundStyle(Theme.muted)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .accessibilityIdentifier("privacyPolicyLink")
            }
            .padding(.horizontal, 16)
        }
        .background(Theme.paper.ignoresSafeArea())
        .sheet(item: $sheet) { way in
            Group {
                switch way {
                case .scan:
                    // Not `quillSheetChrome()`: that reads the native app's `AppModel`, which the shell doesn't have.
                    QRScannerView { code in sheet = nil; scanned(code) }.presentationBackground(Theme.paper)
                case .code: PairCodeSheet(model: model) { sheet = nil; onDone?() }
                case .link: PairLinkSheet(model: model) { sheet = nil; onDone?() }
                }
            }
            .preferredColorScheme(scheme)
        }
    }

    private var ways: some View {
        VStack(spacing: 0) {
            way(String(localized: "Enter a pairing code"), "keyboard", "pairCodeButton") { show(.code) }
            divider
            way(String(localized: "Paste a link"), "link", "pasteLinkButton") { show(.link) }
            if let onDemo {
                divider
                way(String(localized: "Try a demo"), "play.circle", "demoButton", action: onDemo)
            }
        }
        .tile(radius: 14)
    }

    private var divider: some View {
        Rectangle().fill(Theme.line).frame(height: 0.5).padding(.leading, 52)
    }

    private func way(_ label: String, _ symbol: String, _ identifier: String, action: @escaping () -> Void) -> some View {
        Button { Haptic.play(); action() } label: {
            HStack(spacing: 12) {
                Image(systemName: symbol).font(Theme.face(17)).foregroundStyle(Theme.accent).frame(width: 28)
                Text(label).font(Theme.face(17)).foregroundStyle(Theme.ink)
                Spacer()
                Image(systemName: "chevron.right").font(Theme.face(13, .semibold)).foregroundStyle(Theme.muted)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 12).frame(minHeight: 52)
        }
        .buttonStyle(.pressable)
        .accessibilityIdentifier(identifier)
    }

    private func show(_ way: Way) { error = nil; sheet = way }

    private func scanned(_ link: String) {
        do {
            try model.pair(link)
            Haptic.play("success")
            onDone?()
        } catch {
            Haptic.play("warning")
            self.error = error.localizedDescription
        }
    }
}

/// "Paste a link": the field is ready to type in, and iOS's own Paste button fills it without a permission prompt.
private struct PairLinkSheet: View {
    var model: ShellModel
    var onPaired: () -> Void
    @State private var text = ""
    @State private var error: String?
    @FocusState private var typing: Bool

    private var ready: Bool { !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Paste a link").font(Theme.face(20, .semibold)).foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("The link `rove --web` prints in the terminal.").font(Theme.face(15)).foregroundStyle(Theme.muted)
            HStack(spacing: 8) {
                FieldBox {
                    TextField("", text: $text, prompt: Text(verbatim: "http://host:7878/#token=…").foregroundStyle(Theme.muted), axis: .vertical)
                        .keyboardType(.URL)
                        .lineLimit(1...4)
                        .focused($typing)
                        .accessibilityIdentifier("pairingField")
                }
                PasteButton(payloadType: String.self) { found in
                    guard let link = found.first else { return }
                    Task { @MainActor in text = link; pair() }
                }
                .labelStyle(.iconOnly)
                .buttonBorderShape(.roundedRectangle(radius: Theme.radius))
                .tint(Theme.accent)
                .frame(minWidth: 44, minHeight: 44)
            }
            if let error { ErrorLine(text: error).accessibilityIdentifier("pairingError") }
            Spacer(minLength: 0)
            PhoneButton(label: String(localized: "Connect"), primary: true, enabled: ready, identifier: "connectButton") { pair() }
        }
        .padding(20)
        .presentationBackground(Theme.paper)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .onAppear { typing = true }
    }

    private func pair() {
        do {
            try model.pair(text)
            Haptic.play("success")
            onPaired()
        } catch {
            Haptic.play("warning")
            self.error = error.localizedDescription
        }
    }
}
