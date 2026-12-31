# back to a computer that has Rove installed and never opened it
export PATH=$HOME/.bun/bin:$PATH
osascript -e 'tell application "Rove" to quit' >/dev/null 2>&1; sleep 2
rove daemon stop >/dev/null 2>&1; sleep 1
rm -rf ~/.rove ~/.config/rove; for d in ~/Library/Application\ Support/*ove*; do echo "clear $d"; rm -rf "$d"; done
osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to click button "Cancel" of window 1' >/dev/null 2>&1
env -i HOME="$HOME" USER="$USER" PATH=/usr/bin:/bin /usr/bin/open -a /Applications/Rove.app --args --remote-debugging-port=9333 $FRESH_ARGS
