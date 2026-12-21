import AppKit
import RoveKit

MainActor.assumeIsolated {
    Scratch.useSystemFolder()
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    app.run()
}
