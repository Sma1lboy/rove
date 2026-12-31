date -u +%T
export PATH=$HOME/.bun/bin:$PATH
cp $K/in/cam/*.ts $K/cam/
# what the last try left on the screen
P="Install Command Line Developer Tools"
for i in 1 2 3; do osascript -e "tell application \"System Events\" to tell process \"$P\" to get {name of every button of window 1, value of every static text of window 1}" 2>&1 | cut -c1-200; osascript -e "tell application \"System Events\" to tell process \"$P\" to click button \"取消\" of window 1" >/dev/null 2>&1 || break; sleep 1; done
ls /Library/Developer/CommandLineTools 2>&1 | head -2 | tr '\n' ' '; ps ax | grep -c "[s]oftwareupdate"
osascript -e 'tell application "Rove" to quit' >/dev/null 2>&1; sleep 2; rove daemon stop >/dev/null 2>&1
rm -rf ~/.local/bin/claude ~/.local/share/claude ~/.local/state/claude ~/.cache/claude ~/.claude ~/.claude.json ~/.claude.json.backup
rmdir ~/.local/bin ~/.local/share ~/.local/state ~/.local 2>/dev/null
sudo rm -rf /Library/Developer/CommandLineTools; sudo rm -f /var/db/xcode_select_link; for p in $(pkgutil --pkgs | grep -i CLTools); do sudo pkgutil --forget $p | tail -1; done
cd $K/in && bash fresh.sh; sleep 7
T=/private/var/keep/out/takes; mkdir -p $T; cd $K/cam
export OUT=$T DSF=1 SURFACE=3840,2160
bun setup.ts g3 04 05 2>&1 | cut -c1-400 | tail -12
$K/bin/vd 1920 1080 mirror > /tmp/vd.log 2>&1 & VD=$!
sleep 4; cat /tmp/vd.log | tr '\n' ' '
osascript -e 'tell application "Rove" to activate' -e 'tell application "System Events" to tell process "Rove" to set position of window 1 to {320, 160}' -e 'tell application "System Events" to tell process "Rove" to set size of window 1 to {1280, 720}' -e 'tell application "System Events" to tell process "Rove" to get {position of window 1, size of window 1}' 2>&1
sleep 1
bun setup.ts g3 rectest 2>&1 | tail -3; ls -la $T/rectest.mov | cut -c20-; $K/bin/mov $T/rectest.mov
bun setup.ts g3 06 2>&1 | cut -c1-400 | tail -40
ls -la $T/g3/06/screen.mov | cut -c20-; $K/bin/mov $T/g3/06/screen.mov
ls /Library/Developer/CommandLineTools 2>&1 | head -2 | tr '\n' ' '
kill $VD; sleep 3; $K/bin/modes | head -1
bun setup.ts g3 07 08 2>&1 | cut -c1-400 | tail -16
bun look.ts $T/g3 $O 2>&1 | cut -c1-1500 | tail -30
cp $T/g3/marks.json $O/marks-g3.json; du -sh $T/g3 | tr '\n' ' '; ls $O | wc -l
date -u +%T
