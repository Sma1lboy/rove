date -u +%T
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
xcode-select --install 2>&1 | head -2; sleep 5
screencapture -x $O/01-apple.png
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
P=$(osascript -e 'tell application "System Events" to get name of first process whose name contains "Command Line" or name contains "命令行"')
echo "P=$P"
osascript -e "tell application \"System Events\" to tell process \"$P\" to get {name of every button of window 1, value of every static text of window 1, position of window 1, size of window 1}" 2>&1
osascript -e "tell application \"System Events\" to tell process \"$P\" to click (first button of window 1 whose name is in {\"取消\", \"Cancel\", \"以后\", \"稍后\", \"Not Now\"})" 2>&1 | head -2
sleep 2; osascript -e 'tell application "System Events" to get name of every process whose background only is false'
defaults read -g AppleLanguages | tr '\n' ' '; date
