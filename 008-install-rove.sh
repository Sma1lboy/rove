mkdir -p $K/apps; sudo mv /Applications/Xcode*.app $K/apps/; sudo mv /Library/Developer/CommandLineTools $K/apps/ 2>/dev/null; sudo rm -f /var/db/xcode_select_link
xcode-select -p; ls /Library/Developer
/usr/bin/git --version 2>&1; sleep 3; screencapture -x $O/git-stub.png
osascript -e 'tell application "System Events" to get {name, title} of every window of (every process whose visible is true)' 2>&1
osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to click button "Cancel" of window 1' 2>&1
sleep 1
osascript -e 'tell application "Rove" to activate'; sleep 1
date +%s; $K/bin/click click 536 610; bash $K/shots.sh $O inst 45 0.5
cat ~/Library/Logs/Rove/desktop.log
