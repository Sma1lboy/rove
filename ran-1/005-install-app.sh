$K/bin/modes 1920 1080 1920; sleep 3
osascript -e 'tell application "Finder" to get bounds of front window'
osascript -e 'tell application "Finder" to set bounds of front window to {400,200,940,580}'; sleep 1
screencapture -x $O/a-dmg.png
# drag Rove onto Applications the way a person does (icon centres measured from the window)
$K/bin/click drag 540 412 800 412; sleep 6
screencapture -x $O/b-dragged.png
ls -d /Applications/Rove.app && xattr -l /Applications/Rove.app
open -a Finder /Applications; sleep 2; screencapture -x $O/c-apps.png
date +%T.%N; env -i HOME="$HOME" USER="$USER" PATH=/usr/bin:/bin /usr/bin/open /Applications/Rove.app & 
for i in 1 2 3 4 5 6 7 8; do sleep 1.5; screencapture -x $O/d-open-$i.png; done
osascript -e 'tell application "System Events" to get {name, title} of every window of (every process whose visible is true)' 2>&1
ps -axo pid,command | grep -i "Rove.app" | grep -v grep | cut -c1-160
