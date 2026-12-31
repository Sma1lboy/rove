cat > /tmp/m2.swift <<'S'
import CoreGraphics
let d = CGMainDisplayID(), a = CommandLine.arguments
let m = (CGDisplayCopyAllDisplayModes(d, nil) as! [CGDisplayMode]).first { $0.width == Int(a[1])! && $0.height == Int(a[2])! }!
var c: CGDisplayConfigRef?
CGBeginDisplayConfiguration(&c); CGConfigureDisplayWithDisplayMode(c, d, m, nil); print(CGCompleteDisplayConfiguration(c, .permanently).rawValue)
S
( export DEVELOPER_DIR=$(ls -d $K/apps/Xcode_27.1*.app/Contents/Developer | head -1); X=$DEVELOPER_DIR/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc; SDK=$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk; $X -sdk $SDK -O /tmp/m2.swift -o $K/bin/mode 2>&1 | tail -3 )
$K/bin/mode 1920 1080; sleep 4
screencapture -x $O/desk.png; sips -g pixelWidth -g pixelHeight $O/desk.png | tail -2
# Rove itself, with the same line Desktop's first page runs
s=$SECONDS; curl -fsSL https://rove.run/install.sh | sh 2>&1 | tail -6; echo "install took $((SECONDS-s))s"
export PATH=$HOME/.bun/bin:$PATH; rove --version; ls ~/.bun/bin
osascript -e 'tell application "System Events" to get name of every process whose background only is false' 2>&1
xcode-select -p 2>&1 | head -1
