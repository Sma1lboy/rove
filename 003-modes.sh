export DEVELOPER_DIR=$K/dev
cat > /tmp/m.swift <<'S'
import CoreGraphics
let d = CGMainDisplayID()
let o = [kCGDisplayShowDuplicateLowResolutionModes: true] as CFDictionary
for m in CGDisplayCopyAllDisplayModes(d, o) as! [CGDisplayMode] { print(m.width, m.height, m.pixelWidth, m.pixelHeight, m.refreshRate) }
S
xcrun swiftc -O /tmp/m.swift -o $K/bin/modes 2>&1 | tail -3; $K/bin/modes
sw_vers; sysctl -n machdep.cpu.brand_string hw.memsize hw.ncpu
xattr -l ~/Downloads/Rove-mac-arm64.dmg
