cat > /tmp/modes.swift <<'S'
import CoreGraphics
let d = CGMainDisplayID()
let opts = [kCGDisplayShowDuplicateLowResolutionModes: kCFBooleanTrue] as CFDictionary
for m in (CGDisplayCopyAllDisplayModes(d, opts) as! [CGDisplayMode]) { print(m.width, m.height, m.pixelWidth, m.pixelHeight, m.isUsableForDesktopGUI()) }
S
( export DEVELOPER_DIR=$(ls -d $K/apps/Xcode_27.1*.app/Contents/Developer | head -1); X=$DEVELOPER_DIR/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc; SDK=$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk; $X -sdk $SDK -O /tmp/modes.swift -o /tmp/modes 2>&1 | tail -3 )
/tmp/modes | sort -u | tr '\n' ';'
echo; system_profiler SPDisplaysDataType 2>/dev/null | grep -E "Resolution|Retina|Display Type|UI Looks" | head
