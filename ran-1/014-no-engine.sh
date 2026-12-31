cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.click("Choose an engine"); await c.sleep(1200); await c.shot("01-choose-engine")
console.log("-----\n" + await c.buttons())
await c.key("Escape","Escape",27); await c.sleep(400)
await c.click("Describe a task or ask a question", "textarea,[contenteditable]"); await c.type("Make a one-page website for my bakery"); await c.sleep(400)
await c.click("Start session"); await c.sleep(4000); await c.shot("02-started")
console.log("-----\n" + await c.text()); console.log("-----\n" + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
