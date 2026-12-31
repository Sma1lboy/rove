export PATH=$HOME/.bun/bin:$PATH
osascript -e 'tell application "Rove" to quit' >/dev/null 2>&1; sleep 2
ls ~/Library/Application\ Support/@sma1lboy 2>&1 | head; rm -rf ~/Library/Application\ Support/@sma1lboy
bash fresh.sh
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.sleep(5000); await c.shot("01-first-open-claude-installed")
console.log("BUTTONS1: " + await c.buttons())
console.log("TEXT1: " + (await c.text()).replace(/\s+/g," ").slice(0,700))
const b = await c.where("Sign in to Claude")
if (b) { await c.click("Sign in to Claude"); for (const i of [1,2,3,4]) { await c.sleep(2500); await c.shot("02-signin-"+i) } }
else { console.log("no Sign in to Claude button") }
console.log("BUTTONS2: " + await c.buttons())
console.log("TEXT2: " + (await c.text()).replace(/\s+/g," ").slice(0,900))
process.exit(0)
S
$K/bin/node /tmp/a.mjs
screencapture -x $O/03-desktop.png
rove api list --fields id,title,status,command 2>&1 | head -c 600; echo
ID=$(rove api list --fields id 2>/dev/null | grep -oE '01[A-Z0-9]{24}' | head -1); echo "ID=$ID"
[ -n "$ID" ] && rove api read-screen --task-id $ID 2>&1 | head -c 2500
rove api schema 2>&1 | grep -i -E "screen|read-" | head -8
