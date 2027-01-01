export PATH=$HOME/.bun/bin:$PATH
cd $K/in && bash fresh.sh; sleep 6
cat > /tmp/bench.mjs <<'S'
// what does the app's own page give a camera: size and rate of screencast frames under each kind of lens
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let target
for (let i = 0; i < 60 && !target; i++) { const list = await fetch("http://127.0.0.1:9333/json").then((r) => r.json(), () => []); target = list.find((x) => x.type === "page" && /127\.0\.0\.1/.test(x.url)); if (!target) await sleep(500) }
console.log("page", target.url.replace(/token=[^&]+/, "token=…"))
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r))
let id = 0; const waits = new Map(); let onFrame = () => {}
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === "Page.screencastFrame") { onFrame(d.params); return } const w = waits.get(d.id); if (w) { waits.delete(d.id); d.error ? w[1](new Error(JSON.stringify(d.error))) : w[0](d.result) } }
const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; waits.set(n, [r, j]); ws.send(JSON.stringify({ id: n, method, params })) })
const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value
await send("Page.enable")
console.log("inner", JSON.stringify(await ev("[innerWidth, innerHeight, devicePixelRatio, navigator.language]")))
console.log("gl", await ev("(()=>{const c=document.createElement('canvas').getContext('webgl');const e=c&&c.getExtension('WEBGL_debug_renderer_info');return c?String(c.getParameter(e.UNMASKED_RENDERER_WEBGL)):'none'})()"))
console.log("window", JSON.stringify(await send("Browser.getWindowForTarget").catch((e) => e.message)))
await ev("(()=>{const d=document.createElement('div');d.id='force';d.style.cssText='position:fixed;left:600px;top:400px;width:2px;height:2px;background:#888;z-index:9';document.body.appendChild(d);let i=0;const f=()=>{d.style.transform=`translateX(${(i++%60)}px)`;requestAnimationFrame(f)};f()})()")
const cast = async (label, metrics) => {
  if (metrics) await send("Emulation.setDeviceMetricsOverride", metrics); else await send("Emulation.clearDeviceMetricsOverride")
  await sleep(700)
  const ts = []; let size = "?"
  onFrame = (p) => { ts.push(p.metadata.timestamp); if (size === "?") { const b = Buffer.from(p.data.slice(0, 64), "base64"); size = b.readUInt32BE(16) + "x" + b.readUInt32BE(20) } send("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {}) }
  await send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: 8000, maxHeight: 8000 })
  await sleep(3000)
  await send("Page.stopScreencast"); onFrame = () => {}
  const d = ts.slice(1).map((t, i) => (t - ts[i]) * 1000).sort((a, b) => a - b)
  console.log(label.padEnd(34), "frame", size, "frames", ts.length, "in 3 s, gap p50", d.length ? d[d.length >> 1].toFixed(0) : "-", "ms, inner", JSON.stringify(await ev("[innerWidth, innerHeight, devicePixelRatio]")))
}
await cast("as it is", null)
await cast("1280x720 at 2", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false })
await cast("1280x720 at 3", { width: 1280, height: 720, deviceScaleFactor: 3, mobile: false })
await cast("1920x1080 at 2", { width: 1920, height: 1080, deviceScaleFactor: 2, mobile: false })
await cast("lens 800 at scale 1.6, dsf 0", { width: 1280, height: 720, deviceScaleFactor: 0, mobile: false, viewport: { x: 380, y: 270, width: 800, height: 450, scale: 1.6 } })
await cast("lens 800 at scale 1.6, dsf 3", { width: 1280, height: 720, deviceScaleFactor: 3, mobile: false, viewport: { x: 380 * 3, y: 270 * 3, width: 800, height: 450, scale: 1.6 } })
await cast("lens 800 at scale 4.8, dsf 1", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, viewport: { x: 380, y: 270, width: 800, height: 450, scale: 4.8 } })
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false }); await sleep(500)
let t0 = Date.now(), last
for (let i = 0; i < 8; i++) last = await send("Page.captureScreenshot", { format: "png", clip: { x: 380, y: 270, width: 800, height: 450, scale: 2.4 } })
const b = Buffer.from(last.data.slice(0, 64), "base64")
console.log("stills of the lens", b.readUInt32BE(16) + "x" + b.readUInt32BE(20), ((Date.now() - t0) / 8).toFixed(0), "ms each")
await send("Emulation.clearDeviceMetricsOverride")
process.exit(0)
S
$K/bin/node /tmp/bench.mjs 2>&1 | tail -20
# the other way: a headless browser of the camera's own, on the same page
cd $K/cam && (time bunx playwright install chromium-headless-shell 2>&1 | tail -2) 2>&1 | tail -5
cat > $K/cam/bench2.ts <<'S'
import { chromium } from "@playwright/test"
const url = await fetch("http://127.0.0.1:9333/json").then((r) => r.json()).then((l: any[]) => l.find((x) => x.type === "page" && /127\.0\.0\.1/.test(x.url)).url)
for (const gpu of ["metal", "swiftshader", ""]) {
  const browser = await chromium.launch({ args: ["--force-device-scale-factor=2", "--window-size=1920,1080", ...(gpu ? [`--use-angle=${gpu}`, "--enable-gpu-rasterization", "--ignore-gpu-blocklist"] : [])] })
  try {
    const ctx = await browser.newContext({ viewport: null, colorScheme: "dark", locale: "zh-CN" })
    const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page)
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 0, mobile: false, viewport: { x: 380 * 2, y: 270 * 2, width: 800, height: 450, scale: 2.4 } })
    await page.goto(url); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1500)
    const ts: number[] = []; let size = "?"
    cdp.on("Page.screencastFrame", (e: any) => { ts.push(e.metadata.timestamp); if (size === "?") { const b = Buffer.from(e.data.slice(0, 64), "base64"); size = b.readUInt32BE(16) + "x" + b.readUInt32BE(20) } cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}) })
    await page.evaluate("(()=>{const d=document.createElement('div');d.style.cssText='position:fixed;left:600px;top:400px;width:2px;height:2px;background:#888;z-index:9';document.body.appendChild(d);let i=0;const f=()=>{d.style.transform=`translateX(${(i++%60)}px)`;requestAnimationFrame(f)};f()})()")
    await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: 8000, maxHeight: 8000 })
    await page.waitForTimeout(3000)
    await cdp.send("Page.stopScreencast")
    const d = ts.slice(1).map((t, i) => (t - ts[i]!) * 1000).sort((a, b) => a - b)
    const gl = await page.evaluate("(()=>{const c=document.createElement('canvas').getContext('webgl');const e=c&&c.getExtension('WEBGL_debug_renderer_info');return c?String(c.getParameter(e.UNMASKED_RENDERER_WEBGL)):'none'})()")
    console.log(`headless ${gpu || "default"}: frame ${size}, ${ts.length} frames in 3 s, gap p50 ${d.length ? d[d.length >> 1]!.toFixed(0) : "-"} ms, text ${(await page.evaluate("document.body.innerText") as string).replace(/\s+/g, " ").slice(0, 60)}, gl ${gl}`)
  } catch (e) { console.log(`headless ${gpu}: ${String(e).slice(0, 200)}`) }
  await browser.close()
}
S
cd $K/cam && bun bench2.ts 2>&1 | tail -8
date -u +%T
