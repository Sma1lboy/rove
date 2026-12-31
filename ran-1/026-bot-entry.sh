export PATH=$HOME/.bun/bin:$PATH
date -u +%T; xcode-select -p 2>&1 | head -1; ls /Library/Developer/CommandLineTools/usr/bin/git 2>&1 | head -1
osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to get value of every static text of window 1' 2>&1 | cut -c1-200
cat > /tmp/b.mjs <<S
import * as c from "$K/cdp.mjs"
const T = async (n) => (await c.text()).replace(/\s+/g," ").slice(0,n)
await c.connect(); await c.scale(2)
console.log("ARIA: " + await c.ev("JSON.stringify([...document.querySelectorAll('nav button, nav [role=button]')].slice(0,14).map(b=>[(b.getAttribute('aria-label')||b.innerText||'').trim().slice(0,30), b.getAttribute('aria-pressed'), b.getAttribute('aria-expanded'), b.getAttribute('aria-current')]))"))
await c.click("Bot"); await c.sleep(1500)
console.log("DIALOG: " + await c.ev("[...document.querySelectorAll('[role=dialog],[role=menu],[data-field]')].map(d=>(d.getAttribute('data-field')||d.getAttribute('role'))+':'+(d.innerText||'').replace(/\\\\s+/g,' ').slice(0,200)).join(' || ')"))
await c.shot("01-bot-click-2"); console.log("TXT: " + await T(600))
await c.click("新建会话"); await c.sleep(1500); await c.shot("02-new-session-zh"); console.log("NEW: " + (await T(900)).replace(/^.*?模组/,"")); console.log("BTN: " + (await c.buttons()).replace(/^.*?模组 \| /,""))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
