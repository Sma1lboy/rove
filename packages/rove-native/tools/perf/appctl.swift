import AppKit
import CoreGraphics
import Foundation

func fail(_ msg: String) -> Never {
    FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
    exit(2)
}

let args = CommandLine.arguments
guard args.count >= 2 else { fail("usage: appctl launch <appPath> [--env K=V]... [--args A]... | hide <pid> | unhide <pid> | window <pid>") }
let cmd = args[1]

func numberArg(_ i: Int) -> pid_t {
    guard args.count > i, let v = Int32(args[i]) else { fail("bad pid") }
    return v
}

switch cmd {
case "launch":
    guard args.count >= 3 else { fail("missing app path") }
    let appPath = args[2]
    var env: [String: String] = [:]
    var appArgs: [String] = []
    var i = 3
    while i < args.count {
        if args[i] == "--env", i + 1 < args.count {
            let kv = args[i + 1]
            if let eq = kv.firstIndex(of: "=") {
                env[String(kv[..<eq])] = String(kv[kv.index(after: eq)...])
            }
            i += 2
        } else if args[i] == "--args", i + 1 < args.count {
            appArgs.append(args[i + 1])
            i += 2
        } else {
            appArgs.append(args[i])
            i += 1
        }
    }
    let config = NSWorkspace.OpenConfiguration()
    config.createsNewApplicationInstance = true
    config.activates = false
    config.environment = env
    config.arguments = appArgs
    let url = URL(fileURLWithPath: appPath)
    var finished = false
    var outPid: Int32 = 0
    var errText: String? = nil
    NSWorkspace.shared.openApplication(at: url, configuration: config) { app, err in
        if let err = err { errText = String(describing: err) }
        if let app = app { outPid = app.processIdentifier }
        finished = true
    }
    let deadline = Date().addingTimeInterval(30)
    while !finished && Date() < deadline {
        RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.02))
    }
    if let e = errText { fail("launch failed: \(e)") }
    if !finished { fail("launch timed out") }
    print(outPid)
case "hide":
    let pid = numberArg(2)
    guard let app = NSRunningApplication(processIdentifier: pid) else { fail("no app for pid") }
    print(app.hide() ? "ok" : "fail")
case "unhide":
    let pid = numberArg(2)
    guard let app = NSRunningApplication(processIdentifier: pid) else { fail("no app for pid") }
    print(app.unhide() ? "ok" : "fail")
case "window":
    let pid = numberArg(2)
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    for w in list {
        guard let owner = w[kCGWindowOwnerPID as String] as? Int32, owner == pid else { continue }
        let bounds = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
        let id = w[kCGWindowNumber as String] as? Int ?? 0
        let layer = w[kCGWindowLayer as String] as? Int ?? 0
        if layer == 0 {
            print("\(id) \(bounds["X"] ?? 0) \(bounds["Y"] ?? 0) \(bounds["Width"] ?? 0) \(bounds["Height"] ?? 0)")
            exit(0)
        }
    }
    fail("no window for pid")
default:
    fail("unknown command \(cmd)")
}
