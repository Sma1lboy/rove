export PATH=$HOME/.bun/bin:$PATH
cat > /tmp/b.mjs <<S
import * as c from "$K/cdp.mjs"
const T = async (n) => (await c.text()).replace(/\s+/g," ").slice(0,n)
await c.connect(); await c.scale(2)
if (!(await c.where("Install (1)"))) { await c.click("Settings"); await c.sleep(1200); await c.click("Engines"); await c.sleep(1200) }
await c.click("Install (1)"); await c.sleep(2500); await c.shot("01-skill-installed")
await c.click("Install missing (1)"); await c.sleep(2500); await c.shot("02-hooks-installed")
const t = await c.text(); console.log("AFTER: " + t.replace(/\s+/g," ").match(/Engine integrations.{0,260}/)?.[0]); console.log("CUE: " + /Skill missing/.test(t))
await c.click("General"); await c.sleep(800); await c.click("中文"); await c.sleep(1500); await c.shot("03-general-zh")
await c.ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>/Close|关闭/.test(x.getAttribute('aria-label')||'')&&x.closest('[role=dialog]'));if(b)b.click();return !!b})()"); await c.sleep(800)
await c.shot("04-main-zh"); console.log("MAIN: " + await T(500)); console.log("BTN: " + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/b.mjs
ls -la ~/.claude 2>&1 | head -12; ls ~/.claude/skills 2>&1 | head; head -c 700 ~/.claude/settings.json 2>&1
