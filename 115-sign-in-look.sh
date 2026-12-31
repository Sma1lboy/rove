ls -la ~/.claude.json 2>&1; $K/bin/node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.env.HOME+"/.claude.json","utf8"));console.log(Object.keys(j).join(","))}catch(e){console.log("no file: "+e.message)}'
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
import { readFileSync, writeFileSync, existsSync } from "node:fs"
const { clickRe, T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2)
const t0 = Date.now(); let last = ""
const watch = async (tag, n, gap = 400) => { for (let i = 0; i < n; i++) { const r = (await T(420)).replace(/^.*?(还没有会话|设置) /, ""); if (r !== last) { last = r; const name = tag + "-" + String(i).padStart(2, "0"); await c.shot(name); console.log(((Date.now() - t0) / 1000).toFixed(1) + "s " + name + " " + r.slice(0, 330)) } await c.sleep(gap) } }
await c.click("登录 Claude")
await watch("s", 30)
console.log("BTN: " + await c.buttons())
console.log("SIDEBAR: " + (await T(200)))
// the sign-in itself is simulated: an invented account in Claude's own file, no token, nobody signed in
const f = process.env.HOME + "/.claude.json"
const j = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {}
j.oauthAccount = { emailAddress: "lin@example.com", displayName: "Lin" }
writeFileSync(f, JSON.stringify(j, null, 2))
console.log(((Date.now() - t0) / 1000).toFixed(1) + "s wrote the invented account")
await watch("t", 60)
console.log("BTN2: " + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
screencapture -x $O/desk.png
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'
