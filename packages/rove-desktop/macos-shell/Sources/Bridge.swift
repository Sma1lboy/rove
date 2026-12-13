import Foundation

final class Bridge {
    let url: URL
    let origin: String
    private let process: Process?
    private var exitHandler: (() -> Void)?
    private var exited = false

    var pid: Int32? { process?.processIdentifier }

    private init(url: URL, process: Process?) {
        self.url = url
        self.origin = originOf(url) ?? url.absoluteString
        self.process = process
    }

    func onExit(_ fn: @escaping () -> Void) {
        if exited { fn() } else { exitHandler = fn }
    }

    func stop() {
        guard let process, process.isRunning else { return }
        process.terminate()
        let pid = process.processIdentifier
        DispatchQueue.global().asyncAfter(deadline: .now() + 3) {
            if process.isRunning { kill(pid, SIGKILL) }
        }
    }

    private static let knownDirs: [String] = {
        let home = NSHomeDirectory()
        let nvm = "\(home)/.nvm/versions/node"
        let nvmBins = ((try? FileManager.default.contentsOfDirectory(atPath: nvm)) ?? []).map { "\(nvm)/\($0)/bin" }
        return ["/opt/homebrew/bin", "/usr/local/bin", "\(home)/.bun/bin", "\(home)/.local/bin", "\(home)/.npm-global/bin",
                "\(home)/.volta/bin", "\(home)/.asdf/shims"] + nvmBins
    }()

    static var searchDirs: [String] {
        var seen = Set<String>()
        let path = (ProcessInfo.processInfo.environment["PATH"] ?? "").split(separator: ":").map(String.init)
        return (path + knownDirs).filter { !$0.isEmpty && seen.insert($0).inserted }
    }

    private static func executable(_ path: String?) -> String? {
        guard let path = path?.trimmingCharacters(in: .whitespacesAndNewlines), !path.isEmpty,
              FileManager.default.isExecutableFile(atPath: path) else { return nil }
        return path
    }

    static func find() -> String? {
        if let saved = executable(try? String(contentsOf: Paths.binFile, encoding: .utf8)) { return saved }
        if let env = executable(ProcessInfo.processInfo.environment["ROVE_DESKTOP_BIN"]) { return env }
        for dir in searchDirs { if let hit = executable("\(dir)/rove") { return hit } }
        return fromLoginShell()
    }

    private static func fromLoginShell() -> String? {
        let pipe = Pipe()
        let task = disclaimed(ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh", ["-lc", "command -v rove"])
        task.standardOutput = pipe
        task.standardError = FileHandle.nullDevice
        guard (try? task.run()) != nil else { return nil }
        let done = DispatchSemaphore(value: 0)
        task.terminationHandler = { _ in done.signal() }
        if done.wait(timeout: .now() + 5) == .timedOut { task.terminate() }
        let out = String(data: pipe.fileHandleForReading.availableData, encoding: .utf8) ?? ""
        return executable(out.split(separator: "\n").last.map(String.init))
    }

    static func disclaimed(_ command: String, _ args: [String]) -> Process {
        let task = Process()
        let off = ["1", "true", "yes"].contains(ProcessInfo.processInfo.environment["ROVE_DESKTOP_NO_DISCLAIM"]?.lowercased() ?? "")
        if !off, let helper = Paths.helper("rove-disclaim") {
            task.executableURL = URL(fileURLWithPath: helper)
            task.arguments = [command] + args
        } else {
            task.executableURL = URL(fileURLWithPath: command)
            task.arguments = args
        }
        return task
    }

    static func freePort() -> Int? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafeMutablePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, len) == 0 && getsockname(fd, $0, &len) == 0
            }
        }
        return bound ? Int(UInt16(bigEndian: addr.sin_port)) : nil
    }

    static func start(bin: String, port fixedPort: Int? = nil, attempts: Int = 3,
                      done: @escaping (Result<Bridge, Error>) -> Void) {
        if let fixed = ProcessInfo.processInfo.environment["ROVE_DESKTOP_URL"], let url = URL(string: fixed) {
            return done(.success(Bridge(url: url, process: nil)))
        }
        guard let port = fixedPort ?? freePort() else { return done(.failure(failure("no free port"))) }
        launch(bin: bin, port: port) { result in
            if case .failure(let err) = result, attempts > 1, err.localizedDescription.range(of: "in use", options: .caseInsensitive) != nil {
                return start(bin: bin, port: fixedPort, attempts: attempts - 1, done: done)
            }
            done(result)
        }
    }

    private static func failure(_ text: String) -> Error {
        NSError(domain: "rove", code: 1, userInfo: [NSLocalizedDescriptionKey: text])
    }

    private static func launch(bin: String, port: Int, done: @escaping (Result<Bridge, Error>) -> Void) {
        let task = disclaimed(bin, ["--web", "--no-qr", "--port", String(port)])
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = ([(bin as NSString).deletingLastPathComponent] + searchDirs).joined(separator: ":")
        env["FORCE_COLOR"] = "0"
        env["NO_COLOR"] = "1"
        task.environment = env
        let out = Pipe(), err = Pipe()
        task.standardOutput = out
        task.standardError = err
        task.standardInput = FileHandle.nullDevice

        var settled = false
        var bridge: Bridge?
        var buffer = "", stderr = ""
        let settle: (Result<Bridge, Error>) -> Void = { result in
            DispatchQueue.main.async {
                guard !settled else { return }
                settled = true
                if case .success(let b) = result { bridge = b } else { task.terminate() }
                done(result)
            }
        }
        out.fileHandleForReading.readabilityHandler = { handle in
            let chunk = String(data: handle.availableData, encoding: .utf8) ?? ""
            DispatchQueue.main.async {
                guard !settled else { return }
                buffer += chunk
                var lines = buffer.components(separatedBy: "\n")
                buffer = lines.removeLast()
                for line in lines {
                    let trimmed = line.trimmingCharacters(in: .whitespaces)
                    if trimmed.hasPrefix("open: http://"), let url = URL(string: String(trimmed.dropFirst(6))) {
                        settle(.success(Bridge(url: url, process: task)))
                    }
                }
            }
        }
        err.fileHandleForReading.readabilityHandler = { handle in
            let chunk = String(data: handle.availableData, encoding: .utf8) ?? ""
            DispatchQueue.main.async { stderr = String((stderr + chunk).suffix(4000)) }
        }
        task.terminationHandler = { proc in
            out.fileHandleForReading.readabilityHandler = nil
            err.fileHandleForReading.readabilityHandler = nil
            DispatchQueue.main.async {
                if let bridge {
                    bridge.exited = true
                    bridge.exitHandler?()
                    return
                }
                let tail = redact(stderr).trimmingCharacters(in: .whitespacesAndNewlines)
                    .components(separatedBy: "\n").suffix(6).joined(separator: "\n")
                settle(.failure(failure(tail.isEmpty ? "rove --web exited (code \(proc.terminationStatus))" : tail)))
            }
        }
        do { try task.run() } catch {
            return done(.failure(failure("could not run \(bin): \(error.localizedDescription)")))
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 45) {
            settle(.failure(failure("no page from rove --web after 45s (port \(port))")))
        }
    }
}
