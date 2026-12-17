import WebKit
import XCTest
@testable import RoveMobile

@MainActor
final class PageAbilitiesTests: XCTestCase {
    func testMicrophoneSamplesBecome16BitAndClip() {
        let pcm = PageMic.pcm16([0, 0.5, -1, 4])
        XCTAssertEqual(pcm.withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }, [0, 16383, -32767, 32767])
    }

    func testPastedImageKeepsItsOwnBytes() {
        let board = UIPasteboard.withUniqueName()
        XCTAssertNil(PageAbilities.pasted(from: board))
        let jpeg = Data([0xFF, 0xD8, 0xFF])
        board.setData(jpeg, forPasteboardType: "public.jpeg")
        XCTAssertEqual(PageAbilities.pasted(from: board), ["type": "image/jpeg", "data": jpeg.base64EncodedString()])
    }

    func testPortAddressesStayInTheirOwnGrant() throws {
        let target = try XCTUnwrap(PortTarget(src: "/__port/g1/app/?q=1#top", port: 5173))
        XCTAssertEqual(target.url?.absoluteString, "rove-port://localhost:5173/app/?q=1#top")
        XCTAssertEqual(target.proxied(try XCTUnwrap(URL(string: "rove-port://localhost:5173/a%20b.js?v=2"))), "/__port/g1/a%20b.js?v=2")
        XCTAssertEqual(target.proxied(try XCTUnwrap(URL(string: "rove-port://localhost:5173/__port/g2/secret"))), "/__port/g1/__port/g2/secret")
        XCTAssertEqual(target.own(try XCTUnwrap(URL(string: "http://127.0.0.1:5173/two")))?.absoluteString, "rove-port://localhost:5173/two")
        XCTAssertNil(target.own(try XCTUnwrap(URL(string: "http://localhost:8080/"))))
        XCTAssertNil(PortTarget(src: "https://example.com/", port: 5173))
        XCTAssertNil(PortTarget(src: "/__port/g1/", port: 0))
    }

    /// The whole way round: rove-web's grant and iframe, the native view over it, and its request back through the page.
    func testALocalhostPortIsDrawnOverItsFrame() async throws {
        let ports = PortFrames()
        let config = WKWebViewConfiguration()
        config.userContentController.addUserScript(PageScript.relayPorts.script(.atDocumentEnd))
        config.userContentController.add(ports, name: "port")
        let page = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: config)
        let window = UIWindow(frame: page.frame)
        window.addSubview(page)
        window.isHidden = false
        page.loadHTMLString("""
            <body style="margin:0"><div id="relay-splash"></div><iframe style="position:absolute;left:10px;top:100px;width:300px;height:400px;border:0"></iframe>
            <script>
              globalThis.__roveRelay = { fetchStream: async (path, { onHeaders, onChunk }) => {
                onHeaders(200, { "Content-Type": "text/html" })
                onChunk(new TextEncoder().encode("<title>" + path + "</title>"))
              } }
              addEventListener("load", () => {
                navigator.serviceWorker.controller.postMessage({ type: "rove.proxyRegisterGrant", grant: "g1", port: 5173 }, [])
                document.querySelector("iframe").src = "/__port/g1/hello"
              })
            </script>
            """, baseURL: URL(string: "https://relay.example.com/"))
        var drawn: WKWebView? { page.subviews.compactMap { $0 as? WKWebView }.first }
        for _ in 0..<100 where drawn?.title != "/__port/g1/hello" { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(drawn?.title, "/__port/g1/hello")
        XCTAssertEqual(drawn?.frame, CGRect(x: 10, y: 100, width: 300, height: 400))
        _ = try await page.evaluateJavaScript("document.querySelector('iframe').remove()")
        for _ in 0..<50 where drawn != nil { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertNil(drawn)
    }
}
