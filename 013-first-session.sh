cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.click("Claude", "[data-engine=claude] button"); await c.sleep(900); await c.shot("01-claude-open")
await c.click("Not installed (6)"); await c.sleep(900); await c.shot("02-others-open")
await c.click("Close"); await c.sleep(800)
await c.click("Start your first session"); await c.sleep(2500); await c.shot("03-new-session")
console.log("-----\n" + await c.text()); console.log("-----\n" + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
