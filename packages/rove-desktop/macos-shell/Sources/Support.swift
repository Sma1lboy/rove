import AppKit

let appName = "Rove Native"
let paper = NSColor(srgbRed: 0x14 / 255, green: 0x14 / 255, blue: 0x13 / 255, alpha: 1)

enum Paths {
    static let support: URL = made(FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent(appName))
    static let logs: URL = made(FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Logs").appendingPathComponent(appName))
    static var logFile: URL { logs.appendingPathComponent("desktop.log") }
    static var binFile: URL { support.appendingPathComponent("rove-binary.txt") }
    static var snapshotFile: URL { support.appendingPathComponent("snapshot.json") }

    static func helper(_ name: String) -> String? {
        let path = Bundle.main.resourceURL?.appendingPathComponent(name).path ?? ""
        return FileManager.default.isExecutableFile(atPath: path) ? path : nil
    }

    private static func made(_ url: URL) -> URL {
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }
}

var appVersion: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "dev" }
var webkitVersion: String {
    Bundle(identifier: "com.apple.WebKit")?.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"
}

func redact(_ text: String) -> String {
    text.replacingOccurrences(of: #"token=[^\s&"']+"#, with: "token=…", options: .regularExpression)
}

private let maxLogBytes = 2_000_000
private let logQueue = DispatchQueue(label: "rove.log")

func log(_ message: String) {
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(redact(message))\n"
    FileHandle.standardError.write(Data("[rove-native] \(line)".utf8))
    logQueue.async {
        let file = Paths.logFile
        let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int) ?? 0
        if size > maxLogBytes {
            let old = URL(fileURLWithPath: file.path + ".1")
            try? FileManager.default.removeItem(at: old)
            try? FileManager.default.moveItem(at: file, to: old)
        }
        guard let handle = FileHandle(forWritingAtPath: file.path) else {
            try? Data(line.utf8).write(to: file)
            return
        }
        handle.seekToEndOfFile()
        handle.write(Data(line.utf8))
        try? handle.close()
    }
}

func openExternal(_ url: URL) {
    guard ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else { return }
    NSWorkspace.shared.open(url)
}

func originOf(_ url: URL?) -> String? {
    guard let url, let scheme = url.scheme, let host = url.host else { return nil }
    return url.port.map { "\(scheme)://\(host):\($0)" } ?? "\(scheme)://\(host)"
}

@discardableResult
func ask(_ message: String, _ detail: String, _ buttons: [String], window: NSWindow? = nil) -> Int {
    let alert = NSAlert()
    alert.messageText = message
    alert.informativeText = detail
    alert.alertStyle = .warning
    for title in buttons { alert.addButton(withTitle: title) }
    NSApp.activate(ignoringOtherApps: true)
    return alert.runModal().rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue
}

func chooseRove() -> String? {
    let panel = NSOpenPanel()
    panel.title = "Choose the rove program"
    panel.message = "Pick the rove executable (usually ~/.bun/bin/rove or /opt/homebrew/bin/rove)"
    panel.prompt = "Use this"
    panel.canChooseFiles = true
    panel.canChooseDirectories = false
    panel.showsHiddenFiles = true
    NSApp.activate(ignoringOtherApps: true)
    guard panel.runModal() == .OK, let path = panel.url?.path else { return nil }
    try? "\(path)\n".write(to: Paths.binFile, atomically: true, encoding: .utf8)
    return path
}

func relaunch() {
    let bundle = Bundle.main.bundlePath
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/bin/sh")
    task.arguments = ["-c", "sleep 1; /usr/bin/open \"$0\"", bundle]
    try? task.run()
    NSApp.terminate(nil)
}
