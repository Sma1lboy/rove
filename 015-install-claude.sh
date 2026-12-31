cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.click("Install"); await c.sleep(7000); await c.shot("01-installing")
await c.sleep(4000); await c.shot("02-installed")
console.log("-----\n" + await c.text()); console.log("-----\n" + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
ls -la ~/.bun/bin ~/.local/bin 2>&1
