import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
const html = readFileSync(join(root, "../rove-landing/index.html"), "utf8")
const track = html.slice(
  html.indexOf('<ul class="marquee-track">'),
  html.indexOf("</ul>", html.indexOf('<ul class="marquee-track">')),
)
const engines = [...track.matchAll(/<li>(<svg[\s\S]*?<\/svg>)([^<]+)<\/li>/g)].map(([, svg, name]) => ({
  name: name.trim(),
  svg,
}))
if (engines.length === 0) throw new Error("no engines found in the landing marquee")
writeFileSync(join(root, "src/banner/landing-engines.json"), `${JSON.stringify(engines, null, 1)}\n`)
console.log(engines.map((e) => e.name).join(", "))
