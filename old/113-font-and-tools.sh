osascript -e 'tell application "System Events" to tell process "FontRegistryUIAgent" to click button "下载" of window 1' 2>&1 | head -1
P="Install Command Line Developer Tools"
se() { osascript -e "tell application \"System Events\" to tell process \"$P\" to $1" 2>&1; }
t0=$(date +%s); k=0
for i in $(seq 1 130); do
  sleep 3
  info=$(se 'get {name of every button of window 1, value of every static text of window 1}' | cut -c1-220)
  key=$(echo "$info" | sed 's/[0-9][0-9.]*//g' | cut -c1-60)
  if [ "$key" != "$last" ] || [ $((i % 12)) = 0 ]; then last="$key"; k=$((k+1)); n=$(printf %02d $k); screencapture -x $O/a-$n.png; echo "$(( $(date +%s)-t0 ))s a-$n $info"; fi
  case "$info" in *同意*) se 'click button "同意" of window 1' | head -1 ;; esac
  case "$info" in *完成*) break ;; esac
  [ $i = 4 ] && osascript -e 'tell application "System Events" to get name of every process whose (count of windows) > 0' 2>&1
done
echo "ended at $(( $(date +%s)-t0 ))s"; xcode-select -p; ls /Library/Developer/CommandLineTools/usr/bin/git
se 'get {name of every button of window 1, value of every static text of window 1, position of window 1, size of window 1}'
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
console.log("BEFORE-DONE: " + await T(260, /^.*?开始第一个会话/)); await c.shot("b-before-done")
process.exit(0)
S
$K/bin/node /tmp/a.mjs
