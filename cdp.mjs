// tiny CDP driver: import {page, shot, click, text, type, sleep, ev, key} from "$K/cdp.mjs"
import { writeFileSync } from "node:fs"
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const PORT = process.env.CDP_PORT ?? 9333
const O = process.env.O
let ws, id = 0
const waits = new Map()
export async function connect(match = /127\.0\.0\.1/) {
  for (let i = 0; i < 60; i++) {
    const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json(), () => [])
    const t = list.find((x) => x.type === "page" && match.test(x.url))
    if (t) {
      ws = new WebSocket(t.webSocketDebuggerUrl)
      await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
      ws.onmessage = (m) => { const d = JSON.parse(m.data); const w = waits.get(d.id); if (w) { waits.delete(d.id); d.error ? w[1](new Error(JSON.stringify(d.error))) : w[0](d.result) } }
      await send("Page.enable"); await send("Runtime.enable")
      return t.url
    }
    await sleep(500)
  }
  throw new Error("no page")
}
export const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; waits.set(n, [r, j]); ws.send(JSON.stringify({ id: n, method, params })) })
export async function ev(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
export async function scale(dsf = 2, width = 1440, height = 900) { await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dsf, mobile: false }) }
export async function shot(name) { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(`${O}/${name}.png`, Buffer.from(r.data, "base64")); console.log(`shot ${name} ${(Date.now() / 1000).toFixed(1)}`) }
export const text = () => ev("document.body.innerText")
const FIND = `(q, sel) => { const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" };
  const all = [...document.querySelectorAll(sel || "button,a,[role=button],[role=menuitem],[role=option],[role=tab],[role=switch],input,textarea,[contenteditable]")].filter(vis);
  const name = (e) => (e.getAttribute("aria-label") || e.innerText || e.placeholder || e.title || "").trim();
  return all.find((e) => name(e) === q) || all.find((e) => name(e).startsWith(q)) || all.find((e) => name(e).includes(q)) }`
export async function where(q, sel) {
  return ev(`(() => { const e = (${FIND})(${JSON.stringify(q)}, ${JSON.stringify(sel ?? "")}); if (!e) return null; e.scrollIntoView({block:"nearest"}); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, r: [r.x, r.y, r.width, r.height] } })()`)
}
export async function until(q, ms = 20000, sel) { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const p = await where(q, sel); if (p) return p } throw new Error("never saw " + q) }
export async function sees(s, ms = 20000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if ((await text()).includes(s)) return true; console.log("never read: " + s); return false }
export async function clickAt(x, y) {
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await sleep(60)
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }); await sleep(60)
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 })
}
export async function click(q, sel, ms) { const p = await until(q, ms, sel); await clickAt(p.x, p.y); console.log(`click ${q} @${Math.round(p.x)},${Math.round(p.y)} ${(Date.now() / 1000).toFixed(1)}`); return p }
export async function type(s) { for (const c of s) { await send("Input.insertText", { text: c }); await sleep(12) } }
export async function key(k, code = k, vk = 0, mods = 0) { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(k === "Enter" ? { text: "\r" } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }) }
export async function buttons() { return ev(`[...document.querySelectorAll("button,a,[role=button],[role=menuitem],[role=option],input,textarea")].filter(e=>e.getBoundingClientRect().width>0).map(e=>(e.getAttribute("aria-label")||e.innerText||e.placeholder||e.title||"").trim().replace(/\\n/g," / ")).filter(Boolean).join(" | ")`) }
