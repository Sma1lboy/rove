import AppKit
import WebKit

private let setupPage = """
<!doctype html><meta charset="utf-8"><title>Rove</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 44px 32px 24px; background: #141413; color: #ece9e1; -webkit-user-select: none;
    font: 14px/1.5 -apple-system, system-ui, sans-serif; display: flex; flex-direction: column; gap: 12px;
    height: 100vh; box-sizing: border-box; }
  h1 { margin: 0; font-size: 20px; font-weight: 600; }
  p { margin: 0; color: #a8a499; }
  .row { display: flex; align-items: center; gap: 16px; margin-top: 4px; }
  a { color: #a8a499; font-size: 13px; }
  a.primary { background: #cc785c; color: #141413; font-weight: 600; text-decoration: none; border-radius: 4px;
    padding: 7px 16px; }
  body[data-phase=busy] .row, body[data-phase=done] .row { opacity: .5; pointer-events: none; }
  #state { min-height: 21px; }
  body[data-phase=failed] #state { color: #e0715f; }
  pre { flex: 1; min-height: 0; margin: 0; padding: 10px 12px; overflow: auto; border-radius: 4px; background: #1d1c1a;
    color: #a8a499; font: 12px/1.5 ui-monospace, Menlo, monospace; white-space: pre-wrap;
    overflow-wrap: anywhere; -webkit-user-select: text; }
  pre:empty { visibility: hidden; }
</style>
<body data-phase="idle">
  <h1>Install Rove to get started</h1>
  <p>This app is a window on the Rove command-line program, and this computer does not have it yet.
    Installing takes about a minute and also sets up Bun, the runtime Rove uses.</p>
  <div class="row">
    <a class="primary" id="install" href="rove-setup:install">Install Rove</a>
    <a href="rove-setup:choose">I already have it: choose the rove program…</a>
  </div>
  <p id="state" role="status"></p>
  <pre id="log"></pre>
<script>
  function show(s) {
    document.body.dataset.phase = s.phase
    state.textContent = s.status
    install.textContent = s.phase === "failed" ? "Try again" : "Install Rove"
    if (s.line) { log.textContent += s.line; log.scrollTop = log.scrollHeight }
  }
</script>
"""

final class SetupWindow: NSObject, NSWindowDelegate, WKNavigationDelegate {
    private let window: NSWindow
    private let web = WKWebView()
    private let found: (String?) -> Void
    private var busy = false
    private var finished = false

    init(found: @escaping (String?) -> Void) {
        self.found = found
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 620, height: 480),
                          styleMask: [.titled, .closable, .fullSizeContentView], backing: .buffered, defer: false)
        super.init()
        window.title = "Rove"
        window.titlebarAppearsTransparent = true
        window.backgroundColor = paper
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.delegate = self
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        web.loadHTMLString(setupPage, baseURL: nil)
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func close() {
        finished = true
        window.close()
    }

    func windowWillClose(_ notification: Notification) { finish(nil) }

    private func finish(_ bin: String?) {
        guard !finished else { return }
        finished = true
        found(bin)
    }

    private func show(_ phase: String, _ status: String, _ line: String? = nil) {
        web.callAsyncJavaScript("show({ phase, status, line })",
                                arguments: ["phase": phase, "status": status, "line": line ?? ""],
                                in: nil, in: .page, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme == "rove-setup" else {
            return decisionHandler(action.navigationType == .other ? .allow : .cancel)
        }
        decisionHandler(.cancel)
        if url.absoluteString == "rove-setup:install" { install() }
        if url.absoluteString == "rove-setup:choose", let bin = chooseRove() { done(bin) }
    }

    private func done(_ bin: String) {
        show("done", "Rove is installed. Starting it…")
        finish(bin)
    }

    private func install() {
        guard !busy else { return }
        busy = true
        let command = ProcessInfo.processInfo.environment["ROVE_DESKTOP_INSTALL_CMD"]
            ?? "curl -fsSL https://rove.run/install.sh | sh"
        log("install: \(command)")
        show("busy", "Installing Rove…", "$ \(command)\n")
        let task = Bridge.disclaimed("/bin/sh", ["-c", command])
        let pipe = Pipe()
        task.standardOutput = pipe
        task.standardError = pipe
        pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let text = (String(data: handle.availableData, encoding: .utf8) ?? "")
                .replacingOccurrences(of: "\u{1b}\\[[0-9;?]*[A-Za-z]", with: "", options: .regularExpression)
            DispatchQueue.main.async { self?.show("busy", "Installing Rove…", text) }
        }
        task.terminationHandler = { [weak self] proc in
            pipe.fileHandleForReading.readabilityHandler = nil
            let bin = proc.terminationStatus == 0 ? Bridge.find() : nil
            DispatchQueue.main.async {
                guard let self else { return }
                self.busy = false
                log("install: \(bin.map { "found \($0)" } ?? "exit \(proc.terminationStatus)")")
                if let bin { return self.done(bin) }
                self.show("failed", proc.terminationStatus == 0
                    ? "The installer finished, but the rove program is still not where the app looks for it."
                    : "The installer stopped with an error (exit \(proc.terminationStatus)).")
            }
        }
        do { try task.run() } catch {
            busy = false
            show("failed", "The installer could not start: \(error.localizedDescription)")
        }
    }
}
