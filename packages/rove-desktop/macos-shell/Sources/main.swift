import AppKit

if CommandLine.arguments.contains("--self-test") {
    Chords.selfTest()
    exit(0)
}
signal(SIGTERM, SIG_IGN)
let terminated = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
terminated.setEventHandler { NSApp.terminate(nil) }
terminated.resume()
let app = RoveApp.shared
app.setActivationPolicy(.regular)
app.delegate = AppDelegate.shared
app.run()
