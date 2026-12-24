import { engine } from "./browser.ts"
import { openWebSite } from "./web-site.ts"

const { chatQuote } = await import(process.argv[2] === "old" ? "./web-chat-quote-lab-old.ts" : "./web-chat-quote-lab.ts")
const site = await openWebSite()
let red = 0
for (let i = 1; i <= 10; i++) {
  const browser = await engine.launch()
  const failures: string[] = await chatQuote(browser, site.origin)
  await browser.close()
  console.log(`${failures.length ? "✗" : "✓"} round ${i} ${failures.join("\n   ")}`)
  if (failures.length) red++
}
site.close()
console.log(`${red} of 10 red`)
process.exit(red ? 1 : 0)
