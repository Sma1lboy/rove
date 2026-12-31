export PATH=$HOME/.bun/bin:$PATH
rove api pty-list --pretty 2>&1 | head -60
cat ~/.rove/client.log | tail -20; cat ~/.rove/pty.log | tail; ls ~/.rove ~/.rove/bridge; cat ~/.rove/tasks.json | head -60
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.shot("01-now"); await c.click("New session"); await c.sleep(1500); await c.click("Make a one-page"); await c.sleep(2500); await c.shot("02-back")
console.log(await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
