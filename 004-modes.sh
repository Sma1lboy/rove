cat > /tmp/m.swift <<'S'
import CoreGraphics
import Foundation
let d = CGMainDisplayID()
let o = [kCGDisplayShowDuplicateLowResolutionModes: true] as CFDictionary
let all = CGDisplayCopyAllDisplayModes(d, o) as! [CGDisplayMode]
let a = CommandLine.arguments
if a.count > 1 { let m = all.first { $0.width == Int(a[1])! && $0.height == Int(a[2])! && $0.pixelWidth == Int(a[3])! }!; print(CGDisplaySetDisplayMode(d, m, nil).rawValue); sleep(2) }
else { for m in all { print(m.width, m.height, m.pixelWidth, m.pixelHeight, m.refreshRate) } }
S
xcrun swiftc -O /tmp/m.swift -o $K/bin/modes 2>&1 | tail -3; $K/bin/modes
