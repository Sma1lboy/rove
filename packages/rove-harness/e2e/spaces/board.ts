export const COLUMNS = ["Next", "Testing", "Done"] as const
export const CARDS = { a: "Write the notes", b: "Tag the build", c: "Tell the team" } as const
export type Card = keyof typeof CARDS

export const boardPage = (columns: readonly string[]) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Release board</title><style>
body { font: 14px system-ui; margin: 12px; user-select: none; -webkit-user-select: none }
main { display: grid; grid-template-columns: repeat(${columns.length}, minmax(0, 1fr)); gap: 8px }
section { min-height: 320px; padding: 6px; border: 1px solid #8888; border-radius: 8px }
h2 { font-size: 13px; margin: 0 0 8px }
article { min-height: 44px; margin-bottom: 8px; padding: 6px; border: 1px solid #8888; border-radius: 6px; touch-action: none; position: relative }
small { display: block; opacity: .7 }
</style></head><body><p id="me"></p><main></main><p id="note"></p><p id="big"></p><p id="trail"></p><script>
const columns = ${JSON.stringify(columns)}
const main = document.querySelector("main"), note = document.getElementById("note")
let held = null, late = null
const trail = (word) => { document.getElementById("trail").textContent += word + "+" + (Date.now() % 1e6) + " " }
const picked = () => { const text = String(getSelection()).replace(/\\s+/g, "_"); return text ? "[" + text + "]" : "" }
for (const kind of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture", "selectstart", "dragstart", "dragend"])
  addEventListener(kind, (event) => trail(kind + ":" + (event.target.dataset?.card ?? event.target.nodeName) + "@" + Math.round(event.clientX) + picked()), true)
const draw = (rows) => {
  if (held) return void (late = rows)
  main.replaceChildren(...columns.map((name) => {
    const column = document.createElement("section")
    column.dataset.column = name
    const head = document.createElement("h2")
    head.textContent = name
    column.append(head, ...rows.filter(({ value }) => (value.column ?? columns[0]) === name).map(cardOf))
    return column
  }))
}
const cardOf = ({ key, value, by }) => {
  const card = document.createElement("article"), who = document.createElement("small")
  card.dataset.card = key.slice(5)
  who.dataset.by = ""
  who.textContent = by.kind === "guest" ? by.name : by.kind
  card.append(value.title, who)
  card.onpointerdown = (event) => {
    held = { card, x: event.clientX, y: event.clientY }
    card.setPointerCapture(event.pointerId)
  }
  card.onpointermove = (event) => {
    if (held?.card === card) card.style.transform = "translate(" + (event.clientX - held.x) + "px," + (event.clientY - held.y) + "px)"
  }
  card.onpointerup = async (event) => {
    const to = [...main.children].find((one) => { const box = one.getBoundingClientRect(); return event.clientX >= box.left && event.clientX <= box.right })
    held = null
    card.style.transform = ""
    if (late) draw(late)
    late = null
    if (!to) return
    note.textContent = "saving"
    try {
      await rove.data.update(key, (now) => ({ ...now, column: to.dataset.column }))
      note.textContent = "saved"
    } catch (err) { note.textContent = "refused " + err.code }
  }
  return card
}
rove.ready.then(() => { document.getElementById("me").textContent = rove.me.role })
rove.data.on("card/", (rows) => {
  trail("heard-rev" + Math.max(0, ...rows.map(({ rev }) => rev)) + (held ? "-while-held" : ""))
  draw(rows)
})
rove.data.on("big/", (rows) => { document.getElementById("big").textContent = rows.map(({ value }) => value[0] + value.length).join() })
</script></body></html>`
