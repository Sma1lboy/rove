ls ~/Library/Application\ Support | tr '\n' ' '
bash fresh.sh
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.sees("coding agent is installed"); await c.sleep(1000); await c.shot("01-welcome")
await c.click("Set up an agent"); await c.sleep(1800); await c.shot("02-engines")
await c.click("Close"); await c.sleep(600)
await c.click("Start your first session"); await c.sleep(1500); await c.shot("03-new-session")
await c.click("Describe a task or ask a question", "textarea,[contenteditable]"); await c.type("Make a one-page website for my bakery"); await c.sleep(400)
await c.click("Start session"); await c.sleep(4000); await c.shot("04-started")
await c.ev("window.__log=[];new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes){const s=(n.innerText||n.textContent||'').trim();if(s)window.__log.push(s.slice(0,200))}}).observe(document.body,{childList:true,subtree:true})")
await c.click("Install"); for (const i of [1,2,3,4,5,6]) { await c.sleep(900); await c.shot("05-install-"+i) }
console.log(await c.ev("window.__log.join('\\n--\\n').slice(0,4000)"))
console.log("-----\n" + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
export PATH=$HOME/.bun/bin:$PATH; rove api pty-list 2>&1 | grep -oE '"key":"[^"]*"|npm install[^"]{0,60}' | head
