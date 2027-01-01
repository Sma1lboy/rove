date -u +%T
export PATH=$HOME/.bun/bin:$PATH
mkdir -p $K/cam && cp $K/in/cam/*.ts $K/in/cam/vd.m $K/cam/
cd $K/in && bash fresh.sh; sleep 7
T=/private/var/keep/out/takes; mkdir -p $T
cd $K/cam && OUT=$T DSF=1 SURFACE=3840,2160 bun setup.ts g1 04 05 2>&1 | cut -c1-700 | tail -30
bun look.ts $T/g1 $O 2>&1 | cut -c1-900 | tail -20
cp $T/g1/marks.json $O/marks-g1.json; du -sh $T | tr '\n' ' '; ls $O | wc -l
# does the display offer a mode with two pixels a point, and can a second display be made that does
export DEVELOPER_DIR=$(ls -d $K/apps/Xcode*.app/Contents/Developer | tail -1); TC=$DEVELOPER_DIR/Toolchains/XcodeDefault.xctoolchain/usr/bin; SDK=$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
echo "$DEVELOPER_DIR"
cat > /tmp/modes.swift <<'S'
import CoreGraphics
let opts = [kCGDisplayShowDuplicateLowResolutionModes: kCFBooleanTrue] as CFDictionary
var ids = [CGDirectDisplayID](repeating: 0, count: 8); var n: UInt32 = 0; CGGetOnlineDisplayList(8, &ids, &n)
for d in ids[0..<Int(n)] { print("display", d, CGDisplayPixelsWide(d), CGDisplayPixelsHigh(d), "main", CGDisplayIsMain(d), "mirror of", CGDisplayMirrorsDisplay(d))
  print(Set((CGDisplayCopyAllDisplayModes(d, opts) as! [CGDisplayMode]).filter { $0.pixelWidth != $0.width }.map { "\($0.width)x\($0.height)@\($0.pixelWidth / $0.width)" }).sorted().joined(separator: " ")) }
S
$TC/swiftc -sdk $SDK -O /tmp/modes.swift -o $K/bin/modes 2>&1 | tail -3; $K/bin/modes
$TC/clang -isysroot $SDK -fobjc-arc -framework Cocoa $K/cam/vd.m -o $K/bin/vd 2>&1 | tail -5
$K/bin/vd 1920 1080 mirror > /tmp/vd.log 2>&1 & VD=$!
sleep 4; cat /tmp/vd.log; $K/bin/modes
screencapture -x /tmp/vd.png; sips -g pixelWidth -g pixelHeight /tmp/vd.png | tail -2 | tr '\n' ' '; sips -Z 1920 -s format jpeg -s formatOptions 60 /tmp/vd.png --out $O/vd.jpg >/dev/null 2>&1
sips -c 400 700 /tmp/vd.png --out /tmp/vdc.png >/dev/null 2>&1; sips -s format jpeg -s formatOptions 80 /tmp/vdc.png --out $O/vd-centre.jpg >/dev/null 2>&1
osascript -e 'tell application "System Events" to tell process "Rove" to get {position of window 1, size of window 1}' 2>&1
kill $VD; sleep 2; $K/bin/modes | head -1
date -u +%T
