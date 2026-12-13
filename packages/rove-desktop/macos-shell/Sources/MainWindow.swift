import AppKit
import WebKit

final class RoveWebView: WKWebView {
    var lastMouseDown: NSEvent?
    var onDragPaths: (([String]) -> Void)?

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        publishPaths(sender)
        return super.draggingEntered(sender)
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        publishPaths(sender)
        return super.performDragOperation(sender)
    }

    private func publishPaths(_ info: NSDraggingInfo) {
        let urls = info.draggingPasteboard.readObjects(forClasses: [NSURL.self],
                                                       options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        if !urls.isEmpty { onDragPaths?(urls.map(\.path)) }
    }

    override func mouseDown(with event: NSEvent) {
        lastMouseDown = event
        super.mouseDown(with: event)
    }
}

final class MainWindow: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let window: NSWindow
    let web: RoveWebView
    let localOrigin: String
    private(set) var home: URL
    private(set) var remoteOrigin: String?
    var onLoaded: (() -> Void)?
    private var titleWatch: NSKeyValueObservation?
    private var lightsGap: CGFloat?
    private var smoked = false

    init(bridge: Bridge, configure: (WKWebViewConfiguration) -> Void = { _ in }) {
        home = bridge.url
        localOrigin = bridge.origin
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        config.preferences.isElementFullscreenEnabled = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.applicationNameForUserAgent = "RoveNative/\(appVersion)"
        config.userContentController.addUserScript(WKUserScript(
            source: "document.documentElement.dataset.shell = 'mac-inset'",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        configure(config)
        web = RoveWebView(frame: .zero, configuration: config)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        super.init()
        window.title = "Rove"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = paper
        window.minSize = NSSize(width: 900, height: 600)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.center()
        window.setFrameAutosaveName("RoveMain")
        window.contentView = web
        window.delegate = self
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isInspectable = true
        web.setValue(false, forKey: "drawsBackground")
        web.underPageBackgroundColor = paper
        web.onDragPaths = { [weak self] in self?.emit("drop.paths", $0) }
        titleWatch = web.observe(\.title) { [weak self] web, _ in self?.titleChanged(web.title ?? "") }
        web.load(URLRequest(url: home))
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        placeLights()
    }

    var showsLocalPage: Bool { originOf(web.url) == localOrigin }

    func show() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func openRemote(_ url: URL) {
        remoteOrigin = originOf(url)
        log("opening a paired computer through \(remoteOrigin ?? "?")")
        web.load(URLRequest(url: url))
    }

    func goHome() { web.load(URLRequest(url: home)) }

    func emit(_ channel: String, _ payload: Any? = nil) {
        web.callAsyncJavaScript("window.__roveDesktopEmit?.(channel, payload)",
                                arguments: ["channel": channel, "payload": payload ?? NSNull()],
                                in: nil, in: .page, completionHandler: nil)
    }

    func rehome(_ bridge: Bridge) { home = bridge.url }

    private func titleChanged(_ title: String) {
        window.title = title.isEmpty ? "Rove" : title
        var count = 0
        if title.hasPrefix("("), let close = title.firstIndex(of: ")") {
            count = Int(title[title.index(after: title.startIndex)..<close]) ?? 0
        }
        NSApp.dockTile.badgeLabel = count > 0 ? String(count) : nil
    }

    private func markShell() {
        let shell = window.styleMask.contains(.fullScreen) ? "mac-full" : "mac-inset"
        web.evaluateJavaScript("document.documentElement.dataset.shell = '\(shell)'")
    }

    private func placeLights() {
        guard !window.styleMask.contains(.fullScreen),
              let close = window.standardWindowButton(.closeButton),
              let mini = window.standardWindowButton(.miniaturizeButton),
              let zoom = window.standardWindowButton(.zoomButton),
              let container = close.superview?.superview else { return }
        let margin = NSPoint(x: 14, y: 13)
        var frame = container.frame
        frame.size.height = close.frame.height + margin.y * 2
        frame.origin.y = window.frame.height - frame.height
        container.frame = frame
        let gap = lightsGap ?? (mini.frame.minX - close.frame.minX)
        lightsGap = gap
        for (i, button) in [close, mini, zoom].enumerated() {
            button.setFrameOrigin(NSPoint(x: margin.x + CGFloat(i) * gap, y: (frame.height - button.frame.height) / 2))
        }
    }

    func windowDidResize(_ notification: Notification) { placeLights() }
    func windowDidEnterFullScreen(_ notification: Notification) { markShell() }
    func windowDidExitFullScreen(_ notification: Notification) {
        markShell()
        placeLights()
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        window.orderOut(nil)
        return false
    }

    private func allowed(_ url: URL) -> Bool {
        let origin = originOf(url)
        return origin == localOrigin || (origin != nil && origin == remoteOrigin) || url.scheme == "about"
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = action.request.url, action.targetFrame?.isMainFrame == true, !allowed(url) else {
            return decisionHandler(.allow)
        }
        openExternal(url)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, !allowed(url) { openExternal(url) }
        return nil
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = panel.url else { return completionHandler(nil) }
            try? FileManager.default.removeItem(at: url)
            completionHandler(url)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        log("download failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        markShell()
        if showsLocalPage { onLoaded?() }
        smokeTest()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { log("page failed to load: \(error.localizedDescription)") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        log("web content process ended; reloading")
        webView.reload()
    }

    private func smokeTest() {
        guard !smoked, let target = ProcessInfo.processInfo.environment["ROVE_DESKTOP_SMOKE"] else { return }
        smoked = true
        let task = Int(ProcessInfo.processInfo.environment["ROVE_DESKTOP_SMOKE_TASK"] ?? "") ?? 0
        let facts = """
            JSON.stringify({ title: document.title, shell: document.documentElement.dataset.shell,
              rail: document.querySelectorAll("[data-rail-body] button").length,
              canvases: document.querySelectorAll("canvas").length,
              desktop: Object.keys(window.roveDesktop ?? {}), dpr: devicePixelRatio,
              text: (document.body.innerText || "").slice(0, 160) })
            """
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [self] in
            if task > 0 {
                web.evaluateJavaScript("[...document.querySelectorAll('[data-rail-body] button')][\(task - 1)]?.click()")
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + (task > 0 ? 9 : 0)) { [self] in
                let probe = ProcessInfo.processInfo.environment["ROVE_DESKTOP_SMOKE_EVAL"] ?? "null"
                web.callAsyncJavaScript("return [\(facts), await (\(probe))]", arguments: [:], in: nil, in: .page) { [self] out in
                    let value = try? out.get()
                    let result = value.flatMap { try? JSONSerialization.data(withJSONObject: $0) }
                        .flatMap { String(data: $0, encoding: .utf8) } ?? "\(out)"
                    web.takeSnapshot(with: nil) { image, _ in
                        if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?
                            .representation(using: .png, properties: [:]) {
                            try? png.write(to: URL(fileURLWithPath: target))
                        }
                        log("smoke: \(result) badge=\(NSApp.dockTile.badgeLabel ?? "")")
                        log("smoke: wrote \(target)")
                        NSApp.terminate(nil)
                    }
                }
            }
        }
    }
}
