osascript -e 'tell application "Safari" to quit' 2>&1 | head -1
osascript -e 'tell application "Rove" to quit' >/dev/null 2>&1; sleep 2
export PATH=$HOME/.bun/bin:$PATH; rove daemon stop >/dev/null 2>&1
ls -a ~ | tr '\n' ' '; echo; ls ~/.local ~/.local/share ~/.local/state ~/.cache 2>/dev/null | tr '\n' ' '; echo
rm -rf ~/.local/bin/claude ~/.local/share/claude ~/.local/state/claude ~/.cache/claude ~/.claude ~/.claude.json ~/.claude.json.backup
rmdir ~/.local/bin ~/.local/share ~/.local/state ~/.local 2>/dev/null
sudo rm -rf /Library/Developer/CommandLineTools; sudo rm -f /var/db/xcode_select_link
pkgutil --pkgs | grep -i -E "CLTools|DeveloperTools" | tr '\n' ' '; echo
for p in $(pkgutil --pkgs | grep -i CLTools); do sudo pkgutil --forget $p | tail -1; done
xcode-select -p 2>&1 | head -1; git --version 2>&1 | head -2
rm -rf ~/.rove ~/.config/rove ~/Library/Application\ Support/@sma1lboy ~/Library/Application\ Support/Rove
/bin/zsh -lic 'for c in node npm bun rove claude git brew; do echo "$c -> $(command -v $c)"; done' 2>&1 | tr '\n' ' '
ls ~/Library/Fonts 2>/dev/null | head -3; system_profiler SPFontsDataType 2>/dev/null | grep -c -i "STHeiti"
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
