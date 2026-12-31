export PATH=$HOME/.bun/bin:$PATH
date -u +%T; osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to get value of every static text of window 1' 2>&1 | cut -c1-200
cat > /tmp/b.mjs <<'S'
const K = process.env.K
const c = await import(K + "/cdp.mjs")
const T = async (n) => (await c.text()).replace(/\s+/g," ").replace(/^.*?未分组/,"").slice(0,n)
const clickRe = async (re) => {
  const p = await c.ev(`(() => { const re = ${re}; const all = [...document.querySelectorAll("button,a,[role=button],[role=option],[role=tab],li")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 }); const e = all.find(e => re.test((e.innerText || "").replace(/\s+/g, " ").trim())); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: (e.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60) } })()`)
  if (!p) { console.log("no match " + re); return false }
  await c.clickAt(p.x, p.y); console.log("clicked " + p.t); return true
}
await c.connect(); await c.scale(2)
console.log("ON BOT PAGE: " + !!(await c.where("自定义 Bot")))
if (!(await c.where("自定义 Bot"))) { await c.click("Bot"); await c.sleep(2500); console.log("after 1 click: " + !!(await c.where("自定义 Bot"))); if (!(await c.where("自定义 Bot"))) { await c.click("Bot"); await c.sleep(2500); console.log("after 2 clicks: " + !!(await c.where("自定义 Bot"))) } }
await clickRe("/^Rove 管理会话/"); await c.sleep(1200); await c.shot("01-rove-role"); console.log("ROLE: " + await T(600))
await clickRe("/^(设置|添加) ?Rove/"); await c.sleep(1500); await c.shot("02-rove-setup"); console.log("SETUP: " + await T(900))
console.log("BTN: " + (await c.buttons()).replace(/^.*?设置 \| /,""))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
