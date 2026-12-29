import SwiftUI
import Observation

/// The paired computers, newest first; the first is the one on screen. Keychain only: each link is a password.
@MainActor @Observable
final class ShellModel {
    private(set) var computers: [ShellComputer] = []
    @ObservationIgnored private let keychain = KeychainStore(account: "computers")

    var current: ShellComputer? { computers.first }

    init() {
        let args = ProcessInfo.processInfo.arguments
        // Both entries, or a native-app pairing left by an earlier test is carried over below.
        if args.contains("-resetPairing") { keychain.delete(); KeychainStore().delete() }
        computers = keychain.loadData().flatMap { try? JSONDecoder().decode([ShellComputer].self, from: $0) } ?? []
        // A phone paired with the native app keeps its computer (its socket URL is the same host the page lives on).
        if computers.isEmpty, let old = KeychainStore().load(), var c = URLComponents(url: old.endpoint, resolvingAgainstBaseURL: false) {
            c.queryItems = (c.queryItems ?? []) + [URLQueryItem(name: "token", value: old.token)]
            if let s = c.string, let computer = try? ShellLink.parse(s) { use(computer) }
        }
        // UI tests and the simulator, which has no camera: `-pairLink <link>`.
        if let i = args.firstIndex(of: "-pairLink"), i + 1 < args.count { try? pair(args[i + 1]) }
    }

    func pair(_ text: String) throws { use(try ShellLink.parse(text)) }

    /// Pairing the same computer again replaces its link (a rotated token) and brings it to the front.
    func use(_ computer: ShellComputer) {
        computers.removeAll { $0.id == computer.id }
        computers.insert(computer, at: 0)
        save()
    }

    /// The page on screen named its computer: kept for the list, without reloading it.
    func name(_ name: String) {
        guard !name.isEmpty, var c = computers.first, c.name != name else { return }
        c.name = name
        computers[0] = c
        save()
    }

    func forget(_ computer: ShellComputer) {
        computers.removeAll { $0.id == computer.id }
        save()
        ModWidgetSync.forget(computer)
    }

    /// A widget tap: its computer comes on screen, unless it already is.
    func show(widget id: String) {
        guard let kept = ModWidgetStore.load().first(where: { $0.widget.id == id }),
              let owner = computers.first(where: { KeptModWidget.key($0.id) == kept.computer }), owner != current else { return }
        use(owner)
    }

    private func save() {
        if computers.isEmpty { keychain.delete() } else if let d = try? JSONEncoder().encode(computers) { keychain.saveData(d) }
    }
}

struct ShellRoot: View {
    @State private var model = ShellModel()
    @State private var failure: String?
    @State private var reload = 0
    @State private var switching = false
    /// Not kept: a relaunch is back on pairing.
    @State private var demo = false
    /// The page's own background (its `theme-color`), which follows the theme picked in rove-web; paper until it says.
    @State private var page: UIColor?
    /// For the can't-reach screen's details: when the page last loaded, and when this failure began.
    @State private var lastLoaded: Date?
    @State private var failedAt: Date?
    @State private var open: PageOpen?
    @State private var attachSession: AttachSession?
    /// Cold launch only: the dynamic wordmark stays over the shell until it has played and there is something to show.
    @State private var splash = true
    @State private var splashPlayed = false
    @State private var splashTimedOut = false
    @Environment(\.colorScheme) private var system

    /// Light or dark as the page is, for the native screens shown over it; the phone's own until a page says.
    private var scheme: ColorScheme? { Theme.colorScheme(for: page) }

    var body: some View {
        Group {
            if let computer = model.current {
                WebShellView(computer: computer, computers: model.computers, onUse: { model.use($0) }, reloadToken: reload,
                             onFail: { msg in Task { @MainActor in
                                 if failure == nil, msg != nil { failedAt = Date() }
                                 failure = msg
                             } },
                             onSwitch: { switching = true }, onPage: { page = $0 },
                             onLoaded: { lastLoaded = Date() }, onHost: { model.name($0) },
                             open: open, onOpened: { open = nil },
                             onAttach: { attachSession = $0 })
                    .ignoresSafeArea()
                    .overlay {
                        if let failure {
                            UnreachableView(computer: computer, message: failure, failedAt: failedAt, lastLoaded: lastLoaded,
                                            onRetry: { reload += 1 }, onComputers: { switching = true })
                                .environment(\.colorScheme, scheme ?? system)
                                .transition(.opacity)
                        }
                    }
                    .animation(.easeOut(duration: 0.2), value: failure == nil)
                    .sheet(isPresented: $switching) {
                        ComputersSheet(model: model, scheme: scheme) { switching = false }
                    }
            } else if demo {
                VStack(spacing: 0) {
                    if !ProcessInfo.processInfo.arguments.contains("-hideDemoStrip") {
                        DemoStrip(status: String(localized: "Demo · not connected to a computer"),
                                  action: String(localized: "Connect a computer"), fill: pageColor) { demo = false; page = nil }
                    }
                    WebShellView(computer: DemoWeb.computer, reloadToken: 0, onFail: { _ in }, onSwitch: {},
                                 onPage: { page = $0 }, onAttach: { attachSession = $0 })
                        .ignoresSafeArea(edges: [.horizontal, .bottom])
                }
            } else {
                ShellPairingView(model: model, onDone: nil, onDemo: { demo = true })
            }
        }
        .background(pageColor.ignoresSafeArea())
        .sheet(item: $attachSession) { session in
            AttachSheet(session: session) { attachSession = nil }
                .preferredColorScheme(scheme)
        }
        .overlay {
            if splash {
                LaunchSplash(connecting: splashPlayed && !pageUp ? model.current?.display : nil) { splashPlayed = true }
                    .transition(.opacity)
                    .task {
                        try? await Task.sleep(for: .seconds(6))
                        splashTimedOut = true
                    }
            }
        }
        .onChange(of: splashReady, initial: true) { _, ready in
            if ready { withAnimation(.easeOut(duration: 0.35)) { splash = false } }
        }
        .onOpenURL { url in
            if let id = RoveTaskLink.taskId(url) {
                open = .task(id)
            } else if let id = ModWidgetLink.widgetId(url) {
                model.show(widget: id)
                open = .widget(id)
            } else {
                try? model.pair(url.absoluteString)
            }
        }
    }

    /// The page has painted (it reported its colour), it can't be reached, or there is no page yet (pairing).
    /// Past the timeout the page's own loading state takes over.
    private var pageUp: Bool { page != nil || failure != nil || model.current == nil || splashTimedOut }
    private var splashReady: Bool { splash && splashPlayed && pageUp }

    private var pageColor: Color { page.map(Theme.color) ?? Theme.paper }
}
