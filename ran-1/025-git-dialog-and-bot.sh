export PATH=$HOME/.bun/bin:$PATH
P="Install Command Line Developer Tools"
osascript -e "tell application \"System Events\" to tell process \"$P\" to get {name of every button of window 1, value of every static text of window 1}" 2>&1 | cut -c1-400
osascript -e "tell application \"System Events\" to tell process \"$P\" to set frontmost to true" 2>&1; sleep 1; screencapture -x $O/00-apple-dialog.png
date -u +"install pressed %T"; osascript -e "tell application \"System Events\" to tell process \"$P\" to click button \"Install\" of window 1" 2>&1 | head -2; sleep 3
osascript -e "tell application \"System Events\" to tell process \"$P\" to get {name of every button of window 1, value of every static text of window 1}" 2>&1 | cut -c1-300
screencapture -x $O/00-apple-license.png
osascript -e "tell application \"System Events\" to tell process \"$P\" to click button \"Agree\" of window 1" 2>&1 | head -2; sleep 6
osascript -e "tell application \"System Events\" to tell process \"$P\" to get value of every static text of window 1" 2>&1 | cut -c1-300
screencapture -x $O/00-apple-progress.png
cat > /tmp/b.mjs <<S
import * as c from "$K/cdp.mjs"
const T = async (n) => (await c.text()).replace(/\s+/g," ").slice(0,n)
await c.connect(); await c.scale(2)
await c.ev("(()=>{const b=[...document.querySelectorAll('[role=dialog] button')].find(x=>/Close|关闭/.test(x.getAttribute('aria-label')||''));if(b)b.click();return !!b})()"); await c.sleep(800)
await c.click("Bot"); await c.sleep(1800); await c.shot("01-bots-page"); console.log("BOTS: " + (await T(900)).replace(/^.*?模组/,"")); console.log("BTN: " + (await c.buttons()).replace(/^.*?模组 \| /,""))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
