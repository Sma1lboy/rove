import Foundation

/// The `rove` command this app talks through: found, run, or installed.
public enum Program {
    static let choiceKey = "rovePath"
    public static let installCommand = "curl -fsSL https://rove.run/install.sh | sh"

    /// Apps opened from Finder get a bare PATH, so the usual install places are searched too.
    static var searchPath: [String] {
        let home = NSHomeDirectory()
        let nvm = "\(home)/.nvm/versions/node"
        let nodes = ((try? FileManager.default.contentsOfDirectory(atPath: nvm)) ?? []).map { "\(nvm)/\($0)/bin" }
        let path = (ProcessInfo.processInfo.environment["PATH"] ?? "").split(separator: ":").map(String.init)
        return path + ["\(home)/.bun/bin", "\(home)/.local/bin", "/opt/homebrew/bin", "/usr/local/bin",
                       "\(home)/.npm-global/bin", "\(home)/.volta/bin", "\(home)/.asdf/shims"] + nodes
    }

    /// Blocks for up to five seconds when only the login shell knows. Not for the main thread.
    public static func find() -> String? {
        // Set = the only answer, so a test can say "not installed" on a machine that has it.
        if let fixed = ProcessInfo.processInfo.environment["ROVE_DESKTOP_BIN"] { return executable(fixed) }
        if let saved = executable(UserDefaults.standard.string(forKey: choiceKey)) { return saved }
        for dir in searchPath { if let hit = executable("\(dir)/rove") { return hit } }
        let shell = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
        return executable(run(shell, ["-lc", "command -v rove"], timeout: 5)?.output.split(separator: "\n").last.map(String.init))
    }

    public static func choose(_ path: String) { UserDefaults.standard.set(path, forKey: choiceKey) }

    static func executable(_ path: String?) -> String? {
        path.flatMap { !$0.isEmpty && FileManager.default.isExecutableFile(atPath: $0) ? $0 : nil }
    }

    private static func process(_ command: String, _ args: [String]) -> (Process, Pipe) {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: command)
        task.arguments = args
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = ([(command as NSString).deletingLastPathComponent] + searchPath).joined(separator: ":")
        env["NO_COLOR"] = "1"
        env["TMPDIR"] = Scratch.inherited
        task.environment = env
        task.standardInput = FileHandle.nullDevice
        let pipe = Pipe()
        task.standardOutput = pipe
        task.standardError = pipe
        return (task, pipe)
    }

    @discardableResult
    static func run(_ command: String, _ args: [String], timeout: Double) -> (status: Int32, output: String)? {
        let (task, pipe) = process(command, args)
        guard (try? task.run()) != nil else { return nil }
        let stop = DispatchWorkItem { task.terminate() }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: stop)
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        task.waitUntilExit()
        stop.cancel()
        return (task.terminationStatus, String(decoding: data, as: UTF8.self))
    }

    /// Runs the public installer, passing its output on as it comes. `done` gets the exit code; both on the main queue.
    public static func install(line: @escaping @MainActor (String) -> Void, done: @escaping @MainActor (Int32) -> Void) {
        let command = ProcessInfo.processInfo.environment["ROVE_DESKTOP_INSTALL_CMD"] ?? installCommand
        let (task, pipe) = process("/bin/sh", ["-c", command])
        pipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            guard !data.isEmpty else { return handle.readabilityHandler = nil }
            let text = String(decoding: data, as: UTF8.self)
                .replacingOccurrences(of: "\u{1b}\\[[0-9;?]*[A-Za-z]", with: "", options: .regularExpression)
            DispatchQueue.main.async { MainActor.assumeIsolated { line(text) } }
        }
        task.terminationHandler = { task in
            DispatchQueue.main.async { MainActor.assumeIsolated { done(task.terminationStatus) } }
        }
        do { try task.run() } catch {
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    line(error.localizedDescription)
                    done(-1)
                }
            }
        }
    }
}
