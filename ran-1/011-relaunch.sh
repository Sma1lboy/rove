cp cdp.mjs $K/cdp.mjs
osascript -e 'tell application "System Events" to get {name, title, position, size} of every window of process "Install Command Line Developer Tools"' 2>&1
osascript -e 'tell application "System Events" to get name of every process whose background only is false' 2>&1
ps -axo pid,ppid,command | grep -iE "rove|bun" | grep -v grep | cut -c1-170
tail -30 ~/.rove/daemon.log
# bring Apple's window forward to see what a person gets
osascript -e 'tell application "Install Command Line Developer Tools" to activate' 2>&1; sleep 1.5; screencapture -x $O/clt.png
grep -n "" ~/.zshrc; ls ~/.rove
