import { CATALOGS, type LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import { SAMPLE_STYLE, escapeHtml, langOf } from "./space-sample.ts"

export const releaseBoardPage = (title: string, locale: LocaleId): string => {
  const say = CATALOGS[locale].spaceSample
  const text = JSON.stringify
  return `<!doctype html>
<html lang="${langOf(locale)}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${SAMPLE_STYLE}
  header { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem 1.25rem; margin-bottom: 1rem; }
  header:empty { display: none; }
  h2 { display: flex; justify-content: space-between; font-size: 13px; margin: 0 .25rem .625rem; }
  h2 span, .fact, .by { color: var(--subtle, GrayText); font-weight: normal; }
  .fact b { color: var(--ink, CanvasText); }
  .bad b { color: light-dark(#b3261e, #ff8a80); }
  main { display: grid; gap: 1rem; align-items: start; }
  @media (min-width: 35rem) { main { grid-auto-flow: column; grid-auto-columns: minmax(15rem, 1fr); overflow-x: auto; margin: 0 -1.25rem; padding: 2px 1.25rem 1rem; } }
  section { background: var(--inset, #8881); border-radius: 12px; padding: .75rem .625rem .625rem; min-height: 6rem; box-sizing: border-box; }
  section.over { outline: 2px solid var(--accent, Highlight); }
  article { background: var(--paper, Canvas); border: 1px solid var(--line, #8884); border-radius: 10px; padding: .625rem .75rem .375rem; margin-top: .5rem; overflow-wrap: anywhere; }
  article[draggable=true] { cursor: grab; }
  article div { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 0 .25rem; margin: .25rem -.5rem 0; }
  .do { display: flex; gap: .25rem; }
  .by { flex: 1 1 auto; max-width: 100%; box-sizing: border-box; padding-left: .5rem; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
<header></header>
<form><input name="title" aria-label="${say.newCard}" placeholder="${say.newCard}" autocomplete="off" required><button>${say.add}</button></form>
<p role="alert"></p>
<main></main>
<script type="module">
  const columns = [
    ["todo", ${text(say.todo)}],
    ["doing", ${text(say.doing)}],
    ["done", ${text(say.done)}],
  ]
  const runs = ${text(say.run)}
  const facts = {
    "ext/npm": (value) => ({ label: "npm", text: value.version }),
    "ext/ci": (value) => ({
      label: ${text(say.ci)},
      text: runs[value.conclusion || value.status] ?? (value.conclusion || value.status),
      bad: value.conclusion === "failure",
      url: value.url,
    }),
  }

  const { rove } = window
  const $ = (selector) => document.querySelector(selector)
  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props)
    node.append(...children)
    return node
  }
  const attempt = async (work) => {
    $("[role=alert]").textContent = ""
    try { await work() } catch (err) { $("[role=alert]").textContent = err.message }
  }

  await rove.ready
  const canWrite = rove.me.role !== "view"
  const paint = ({ mode, colors }) => {
    document.documentElement.style.colorScheme = mode
    for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty("--" + name, color)
  }
  paint(rove.theme)
  rove.theme.on(paint)

  const columnOf = (card) => (columns.some(([id]) => id === card?.column) ? card.column : columns[0][0])
  const move = (key, column) => attempt(() => rove.data.update(key, (card) => ({ ...card, column })))

  $("form").hidden = !canWrite
  $("form").onsubmit = (event) => {
    event.preventDefault()
    const { title } = event.target.elements
    attempt(async () => {
      const key = "card/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      await rove.data.set(key, { title: title.value, column: columns[0][0] })
      title.value = ""
    })
  }

  const cardView = ({ key, value, by }) => {
    const foot = make("div", {}, make("span", { className: "by" }, by.name))
    const card = make("article", { draggable: canWrite }, value?.title ?? "", foot)
    card.ondragstart = (event) => event.dataTransfer.setData("text/plain", key)
    if (!canWrite) return card
    const place = make("select", { className: "quiet", ariaLabel: ${text(say.column)} }, ...columns.map(([id, name]) => make("option", { value: id }, name)))
    place.value = columnOf(value)
    place.onchange = () => move(key, place.value)
    foot.append(make("span", { className: "do" }, place, make("button", { className: "quiet", onclick: () => attempt(() => rove.data.remove(key)) }, ${text(say.remove)})))
    return card
  }

  rove.data.on("card/", (rows) => {
    $("main").replaceChildren(...columns.map(([id, name]) => {
      const cards = rows.filter((row) => columnOf(row.value) === id)
      const column = make("section", {}, make("h2", {}, name, make("span", {}, String(cards.length))), ...cards.map(cardView))
      column.ondragover = (event) => {
        if (!canWrite) return
        event.preventDefault()
        column.classList.add("over")
      }
      column.ondragleave = () => column.classList.remove("over")
      column.ondrop = (event) => {
        event.preventDefault()
        column.classList.remove("over")
        const key = event.dataTransfer.getData("text/plain")
        if (rove.data.get(key)) move(key, id)
      }
      return column
    }))
  })

  rove.data.on("ext/", (rows) => {
    for (const old of document.querySelectorAll(".fact")) old.remove()
    for (const { key, value } of rows) {
      const fact = value && facts[key]?.(value)
      if (!fact) continue
      const view = make("span", { className: fact.bad ? "fact bad" : "fact" }, fact.label + " ", make("b", {}, fact.text ?? "?"))
      if (fact.url) view.append(" ", make("button", { className: "quiet", onclick: () => attempt(() => rove.open(fact.url)) }, ${text(say.open)}))
      $("header").append(view)
    }
  })
</script>
</html>
`
}
