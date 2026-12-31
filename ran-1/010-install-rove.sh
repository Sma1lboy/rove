export DEVELOPER_DIR=$(ls -d $K/apps/Xcode_27.1*.app/Contents/Developer | head -1); ls -la $K/apps | head; X=$DEVELOPER_DIR/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc; SDK=$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
cat > /tmp/m2.swift <<'S'
import CoreGraphics
let d = CGMainDisplayID(), a = CommandLine.arguments
let m = (CGDisplayCopyAllDisplayModes(d, nil) as! [CGDisplayMode]).first { $0.width == Int(a[1])! && $0.height == Int(a[2])! }!
var c: CGDisplayConfigRef?
CGBeginDisplayConfiguration(&c); CGConfigureDisplayWithDisplayMode(c, d, m, nil); print(CGCompleteDisplayConfiguration(c, .permanently).rawValue)
S
$X -sdk $SDK -O /tmp/m2.swift -o $K/bin/mode 2>&1 | tail -3
$K/bin/mode 1920 1080; sleep 4
osascript -e 'tell application "Rove" to activate'; sleep 1
P=$(osascript -e 'tell application "System Events" to get position of window 1 of process "Rove"'); echo "pos $P"
WX=${P%%,*}; WY=${P##* }
screencapture -x -C $O/before.png; sips -g pixelWidth -g pixelHeight $O/before.png | tail -2
date +%s; $K/bin/click click $((WX+84)) $((WY+181)); bash $K/shots.sh $O inst 50 0.3
cat ~/Library/Logs/Rove/desktop.log
