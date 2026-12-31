P="Install Command Line Developer Tools"
osascript -e "tell application \"System Events\" to tell process \"$P\" to click button \"完成\" of window 1" 2>&1 | head -1
sleep 1.5; osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'
screencapture -x $O/01-desk-after-done.png
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
const rows = () => T(200, /^.*?开始第一个会话/).then((s) => s.replace(/ 可选.*/, ""))
const t0 = Date.now(); let last = ""
const watch = async (tag, n) => { for (let i = 0; i < n; i++) { const r = await rows(); if (r !== last) { last = r; const name = tag + "-" + String(i).padStart(2, "0"); await c.shot(name); console.log(((Date.now() - t0) / 1000).toFixed(1) + "s " + name + " " + r) } await c.sleep(300) } }
await watch("g", 20)
console.log("FOCUS " + await c.ev("document.hasFocus()"))
if (last.includes("还没有 git")) { console.log("git row still there: bringing Rove to front") ; }
process.exit(0)
S
$K/bin/node /tmp/a.mjs
osascript -e 'tell application "Rove" to activate'; sleep 1; osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'
cat > /tmp/b.mjs <<S
import * as c from "$K/cdp.mjs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
const rows = () => T(200, /^.*?开始第一个会话/).then((s) => s.replace(/ 可选.*/, ""))
const t0 = Date.now(); let last = ""
const watch = async (tag, n) => { for (let i = 0; i < n; i++) { const r = await rows(); if (r !== last) { last = r; const name = tag + "-" + String(i).padStart(2, "0"); await c.shot(name); console.log(((Date.now() - t0) / 1000).toFixed(1) + "s " + name + " " + r) } await c.sleep(300) } }
await watch("h", 14)
for (const q of ["开始第一个会话", "登录 Claude", "接入"]) console.log(q, JSON.stringify(await c.where(q)))
await c.click("接入")
await watch("k", 40)
console.log("BTN: " + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/b.mjs
ls -la ~/.claude 2>&1 | head -12; ls ~/.claude/skills 2>&1 | head; grep -c rove ~/.claude/settings.json 2>&1
