const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string)

const FIRST_WITH_SPACES = "0.9.347"

export function sampleManifest(o: {
  readonly mod: string
  readonly id: string
  readonly title: string
  readonly icon?: string
}): string {
  const text = JSON.stringify
  return `id = ${text(o.mod)}
name = ${text(o.title)}
version = "0.1.0"
min_rove_version = ${text(FIRST_WITH_SPACES)}
platforms = ["macos", "linux", "windows"]

[[spaces]]
id = ${text(o.id)}
title = ${text(o.title)}
${o.icon ? `icon = ${text(o.icon)}\n` : ""}dir = "web"
sessions = "own"

# Outside data: remove the three # below, and Rove starts data.mjs and restarts it when it changes.
# [process]
# command = ["node", "data.mjs"]
# platforms = ["macos", "linux"]
`
}

export const samplePage = (title: string): string => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; font: 15px/1.5 system-ui, sans-serif; }
  body { margin: 0 auto; max-width: 40rem; padding: 1.5rem 1rem; }
  [hidden] { display: none !important; }
  form { display: flex; gap: .5rem; }
  input { flex: 1; min-width: 0; }
  input, button { font: inherit; padding: .5rem .75rem; min-height: 44px; }
  ul { list-style: none; padding: 0; }
  li { display: flex; align-items: center; gap: .5rem; border-bottom: 1px solid #8884; padding: .25rem 0; }
  li span { flex: 1; overflow-wrap: anywhere; }
</style>
<form><input name="text" aria-label="New item" autocomplete="off" required><button>Add</button></form>
<ul></ul>
<p role="alert"></p>
<script type="module">
  const { rove } = window
  const form = document.querySelector("form")
  const list = document.querySelector("ul")
  const problem = document.querySelector("[role=alert]")
  const attempt = async (work) => {
    problem.textContent = ""
    try { await work() } catch (err) { problem.textContent = err.message }
  }
  await rove.ready
  const paint = ({ mode }) => { document.documentElement.style.colorScheme = mode }
  paint(rove.theme)
  rove.theme.on(paint)
  form.hidden = rove.me.role === "view"
  form.onsubmit = (event) => {
    event.preventDefault()
    const text = form.elements.text.value
    attempt(async () => {
      await rove.data.set("item/" + Date.now().toString(36), { text })
      form.reset()
    })
  }
  rove.data.on("item/", (rows) => {
    list.replaceChildren(...rows.map((row) => {
      const item = document.createElement("li")
      const text = document.createElement("span")
      text.textContent = row.value?.text ?? ""
      item.append(text)
      if (rove.me.role !== "view") {
        const remove = document.createElement("button")
        remove.textContent = "Remove"
        remove.onclick = () => attempt(() => rove.data.remove(row.key))
        item.append(remove)
      }
      return item
    }))
  })
</script>
</html>
`

export const sampleData = (space: string): string => `import { execFileSync } from "node:child_process"

const save = (key, value) =>
  execFileSync(process.env.ROVE_BIN_PATH, [
    "api", "space-set", "--space", ${JSON.stringify(space)}, "--key", key, "--value", JSON.stringify(value),
  ])

const sources = {
  "ext/npm": async () => {
    const res = await fetch("https://registry.npmjs.org/my-package/latest")
    if (!res.ok) throw new Error(\`npm \${res.status}\`)
    return { version: (await res.json()).version }
  },
}

async function tick() {
  for (const [key, read] of Object.entries(sources)) {
    try {
      save(key, await read())
    } catch (err) {
      console.error(key, err.message)
    }
  }
}

await tick()
setInterval(tick, 5 * 60_000)
`
