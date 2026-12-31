const z = (ms) => new Promise((r) => setTimeout(r, ms))
const vis = (e) => e.getClientRects().length > 0
for (const e of document.querySelectorAll("button")) if (["Got it", "Continue", "Not now", "Close"].includes(e.textContent.trim()) && vis(e)) e.click()
await z(400)
const sec = () => [...document.querySelectorAll("section[data-kind='browser']")].find(vis)
if (!sec()) {
  const row = [...document.querySelectorAll(`[data-row='${TASK}']`)].find(vis)
  ;(row?.closest("button") ?? row?.querySelector("button") ?? row)?.click()
  await z(2500)
}
if (!sec()?.querySelector("iframe")) {
  ;[...document.querySelectorAll('[data-nav="view"]')].find(vis)?.click()
  await z(900)
  ;[...document.querySelectorAll("dialog[open] *")].find((e) => e.children.length === 0 && e.textContent.trim() === "Browser")?.click()
  await z(2000)
}
for (let i = 0; i < 40 && !sec()?.querySelector("iframe"); i++) await z(250)
await z(4000)
const s = sec()
const f = s?.querySelector("iframe")
return JSON.stringify({
  portChannel: Boolean(webkit.messageHandlers.port),
  secure: isSecureContext,
  frame: f?.getAttribute("src")?.replace(/[A-Za-z0-9_-]{20,}/g, ".."),
  buttons: [...(s?.querySelectorAll("button") ?? [])].filter(vis).map((b) => b.getAttribute("aria-label") || b.textContent.trim()),
  text: (s?.innerText ?? document.body.innerText).replace(/\s+/g, " ").slice(0, 240),
})
