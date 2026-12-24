import WebKit
import XCTest
@testable import RoveMobile

@MainActor
final class PortMarks: XCTestCase {
    private final class Tap: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var ports: PortFrames
        let start = Date()
        var marks: [(String, Double)] = []
        init(_ ports: PortFrames) { self.ports = ports }
        func mark(_ name: String, at ms: Double? = nil) {
            marks.append((name, ms.map { $0 - start.timeIntervalSince1970 * 1000 } ?? Date().timeIntervalSince(start) * 1000))
        }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            if m.name == "mark", let say = m.body as? [Any], let name = say[0] as? String { return mark("js." + name, at: (say[1] as? NSNumber)?.doubleValue) }
            if let say = m.body as? [String: Any] {
                if say["frame"] != nil { mark(say["gone"] == nil ? "msg.frame" : "msg.gone") }
                else if say["status"] != nil { mark("msg.status") } else if say["done"] != nil { mark("msg.done") }
            }
            ports.userContentController(c, didReceive: m)
        }
        func webView(_ w: WKWebView, didStartProvisionalNavigation n: WKNavigation!) { mark("nav.start") }
        func webView(_ w: WKWebView, didCommit n: WKNavigation!) { mark("nav.commit") }
        func webView(_ w: WKWebView, didFinish n: WKNavigation!) { mark("nav.finish") }
        func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { mark("nav.fail") }
        func webViewWebContentProcessDidTerminate(_ w: WKWebView) { mark("nav.died") }
    }

    private func once(_ label: String) async throws {
        let ports = PortFrames()
        let tap = Tap(ports)
        let config = WKWebViewConfiguration()
        config.userContentController.addUserScript(WKUserScript(source: """
            { const mark = (name) => webkit.messageHandlers.mark.postMessage([name, Date.now()])
              window.mark = mark; mark("begin")
              requestAnimationFrame(() => mark("raf1"))
              addEventListener("DOMContentLoaded", () => mark("dom"))
              addEventListener("load", () => { mark("load"); requestAnimationFrame(() => mark("raf.afterLoad")) }) }
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addUserScript(PageScript.relayPorts.script(.atDocumentEnd))
        config.userContentController.add(tap, name: "port")
        config.userContentController.add(tap, name: "mark")
        tap.mark("config")
        let page = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: config)
        page.navigationDelegate = tap
        tap.mark("outer.made")
        let window = UIWindow(frame: page.frame)
        window.addSubview(page)
        window.isHidden = false
        tap.mark("window")
        page.loadHTMLString("""
            <body style="margin:0"><div id="relay-splash"></div><iframe style="position:absolute;left:10px;top:100px;width:300px;height:400px;border:0"></iframe>
            <script>
              globalThis.__roveRelay = { fetchStream: async (path, { onHeaders, onChunk }) => {
                mark("fetch")
                onHeaders(200, { "Content-Type": "text/html" })
                onChunk(new TextEncoder().encode("<title>" + path + "</title>"))
              } }
              addEventListener("load", () => {
                navigator.serviceWorker.controller.postMessage({ type: "rove.proxyRegisterGrant", grant: "g1", port: 5173 }, [])
                document.querySelector("iframe").src = "/__port/g1/hello"
              })
            </script>
            """, baseURL: URL(string: "https://relay.example.com/"))
        tap.mark("load.called")
        var drawn: WKWebView? { page.subviews.compactMap { $0 as? WKWebView }.first }
        var seen = false, gap = 0.0, last = Date()
        while drawn?.title != "/__port/g1/hello", Date().timeIntervalSince(tap.start) < 90 {
            try await Task.sleep(for: .milliseconds(10))
            gap = max(gap, Date().timeIntervalSince(last) * 1000); last = Date()
            if !seen, drawn != nil { seen = true; tap.mark("inner.there") }
        }
        tap.mark(drawn?.title == "/__port/g1/hello" ? "TITLE" : "GAVE-UP")
        let scenes = UIApplication.shared.connectedScenes.map { "\($0.activationState.rawValue)" }.joined(separator: ",")
        let line = tap.marks.sorted { $0.1 < $1.1 }.map { "\($0.0)=\(Int($0.1))" }.joined(separator: " ")
        let text = "\(ProcessInfo.processInfo.environment["ROVE_MARK_LABEL"] ?? "?") \(label) scenes=\(scenes) mainGap=\(Int(gap)) \(line)\n"
        let url = URL(fileURLWithPath: "/tmp/port-marks.txt")
        if let file = try? FileHandle(forWritingTo: url) { file.seekToEndOfFile(); file.write(Data(text.utf8)); try? file.close() }
        else { try Data(text.utf8).write(to: url) }
        page.removeFromSuperview()
    }

    func testMarks() async throws {
        for label in ["cold", "warm1", "warm2"] { try await once(label) }
    }
}
