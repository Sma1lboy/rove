const z = (ms) => new Promise((r) => setTimeout(r, ms))
const vis = (e) => e.getClientRects().length > 0
const named = (name) => [...document.querySelectorAll("button,[role=menuitem]")].find((b) => vis(b) && (b.getAttribute("aria-label") === name || b.textContent.trim() === name))
let mark = named("Mark up this page")
if (!mark) { named("More tools")?.click(); await z(600); mark = named("Mark up this page") }
if (!mark) return "no Mark up this page button"
mark.click()
await z(3000)
const f = [...document.querySelectorAll("section[data-kind='browser'] iframe")].find(vis)
const said = new Promise((r) => {
  const hear = (e) => { if (e.data?.probeSaid) { removeEventListener("message", hear); r(e.data.probeSaid) } }
  addEventListener("message", hear)
  setTimeout(() => r("the frame did not answer"), 6000)
})
f.contentWindow.postMessage({ probe: "draw" }, "*")
const drawn = await said
await z(600)
const add = named("Add to chat")
return JSON.stringify({ drawn, addToChat: add ? (add.disabled ? "disabled" : "ready") : "missing", tools: [...document.querySelectorAll("button")].filter(vis).map((b) => b.getAttribute("aria-label") || b.textContent.trim()).slice(-14) })
