import { CATALOGS, LOCALES, type LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"

export const langOf = (locale: LocaleId): string => LOCALES.find((one) => one.id === locale)?.intl ?? locale

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string)

const FIRST_WITH_SPACES = "0.9.347"

export interface SpaceSources {
  readonly npm?: string
  readonly github?: string
}

const RUN_DATA = `[process]
command = ["node", "data.mjs"]`

export function sampleManifest(o: {
  readonly mod: string
  readonly id: string
  readonly title: string
  readonly icon?: string
  readonly fetches: boolean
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

${o.fetches ? RUN_DATA : `# Outside data: remove the two # below, and Rove starts data.mjs and restarts it when it changes.\n${RUN_DATA.replace(/^/gm, "# ")}`}
`
}

export const SAMPLE_STYLE = `
  :root { color-scheme: light dark; font: 14px/1.5 system-ui, sans-serif; }
  body { margin: 0; padding: 1.25rem; color: var(--ink, CanvasText); background: var(--paper, Canvas); }
  [hidden] { display: none !important; }
  form { display: flex; gap: .5rem; margin: 0 0 1rem; }
  input, button, select { box-sizing: border-box; height: 44px; margin: 0; padding: 0 .875rem; font: inherit; color: inherit; background: var(--inset, #8881); border: 1px solid var(--line, #8884); border-radius: 10px; }
  input { flex: 1; min-width: 0; }
  input::placeholder { color: var(--subtle, GrayText); }
  button { cursor: pointer; font-weight: 600; }
  button:hover { border-color: var(--subtle, GrayText); }
  .quiet { height: 28px; padding: 0 .5rem; font-size: 12px; font-weight: normal; color: var(--subtle, GrayText); background: none; border-color: transparent; border-radius: 6px; }
  .quiet:hover { color: var(--ink, CanvasText); background: var(--inset, #8882); border-color: transparent; }
  :focus-visible { outline: 2px solid var(--accent, Highlight); outline-offset: 1px; }
  [role=alert]:empty { display: none; }
  @media (pointer: coarse) { input, select { font-size: 16px; } .quiet { height: 44px; font-size: 14px; } }`

export const samplePage = (title: string, locale: LocaleId): string => {
  const say = CATALOGS[locale].spaceSample
  return `<!doctype html>
<html lang="${langOf(locale)}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${SAMPLE_STYLE}
  body { max-width: 40rem; margin: 0 auto; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: .5rem; min-height: 44px; border-bottom: 1px solid var(--line, #8884); }
  li span { flex: 1; padding: .5rem 0; overflow-wrap: anywhere; }
</style>
<form><input name="text" aria-label="${say.newItem}" placeholder="${say.newItem}" autocomplete="off" required><button>${say.add}</button></form>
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
  const paint = ({ mode, colors }) => {
    document.documentElement.style.colorScheme = mode
    for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty("--" + name, color)
  }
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
        remove.className = "quiet"
        remove.textContent = ${JSON.stringify(say.remove)}
        remove.onclick = () => attempt(() => rove.data.remove(row.key))
        item.append(remove)
      }
      return item
    }))
  })
</script>
</html>
`
}

export const sampleData = (
  space: string,
  from: SpaceSources,
): string => `import { execFileSync } from "node:child_process"

const npmPackage = ${JSON.stringify(from.npm ?? "")}
const githubRepo = ${JSON.stringify(from.github ?? "")}

const run = (command, ...args) => execFileSync(command, args, { encoding: "utf8" })
const bin = process.env.ROVE_BIN_PATH
const rove = process.platform === "win32" && bin.endsWith(".js") ? [process.execPath, bin] : [bin]
const save = (key, value) =>
  run(...rove, "api", "space-set", "--space", ${JSON.stringify(space)}, "--key", key, "--value", JSON.stringify(value))

const sources = {
  "ext/npm": npmPackage && (async () => {
    const res = await fetch(\`https://registry.npmjs.org/\${npmPackage}/latest\`)
    if (!res.ok) throw new Error(\`npm answered \${res.status}\`)
    return { version: (await res.json()).version }
  }),
  "ext/ci": githubRepo && (async () => {
    const fields = "status,conclusion,url"
    return JSON.parse(run("gh", "run", "list", "-R", githubRepo, "-b", "main", "-L", "1", "--json", fields))[0] ?? null
  }),
}

async function tick() {
  for (const [key, read] of Object.entries(sources)) {
    if (!read) continue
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
