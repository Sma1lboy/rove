import AppKit

if CommandLine.arguments.contains("--self-test") {
    Chords.selfTest()
    exit(0)
}
let app = RoveApp.shared
app.setActivationPolicy(.regular)
app.delegate = AppDelegate.shared
app.run()
