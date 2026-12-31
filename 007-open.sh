date +%s
osascript -e 'tell application "System Events" to tell process "CoreServicesUIAgent" to get {name, role} of every UI element of window 1' 2>&1
osascript -e 'tell application "System Events" to tell process "CoreServicesUIAgent" to click button "Open" of window 1' 2>&1
bash $K/shots.sh $O open 8 0.5
osascript -e 'tell application "System Events" to get {position, size} of window 1 of process "Rove"'
cat ~/Library/Logs/Rove/desktop.log; ls ~/Library/Logs
