import { fileURLToPath } from "node:url"
import { Glob } from "bun"
import { HTML_LANG } from "../lib/i18n"

const out = fileURLToPath(new URL("../out", import.meta.url))
let count = 0
for await (const file of new Glob("**/*.html").scan(out)) {
  if (file !== "zh.html" && !file.startsWith("zh/")) continue
  const path = `${out}/${file}`
  const html = await Bun.file(path).text()
  const marked = html.replace(/<html([^>]*?)lang="en"/, `<html$1lang="${HTML_LANG.zh}"`)
  if (marked === html) continue
  await Bun.write(path, marked)
  count++
}
if (count === 0) throw new Error("scripts/lang.ts: no page under out/zh had its lang changed")
console.log(`${count} Chinese pages marked lang="${HTML_LANG.zh}"`)
