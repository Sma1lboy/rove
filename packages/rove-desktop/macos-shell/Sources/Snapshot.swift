import AppKit
import ApplicationServices
import ImageIO

final class Snapshot {
    private struct Settings: Codable {
        var enabled = false
        var modifier = "shift"
        var includeText = true
        var sound = true
    }

    private static let modifiers: Set = ["shift", "control", "option", "command"]
    private var settings = Settings()
    private var child: Process?
    private var busy = false

    static let script = """
        extra.snapshot = {
          get: () => call("snapshot.get"),
          set: (patch) => call("snapshot.set", patch),
          openPrivacy: (pane) => call("snapshot.openPrivacy", pane),
          onCaptured: (fn) => on("snapshot.captured", (c) => fn({ ...c, png: bytes(c.png) })),
          onFailed: (fn) => on("snapshot.failed", fn),
        }
        """

    init(shim: Shim) {
        if let data = try? Data(contentsOf: Paths.snapshotFile),
           let saved = try? JSONDecoder().decode(Settings.self, from: data) { settings = clean(saved) }
        shim.extraScript = Snapshot.script
        shim.extraCalls["snapshot.get"] = { [unowned self] _, reply in reply(state()) }
        shim.extraCalls["snapshot.set"] = { [unowned self] patch, reply in reply(update(patch as? [String: Any] ?? [:])) }
        shim.extraCalls["snapshot.openPrivacy"] = { pane, reply in
            let anchor = pane as? String == "accessibility" ? "Privacy_Accessibility" : "Privacy_ScreenCapture"
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?\(anchor)")!)
            reply(nil)
        }
        start()
    }

    private var helper: String? { Paths.helper("rove-snapshot") }

    private func clean(_ s: Settings) -> Settings {
        var s = s
        if !Snapshot.modifiers.contains(s.modifier) { s.modifier = "shift" }
        return s
    }

    private func state() -> [String: Any] {
        [
            "settings": ["enabled": settings.enabled, "modifier": settings.modifier, "includeText": settings.includeText,
                         "sound": settings.sound],
            "permissions": ["screen": CGPreflightScreenCaptureAccess() ? "granted" : "denied",
                            "accessibility": AXIsProcessTrusted()],
            "available": helper != nil,
        ]
    }

    private func update(_ patch: [String: Any]) -> [String: Any] {
        let before = settings
        if let v = patch["enabled"] as? Bool { settings.enabled = v }
        if let v = patch["modifier"] as? String, Snapshot.modifiers.contains(v) { settings.modifier = v }
        if let v = patch["includeText"] as? Bool { settings.includeText = v }
        if let v = patch["sound"] as? Bool { settings.sound = v }
        if let data = try? JSONEncoder().encode(settings) { try? data.write(to: Paths.snapshotFile) }
        if settings.enabled && settings.includeText && !(before.enabled && before.includeText) {
            AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue(): true] as CFDictionary)
        }
        start()
        return state()
    }

    func stop() {
        let proc = child
        child = nil
        proc?.terminate()
    }

    private func start() {
        stop()
        guard settings.enabled, let helper else { return }
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: helper)
        proc.arguments = ["watch", settings.modifier, String(getpid()), settings.includeText ? "1" : "0"]
        let out = Pipe(), err = Pipe()
        proc.standardOutput = out
        proc.standardError = err
        var buffered = ""
        out.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let chunk = String(data: handle.availableData, encoding: .utf8) ?? ""
            DispatchQueue.main.async {
                buffered += chunk
                var lines = buffered.components(separatedBy: "\n")
                buffered = lines.removeLast()
                for line in lines {
                    guard let msg = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                          msg["windowId"] is NSNumber else { continue }
                    self?.capture(msg)
                }
            }
        }
        err.fileHandleForReading.readabilityHandler = { handle in
            let text = String(data: handle.availableData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !text.isEmpty { log("snapshot helper: \(text)") }
        }
        proc.terminationHandler = { [weak self] p in
            out.fileHandleForReading.readabilityHandler = nil
            err.fileHandleForReading.readabilityHandler = nil
            DispatchQueue.main.async {
                guard let self, self.child === p else { return }
                self.child = nil
                log("snapshot helper exited (\(p.terminationStatus)); restarting in 2s")
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { if self.child == nil { self.start() } }
            }
        }
        do {
            try proc.run()
            child = proc
        } catch {
            log("snapshot helper failed to start: \(error.localizedDescription)")
        }
    }

    private func capture(_ w: [String: Any]) {
        guard !busy, let windowId = (w["windowId"] as? NSNumber)?.intValue else { return }
        busy = true
        let app = w["app"] as? String ?? ""
        if settings.sound {
            let sound = "/System/Library/Components/CoreAudio.component/Contents/SharedSupport/SystemSounds/system/Grab.aif"
            _ = try? Process.run(URL(fileURLWithPath: "/usr/bin/afplay"), arguments: [sound])
        }
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("rove-snapshot-\(getpid())-\(Date().timeIntervalSince1970).png")
        let shot = Process()
        shot.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        shot.arguments = ["-l", String(windowId), "-o", "-x", "-t", "png", out.path]
        shot.terminationHandler = { [weak self] _ in
            let png = Snapshot.shrink(out)
            try? FileManager.default.removeItem(at: out)
            DispatchQueue.main.async {
                guard let self else { return }
                self.busy = false
                guard let png else {
                    log("snapshot failed: macOS returned no screenshot")
                    return AppDelegate.shared.main?.emit("snapshot.failed", CGPreflightScreenCaptureAccess() ? "capture" : "screen") ?? ()
                }
                let stem = Snapshot.fileStem(app: app, bundleId: w["bundleId"] as? String ?? "")
                let markdown = Snapshot.notes(w, at: Date())
                self.deliver(app: app, png: png, imageName: "snapshot-\(stem).png",
                             notes: markdown.map { ["name": "snapshot-\(stem).md", "markdown": $0] })
                log("snapshot: \(app) (\(png.count) bytes\(markdown.map { ", \($0.count) chars of text" } ?? ""))")
            }
        }
        do { try shot.run() } catch {
            busy = false
            log("snapshot failed: \(error.localizedDescription)")
        }
    }

    private func deliver(app: String, png: Data, imageName: String, notes: [String: String]?) {
        AppDelegate.shared.showWindow()
        if let main = AppDelegate.shared.main, main.showsLocalPage {
            var capture: [String: Any] = ["app": app, "png": png.base64EncodedString(), "imageName": imageName]
            if let notes { capture["notes"] = notes }
            return main.emit("snapshot.captured", capture)
        }
        let board = NSPasteboard.general
        board.clearContents()
        board.setData(png, forType: .png)
        if let markdown = notes?["markdown"] { board.setString(markdown, forType: .string) }
    }

    private static func shrink(_ file: URL) -> Data? {
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = props[kCGImagePropertyPixelWidth] as? Int,
              let height = props[kCGImagePropertyPixelHeight] as? Int else { return nil }
        if max(width, height) <= 2000 { return try? Data(contentsOf: file) }
        let opts = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 2000] as CFDictionary
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, opts) else { return nil }
        return NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
    }

    private static func slug(_ name: String) -> String {
        String(name.lowercased().replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "-")).prefix(40))
    }

    private static func fileStem(app: String, bundleId: String) -> String {
        let a = slug(app), b = slug(bundleId.split(separator: ".").last.map(String.init) ?? "")
        return !a.isEmpty ? a : !b.isEmpty ? b : "window"
    }

    private static func notes(_ w: [String: Any], at date: Date) -> String? {
        guard let text = w["text"] as? String, !text.isEmpty else { return nil }
        let app = w["app"] as? String ?? "", title = w["title"] as? String ?? "", bundleId = w["bundleId"] as? String ?? ""
        let truncated = w["textTruncated"] as? Bool == true
        var lines = ["# \(app)\(title.isEmpty ? "" : " — \(title)")", "", "App: \(app)\(bundleId.isEmpty ? "" : " (\(bundleId))")"]
        if !title.isEmpty { lines.append("Window: \(title)") }
        lines += ["Captured: \(ISO8601DateFormatter().string(from: date))", "",
                  "Accessibility tree of the window (role: text, indented by depth\(truncated ? "; truncated" : "")):", "",
                  "```", text.replacingOccurrences(of: "\\s+$", with: "", options: .regularExpression), "```", ""]
        return lines.joined(separator: "\n")
    }
}
