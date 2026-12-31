const z = (ms) => new Promise((r) => setTimeout(r, ms))
const vis = (e) => e.getClientRects().length > 0
const add = [...document.querySelectorAll("button")].find((b) => vis(b) && b.textContent.trim() === "Add to chat")
if (!add || add.disabled) return "Add to chat: " + (add ? "disabled" : "missing")
add.click()
for (let i = 0; i < 80 && document.querySelector('button[aria-label="Mark up this page"][aria-pressed="true"]'); i++) await z(250)
await z(2500)
return JSON.stringify({ stillMarking: Boolean(document.querySelector('button[aria-label="Mark up this page"][aria-pressed="true"]')), pictures: [...document.querySelectorAll("img")].filter(vis).map((i) => (i.alt || i.src).slice(0, 60)).slice(-4), text: document.body.innerText.replace(/\s+/g, " ").slice(-260) })
