const playwright = require("@playwright/test")
const fs = require("node:fs")
const shot = "/tmp/iphone-try/shot"
void (async () => {
  const browser = await playwright[process.env.TRY_BROWSER].launch()
  process.on("SIGTERM", () => void browser.close().finally(() => process.exit(0)))
  const context = await browser.newContext({ viewport: { width: 402, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  page.on("crash", () => console.log("CRASH"))
  page.on("pageerror", (err) => console.log(`page error ${err.message}`))
  await page.goto(process.argv[2]).catch((err) => console.log(String(err)))
  setInterval(async () => {
    const to = fs.existsSync(shot) && fs.readFileSync(shot, "utf8").trim()
    if (!to) return
    await page.screenshot({ path: to }).catch((err) => console.log(String(err)))
    fs.writeFileSync(shot, "")
  }, 100)
})()
