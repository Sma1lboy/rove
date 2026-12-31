import CryptoKit
import SwiftUI
import WebKit

/// The page opens what a widget tap named, by the event it listens for.
struct PageOpen: Equatable {
    var event: String
    var id: String

    static func task(_ id: String) -> PageOpen { PageOpen(event: "rove-open-task", id: id) }
    static func widget(_ id: String) -> PageOpen { PageOpen(event: "rove-open-widget", id: id) }
}

/// rove-web, full screen. The page owns layout, safe areas (`viewport-fit=cover` + `env(safe-area-inset-*)`), the
/// soft keyboard (`viewport.ts`) and its own back swipe; this view only keeps WebKit's browser habits out of the way.
struct WebShellView: UIViewRepresentable {
    var computer: ShellComputer
    /// Every paired computer, for a link that names one, and what brings that one on screen.
    var computers: [ShellComputer] = []
    var onUse: (ShellComputer) -> Void = { _ in }
    /// Bumped to reload the page (retry after a failed load).
    var reloadToken: Int
    var onFail: (String?) -> Void
    var onSwitch: () -> Void
    /// The page's background, on load and whenever its theme changes; the shell paints its own edges with it.
    var onPage: (UIColor) -> Void = { _ in }
    /// The page finished loading: the can't-reach screen's details say when that last happened.
    var onLoaded: () -> Void = {}
    /// The page's computer, by the name its bridge gives (`host:<name>` on the shell channel).
    var onHost: (String) -> Void = { _ in }
    /// What a widget tap named, opened once the page has its task list.
    var open: PageOpen?
    var onOpened: () -> Void = {}
    /// Native attachment sheet request from `native-attach.ts` (`window.webkit.messageHandlers.attach`).
    var onAttach: (AttachSession) -> Void = { _ in }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = Self.userAgentSuffix
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        // Pinch and double-tap zoom belong to a browser, not an app; the page fits the screen already.
        // `viewport-fit=cover` because this view runs edge to edge and never insets its scroll view: without it
        // (the relay's loader page had none) WebKit reports every `env(safe-area-inset-*)` as 0.
        config.userContentController.addUserScript(WKUserScript(source: Self.viewportScript,
                                                                injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        // rove-web keeps `<meta name="theme-color">` on its background (prefs-apply.ts); report it and every change.
        config.userContentController.addUserScript(WKUserScript(source: """
            const post = () => {
              const m = document.querySelector('meta[name=theme-color]');
              if (m) window.webkit.messageHandlers.page.postMessage(m.content);
            };
            new MutationObserver(post).observe(document.head, { subtree: true, childList: true, attributes: true });
            post();
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "page")
        config.setURLSchemeHandler(DemoSchemeHandler(), forURLScheme: DemoWeb.scheme)
        // rove-web's `haptic.ts`: a press in the page is felt like one on a native control.
        config.userContentController.add(context.coordinator, name: "haptic")
        // The relay loader's "switch computer" on a failed connect (`relay-shell.ts`): this shell's computers sheet.
        config.userContentController.add(context.coordinator, name: "shell")
        // Composer attachment button (`native-attach.ts`): opens the native sheet with recent photos, camera and files.
        config.userContentController.add(context.coordinator, name: "attach")
        // A LAN `http://` page is no secure context, so WebKit leaves out the clipboard, the microphone and worklets.
        config.userContentController.addUserScript(PageScript.lan.script(.atDocumentStart))
        config.userContentController.addScriptMessageHandler(context.coordinator.abilities, contentWorld: .page, name: "ability")
        // A PDF in the page, which WebKit leaves blank in an iframe.
        config.userContentController.addUserScript(PageScript.blobs.script(.atDocumentStart))
        config.userContentController.addUserScript(PageScript.frames.script(.atDocumentStart))
        config.userContentController.addUserScript(PageScript.pdf.script(.atDocumentStart))
        config.userContentController.add(context.coordinator.pdfs, name: "pdf")
        config.userContentController.addUserScript(PageScript.pictures.script(.atDocumentStart))
        config.userContentController.add(context.coordinator.picture, name: "picture")
        // The computer's localhost ports in the Browser panel, when the page came through the relay (`offer`).
        config.userContentController.addUserScript(PageScript.relayPorts.script(.atDocumentEnd))
        // Recordings that play while they load, when the page came through the relay.
        config.setURLSchemeHandler(context.coordinator.media, forURLScheme: MediaFeed.scheme)
        config.userContentController.addUserScript(PageScript.media.script(.atDocumentEnd))
        config.userContentController.add(context.coordinator.media, name: "media")
        config.userContentController.add(context.coordinator, name: "clipboard")
        // The widgets this computer's mods draw (rove-web `widget-feed.ts`). The page shows its Widgets settings only
        // where this channel exists, so the demo, which has no computer to keep them current, goes without.
        if computer.url.scheme != DemoWeb.scheme { config.userContentController.add(context.coordinator, name: "widgets") }
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = true
        web.scrollView.scrollsToTop = false
        let top = StatusBarTap(frame: .zero)
        top.delegate = context.coordinator
        web.insertSubview(top, at: 0)
        context.coordinator.picture.attach(to: web)
        web.isOpaque = false
        web.backgroundColor = Theme.paperUI
        web.scrollView.backgroundColor = Theme.paperUI
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.hideFormAccessoryBar()
        #if DEBUG
        web.isInspectable = true
        #endif
        // A hidden way back to the native computer list from inside the page: two fingers, held.
        let hold = UILongPressGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.held(_:)))
        hold.numberOfTouchesRequired = 2
        hold.minimumPressDuration = 0.8
        hold.cancelsTouchesInView = false
        hold.delegate = context.coordinator
        web.addGestureRecognizer(hold)
        context.coordinator.load(web)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        let c = context.coordinator
        // By link, not by value: the computer learning its name must not reload the page.
        let changed = c.parent.computer.url != computer.url || c.parent.reloadToken != reloadToken
        if c.parent.computer.url != computer.url { c.failingSince = nil }
        c.parent = self
        if changed { c.load(web) } else { c.openPending(web) }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate,
        UIGestureRecognizerDelegate, UIScrollViewDelegate {
        var parent: WebShellView
        /// When loads began failing; cleared by a load that lands. Back from the background the network often
        /// isn't up for the first load, so failures shorter than `failGrace` retry quietly instead of showing.
        var failingSince: Date?
        private static let failGrace: TimeInterval = 8
        /// Where each running download lands, for the share sheet once it finishes.
        private var saving: [WKDownload: URL] = [:]
        /// The page has reported its sessions, so it is listening for what `PageOpen` sends.
        private var listening = false
        /// The page on screen belongs to `parent.computer`: false from a switch until the new page replaces the old,
        /// which may still be talking.
        private var committed = false
        /// The query of a tapped space's address, for the load it causes.
        private var landing: String?
        let abilities = PageAbilities()
        let ports = PortFrames()
        let media = MediaFeed()
        let pdfs = PdfFrames()
        let picture = HeldPicture()

        init(_ parent: WebShellView) { self.parent = parent }

        func load(_ web: WKWebView) {
            parent.onFail(nil)
            committed = false
            dropPageState()
            // Always the paired link, fragment included: rove-web re-reads the token from it, so a page whose
            // storage was cleared signs back in without the user re-pairing.
            let url = parent.computer.url.with(query: landing)
            landing = nil
            web.configuration.userContentController.offer(ports, on: url)
            // A relay link opens the loader built into the app, at the relay's own address (same storage and
            // permissions as before); the relay then only carries the tunnel. A retry's reload fetches the relay's.
            if RelayShell.opens(url), let html = RelayShell.html {
                web.loadSimulatedRequest(URLRequest(url: url), responseHTML: html)
            } else {
                web.load(URLRequest(url: url))
            }
        }

        private func dropPageState() {
            listening = false
            abilities.stop()
            ports.reset(for: parent.computer)
            pdfs.reset()
            picture.reset()
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "attach" {
                guard let req = AttachRequest.parse(message.body) else { return }
                weak var web = message.webView
                parent.onAttach(AttachSession(request: req) { outcome in
                    Task { @MainActor in
                        guard let web else { return }
                        switch outcome {
                        case .picked(let files):
                            web.callAsyncJavaScript(
                                "window.__roveAttach?.deliver(id, files)",
                                arguments: ["id": req.id, "files": files.map(\.jsObject)],
                                in: nil, in: .page, completionHandler: nil
                            )
                        case .failed(let reason):
                            web.callAsyncJavaScript(
                                "window.__roveAttach?.fail(id, reason)",
                                arguments: ["id": req.id, "reason": reason],
                                in: nil, in: .page, completionHandler: nil
                            )
                        case .cancelled:
                            web.callAsyncJavaScript(
                                "window.__roveAttach?.cancel(id)",
                                arguments: ["id": req.id],
                                in: nil, in: .page, completionHandler: nil
                            )
                        }
                    }
                })
                return
            }
            guard let body = message.body as? String else { return }
            if message.name == "page" {
                guard let color = Theme.css(body) else { return }
                message.webView?.underPageBackgroundColor = color
                message.webView?.scrollView.backgroundColor = color
                parent.onPage(color)
            } else if message.name == "clipboard" {
                // Only the page itself: the browser panel's frames are other people's sites.
                if message.frameInfo.isMainFrame { UIPasteboard.general.string = body }
            } else if message.name == "widgets" {
                // Only the page itself, as above.
                if committed, message.frameInfo.isMainFrame { ModWidgetSync.report(body, from: parent.computer) }
            } else if message.name == "shell" {
                if body == "computers" { parent.onSwitch() }
                else if body.hasPrefix("host:") { parent.onHost(String(body.dropFirst(5))) }
                else if body.hasPrefix("sessions:") {
                    WidgetSync.shared.report(String(body.dropFirst(9)))
                    listening = true
                    if let web = message.webView { openPending(web) }
                }
            } else {
                Haptic.play(body)
            }
        }

        func openPending(_ web: WKWebView) {
            guard listening, let open = parent.open else { return }
            parent.onOpened()
            web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent(event, { detail: id }))",
                                   arguments: ["event": open.event, "id": open.id], in: nil, in: .page, completionHandler: nil)
        }

        private func sameOrigin(_ url: URL) -> Bool {
            ShellComputer(url: url, name: nil).origin == parent.computer.origin
        }

        /// Through the relay a localhost port is drawn by `PortFrames`; the relay itself has nothing at this address.
        private func isPort(_ url: URL) -> Bool {
            RelayShell.opens(parent.computer.url) && sameOrigin(url) && url.path().hasPrefix("/__port/")
        }

        func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.allow) }
            // `<a download>` (the Chat pane's export): a web view saves nothing on its own; the share sheet does.
            if action.shouldPerformDownload { return decisionHandler(.download) }
            // Subframes (the preview / browser panel) load whatever they load; only the page itself stays home.
            let mainFrame = action.targetFrame?.isMainFrame ?? true
            if !mainFrame, isPort(url) { return decisionHandler(.cancel) }
            if mainFrame, ["http", "https"].contains(url.scheme?.lowercased() ?? ""), !sameOrigin(url) {
                OutsideLink.open(url, from: web)
                return decisionHandler(.cancel)
            }
            if mainFrame, action.navigationType == .linkActivated, HomeLink(url) != nil {
                follow(action.request, from: web)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        func webView(_ web: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
            download.delegate = self
        }

        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                      completionHandler: @escaping (URL?) -> Void) {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let file = dir.appendingPathComponent(suggestedFilename)
            saving[download] = file
            completionHandler(file)
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            saving[download] = nil
        }

        func downloadDidFinish(_ download: WKDownload) {
            guard let file = saving.removeValue(forKey: download), let web = download.webView else { return }
            web.share(file)
        }

        /// A tap on the status bar. The page itself never scrolls; its lists do, and so do the native views over it.
        func scrollViewShouldScrollToTop(_ scroll: UIScrollView) -> Bool {
            guard let web = scroll.superview as? WKWebView else { return false }
            if let over = web.subviews.last(where: { $0 !== scroll && $0 !== web.scrollView && !$0.isHidden && $0.alpha > 0 })?.firstScroller {
                over.toTop(animated: true)
            } else {
                web.callAsyncJavaScript(PageScript.toTop.source, arguments: [:], in: nil, in: .page, completionHandler: nil)
            }
            return false
        }

        /// A held link; `HeldPicture` has the menu of a held picture.
        func webView(_ web: WKWebView, contextMenuConfigurationForElement element: WKContextMenuElementInfo,
                     completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
            guard let url = element.linkURL else { return completionHandler(nil) }
            // The page's own files (`blob:`) mean nothing outside it.
            guard ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return completionHandler(UIContextMenuConfiguration()) }
            completionHandler(UIContextMenuConfiguration(actionProvider: { [weak self, weak web] _ in
                UIMenu(title: url.absoluteString, children: [
                    UIAction(title: String(localized: "Open"), image: UIImage(systemName: "safari")) { _ in
                        if let web { self?.openHeld(url, from: web) }
                    },
                    UIAction(title: String(localized: "Copy Link"), image: UIImage(systemName: "doc.on.doc")) { _ in
                        UIPasteboard.general.url = url
                    },
                    UIAction(title: String(localized: "Share…"), image: UIImage(systemName: "square.and.arrow.up")) { _ in
                        web?.share(url)
                    },
                ])
            }))
        }

        /// A localhost link means the computer's port, which only the page can reach: it gets the tap it would have had.
        /// One that left the page meanwhile opens nothing, since the phone's own localhost is never what it meant.
        func openHeld(_ url: URL, from web: WKWebView) {
            guard url.isLoopback else { return follow(URLRequest(url: url), from: web) }
            web.callAsyncJavaScript("[...document.links].find((a) => a.href === href)?.click()",
                                    arguments: ["href": url.absoluteString], in: nil, in: .page, completionHandler: nil)
        }

        /// `window.open` / `target=_blank`: the page's own origin loads here, anything else opens as an `OutsideLink`.
        func webView(_ web: WKWebView, createWebViewWith config: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            follow(action.request, from: web)
            return nil
        }

        private func follow(_ request: URLRequest, from web: WKWebView) {
            guard let url = request.url else { return }
            // A blob the page made has nowhere to open outside the page: a PDF opens in the system's reader, anything
            // else is offered as a file.
            if url.scheme == "blob" {
                if !pdfs.read(url, from: web) { web.startDownload(using: request) { $0.delegate = self } }
            } else if isPort(url) {
                ports.present(url, from: web)
            } else if sameOrigin(url) { visit(url, request, from: web) } else { OutsideLink.open(url, from: web) }
        }

        /// A link to Rove itself. Someone's shared session or space comes with its own credential, which this page
        /// would drop or sign in with: it opens over the app, in Safari's own storage. A space's address opens here,
        /// on the computer it names.
        private func visit(_ url: URL, _ request: URLRequest, from web: WKWebView) {
            switch HomeLink(url) {
            case .shared: OutsideLink.open(url, from: web)
            case .space(let on):
                guard let owner = parent.computers.first(where: { $0.linkId == on }) else { web.load(request); return }
                landing = url.query(percentEncoded: true)
                if owner.url == parent.computer.url { load(web) } else { parent.onUse(owner) }
            case nil: web.load(request)
            }
        }

        /// Hold-to-talk: the page's own origin gets the mic; iOS still asks the user once (NSMicrophoneUsageDescription).
        func webView(_ web: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            let home = parent.computer.url
            let mine = origin.host == home.host && origin.protocol == home.scheme
            decisionHandler(mine && type == .microphone ? .grant : .prompt)
        }

        func webView(_ web: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) {
            guard (error as NSError).code != NSURLErrorCancelled else { return }
            let since = failingSince ?? Date()
            failingSince = since
            if Date().timeIntervalSince(since) >= Self.failGrace { return parent.onFail(error.localizedDescription) }
            let url = parent.computer.url
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak web] in
                if let web, self.parent.computer.url == url { web.load(URLRequest(url: url)) }
            }
        }

        func webView(_ web: WKWebView, didCommit nav: WKNavigation!) {
            dropPageState()
            committed = true
        }

        func webView(_ web: WKWebView, didFinish nav: WKNavigation!) {
            failingSince = nil
            parent.onLoaded()
        }

        func webViewWebContentProcessDidTerminate(_ web: WKWebView) { load(web) }

        @objc func held(_ g: UILongPressGestureRecognizer) {
            if g.state == .began { parent.onSwitch() }
        }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            true
        }
    }
}

/// Lies under the page to be told of a tap on the status bar: iOS tells one scroll view, and only one that is not at
/// its top, which the page's own never leaves.
final class StatusBarTap: UIScrollView {
    override init(frame: CGRect) {
        super.init(frame: frame)
        autoresizingMask = [.flexibleWidth, .flexibleHeight]
        contentInsetAdjustmentBehavior = .never
        accessibilityElementsHidden = true
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        contentSize = CGSize(width: bounds.width, height: bounds.height + 1)
        contentOffset.y = 1
    }
}

extension UIView {
    var firstScroller: UIScrollView? {
        if let own = self as? UIScrollView { return own }
        for view in subviews { if let found = view.firstScroller { return found } }
        return nil
    }
}

extension UIScrollView {
    func toTop(animated: Bool) {
        setContentOffset(CGPoint(x: contentOffset.x, y: -adjustedContentInset.top), animated: animated)
    }
}

extension WKWebView {
    /// WebKit's ^ ∨ ✓ form bar sits between the page's key row and the keyboard; a content-view subclass returns nil.
    func hideFormAccessoryBar() {
        guard let content = scrollView.subviews.first(where: { "\(type(of: $0))".hasPrefix("WKContent") }),
              let base = object_getClass(content) else { return }
        let name = NSStringFromClass(base) + "_RoveNoBar"
        var bare: AnyClass? = NSClassFromString(name)
        if bare == nil, let made = objc_allocateClassPair(base, name, 0) {
            let none: @convention(block) (AnyObject) -> UIView? = { _ in nil }
            class_addMethod(made, #selector(getter: UIResponder.inputAccessoryView),
                            imp_implementationWithBlock(none), "@@:")
            objc_registerClassPair(made)
            bare = made
        }
        if let bare { object_setClass(content, bare) }
    }
}

extension WebShellView {
    static let viewportScript = """
        const m = document.querySelector('meta[name=viewport]');
        if (m) m.content += ', viewport-fit=cover, maximum-scale=1, user-scalable=no';
        """

    /// Appended to the page's user agent, so the bridge's paired-phones list can name this phone and know it again
    /// on a re-pair (`roveAppOf` in rove-bridge's protocol.ts): `RoveApp/<build> (<model id>; <device id>; <iOS>)`.
    /// `UIDevice.name` is only "iPhone" without an entitlement, so the model id stands in for it; the iOS version is
    /// here because WebKit's own part stops at 18.x on iOS 26.
    static let userAgentSuffix: String = {
        let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        return "Mobile/15E148 RoveApp/\(build) (\(modelId); \(deviceId); \(UIDevice.current.systemVersion))"
    }()

    /// "iPhone17,3"; on the simulator, the model it simulates.
    private static var modelId: String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        var info = utsname()
        uname(&info)
        return withUnsafeBytes(of: info.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    /// 8 hex characters of a hash of `identifierForVendor`: stable for this install's vendor, not the raw id.
    private static var deviceId: String {
        let vendor = UIDevice.current.identifierForVendor?.uuidString ?? "unknown"
        return SHA256.hash(data: Data(vendor.utf8)).prefix(4).map { String(format: "%02x", $0) }.joined()
    }
}

/// The relay's loader page (`rove-web/dist/relay/index.html`), copied into the app by `scripts/build-demo-web.sh`.
enum RelayShell {
    static let html: String? = Bundle.main.url(forResource: "relay-shell", withExtension: "html", subdirectory: "DemoWeb")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
        .map(playing)

    /// The page's own policy lets a player load only what the page holds; in the app it may also ask `MediaFeed`.
    static func playing(_ html: String) -> String {
        html.replacingOccurrences(of: "media-src ", with: "media-src \(MediaFeed.scheme): ")
    }

    /// A relay pairing: `#code=…` in the fragment (`ShellLink`).
    static func opens(_ url: URL) -> Bool {
        URLComponents(string: "?" + (url.fragment ?? ""))?.queryItems?.contains { $0.name == "code" } ?? false
    }
}
