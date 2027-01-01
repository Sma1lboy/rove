export PATH=$HOME/.bun/bin:$PATH
cd $K/in && bash fresh.sh; sleep 5
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.scale(2, 1280, 720)
await c.until("开始第一个会话", 30000); await c.sleep(2500)
await c.shot("w1")
console.log("TEXT " + await T(900))
console.log("BTN " + await c.buttons())
console.log("ROWS " + await c.ev(\`[...document.querySelectorAll("[data-check]")].map(e => (e.dataset.ok === "true" ? "✓" : "✕") + e.innerText.replace(/\\\\s+/g, " ") + " @" + [e.getBoundingClientRect().x, e.getBoundingClientRect().y, e.getBoundingClientRect().width, e.getBoundingClientRect().height].map(Math.round).join(",")).join(" | ")\`))
console.log("BOXES " + await c.ev(\`[...document.querySelectorAll("button")].filter(b => b.offsetWidth > 0).map(b => (b.getAttribute("aria-label") || b.innerText).trim().slice(0, 14) + "@" + [b.getBoundingClientRect().x, b.getBoundingClientRect().y, b.getBoundingClientRect().width, b.getBoundingClientRect().height].map(Math.round).join(",")).join(" | ")\`))
process.exit(0)
S
$K/bin/node /tmp/a.mjs 2>&1 | cut -c1-1500
sips -s format jpeg -s formatOptions 70 $O/w1.png --out $O/w1.jpg >/dev/null 2>&1; rm -f $O/w1.png; ls -la $O | tail -2
ls ~/Library/Caches/ms-playwright/ | tr '\n' ' '; ls $K/homebrew/bin 2>/dev/null | grep -E '^(ffmpeg|gh|jq)$' | tr '\n' ' '; ls $K/ulb 2>/dev/null | head -20 | tr '\n' ' '
