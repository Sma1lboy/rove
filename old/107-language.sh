cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
await c.click("Settings"); await c.sleep(1500); await c.shot("01-settings")
console.log("TEXT: " + await T(900)); console.log("BTN: " + await c.buttons())
console.log("SELECTS: " + await c.ev(String.raw\`JSON.stringify([...document.querySelectorAll("select,[role=combobox],[role=radiogroup],[role=radio]")].map(e => (e.getAttribute("aria-label")||"") + "|" + (e.innerText||e.value||"").replace(/\s+/g," ").slice(0,60)))\`))
process.exit(0)
S
$K/bin/node /tmp/a.mjs
