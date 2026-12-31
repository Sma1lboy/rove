import WebKit
import XCTest
@testable import RoveMobile

@MainActor
final class PageAbilitiesTests: XCTestCase {
    /// A page out of a window neither draws nor scrolls, so the window has to outlive `shown`.
    private var window: UIWindow?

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
        let page = portPage(ports)
        var drawn: WKWebView? { page.subviews.compactMap { $0 as? WKWebView }.first }
        for _ in 0..<100 where drawn?.title != "/__port/g1/hello" { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(drawn?.title, "/__port/g1/hello")
        XCTAssertEqual(drawn?.frame, CGRect(x: 10, y: 100, width: 300, height: 400))
        _ = try await page.evaluateJavaScript("document.querySelector('iframe').remove()")
        for _ in 0..<50 where drawn != nil { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertNil(drawn)
    }

    /// rove-web reads the `port` channel as "the app holds the Browser panel's pages", and then offers no markup.
    func testOnlyARelayPageGetsThePortChannel() async throws {
        let page = WKWebView(frame: .zero)
        func offered(_ link: String) async throws -> Bool {
            page.configuration.userContentController.offer(PortFrames(), on: try XCTUnwrap(URL(string: link)))
            page.loadHTMLString("<title>\(link)</title>", baseURL: nil)
            try await until { page.title == link }
            return try await page.evaluateJavaScript("Boolean(window.webkit?.messageHandlers?.port)") as? Bool ?? false
        }
        let relay = try await offered("https://relay.example.com/#code=abc&token=x")
        let lan = try await offered("http://192.168.1.20:7878/#token=x")
        let again = try await offered("https://relay.example.com/#code=abc&token=x")
        XCTAssertEqual([relay, lan, again], [true, false, true])
    }

    /// rove-web's player as `media.tsx` builds it, on the relay page's own policy: it plays and seeks without the page
    /// ever holding the file.
    func testARecordingPlaysWhileItLoads() async throws {
        let feed = MediaFeed()
        let page = recordingPage(feed)
        func number(_ script: String) async -> Double { ((try? await page.evaluateJavaScript(script)) as? NSNumber)?.doubleValue ?? 0 }
        try await until { await number("window.player?.currentTime ?? 0") > 0.3 }
        let told = try await page.evaluateJavaScript("JSON.stringify({ media, refused, error: window.player?.error?.message, asked })")
        let length = await number("player.duration")
        XCTAssertEqual(length, 1800, accuracy: 1, "\(told)")
        _ = try await page.evaluateJavaScript("player.currentTime = 1500")
        try await until { await number("player.currentTime") > 1500.3 }
        let at = await number("player.currentTime"), read = await number("read"), size = await number("file.length")
        XCTAssertGreaterThan(at, 1500.3)
        XCTAssertLessThan(read, size / 2)
        print("KB read: \(Int(read / 1024)) of \(Int(size / 1024)); \((try? await page.evaluateJavaScript("asked.join(' ')")) ?? "")")
    }

    func testTheRangeOfARecording() throws {
        XCTAssertTrue(try XCTUnwrap(MediaFeed.range("bytes=0-1")) == (0, 1))
        XCTAssertEqual(MediaFeed.range("bytes=65536-*")?.0, 65536)
        XCTAssertEqual(MediaFeed.range("bytes=5-")?.1, MediaFeed.range(nil)?.1)
        XCTAssertNil(MediaFeed.range("bytes=-500"))
    }

    func testTheBundledRelayPageLetsAPlayerAskTheApp() throws {
        XCTAssertTrue(try XCTUnwrap(RelayShell.html).contains("media-src rove-media: "))
    }

    func testAPdfIsDrawnOverItsFrame() async throws {
        let page = pdfPage(PdfFrames())
        var drawn: PdfPageView? { page.subviews.compactMap { $0 as? PdfPageView }.first }
        try await until { drawn?.document != nil && drawn?.isHidden == false }
        XCTAssertEqual(drawn?.document?.pageCount, 2)
        XCTAssertEqual(drawn?.isHidden, false)
        XCTAssertEqual(drawn?.frame, CGRect(x: 0, y: 100, width: 390, height: 400))
        _ = try await page.evaluateJavaScript("document.querySelector('iframe').remove()")
        try await until { drawn == nil }
        XCTAssertNil(drawn)
    }

    func testAPageThatReloadsItselfTakesItsPdfAlong() async throws {
        let shell = WebShellView.Coordinator(shellView("https://rove.example.com/"))
        let page = pdfPage(shell.pdfs)
        page.navigationDelegate = shell
        try await leavesNothing(on: page) { $0 is PdfPageView }
    }

    func testAPageThatReloadsItselfTakesItsLocalhostPortAlong() async throws {
        let shell = WebShellView.Coordinator(shellView("https://relay.example.com/"))
        let page = portPage(shell.ports)
        page.navigationDelegate = shell
        try await leavesNothing(on: page) { $0 is WKWebView }
    }

    func testOnlyTheSamePdfKeepsItsPage() throws {
        let frame = PdfFrame()
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 700))
        self.window = window
        frame.view.frame = window.bounds
        window.addSubview(frame.view)
        window.isHidden = false
        var at: Int? { frame.view.currentPage.flatMap { frame.view.document?.index(for: $0) } }
        frame.show(pdf(pages: 8), url: "blob:1", path: "docs/a.pdf")
        frame.view.go(to: try XCTUnwrap(frame.view.document?.page(at: 4)))
        XCTAssertEqual(at, 4)
        frame.show(pdf(pages: 8), url: "blob:2", path: "docs/a.pdf")
        XCTAssertEqual(at, 4)
        frame.show(pdf(pages: 8), url: "blob:3", path: "other/a.pdf")
        XCTAssertEqual(at, 0)
        XCTAssertEqual(frame.name, "a.pdf")
    }

    func testStatusBarTapReturnsThePagesOwnScrollerToItsTop() async throws {
        let page = shown([], handler: nil, name: "", body: """
            <div id="list" style="height:700px;overflow-y:auto"><div style="height:5000px"></div></div>
            """)
        try await until { (try? await page.evaluateJavaScript("list.scrollTop = 900; list.scrollTop")) as? Int == 900 }
        let moved = try await page.callAsyncJavaScript(PageScript.toTop.source, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(moved as? Bool, true)
        try await until { (try? await page.evaluateJavaScript("list.scrollTop")) as? Int == 0 }
        let top = try await page.evaluateJavaScript("list.scrollTop")
        XCTAssertEqual(top as? Int, 0)
    }

    func testOpenOnAHeldLocalhostLinkIsATapInThePage() async throws {
        let shell = WebShellView.Coordinator(shellView("https://rove.example.com/"))
        for link in ["http://localhost:5173/a%20b?q=1#top", "http://127.0.0.1:3000/", "http://[::1]:8080/", "http://app.localhost:5173/"] {
            let page = shown([], handler: nil, name: "", body: """
                <a href="https://example.com/">other</a><a href="\(link)" target="_blank">held</a>
                <script>
                  document.links[1].onclick = (e) => { e.preventDefault(); document.title = "tapped" }
                </script>
                """)
            try await until { (try? await page.evaluateJavaScript("document.links.length")) as? Int == 2 }
            shell.openHeld(try XCTUnwrap(URL(string: link)), from: page)
            try await until { page.title == "tapped" }
            XCTAssertEqual(page.title, "tapped", link)
        }
        XCTAssertFalse(try XCTUnwrap(URL(string: "https://localhost.example.com/")).isLoopback)
    }

    func testAPictureIsNamedAfterItsFile() {
        let bytes = Data([1])
        XCTAssertEqual(PictureFile(data: bytes, mime: "image/jpeg", called: "shots/home.png")?.name, "home.jpeg")
        XCTAssertEqual(PictureFile(data: bytes, mime: nil, called: "../../x")?.name, "x.png")
        XCTAssertEqual(PictureFile(data: bytes, mime: "image/png", called: "/")?.name, "\(String(localized: "Picture")).png")
        XCTAssertNil(PictureFile(data: Data(), mime: "image/png", called: "a.png"))
    }

    func testASpacesAddressOpensOnTheComputerItNames() throws {
        let here = try ShellLink.parse("https://relay.example.com/#code=here&token=a")
        let there = try ShellLink.parse("https://relay.example.com/#code=there&token=b")
        var used: ShellComputer?
        let view = WebShellView(computer: here, computers: [here, there], onUse: { used = $0 }, reloadToken: 0, onFail: { _ in }, onSwitch: {})
        let shell = WebShellView.Coordinator(view)
        shell.openHeld(try XCTUnwrap(URL(string: "https://relay.example.com/?space=notes&on=\(try XCTUnwrap(there.linkId))")), from: WKWebView())
        XCTAssertEqual(used, there)
    }

    private func shellView(_ url: String) -> WebShellView {
        WebShellView(computer: ShellComputer(url: URL(string: url)!, name: nil), reloadToken: 0, onFail: { _ in }, onSwitch: {})
    }

    private func leavesNothing(on page: WKWebView, _ native: (UIView) -> Bool) async throws {
        try await until { page.subviews.contains(where: native) }
        XCTAssertTrue(page.subviews.contains(where: native))
        page.loadHTMLString("<title>new</title>", baseURL: page.url)
        try await until { page.title == "new" && !page.isLoading }
        XCTAssertEqual(page.title, "new")
        XCTAssertFalse(page.subviews.contains(where: native))
    }

    private func pdf(pages: Int) -> Data {
        UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 200, height: 200)).pdfData { draw in
            for _ in 0..<pages { draw.beginPage() }
        }
    }

    private func pdfPage(_ pdfs: PdfFrames) -> WKWebView {
        shown([.blobs, .frames, .pdf], handler: pdfs, name: "pdf", body: """
            <div style="position:absolute;left:0;top:100px;width:390px;height:400px"><iframe title="docs/a.pdf" style="width:100%;height:100%;border:0"></iframe></div>
            <script>
              const bytes = Uint8Array.from(atob("\(pdf(pages: 2).base64EncodedString())"), (c) => c.charCodeAt(0))
              document.querySelector("iframe").src = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }))
            </script>
            """)
    }

    private func recordingPage(_ feed: MediaFeed) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsInlineMediaPlayback = true
        config.setURLSchemeHandler(feed, forURLScheme: MediaFeed.scheme)
        for script in [PageScript.frames, .relayPorts, .media] { config.userContentController.addUserScript(script.script(script == .frames ? .atDocumentStart : .atDocumentEnd)) }
        config.userContentController.add(feed, name: "media")
        let html = """
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src data: blob:; frame-src 'self' https: blob:">
            <body><div id="relay-splash"></div>
            <script>
              const rate = 8000, seconds = 1800
              const file = new Uint8Array(44 + rate * seconds).fill(128)
              const head = new DataView(file.buffer)
              const put = (at, text) => [...text].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
              put(0, "RIFF"); head.setUint32(4, file.length - 8, true); put(8, "WAVEfmt "); head.setUint32(16, 16, true)
              head.setUint16(20, 1, true); head.setUint16(22, 1, true); head.setUint32(24, rate, true); head.setUint32(28, rate, true)
              head.setUint16(32, 1, true); head.setUint16(34, 8, true); put(36, "data"); head.setUint32(40, rate * seconds, true)
              let read = 0, media = null
              const asked = [], refused = []
              addEventListener("securitypolicyviolation", (e) => refused.push(e.blockedURI))
              globalThis.__roveRelay = { fetchStream: async (path, { headers, onHeaders, onChunk }) => {
                const [from, to] = headers.range.slice(6).split("-").map(Number)
                asked.push(from + "-" + to)
                await new Promise((done) => setTimeout(done, 100))
                const part = file.slice(from, to + 1)
                read += part.length
                onHeaders(206, { "Content-Type": "audio/wav", "Content-Range": `bytes ${from}-${from + part.length - 1}/${file.length}`, ETag: "1" })
                onChunk(part)
              } }
              addEventListener("load", (e) => {
                if (e.target !== document) return
                const { port1, port2 } = new MessageChannel()
                port1.onmessage = ({ data }) => {
                  media = data.media
                  const frame = document.createElement("iframe")
                  frame.setAttribute("src", "/relay-media/frame")
                  frame.onload = () => {
                    const audio = frame.contentDocument.createElement("audio")
                    audio.muted = true
                    audio.preload = "metadata"
                    audio.setAttribute("src", `/relay-media/${media}/${"g".repeat(32)}?v=1`)
                    frame.contentDocument.body.append(audio)
                    window.player = audio
                    audio.play().catch((err) => refused.push(String(err)))
                  }
                  document.body.append(frame)
                }
                navigator.serviceWorker.controller.postMessage({ type: "rove.mediaPing" }, [port2])
              })
            </script>
            """
        let page = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: config)
        let window = UIWindow(frame: page.frame)
        self.window = window
        window.addSubview(page)
        window.isHidden = false
        page.loadHTMLString(RelayShell.playing(html), baseURL: URL(string: "https://relay.example.com/"))
        return page
    }

    private func portPage(_ ports: PortFrames) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.addUserScript(PageScript.frames.script(.atDocumentStart))
        config.userContentController.addUserScript(PageScript.relayPorts.script(.atDocumentEnd))
        config.userContentController.add(ports, name: "port")
        let page = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: config)
        let window = UIWindow(frame: page.frame)
        self.window = window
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
        return page
    }

    private func shown(_ scripts: [PageScript], handler: WKScriptMessageHandler?, name: String, body: String) -> WKWebView {
        let config = WKWebViewConfiguration()
        scripts.forEach { config.userContentController.addUserScript($0.script(.atDocumentStart)) }
        if let handler { config.userContentController.add(handler, name: name) }
        let page = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: config)
        let window = UIWindow(frame: page.frame)
        window.addSubview(page)
        window.isHidden = false
        self.window = window
        page.loadHTMLString("<body style='margin:0'>\(body)", baseURL: URL(string: "https://rove.example.com/"))
        return page
    }

    private func until(_ done: () async -> Bool) async throws {
        for _ in 0..<100 {
            if await done() { return }
            try await Task.sleep(for: .milliseconds(100))
        }
    }
}
