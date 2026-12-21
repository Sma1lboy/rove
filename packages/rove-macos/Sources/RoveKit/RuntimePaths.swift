import CryptoKit
import Foundation

/// Where a Rove home keeps its sockets: packages/rove-daemon/src/daemon/infra/paths.ts, macOS half.
public struct RuntimePaths: Sendable {
    public enum Role: String, Sendable { case daemon, pty }

    let env: [String: String]
    let home: String

    public init(env: [String: String] = ProcessInfo.processInfo.environment, home: String = NSHomeDirectory()) {
        self.env = env
        self.home = home
    }

    private func value(_ name: String) -> String? {
        env[name]?.trimmingCharacters(in: .whitespaces).nonEmpty
    }

    /// The home the CLI would use; nil = the user's own.
    public var explicitHome: String? { value("ROVE_HOME_DIR") }

    public func socket(_ role: Role) -> String {
        if let override = value("ROVE_\(role.rawValue.uppercased())_SOCKET_PATH") { return override }
        if let explicitHome { return Self.fit("\(explicitHome)/.rove/\(role.rawValue).sock", home: explicitHome, role) }
        if let live = liveEndpoint(role) { return live }
        if let runtime = value("XDG_RUNTIME_DIR") {
            return Self.fit("\(runtime)/\(role == .daemon ? "rove" : "rove-pty").sock", home: runtime, role)
        }
        return Self.fit("\(home)/.rove/\(role.rawValue).sock", home: home, role)
    }

    /// The socket a running process recorded for itself, which may not be where the path rule puts it.
    private func liveEndpoint(_ role: Role) -> String? {
        let pidPath = value("ROVE_\(role.rawValue.uppercased())_PID_PATH") ?? "\(home)/.rove/\(role.rawValue).pid"
        guard let pid = Self.read(pidPath).flatMap({ Int32($0) }), pid > 1, kill(pid, 0) == 0,
              let recorded = Self.read((pidPath as NSString).deletingPathExtension + ".endpoint")?.nonEmpty,
              FileManager.default.fileExists(atPath: (recorded as NSString).deletingLastPathComponent)
        else { return nil }
        return recorded
    }

    private static func read(_ path: String) -> String? {
        (try? String(contentsOfFile: path, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Unix socket paths stop at 104 bytes; a longer one moves to the temporary directory under the home's hash.
    static func fit(_ natural: String, home: String, _ role: Role, tmp: String? = nil) -> String {
        if natural.utf8.count <= 100 { return natural }
        let tag = Insecure.SHA1.hash(data: Data(home.utf8)).prefix(4).map { String(format: "%02x", $0) }.joined()
        var dir = tmp ?? ProcessInfo.processInfo.environment["TMPDIR"]?.nonEmpty ?? "/tmp"
        if dir.count > 1, dir.hasSuffix("/") { dir.removeLast() }
        return "\(dir)/rove-\(tag)-\(role.rawValue).sock"
    }
}

extension String {
    var nonEmpty: String? { isEmpty ? nil : self }
}
