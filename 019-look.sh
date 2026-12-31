export PATH=$HOME/.bun/bin:$PATH
tail -12 ~/Library/Logs/Rove/desktop.log; tail -20 ~/.rove/daemon.log; screencapture -x $O/screen.png
osascript -e 'tell application "System Events" to get {name, title, position, size} of every window of (every process whose background only is false)' 2>&1
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
console.log(await c.connect(/./)); await c.shot("now"); console.log(await c.text())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
