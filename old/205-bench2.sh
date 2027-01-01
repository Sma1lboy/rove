date -u +%T
export PATH=$HOME/.bun/bin:$PATH
cp $K/in/cam/*.ts $K/cam/; cd $K/cam
bun bench2.ts lens3:png lens3:jpeg:100 lens3:jpeg:92 lens15:png 2>&1 | cut -c1-300 | tail -8
# the same on a display with two pixels a point, the window 1920×1080 points
$K/bin/vd 2560 1440 mirror > /tmp/vd.log 2>&1 & VD=$!
sleep 4; cat /tmp/vd.log; $K/bin/modes | head -1
( cd $K/in && bash fresh.sh ); sleep 7
osascript -e 'tell application "System Events" to tell process "Rove" to set position of window 1 to {200, 60}' -e 'tell application "System Events" to tell process "Rove" to set size of window 1 to {1920, 1080}' -e 'tell application "System Events" to tell process "Rove" to get {position of window 1, size of window 1}' 2>&1
sleep 1
export DEVELOPER_DIR=$(ls -d $K/apps/Xcode*.app/Contents/Developer | tail -1); TC=$DEVELOPER_DIR/Toolchains/XcodeDefault.xctoolchain/usr/bin; SDK=$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
cat > /tmp/mov.swift <<'S'
import AVFoundation
let a = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
for t in a.tracks(withMediaType: .video) { print("movie", t.naturalSize, "nominal", t.nominalFrameRate, "seconds", CMTimeGetSeconds(a.duration), "codec", t.formatDescriptions.map { CMFormatDescriptionGetMediaSubType($0 as! CMFormatDescription) }) }
S
$TC/swiftc -sdk $SDK -O /tmp/mov.swift -o $K/bin/mov 2>&1 | grep -v warning | tail -3
( screencapture -x -V 9 /tmp/rec.mov > /tmp/rec.log 2>&1 & ) ; sleep 1
bun bench2.ts asis:png asis:jpeg:100 real15:png real15:jpeg:100 2>&1 | cut -c1-300 | tail -8
sleep 6; ls -la /tmp/rec.mov | cut -c20-; cat /tmp/rec.log | head -3; $K/bin/mov /tmp/rec.mov
screencapture -x /tmp/vd2.png; sips -g pixelWidth -g pixelHeight /tmp/vd2.png | tail -2 | tr '\n' ' '; sips -Z 1920 -s format jpeg -s formatOptions 60 /tmp/vd2.png --out $O/vd2.jpg >/dev/null 2>&1
mkdir -p /private/var/keep/out/bench && cp /tmp/rec.mov /tmp/b-*.png /tmp/b-*.jpg /private/var/keep/out/bench/ 2>/dev/null
kill $VD; sleep 2; $K/bin/modes | head -1
date -u +%T
