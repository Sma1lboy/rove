date -u +%T
# a new Mac has none of these
sudo mv /opt/homebrew $K/homebrew 2>/dev/null
mkdir -p $K/ulb; sudo mv /usr/local/bin/* $K/ulb/ 2>/dev/null
for f in .zshrc .bashrc .zprofile .profile .bash_profile .zshenv .bun .npm .local .cargo .nvm .volta .claude .claude.json; do [ -e ~/$f ] && mv ~/$f $K/home$f; done
sudo mkdir -p $K/pathsd; sudo mv /etc/paths.d/* $K/pathsd/ 2>/dev/null
# the display tool, built while a compiler is still at hand
cat > /tmp/m2.swift <<'S'
import CoreGraphics
let d = CGMainDisplayID(), a = CommandLine.arguments
let m = (CGDisplayCopyAllDisplayModes(d, nil) as! [CGDisplayMode]).first { $0.width == Int(a[1])! && $0.height == Int(a[2])! }!
var c: CGDisplayConfigRef?
CGBeginDisplayConfiguration(&c); CGConfigureDisplayWithDisplayMode(c, d, m, nil); print(CGCompleteDisplayConfiguration(c, .permanently).rawValue)
S
DEVELOPER_DIR=$K/dev xcrun swiftc -O /tmp/m2.swift -o $K/bin/mode 2>&1 | tail -3
# Xcode and Apple's command line tools out of sight: /usr/bin/git is only Apple's stub again
mkdir -p $K/apps; sudo mv /Applications/Xcode*.app $K/apps/; sudo mv /Library/Developer/CommandLineTools $K/apps/ 2>/dev/null; sudo rm -f /var/db/xcode_select_link
xcode-select -p; ls /Library/Developer
$K/bin/mode 1920 1080; sleep 3
sudo scutil --set ComputerName "MacBook"; sudo scutil --set LocalHostName MacBook; sudo scutil --set HostName MacBook
# a Mac set to Simplified Chinese
defaults write -g AppleLanguages -array zh-Hans-CN en-CN; defaults write -g AppleLocale zh_CN; defaults read -g AppleLanguages | tr '\n' ' '
cp cdp.mjs more.mjs $K/
cat > $K/shots.sh <<'S'
# shots.sh <dir> <prefix> <count> <gap>: time-stamped screenshots
for i in $(seq -w $3); do screencapture -x "$1/$2-$i.png"; echo "$2-$i $(date +%s)"; sleep $4; done
S
cd ~/Downloads && time curl -fsSLO https://github.com/Sma1lboy/rove/releases/download/desktop/Rove-mac-arm64.dmg; ls -la ~/Downloads | tail -2
hdiutil attach -nobrowse Rove-mac-arm64.dmg | tail -1; V=$(ls -d /Volumes/Rove* | head -1); cp -R "$V/Rove.app" /Applications/; ls -d /Applications/Rove.app; hdiutil detach "$V" | tail -1
defaults read /Applications/Rove.app/Contents/Info CFBundleShortVersionString
/bin/zsh -lic 'echo "PATH=$PATH"; for c in node npm bun rove claude git brew python3; do echo "$c -> $(command -v $c)"; done'
sw_vers | tr '\n' ' '; screencapture -x $O/desk.png; sips -g pixelWidth -g pixelHeight $O/desk.png | tail -2
