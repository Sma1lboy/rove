import WebKit
@MainActor enum Probe {
    static let inFrames = """
        if (window !== window.top) addEventListener("message", async (e) => {
          if (e.data?.probe !== "draw") return
          const fire = (kind, x, y) => document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent(kind, { bubbles: true, cancelable: true, composed: true, pointerType: "touch", pointerId: 5, isPrimary: true, clientX: x, clientY: y }))
          fire("pointerdown", 60, 300)
          for (let i = 1; i <= 10; i++) { fire("pointermove", 60 + i * 15, 300 + (i % 2) * 20); await new Promise((r) => setTimeout(r, 16)) }
          fire("pointerup", 210, 300)
          await new Promise((r) => setTimeout(r, 400))
          e.source.postMessage({ probeSaid: { hosts: document.querySelectorAll("[data-rove-marks]").length, title: document.title, at: location.pathname, inner: document.querySelectorAll("iframe").length } }, "*")
        })
        """
    static func start(_ web: WKWebView) {
        web.configuration.userContentController.addUserScript(WKUserScript(source: inFrames, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
        Task { @MainActor [weak web] in
            while let web {
                try? await Task.sleep(for: .milliseconds(300))
                guard let (d, _) = try? await URLSession.shared.data(from: URL(string: "http://127.0.0.1:18977/next")!),
                      let js = String(data: d, encoding: .utf8), !js.isEmpty else { continue }
                var said = ""
                do { said = String(describing: try await web.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page) ?? "nil") }
                catch { said = "ERR \(error)" }
                var r = URLRequest(url: URL(string: "http://127.0.0.1:18977/done")!)
                r.httpMethod = "POST"; r.httpBody = Data(said.utf8)
                _ = try? await URLSession.shared.data(for: r)
            }
        }
    }
}
