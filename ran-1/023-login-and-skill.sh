export PATH=$HOME/.bun/bin:$PATH
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.clickAt(900, 500); await c.sleep(400)
await c.key("Enter", "Enter", 13); await c.sleep(3000); await c.shot("01-after-theme")
await c.key("Enter", "Enter", 13); await c.sleep(5000); await c.shot("02-after-method")
await c.sleep(3000); await c.shot("03-later")
process.exit(0)
S
$K/bin/node /tmp/a.mjs
screencapture -x $O/04-desktop.png
osascript -e 'tell application "System Events" to get name of every process whose background only is false' 2>&1 | head -3
cat > /tmp/b.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.click("Settings"); await c.sleep(1500); await c.shot("05-settings")
console.log("SETTINGS: " + (await c.text()).replace(/\s+/g," ").slice(0,1200))
await c.click("Engines"); await c.sleep(1500)
await c.ev("(()=>{const e=[...document.querySelectorAll('*')].find(x=>x.children.length===0&&/Rove agent skill/.test(x.textContent||''));if(e)e.scrollIntoView({block:'center'});return !!e})()")
await c.sleep(800); await c.shot("06-engines-skill")
console.log("ENGINES: " + (await c.text()).replace(/\s+/g," ").slice(0,1600))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
