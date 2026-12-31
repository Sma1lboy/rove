date -u +%T
export PATH=$HOME/.bun/bin:$PATH
cp $K/in/cam/*.ts $K/cam/
T=/private/var/keep/out/takes
rm -rf $T/g1 $T/g2 $T/rectest.mov /private/var/keep/out/bench
P="Install Command Line Developer Tools"
osascript -e "tell application \"System Events\" to tell process \"$P\" to get {name of every button of window 1, value of every static text of window 1}" 2>&1 | cut -c1-160
osascript -e 'tell application "Rove" to quit' >/dev/null 2>&1; sleep 2; rove daemon stop >/dev/null 2>&1
rm -rf ~/.local/bin/claude ~/.local/share/claude ~/.local/state/claude ~/.cache/claude ~/.claude ~/.claude.json ~/.claude.json.backup
rmdir ~/.local/bin ~/.local/share ~/.local/state ~/.local 2>/dev/null
sudo rm -rf /Library/Developer/CommandLineTools; sudo rm -f /var/db/xcode_select_link; for p in $(pkgutil --pkgs | grep -i CLTools); do sudo pkgutil --forget $p >/dev/null 2>&1; done
ls /Library/Developer/CommandLineTools 2>&1 | head -1 | cut -c1-80
cd $K/in && bash fresh.sh; sleep 7
mkdir -p $T; cd $K/cam
export OUT=$T DSF=1 SURFACE=3840,2160
bun setup.ts g4 04 05 2>&1 | cut -c1-400 | tail -12
$K/bin/vd 1920 1080 mirror > /tmp/vd.log 2>&1 & VD=$!
sleep 4; cat /tmp/vd.log | tr '\n' ' '
osascript -e 'tell application "Rove" to activate' -e 'tell application "System Events" to tell process "Rove" to set position of window 1 to {320, 160}' -e 'tell application "System Events" to tell process "Rove" to set size of window 1 to {1280, 720}' -e 'tell application "System Events" to tell process "Rove" to get {position of window 1, size of window 1}' 2>&1
sleep 1
bun setup.ts g4 06 2>&1 | cut -c1-400 | tail -40
ls -la $T/g4/06/screen.mov | cut -c20-; $K/bin/mov $T/g4/06/screen.mov
kill $VD; sleep 3; $K/bin/modes | head -1
bun setup.ts g4 07 08 2>&1 | cut -c1-400 | tail -16
bun look.ts $T/g4 $O 2>&1 | cut -c1-1500 | tail -30
cp $T/g4/marks.json $O/marks-g4.json; du -sh $T/g4 $T | tr '\n' ' '; ls $O | wc -l
date -u +%T
