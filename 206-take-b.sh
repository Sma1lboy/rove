date -u +%T
export PATH=$HOME/.bun/bin:$PATH
cp $K/in/cam/*.ts $K/cam/
# back to a Mac without Claude
osascript -e 'tell application "Rove" to quit' >/dev/null 2>&1; sleep 2; rove daemon stop >/dev/null 2>&1
rm -rf ~/.local/bin/claude ~/.local/share/claude ~/.local/state/claude ~/.cache/claude ~/.claude ~/.claude.json ~/.claude.json.backup
rmdir ~/.local/bin ~/.local/share ~/.local/state ~/.local 2>/dev/null
/bin/zsh -lic 'for c in claude git; do echo "$c -> $(command -v $c)"; done' 2>&1 | tr '\n' ' '; xcode-select -p 2>&1 | head -1
cd $K/in && bash fresh.sh; sleep 7
T=/private/var/keep/out/takes; mkdir -p $T; cd $K/cam
export OUT=$T DSF=1 SURFACE=3840,2160
bun setup.ts g2 04 05 2>&1 | cut -c1-500 | tail -14
# Apple's dialog: the screen itself at two pixels a point, the window 1280x720 points
$K/bin/vd 1920 1080 mirror > /tmp/vd.log 2>&1 & VD=$!
sleep 4; cat /tmp/vd.log | tr '\n' ' '
osascript -e 'tell application "Rove" to activate' -e 'tell application "System Events" to tell process "Rove" to set position of window 1 to {320, 160}' -e 'tell application "System Events" to tell process "Rove" to set size of window 1 to {1280, 720}' -e 'tell application "System Events" to tell process "Rove" to get {position of window 1, size of window 1}' 2>&1
sleep 1
mkdir -p $T/g2/06
$K/bin/node -e 'console.log(Date.now()/1000)' > $T/g2/06/screen-began.txt; screencapture -x -V 320 $T/g2/06/screen.mov > /tmp/rec.log 2>&1 & REC=$!
sleep 1.5
bun setup.ts g2 06 2>&1 | cut -c1-500 | tail -24
sleep 2; kill -INT $REC 2>/dev/null; for i in $(seq 20); do kill -0 $REC 2>/dev/null || break; sleep 1; done
ls -la $T/g2/06/screen.mov | cut -c20-; $K/bin/mov $T/g2/06/screen.mov; cat $T/g2/06/screen-began.txt; cat /tmp/rec.log | head -3
xcode-select -p; git --version 2>&1 | head -1
kill $VD; sleep 3; $K/bin/modes | head -1
bun setup.ts g2 07 08 2>&1 | cut -c1-500 | tail -14
bun look.ts $T/g2 $O 2>&1 | cut -c1-1500 | tail -30
cp $T/g2/marks.json $O/marks-g2.json; du -sh $T/g2 | tr '\n' ' '; ls $O | wc -l
date -u +%T
