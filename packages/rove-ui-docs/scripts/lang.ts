import { Glob } from "bun"
import { fileURLToPath } from "node:url"
import { HTML_LANG } from "../lib/i18n"

const out = fileURLToPath(new URL("../out", import.meta.url))
let count = 0
for await (const file of new Glob("{zh.html,zh/**/*.html}").scan(out)) {
  const path = `${out}/${file}`
  const html = await Bun.file(path).text()
  await Bun.write(path, html.replace('<html lang="en"', `<html lang="${HTML_LANG.zh}"`))
  count++
}
console.log(`${count} Chinese pages marked lang="${HTML_LANG.zh}"`)
