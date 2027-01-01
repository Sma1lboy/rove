date -u +%T; sw_vers | tr '\n' ' '; sysctl -n hw.ncpu hw.memsize | tr '\n' ' '; echo
# the display tool, built while a compiler is still at hand
cat > /tmp/m2.swift <<'S'
import CoreGraphics
let d = CGMainDisplayID(), a = CommandLine.arguments
let m = (CGDisplayCopyAllDisplayModes(d, nil) as! [CGDisplayMode]).first { $0.width == Int(a[1])! && $0.height == Int(a[2])! }!
var c: CGDisplayConfigRef?
CGBeginDisplayConfiguration(&c); CGConfigureDisplayWithDisplayMode(c, d, m, nil); print(CGCompleteDisplayConfiguration(c, .permanently).rawValue)
S
swiftc -O /tmp/m2.swift -o $K/bin/mode 2>&1 | tail -3; ls -la $K/bin | tail -6
# a new Mac has none of these
sudo mv /opt/homebrew $K/homebrew 2>/dev/null
mkdir -p $K/ulb; sudo mv /usr/local/bin/* $K/ulb/ 2>/dev/null
for f in .zshrc .bashrc .zprofile .profile .bash_profile .zshenv .bun .npm .local .cargo .nvm .volta .claude .claude.json; do [ -e ~/$f ] && mv ~/$f $K/home$f; done
sudo mkdir -p $K/pathsd; sudo mv /etc/paths.d/* $K/pathsd/ 2>/dev/null
# Xcode and Apple's command line tools out of sight: /usr/bin/git is only Apple's stub again
mkdir -p $K/apps; sudo mv /Applications/Xcode*.app $K/apps/; sudo mv /Library/Developer/CommandLineTools $K/apps/ 2>/dev/null; sudo rm -f /var/db/xcode_select_link
for p in $(pkgutil --pkgs | grep -i CLTools); do sudo pkgutil --forget $p | tail -1; done
xcode-select -p 2>&1 | head -1
$K/bin/mode 1920 1080; sleep 3
sudo scutil --set ComputerName "MacBook"; sudo scutil --set LocalHostName MacBook; sudo scutil --set HostName MacBook
# a Mac set to Simplified Chinese
defaults write -g AppleLanguages -array zh-Hans-CN en-CN; defaults write -g AppleLocale zh_CN; defaults read -g AppleLanguages | tr '\n' ' '
cp cdp.mjs more.mjs fresh.sh $K/
cd ~/Downloads && curl -fsSLO https://github.com/Sma1lboy/rove/releases/download/desktop/Rove-mac-arm64.dmg; ls -la ~/Downloads | tail -1
hdiutil attach -nobrowse Rove-mac-arm64.dmg | tail -1; V=$(ls -d /Volumes/Rove* | head -1); cp -R "$V/Rove.app" /Applications/; hdiutil detach "$V" | tail -1
defaults read /Applications/Rove.app/Contents/Info CFBundleShortVersionString
# Rove itself, with the same line Desktop's first page runs, then the newest build of main
s=$SECONDS; curl -fsSL https://rove.run/install.sh | sh 2>&1 | tail -3; echo "install took $((SECONDS-s))s"
export PATH=$HOME/.bun/bin:$PATH; rove --version
for i in 1 2 3 4 5; do bun install -g @sma1lboy/rove@next 2>&1 | tail -1; rove --version && break; sleep 8; done
# the camera's own tools, out of the film's sight
mkdir -p $K/cam && cd $K/cam && echo '{"name":"cam","private":true}' > package.json && bun add @playwright/test@1.61.1 2>&1 | tail -2
screencapture -x $O/desk.png; sips -g pixelWidth -g pixelHeight $O/desk.png | tail -2
/bin/zsh -lic 'for c in node npm bun rove claude git brew python3; do echo "$c -> $(command -v $c)"; done' 2>&1 | tr '\n' ' '
# the camera's files, and three tools built with the compiler that is out of sight: the display's modes, a second display with two pixels a point, a movie's facts
mkdir -p $K/cam && cp $K/in/cam/*.ts $K/in/cam/vd.m $K/cam/
export DEVELOPER_DIR=$(ls -d $K/apps/Xcode*.app/Contents/Developer | tail -1); TC=$DEVELOPER_DIR/Toolchains/XcodeDefault.xctoolchain/usr/bin; SDK=$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
cat > /tmp/modes.swift <<'S'
import CoreGraphics
let opts = [kCGDisplayShowDuplicateLowResolutionModes: kCFBooleanTrue] as CFDictionary
var ids = [CGDirectDisplayID](repeating: 0, count: 8); var n: UInt32 = 0; CGGetOnlineDisplayList(8, &ids, &n)
for d in ids[0..<Int(n)] { print("display", d, CGDisplayPixelsWide(d), CGDisplayPixelsHigh(d), "main", CGDisplayIsMain(d), "mirror of", CGDisplayMirrorsDisplay(d))
  print(Set((CGDisplayCopyAllDisplayModes(d, opts) as! [CGDisplayMode]).filter { $0.pixelWidth != $0.width }.map { "\($0.width)x\($0.height)@\($0.pixelWidth / $0.width)" }).sorted().joined(separator: " ")) }
S
$TC/swiftc -sdk $SDK -O /tmp/modes.swift -o $K/bin/modes 2>&1 | tail -3; $K/bin/modes | head -2
$TC/clang -isysroot $SDK -fobjc-arc -framework Cocoa $K/cam/vd.m -o $K/bin/vd 2>&1 | tail -5
cat > /tmp/mov.swift <<'S'
import AVFoundation
let a = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
for t in a.tracks(withMediaType: .video) { print("movie", t.naturalSize, "nominal", t.nominalFrameRate, "seconds", CMTimeGetSeconds(a.duration), "codec", t.formatDescriptions.map { CMFormatDescriptionGetMediaSubType($0 as! CMFormatDescription) }) }
S
$TC/swiftc -sdk $SDK -O /tmp/mov.swift -o $K/bin/mov 2>&1 | grep -v warning | tail -3
ls -la $K/bin | cut -c30- | tr '\n' ' '; echo
df -h / | tail -1; date -u +%T
