osascript -e 'tell application "Safari" to quit' 2>&1 | head -1
osascript -e 'tell application "Rove" to quit' >/dev/null 2>&1; sleep 2
export PATH=$HOME/.bun/bin:$PATH; rove daemon stop >/dev/null 2>&1
rm -rf ~/.local/bin/claude ~/.local/share/claude ~/.local/state/claude ~/.cache/claude ~/.claude ~/.claude.json ~/.claude.json.backup
rmdir ~/.local/bin ~/.local/share ~/.local/state ~/.local 2>/dev/null
sudo rm -rf /Library/Developer/CommandLineTools; sudo rm -f /var/db/xcode_select_link
pkgutil --pkgs | grep -i -E "CLTools|DeveloperTools" | tr '\n' ' '; echo
for p in $(pkgutil --pkgs | grep -i CLTools); do sudo pkgutil --forget $p | tail -1; done
rm -rf ~/.rove ~/.config/rove ~/Library/Application\ Support/@sma1lboy ~/Library/Application\ Support/Rove
xcode-select -p 2>&1 | head -1
date -u +%T
export PATH=$HOME/.bun/bin:$PATH
for i in $(seq 30); do bun install -g @sma1lboy/rove@0.9.359-next.2406 2>&1 | tail -1; rove --version | grep -q 2406 && break; sleep 8; done; rove --version
/bin/zsh -lic 'for c in node npm claude git brew; do echo "$c -> $(command -v $c)"; done' 2>&1 | tr '\n' ' '; xcode-select -p 2>&1 | head -1; ls ~/.claude ~/.claude.json 2>&1 | head -2
bash fresh.sh
cat > /tmp/lib.mjs <<'S'
export const c = await import(process.env.K + "/cdp.mjs")
export const { clickRe, T } = await import(process.env.K + "/more.mjs")
export const away = () => c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 640, y: 850 })
export const pos = async (...qs) => { for (const q of qs) { const p = await c.where(q); console.log("POS " + q + " " + (p ? Math.round(p.x) + "," + Math.round(p.y) + " r=" + p.r.map(Math.round).join(",") : "none")) } }
export const rows = () => c.ev(`[...document.querySelectorAll("[data-check]")].map(e => (e.dataset.ok === "true" ? "✓" : "✕") + e.innerText.replace(/\\s+/g, " ")).join(" | ")`)
export const head = async (n = 150) => (await c.text()).replace(/\s+/g, " ").slice(0, n)
S
cat > /tmp/a.mjs <<'S'
import { c, clickRe, T, away, pos, rows, head } from "/tmp/lib.mjs"
const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(1) + "s"
console.log(await c.connect()); await c.scale(2)
const seen = new Set()
for (let i = 0; i < 40; i++) { const s = await head(110).catch(() => "?"); if (!seen.has(s)) { seen.add(s); console.log(at() + " FIRST " + JSON.stringify(s)) } await c.sleep(150) }
console.log("LANG " + await c.ev("navigator.language") + " stored " + await c.ev("String((JSON.parse(localStorage.getItem('rove.prefs')||'{}').prefs||{}).locale)"))
await c.until("设置 agent", 30000); await c.sleep(2500)
await c.shot("w1"); console.log("ROWS " + await rows()); await pos("开始第一个会话", "设置 agent", "安装 Apple 开发者工具")
console.log("TEXT " + await T(520))
await c.click("设置 agent"); await away(); await c.until("安装 Claude", 15000); await c.sleep(1500)
await c.shot("e1"); await pos("安装 Claude", "关闭")
console.log("SETTINGS0 " + (await T(4000)).replace(/^.*?开发 引擎 /, "").slice(0, 700))
const erow = () => c.ev(`(() => { const b = [...document.querySelectorAll("button")].find(e => /Claude/.test(e.getAttribute("aria-label") || e.innerText || "")); let n = b; for (let i = 0; i < 4 && n.parentElement; i++) n = n.parentElement; return n.innerText.replace(/\\s+/g, " ").slice(0, 80) })()`)
await c.click("安装 Claude"); const i0 = Date.now(); await c.sleep(150); await c.shot("e2-pressed"); await away()
let last = "", n = 0
for (;;) { const r = await erow().catch(() => "?"); if (r !== last) { last = r; n++; await c.shot("e2-" + n); console.log(((Date.now() - i0) / 1000).toFixed(1) + "s e2-" + n + " " + r) } if (/需要登录/.test(r) || Date.now() - i0 > 90000) break; await c.sleep(200) }
await c.sleep(1200); await c.shot("e3")
console.log("SETTINGS1 " + (await T(4000)).replace(/^.*?开发 引擎 /, "").slice(0, 700))
await clickRe(/^关闭/); await away(); await c.sleep(1800)
await c.shot("w2"); console.log("ROWS " + await rows()); await pos("开始第一个会话", "登录 Claude", "接入", "安装 Apple 开发者工具")
process.exit(0)
S
$K/bin/node /tmp/a.mjs
osascript -e 'tell application "Rove" to activate'; sleep 1.2
osascript -e 'tell application "System Events" to tell process "Rove" to get {position of window 1, size of window 1}' 2>&1
screencapture -x $O/a0.png; echo "a0 $(date +%s)"
cat > /tmp/b.mjs <<'S'
import { c } from "/tmp/lib.mjs"
console.log(await c.connect()); await c.scale(2)
await c.click("安装 Apple 开发者工具"); await c.sleep(250); await c.shot("w2-pressed")
process.exit(0)
S
$K/bin/node /tmp/b.mjs
P="Install Command Line Developer Tools"
se() { osascript -e "tell application \"System Events\" to tell process \"$P\" to $1" 2>&1; }
for i in $(seq 60); do se 'get name of every button of window 1' | grep -q 安装 && break; sleep 0.25; done
for d in 1 2 3 4; do sleep 1.1; screencapture -x $O/a1-$d.png; done; echo "a1 $(date +%s)"
se 'get {position of window 1, size of window 1, position of button "安装" of window 1, size of button "安装" of window 1}'
osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'
t0=$(date +%s)
se 'click button "安装" of window 1' | head -1
k=0; last=""
for i in $(seq 1 420); do
  sleep 1
  f=$(osascript -e 'tell application "System Events" to tell process "FontRegistryUIAgent" to get name of every button of window 1' 2>/dev/null)
  case "$f" in *跳过*) screencapture -x $O/a-font.png; osascript -e 'tell application "System Events" to tell process "FontRegistryUIAgent" to click button "跳过" of window 1' >/dev/null 2>&1; echo "font prompt skipped";; esac
  info=$(se 'get {name of every button of window 1, value of every static text of window 1}' | cut -c1-200)
  key=$(echo "$info" | sed 's/[0-9][0-9.]*//g' | cut -c1-60)
  el=$(( $(date +%s)-t0 ))
  if [ "$key" != "$last" ] || [ $((i % 20)) = 0 ]; then last="$key"; k=$((k+1)); n=$(printf %02d $k); screencapture -x $O/a2-$n.png; echo "${el}s a2-$n $info"; fi
  case "$info" in *同意*) sleep 1; se 'click button "同意" of window 1' | head -1 ;; esac
  case "$info" in *完成*) break ;; esac
done
se 'get {position of window 1, size of window 1, position of button "完成" of window 1, size of button "完成" of window 1}'
echo "tools took $(( $(date +%s)-t0 ))s"; xcode-select -p
se 'click button "完成" of window 1' | head -1; sleep 1.5
osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'
screencapture -x $O/a3.png; echo "a3 $(date +%s)"
cat > /tmp/c.mjs <<'S'
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { c, clickRe, T, away, pos, rows, head } from "/tmp/lib.mjs"
const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(1) + "s"
console.log(await c.connect()); await c.scale(2)
for (let i = 0; i < 100 && (await rows()).includes("git"); i++) await c.sleep(150)
console.log(at() + " ROWS " + await rows()); await away(); await c.sleep(1200)
await c.shot("w3"); await pos("开始第一个会话", "登录 Claude", "接入")
await c.click("接入"); const k0 = Date.now(); await c.sleep(90); await c.shot("k-pressed")
let last = await rows(), n = 0
for (let i = 0; i < 150; i++) { const r = await rows(); if (r !== last) { last = r; n++; await c.shot("k-" + n); console.log(((Date.now() - k0) / 1000).toFixed(2) + "s k-" + n + " " + r) } if (r.includes("已接入")) break; await c.sleep(100) }
await away(); await c.sleep(1300)
await c.shot("w4"); console.log("ROWS " + await rows()); await pos("开始第一个会话", "登录 Claude"); console.log("SIDEBAR " + await head(120))
await c.click("登录 Claude"); const s0 = Date.now(); await c.sleep(120); await c.shot("s-pressed")
await c.sees("终端", 15000); await away(); await c.sleep(2500); await c.shot("s-session"); console.log(((Date.now() - s0) / 1000).toFixed(1) + "s SESSION " + await head(220))
// the sign-in itself is simulated: an invented account in Claude's own file; no token, nobody signed in
const f = process.env.HOME + "/.claude.json"
const j = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {}
j.oauthAccount = { emailAddress: "lin@example.com", displayName: "Lin" }
writeFileSync(f, JSON.stringify(j, null, 2)); const w0 = Date.now(); console.log("wrote the invented account")
for (let i = 0; i < 200; i++) { const r = await rows().catch(() => ""); if (r.includes("已登录")) { console.log(((Date.now() - w0) / 1000).toFixed(1) + "s back: " + r); break } await c.sleep(150) }
await away(); await c.sleep(1500)
await c.shot("w5"); console.log("ROWS " + await rows()); await pos("开始第一个会话"); console.log("SIDEBAR " + await head(120))
process.exit(0)
S
$K/bin/node /tmp/c.mjs
osascript -e 'tell application "Safari" to quit' 2>&1 | head -1
osascript -e 'tell application "System Events" to get name of every process whose background only is false'
ls ~/.claude/skills 2>&1 | head -3; rove --version; date -u +%T
