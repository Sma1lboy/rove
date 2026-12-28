import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { asciiOnly, bloub, bundle } from "./bundle-js.ts"
import { BUILD, WEB } from "./paths.ts"
import { compileStyles, withoutBrowserDefaults } from "./styles/compile.ts"
import { ruleTable } from "./styles/rule-table.ts"

const SHEET = resolve(BUILD, "sheet.json")
const JS = resolve(BUILD, "js")
const TOASTS = Bun.resolveSync("sonner/dist/styles.css", resolve(WEB, "../rove-ui/src"))
const KATEX = Bun.resolveSync("katex/dist/katex.min.css", resolve(WEB, "src"))
const styled = (path: string) =>
  /rove-(web|ui)\/src\//.test(path) && /\.tsx?$/.test(path) && !/\/(i18n|demo)\//.test(path)

const page = (css: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><style>${css}</style><body><div id="root"></div><script src="chromium.js"></script></body></html>`

export async function buildWeb() {
  mkdirSync(resolve(JS, "assets"), { recursive: true })
  if (!existsSync(SHEET)) writeFileSync(SHEET, '{"rules":[],"sels":[],"props":{},"keyframes":{}}')
  const { inputs } = await bundle("src/entry/demo.tsx", true)
  const sources = inputs.filter(styled)
  const css = await compileStyles(resolve(WEB, "src/tailwind.css"), sources, [TOASTS, KATEX])
  const table = ruleTable(css, (await Promise.all(sources.map((path) => Bun.file(path).text()))).join("\n"))
  writeFileSync(SHEET, JSON.stringify(table))
  const [demo, live, chromium] = await Promise.all([
    bundle("src/entry/demo.tsx", true),
    bundle("src/entry/live.tsx", true),
    bundle("src/entry/demo-page.tsx", false),
  ])
  writeFileSync(resolve(JS, "demo.js"), asciiOnly(demo.code))
  writeFileSync(resolve(JS, "live.js"), asciiOnly(live.code))
  writeFileSync(resolve(JS, "chromium.js"), chromium.code)
  writeFileSync(resolve(JS, "chromium.html"), page(withoutBrowserDefaults(css)))
  for (const name of readdirSync(`${bloub}/assets`).filter((name) => name.endsWith(".webp")))
    cpSync(`${bloub}/assets/${name}`, resolve(JS, "assets", name))
  cpSync(resolve(WEB, "../rove-client/src/assets/pulse.wav"), resolve(JS, "assets/pulse.wav"))
  cpSync(Bun.resolveSync("mermaid/dist/mermaid.min.js", resolve(WEB, "src")), resolve(JS, "assets/mermaid.min.js"))
  for (const name of ["data", "find", "mermaid"])
    writeFileSync(resolve(JS, `worker-${name}.js`), asciiOnly((await bundle(`src/worker/${name}.ts`, true)).code))
  mkdirSync(resolve(JS, "fonts"), { recursive: true })
  for (const name of readdirSync(resolve(KATEX, "../fonts")).filter((name) => name.endsWith(".ttf")))
    cpSync(resolve(KATEX, "../fonts", name), resolve(JS, "fonts", name))
  return { sources: sources.length, rules: table.rules.length, selectors: table.sels.length }
}
