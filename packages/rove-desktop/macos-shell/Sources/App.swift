import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    static let shared = AppDelegate()
    private(set) var bridge: Bridge?
    private(set) var main: MainWindow?
    let shim = Shim()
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
        buildMenu()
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
        bridge?.stop()
    }

    func showWindow() {
        if let main { main.show() } else { boot() }
    }

    func buildMenu() {
        let bar = NSMenu()
        let app = NSMenu(title: appName)
        app.addItem(withTitle: "Quit \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        bar.addItem(withTitle: appName, action: nil, keyEquivalent: "").submenu = app
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        bar.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
        NSApp.mainMenu = bar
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
