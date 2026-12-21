import Foundation

/// Where this app's own temporary files go: the user's folder on the system disk, whatever TMPDIR says.
/// With TMPDIR on an external disk, Ghostty's first write there hung the main thread before any window was up. Most likely
/// macOS was waiting for the person to allow access to that disk.
/// Rove's own processes keep the TMPDIR they were given, since long socket paths are built from it.
public enum Scratch {
    static let inherited = ProcessInfo.processInfo.environment["TMPDIR"]?.nonEmpty

    /// Call before anything asks for a temporary directory.
    public static func useSystemFolder() {
        _ = inherited
        var path = [CChar](repeating: 0, count: Int(PATH_MAX))
        if confstr(_CS_DARWIN_USER_TEMP_DIR, &path, path.count) > 0 { setenv("TMPDIR", path, 1) }
    }
}
