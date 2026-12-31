cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
await clickRe(/^关闭/); await c.sleep(1500); await c.shot("01-after-install")
console.log("TEXT: " + await T(700)); console.log("BTN: " + await c.buttons())
for (const q of ["开始第一个会话", "登录 Claude", "接入", "安装 Apple 开发者工具", "设置"]) console.log(q, JSON.stringify(await c.where(q)))
await c.click("安装 Apple 开发者工具"); 
for (let i = 0; i < 8; i++) { await c.sleep(700); console.log(i, (await T(300, /^.*?开始第一个会话/))) }
await c.shot("02-after-press")
process.exit(0)
S
$K/bin/node /tmp/a.mjs
screencapture -x $O/03-desktop.png
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'
P="Install Command Line Developer Tools"
osascript -e "tell application \"System Events\" to tell process \"$P\" to get {name of every button of window 1, value of every static text of window 1, position of window 1, size of window 1}" 2>&1
osascript -e 'tell application "System Events" to tell process "Rove" to get {position of window 1, size of window 1}' 2>&1
