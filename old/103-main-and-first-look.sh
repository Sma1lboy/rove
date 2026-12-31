export PATH=$HOME/.bun/bin:$PATH
for i in $(seq 30); do bun install -g @sma1lboy/rove@0.9.359-next.2404 2>&1 | tail -1; rove --version | grep -q 2404 && break; sleep 6; done; rove --version
ls ~/Library/Application\ Support | tr '\n' ' '; echo
bash fresh.sh
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
console.log(await c.connect()); await c.scale(2)
console.log("LANG " + await c.ev("navigator.language"))
await c.sees("还没有安装编程 agent", 30000); await c.sleep(1500); await c.shot("01-welcome")
console.log("TEXT: " + (await c.text()).replace(/\s+/g," ").slice(0,900)); console.log("BTN: " + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
screencapture -x $O/02-desktop.png
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
