cd ~/Downloads
time curl -fsSLO https://github.com/Sma1lboy/rove/releases/download/desktop/Rove-mac-arm64.dmg
xattr -w com.apple.quarantine "0083;$(printf %x $(date +%s));Safari;$(uuidgen)" Rove-mac-arm64.dmg
ls -la; xcrun stapler validate Rove-mac-arm64.dmg 2>&1 | tail -1; spctl -a -vv -t open --context context:primary-signature Rove-mac-arm64.dmg 2>&1
defaults write com.apple.finder CreateDesktop -bool true
open Rove-mac-arm64.dmg; sleep 12
screencapture -x $O/dmg.png
hdiutil info | grep -i volumes; ls -la /Volumes/*/ | head -20
osascript -e 'tell application "System Events" to get name of every process whose visible is true' 2>&1
osascript -e 'tell application "Finder" to get bounds of front window' 2>&1
system_profiler SPDisplaysDataType | sed -n 1,30p
