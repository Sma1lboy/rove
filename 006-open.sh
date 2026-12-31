cat > $K/shots.sh <<'S'
# shots.sh <dir> <prefix> <count> <gap>: time-stamped screenshots
for i in $(seq -w $3); do screencapture -x "$1/$2-$i.png"; echo "$2-$i $(date +%s)"; sleep $4; done
S
date +%s; $K/bin/click click 1069 685; bash $K/shots.sh $O open 8 0.7
osascript -e 'tell application "System Events" to get {position, size} of window 1 of process "Rove"'
cat ~/Library/Logs/Rove/desktop.log
