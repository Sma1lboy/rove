export PATH=$HOME/.bun/bin:$PATH
date -u +%T; osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to get value of every static text of window 1' 2>&1 | cut -c1-200
cat > /tmp/b.mjs <<S
import * as c from "$K/cdp.mjs"
const T = async (n) => (await c.text()).replace(/\s+/g," ").replace(/^.*?未分组/,"").slice(0,n)
await c.connect(); await c.scale(2)
if (!(await c.where("自定义 Bot"))) { await c.click("Bot"); await c.sleep(1500) }
await c.click("Rove 管理会话"); await c.sleep(1200); await c.shot("01-rove-role"); console.log("ROLE: " + await T(700))
console.log("BTN: " + (await c.buttons()).replace(/^.*?设置 \| /,""))
const b = await c.where("设置 Rove") || await c.where("添加 Rove") || await c.where("设置")
await c.ev("(()=>{const b=[...document.querySelectorAll('button')].filter(x=>/^(设置|添加|创建)/.test((x.innerText||'').trim())&&!x.closest('nav'));return b.map(x=>x.innerText.trim()).join('|')})()").then(x=>console.log("CAND: "+x))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
