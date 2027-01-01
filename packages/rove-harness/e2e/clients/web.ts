import { type BrowserContextOptions, type Page, chromium, firefox, webkit } from "@playwright/test"
import { TGZ, at, check, install, main, seed, stopTree, version, web } from "./lib.ts"
import { firstSession, route } from "./route.ts"

const KINDS = { chromium, webkit, firefox }
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 }, locale: "en-US" }
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2, locale: "en-US" }
const looks = (process.env.CLIENTS_LOOKS ?? "chromium,webkit,firefox,chromium-phone,webkit-phone").split(",")
const relay = process.env.CLIENTS_RELAY
const port = Number(process.env.CLIENTS_PORT ?? 7661)
await main(async () => {
  at("set up")
  install(TGZ())
  console.log("version", version())
  seed()
  firstSession()
  for (const look of looks) {
    at(`${look}${relay ? " through the relay" : ""}`)
    const [kind, phone] = look.split("-")
    const browser = await (kind === "chrome" ? chromium.launch({ channel: "chrome" }) : KINDS[kind as keyof typeof KINDS].launch())
    console.log(kind, browser.version())
    const context = await browser.newContext(phone ? PHONE : WIDE)
    let w = await web(port, relay ? ["--preset", "relay"] : [])
    const open = async (): Promise<Page> => {
      const page = await context.newPage()
      await page.goto(w.url)
      return page
    }
    await route(await open(), {
      name: `${look}${relay ? "-relay" : ""}`,
      phone: Boolean(phone),
      reopen: async () => {
        for (const p of context.pages()) await p.close()
        stopTree(w.proc)
        await Bun.sleep(1500)
        w = await web(port, relay ? ["--preset", "relay"] : [])
        return open()
      },
    }).catch(async (e: Error) => {
      const page = context.pages().at(-1)
      await page?.screenshot({ path: `${process.env.CLIENTS_SHOTS ?? "."}/stuck-${look}.png` }).catch(() => {})
      check("the route runs to its end", false, e.message.slice(0, 600))
    })
    await browser.close()
    stopTree(w.proc)
    await Bun.sleep(1500)
  }
})
