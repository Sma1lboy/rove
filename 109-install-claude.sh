cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
const row = () => c.ev(String.raw\`(() => { const b = [...document.querySelectorAll("button")].find(e => (e.getAttribute("aria-label")||e.innerText||"").includes("Claude")); let n = b; for (let i = 0; i < 4 && n.parentElement; i++) n = n.parentElement; return n.innerText.replace(/\s+/g, " ").slice(0, 260) })()\`)
console.log("ROW0 " + await row())
console.log("WHERE " + JSON.stringify(await c.where("安装 Claude")))
const t0 = Date.now()
await c.click("安装 Claude")
let last = ""
for (let i = 0; i < 60; i++) {
  await c.sleep(500)
  const r = await row().catch((e) => "ERR " + e.message)
  if (r !== last) { last = r; const n = "s-" + String(i).padStart(2, "0"); await c.shot(n); console.log(((Date.now() - t0) / 1000).toFixed(1) + "s " + n + " " + r) }
}
console.log("TEXT: " + await T(1300, /^.*?连接 Daytona/)); console.log("BTN: " + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
ls -la ~/.local/bin 2>&1 | tail -3; /bin/zsh -lic 'command -v claude; claude --version' 2>&1 | tail -2
