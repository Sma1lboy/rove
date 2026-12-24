import { engine } from "./browser.ts"
import { openWebSite } from "./web-site.ts"

const { chatQuote } = await import(process.argv[2] === "old" ? "./web-chat-quote-lab-old.ts" : "./web-chat-quote-lab.ts")
const site = await openWebSite()
let red = 0
const at = () => new Date().toISOString().slice(11, 19)
for (let i = 1; i <= 10; i++) {
  const browser = await engine.launch()
  const crashes: string[] = []
  const open = browser.newContext.bind(browser)
  browser.newContext = async (look) => {
    const context = await open(look)
    context.on("page", (page) => page.on("crash", () => crashes.push(`the page crashed at ${at()}`)))
    return context
  }
  console.log(`${at()} round ${i} starts`)
  const failures: string[] = await Promise.race([
    chatQuote(browser, site.origin),
    Bun.sleep(150_000).then(() => ["no answer for 150 s"]),
  ])
  failures.push(...crashes)
  await Promise.race([browser.close(), Bun.sleep(10_000)])
  console.log(`${at()} ${failures.length ? "✗" : "✓"} round ${i} ${failures.join("\n   ")}`)
  if (failures.length) red++
}
site.close()
console.log(`${red} of 10 red`)
process.exit(red ? 1 : 0)
