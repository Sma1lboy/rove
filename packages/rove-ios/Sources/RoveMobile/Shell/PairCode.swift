import SwiftUI
import WebKit

/// Pairing by the 8-character code a computer shows (Connectors → Show code), approved on that computer.
/// The claim runs over the relay's encrypted tunnel, which the relay's loader page already speaks and the app
/// already carries (`RelayShell`), so this opens that page's own code form rather than a second implementation.
enum PairCode {
    /// rove-bridge's `DEFAULT_RELAY_SERVER`: where a computer shows its code unless it runs its own relay.
    static let hostedRelay = URL(string: "https://relay.sma1lboy.me")!

    /// The relay to ask: the one the open computer came through, else the hosted one (rove-web's Computers dialog
    /// picks the same way). A computer on its own relay pairs by QR or link first.
    static func relay(for current: ShellComputer?) -> URL {
        guard let current, RelayShell.opens(current.url), let own = URL(string: current.origin) else { return hostedRelay }
        return own
    }

    /// The loader's `openComputer` (rove-web `computers.ts`) as the relay link `ShellLink` parses, with the
    /// computer's name when the claim gave one.
    static func paired(_ body: Any) -> (link: String, name: String?)? {
        guard let d = body as? [String: Any],
              let server = d["server"] as? String, let code = d["code"] as? String, let token = d["token"] as? String,
              !code.isEmpty, !token.isEmpty,
              var link = URLComponents(string: server), ["http", "https"].contains(link.scheme?.lowercased() ?? "") else {
            return nil
        }
        var fragment = URLComponents()
        fragment.queryItems = [URLQueryItem(name: "code", value: code), URLQueryItem(name: "relay", value: server),
                               URLQueryItem(name: "token", value: token)]
        link.path = "/"
        link.percentEncodedFragment = fragment.percentEncodedQuery
        guard let text = link.string else { return nil }
        let name = (d["name"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        return (text, name)
    }

    /// The loader saves an approved computer to its own storage and reloads into it; the last key it writes is the
    /// token, and by then the rest is there. The shell needs the link in the Keychain instead, so it listens here.
    static let report = """
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          set.call(this, key, value);
          if (key !== 'rove.bridge.token') return;
          try {
            const at = JSON.parse(localStorage.getItem('rove.relay'));
            const all = JSON.parse(localStorage.getItem('rove.relay.computers') ?? '[]');
            const name = all.find((c) => c.server === at.server && c.code === at.code)?.name ?? '';
            window.webkit.messageHandlers.paired.postMessage({ server: at.server, code: at.code, token: String(value), name });
          } catch {}
        };
        """

    /// What `report` and the form depend on in the page the app carries; a test holds the bundled page to it.
    static let pageContract = ["rove.bridge.token", "rove.relay", "rove.relay.computers", "relay-pair", "relay-code"]
}

/// The loader's code form. No `shell` channel, so the page shows the form a browser gets instead of leaving
/// pairing to the app; a throwaway store, so it starts unpaired whatever computer the app has open.
struct PairCodeView: UIViewRepresentable {
    var relay: URL
    var onPaired: (Any) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onPaired) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // The computer's approval prompt names the device from this, the same as once it is paired.
        config.applicationNameForUserAgent = WebShellView.userAgentSuffix
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source: WebShellView.viewportScript,
                                                                injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        config.userContentController.addUserScript(WKUserScript(source: PairCode.report,
                                                                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "paired")
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = Theme.paperUI
        web.scrollView.backgroundColor = Theme.paperUI
        web.scrollView.bounces = false
        web.allowsLinkPreview = false
        web.hideFormAccessoryBar()
        var page = URLComponents(url: relay, resolvingAgainstBaseURL: false) ?? URLComponents()
        page.path = "/"
        page.fragment = "pair"
        let url = page.url ?? relay
        if let html = RelayShell.html { web.loadSimulatedRequest(URLRequest(url: url), responseHTML: html) }
        else { web.load(URLRequest(url: url)) }
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) { context.coordinator.onPaired = onPaired }

    final class Coordinator: NSObject, WKScriptMessageHandler {
        var onPaired: (Any) -> Void
        init(_ onPaired: @escaping (Any) -> Void) { self.onPaired = onPaired }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            // Stop the page before its reload opens the computer in this throwaway view.
            if message.frameInfo.isMainFrame { message.webView?.stopLoading(); onPaired(message.body) }
        }
    }
}

/// The sheet the pairing screen opens for "enter a pairing code".
struct PairCodeSheet: View {
    var model: ShellModel
    var onPaired: () -> Void

    var body: some View {
        PairCodeView(relay: PairCode.relay(for: model.current)) { body in
            guard let found = PairCode.paired(body), (try? model.pair(found.link)) != nil else { return }
            if let name = found.name { model.name(name) }
            Haptic.play("success")
            onPaired()
        }
        .ignoresSafeArea(.container, edges: .bottom)
        .presentationBackground(Theme.paper)
        .presentationDragIndicator(.visible)
        .accessibilityIdentifier("pairCodeSheet")
    }
}
