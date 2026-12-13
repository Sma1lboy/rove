import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    static let shared = AppDelegate()
    private(set) var bridge: Bridge?
    private(set) var main: MainWindow?
    let shim = Shim()
    let menus = Menus()
    private var snapshot: Snapshot?
    private var setup: SetupWindow?
    private var booting = false
    private var quitting = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let me = NSRunningApplication.current
        if let other = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
            .first(where: { $0 != me }) {
            other.activate()
            exit(0)
        }
        log("start \(appVersion) (WebKit \(webkitVersion), \(ProcessInfo.processInfo.operatingSystemVersionString))")
        menus.build()
        snapshot = Snapshot(shim: shim)
        shim.onKeys = { [weak self] in self?.menus.keys = $0 }
        Shim.loadPermission { self.boot() }
    }

    func application(_ sender: NSApplication, open urls: [URL]) {
        for url in urls where url.isFileURL { shim.openFolder(url.path) }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindow()
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        quitting = true
        snapshot?.stop()
        bridge?.stop()
    }

    func showWindow() {
        if let main { main.show() } else { boot() }
    }

    func runCommand(_ id: String) {
        if let main { main.emit("menu.command", id) } else { showWindow() }
    }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()
        let saved = menus.keys
        menus.keys = [:]
        menu.addItem(menus.command("New Session", "task.new.global"))
        menus.keys = saved
        return menu
    }

    func openInBrowser() {
        guard let bridge, var parts = URLComponents(url: bridge.url, resolvingAgainstBaseURL: false) else { return }
        parts.fragment = nil
        if let url = parts.url { openExternal(url) }
    }

    func checkForUpdate() {
        ask("Rove Native is a local trial build", """
            It has no update feed. To update, pull the feat/desktop-native-shell branch and run:
            bash packages/rove-desktop/scripts/build-native-mac.sh --install
            """, ["OK"])
    }

    func exportDiagnostics() {
        let stamp = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "rove-native-diagnostics-\(stamp).txt"
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        guard panel.runModal() == .OK, let file = panel.url else { return }
        let page = """
            JSON.stringify({ crashLog: JSON.parse(localStorage.getItem("rove.crashLog") ?? "[]").join("\\n"),
              canvases: document.querySelectorAll("canvas").length, dpr: devicePixelRatio,
              visibility: document.visibilityState, url: location.origin })
            """
        let write: (Any?) -> Void = { facts in
            let log = [Paths.logFile.path + ".1", Paths.logFile.path]
                .compactMap { try? String(contentsOfFile: $0, encoding: .utf8) }.joined()
            let text = [
                "\(appName) \(appVersion) (\(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") ?? "")) WebKit \(webkitVersion) \(ProcessInfo.processInfo.operatingSystemVersionString) zoom=\(self.main?.web.pageZoom ?? 1)",
                "bridge: pid \(self.bridge?.pid.map(String.init) ?? "-")",
                "== page ==\n\(redact(facts as? String ?? ""))",
                "== desktop.log ==\n\(log)",
            ].joined(separator: "\n\n")
            try? text.write(to: file, atomically: true, encoding: .utf8)
            NSWorkspace.shared.activateFileViewerSelecting([file])
        }
        guard let web = main?.web else { return write(nil) }
        web.evaluateJavaScript(page) { facts, _ in write(facts) }
    }

    private func boot() {
        guard !booting else { return }
        booting = true
        DispatchQueue.global().async {
            let bin = Bridge.find()
            DispatchQueue.main.async { self.booted(bin) }
        }
    }

    private func booted(_ found: String?) {
        log(found.map { "rove: \($0)" } ?? "rove: not found")
        guard let bin = found else {
            setup = setup ?? SetupWindow { [weak self] bin in
                guard let self else { return }
                if let bin { self.booted(bin) } else if self.main == nil { NSApp.terminate(nil) }
            }
            return
        }
        let started = Date()
        Bridge.start(bin: bin) { [self] result in
            booting = false
            switch result {
            case .success(let running):
                log("bridge up on \(running.origin) in \(Int(Date().timeIntervalSince(started) * 1000))ms")
                bridge = running
                keepUp(bin, running)
                let window = MainWindow(bridge: running) { self.shim.install($0, localOrigin: running.origin) }
                shim.main = window
                main = window
                log("window created")
                setup?.close()
                setup = nil
            case .failure(let err):
                let choice = ask("Rove could not start.", redact(err.localizedDescription), ["Try again", "Choose rove…", "Quit"])
                if choice == 0 { return boot() }
                if choice == 1, chooseRove() != nil { return boot() }
                NSApp.terminate(nil)
            }
        }
    }

    private func keepUp(_ bin: String, _ running: Bridge) {
        running.onExit { [self] in
            guard !quitting, let port = running.url.port else { return }
            log("bridge exited; restarting on \(port)")
            retry(bin, port, waits: [0.5, 1, 2, 4, 8], lastError: "")
        }
    }

    private func retry(_ bin: String, _ port: Int, waits: [Double], lastError: String) {
        guard let wait = waits.first else {
            let choice = ask("The Rove bridge stopped and did not come back.", lastError, ["Restart", "Quit"])
            return choice == 0 ? relaunch() : NSApp.terminate(nil)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [self] in
            guard !quitting else { return }
            Bridge.start(bin: bin, port: port, attempts: 1) { [self] result in
                switch result {
                case .success(let running):
                    log("bridge back on \(running.origin)")
                    bridge = running
                    main?.rehome(running)
                    keepUp(bin, running)
                case .failure(let err):
                    retry(bin, port, waits: Array(waits.dropFirst()), lastError: redact(err.localizedDescription))
                }
            }
        }
    }
}
