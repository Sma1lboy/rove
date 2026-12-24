import CryptoKit
import UIKit
import WebKit

/// Draws a computer's `http://localhost` ports over the relay page's `/__port/` iframes, which WKWebView can't fill
/// (no service worker, and an https page may not frame another scheme). `relay-ports.js` reports where each iframe is
/// and carries the requests through the page's own encrypted tunnel.
@MainActor
final class PortFrames: NSObject, WKScriptMessageHandler {
    private weak var page: WKWebView?
    private var frames: [Int: PortFrame] = [:]
    private var store = WKWebsiteDataStore.nonPersistent()
    private weak var sheet: UIViewController?
    /// Requests and sockets are numbered across frames: the page answers by number alone.
    private var last = 0

    /// A page is about to load: the old one's frames go, and what localhost pages store is kept per computer.
    func reset(for computer: ShellComputer) {
        frames.values.forEach { $0.close() }
        frames = [:]
        sheet?.dismiss(animated: false)
        let key = Array(SHA256.hash(data: Data(computer.id.utf8)).prefix(16))
        store = WKWebsiteDataStore(forIdentifier: key.withUnsafeBytes { UUID(uuid: $0.loadUnaligned(as: uuid_t.self)) })
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let say = message.body as? [String: Any] else { return }
        page = message.webView
        if let id = say["frame"] as? Int { place(id, say) }
        else if let job = say["job"] as? Int { frames.values.first { $0.owns(job: job) }?.answer(job, say) }
        else if let sock = say["sock"] as? Int, let payload = say["message"] as? [String: Any] {
            frames.values.first { $0.owns(sock: sock) }?.hear(sock, payload)
        }
    }

    private func place(_ id: Int, _ say: [String: Any]) {
        if let on = say["pick"] as? Bool { frames[id]?.choose(on); return }
        if say["gone"] as? Bool == true { frames.removeValue(forKey: id)?.close(); return }
        guard let page, let src = say["src"] as? String, let target = PortTarget(src: src, port: say["port"] as? Int ?? 0) else { return }
        let frame = frames[id] ?? make(id)
        let side = { (key: String) in (say[key] as? NSNumber)?.doubleValue ?? 0 }
        if frame.web.superview == nil { page.addSubview(frame.web) }
        frame.web.frame = CGRect(x: side("x"), y: side("y"), width: side("width"), height: side("height"))
        frame.show(say["shown"] as? Bool == true)
        frame.open(target)
    }

    private func make(_ id: Int) -> PortFrame {
        let frame = PortFrame(id: id, store: store, next: { [unowned self] in last += 1; return last }) { [weak self] script, args in
            self?.page?.callAsyncJavaScript(script, arguments: args, in: nil, in: .page, completionHandler: nil)
        }
        frames[id] = frame
        return frame
    }

    /// The panel's "open in a new tab": the port on the whole screen, over the page that carries its requests.
    func present(_ url: URL, from web: WKWebView) {
        let src = url.path(percentEncoded: true) + (url.query(percentEncoded: true).map { "?\($0)" } ?? "")
        guard let known = frames.values.compactMap(\.target).first(where: { src.hasPrefix("/__port/\($0.grant)/") }),
              let target = PortTarget(src: src, port: known.port), let root = web.window?.rootViewController else { return }
        let frame = make(0)
        frame.web.allowsBackForwardNavigationGestures = true
        frame.open(target)
        sheet = PortSheet.present(frame.web, title: "localhost:\(target.port)", from: root) { [weak self] in
            self?.frames.removeValue(forKey: 0)?.close()
        }
    }
}

/// A page sheet, not a full-screen cover: that would take the page under it off screen and WebKit would suspend it.
private final class PortSheet: UIViewController {
    private var onClose: () -> Void = {}

    static func present(_ web: WKWebView, title: String, from root: UIViewController, onClose: @escaping () -> Void) -> UIViewController {
        let sheet = PortSheet()
        sheet.onClose = onClose
        sheet.title = title
        sheet.view = web
        sheet.navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak sheet] _ in sheet?.dismiss(animated: true) })
        sheet.navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .refresh, primaryAction: UIAction { [weak web] _ in web?.reload() })
        let nav = UINavigationController(rootViewController: sheet)
        root.present(nav, animated: true)
        return nav
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        onClose()
    }
}

/// `/__port/<grant>/path?query` as rove-web writes it, and the address the page it names runs under here.
struct PortTarget: Equatable {
    static let scheme = "rove-port"
    var grant: String
    var port: Int
    /// Path, query and fragment, as written.
    var path: String

    init?(src: String, port: Int) {
        let parts = src.split(separator: "/", maxSplits: 2, omittingEmptySubsequences: true)
        guard src.hasPrefix("/__port/"), parts.count >= 2, (1...65535).contains(port) else { return nil }
        grant = String(parts[1])
        self.port = port
        path = "/" + (parts.count > 2 ? String(parts[2]) : "")
    }

    var url: URL? { URL(string: "\(Self.scheme)://localhost:\(port)\(path)") }

    /// What the bridge calls an address inside the page; already carrying the grant when the page was given it whole.
    func proxied(_ url: URL) -> String {
        var path = url.path(percentEncoded: true)
        if path.isEmpty { path = "/" }
        let prefix = "/__port/\(grant)"
        return (path.hasPrefix(prefix + "/") ? path : prefix + path) + (url.query(percentEncoded: true).map { "?\($0)" } ?? "")
    }

    /// The same port spelled as `http://localhost:…`, as a link in the page would.
    func own(_ url: URL) -> URL? {
        guard url.scheme == "http", ["localhost", "127.0.0.1", "::1", "[::1]"].contains(url.host() ?? ""), (url.port ?? 80) == port,
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        parts.scheme = Self.scheme
        parts.host = "localhost"
        parts.port = port
        return parts.url
    }
}

/// One localhost page: its web view, and the requests and sockets it has open.
@MainActor
final class PortFrame: NSObject, WKURLSchemeHandler, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let id: Int
    private(set) var web: WKWebView!
    private let next: () -> Int
    private let run: (String, [String: Any]) -> Void
    private(set) var target: PortTarget?
    private var shown = true
    private var jobs: [Int: WKURLSchemeTask] = [:]
    /// The page's number for a socket by ours.
    private var socks: [Int: Int] = [:]

    init(id: Int, store: WKWebsiteDataStore, next: @escaping () -> Int, run: @escaping (String, [String: Any]) -> Void) {
        self.id = id
        self.next = next
        self.run = run
        super.init()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store
        config.allowsInlineMediaPlayback = true
        config.setURLSchemeHandler(self, forURLScheme: PortTarget.scheme)
        config.userContentController.addUserScript(PageScript.portFrame.script(.atDocumentStart))
        config.userContentController.add(self, name: "sock")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsLinkPreview = false
        web.scrollView.scrollsToTop = false
        web.alpha = 0
        #if DEBUG
        web.isInspectable = true
        #endif
    }

    func owns(job: Int) -> Bool { jobs[job] != nil }
    func owns(sock: Int) -> Bool { socks[sock] != nil }

    func open(_ target: PortTarget) {
        guard target != self.target, let url = target.url else { return }
        self.target = target
        web.load(URLRequest(url: url))
    }

    /// The web view's configuration holds this object, so it has to be let go of by hand.
    func close() {
        web.stopLoading()
        jobs.keys.forEach { run("window.__rovePort?.abort(job)", ["job": $0]) }
        socks.keys.forEach { run("window.__rovePort?.send(sock, { type: 'close' })", ["sock": $0]) }
        jobs = [:]
        socks = [:]
        web.configuration.userContentController.removeAllScriptMessageHandlers()
        web.removeFromSuperview()
    }

    // MARK: requests

    func webView(_ web: WKWebView, start task: WKURLSchemeTask) {
        guard let target, let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let job = next()
        jobs[job] = task
        let dropped: Set = ["host", "origin", "connection"]
        let headers = (task.request.allHTTPHeaderFields ?? [:]).filter { !dropped.contains($0.key.lowercased()) }
        run("await window.__rovePort.fetch(job, path, method, headers, body)", [
            "job": job, "path": target.proxied(url), "method": task.request.httpMethod ?? "GET", "headers": headers,
            "body": Self.body(of: task.request)?.base64EncodedString() ?? "",
        ])
    }

    func webView(_ web: WKWebView, stop task: WKURLSchemeTask) {
        // A stopped task must never hear from us again: WebKit throws.
        guard let job = jobs.first(where: { $0.value === task })?.key else { return }
        jobs[job] = nil
        run("window.__rovePort?.abort(job)", ["job": job])
    }

    func answer(_ job: Int, _ say: [String: Any]) {
        guard let task = jobs[job], let url = task.request.url else { return }
        if let status = say["status"] as? Int {
            // The length is the bridge's before its shim went in, and the tunnel has already unpacked the body.
            let dropped: Set = ["content-length", "content-encoding", "transfer-encoding"]
            let headers = (say["headers"] as? [String: String] ?? [:]).filter { !dropped.contains($0.key) }
            guard let head = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
            task.didReceive(head)
        } else if let chunk = say["chunk"] as? String, let data = Data(base64Encoded: chunk) {
            task.didReceive(data)
        } else {
            jobs[job] = nil
            if let error = say["error"] as? String {
                task.didFailWithError(NSError(domain: "run.rove.port", code: 1, userInfo: [NSLocalizedDescriptionKey: error]))
            } else {
                task.didFinish()
            }
        }
    }

    private static func body(of request: URLRequest) -> Data? {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open()
        defer { stream.close() }
        var all = Data(), block = [UInt8](repeating: 0, count: 64 * 1024)
        while case let n = stream.read(&block, maxLength: block.count), n > 0 { all.append(contentsOf: block[..<n]) }
        return all
    }

    // MARK: sockets

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let target, message.frameInfo.isMainFrame, let say = message.body as? [String: Any] else { return }
        if let picked = say["picked"] as? [String: Any] { return run("window.__rovePort.picked(id, found)", ["id": id, "found": picked]) }
        guard let theirs = say["id"] as? Int else { return }
        if let path = say["path"] as? String {
            let sock = next()
            socks[sock] = theirs
            // This frame's own grant, whatever the page asked for.
            run("window.__rovePort.open(sock, grant, path, protocols)",
                ["sock": sock, "grant": target.grant, "path": path, "protocols": say["protocols"] as? [String] ?? []])
        } else if let payload = say["message"] as? [String: Any], let sock = socks.first(where: { $0.value == theirs })?.key {
            run("window.__rovePort.send(sock, message)", ["sock": sock, "message": payload])
        }
    }

    /// Under a sheet or menu of the page's, the iframe keeps a picture of what was there.
    func show(_ shown: Bool) {
        guard shown != self.shown else { return }
        self.shown = shown
        guard !shown, web.alpha > 0, !web.bounds.isEmpty else { return web.isHidden = !shown }
        web.takeSnapshot(with: nil) { [weak self] image, _ in
            guard let self else { return }
            if let jpeg = image?.jpegData(compressionQuality: 0.7) {
                run("window.__rovePort?.still(id, jpeg)", ["id": id, "jpeg": jpeg.base64EncodedString()])
            }
            web.isHidden = !self.shown
        }
    }

    func choose(_ on: Bool) { web.evaluateJavaScript("window.__roveChoose?.(\(on))") }

    func hear(_ sock: Int, _ payload: [String: Any]) {
        guard let theirs = socks[sock] else { return }
        if payload["type"] as? String == "close" { socks[sock] = nil }
        web.callAsyncJavaScript("window.__roveSock?.(id, message)", arguments: ["id": theirs, "message": payload],
                                in: nil, in: .page, completionHandler: nil)
    }

    // MARK: navigation

    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.targetFrame?.isMainFrame ?? true,
              ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        leave(to: url)
    }

    func webView(_ web: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if url.scheme == PortTarget.scheme { web.load(action.request) } else { leave(to: url) }
        }
        return nil
    }

    private func leave(to url: URL) {
        if let own = target?.own(url) { web.load(URLRequest(url: own)) } else { OutsideLink.open(url, from: web) }
    }

    /// Nothing to see until the page has something: a new web view is a white rectangle on a dark panel.
    func webView(_ web: WKWebView, didCommit nav: WKNavigation!) { UIView.animate(withDuration: 0.15) { web.alpha = 1 } }
    func webView(_ web: WKWebView, didFinish nav: WKNavigation!) { loaded() }
    func webView(_ web: WKWebView, didFail nav: WKNavigation!, withError error: Error) { loaded() }
    func webView(_ web: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) { loaded() }
    func webViewWebContentProcessDidTerminate(_ web: WKWebView) { web.reload() }

    /// The iframe's own `load`, which the panel's progress bar waits for.
    private func loaded() { run("window.__rovePort?.loaded(id)", ["id": id]) }
}
