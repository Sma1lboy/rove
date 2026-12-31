cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
await c.click("中文", "[role=radio],button"); await c.sleep(1500)
console.log("PREFS " + await c.ev("localStorage.getItem('rove.prefs').slice(0,200)"))
await c.shot("01-settings-zh")
await clickRe(/^(Close|关闭)/); await c.sleep(1200); await c.shot("02-welcome-zh")
console.log("TEXT: " + await T(900)); console.log("BTN: " + await c.buttons())
for (const q of ["开始第一个会话", "设置 agent", "安装 Apple 开发者工具", "设置"]) console.log(q, JSON.stringify(await c.where(q)))
const p = await c.click("设置 agent"); await c.sleep(1800); await c.shot("03-engines")
console.log("TEXT2: " + await T(1500, /^.*?连接 Daytona/)); console.log("BTN2: " + await c.buttons())
console.log("安装", JSON.stringify(await c.where("安装")))
process.exit(0)
S
$K/bin/node /tmp/a.mjs
cat ~/.rove/state.json 2>/dev/null | head -c 300; ls ~/.rove | tr '\n' ' '
