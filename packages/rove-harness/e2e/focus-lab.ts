import { step } from "./steps.ts"
import { chromium, webkit } from "@playwright/test"
const base = `.b{width:560px;max-height:400px;display:flex;flex-direction:column;gap:12px;overflow-y:auto;padding:2px}
.b>*{flex-shrink:0}.a{position:sticky;bottom:0;margin-top:-12px;background:#fff;contain:layout;padding:12px 0 2px;display:flex}`
const cases: Record<string, string> = {
  "0.9.345: no padding": "",
  "now: padding": ".b:has(>.a){scroll-padding-bottom:64px}",
  "A: padding off while the row has focus": ".b:has(>.a){scroll-padding-bottom:64px}.b:has(>.a:focus-within){scroll-padding-bottom:0}",
  "B: negative margin on the row": ".b:has(>.a){scroll-padding-bottom:64px}.a *{scroll-margin-bottom:-64px}",
  "C: margin on the rest instead": ".b:has(>.a)>:not(.a),.b:has(>.a)>:not(.a) *{scroll-margin-bottom:64px}",
}
for (const [name, type] of [process.env.ROVE_WALK_BROWSER === "webkit" ? (["webkit", webkit] as const) : (["chromium", chromium] as const)]) {
  const b = await type.launch()
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
  for (const [what, css] of Object.entries(cases)) {
    await p.setContent(`<style>${base}${css}</style><div class=b><p>top</p><div>${"<p>line</p>".repeat(20)}<input id=f>${"<p>line</p>".repeat(20)}</div><div class=a><button id=x>Update</button></div></div>`)
    const r = await p.evaluate(async () => {
      const wait = () => new Promise((r) => setTimeout(r, 400))
      const box = document.querySelector(".b")!, x = document.getElementById("x")!, f = document.getElementById("f")!
      x.focus()
      await wait()
      const onButton = box.scrollTop
      box.scrollTop = 0
      f.focus()
      await wait()
      const covered = Math.round(document.querySelector(".a")!.getBoundingClientRect().top - f.getBoundingClientRect().bottom)
      const at = box.scrollTop
      x.focus()
      await wait()
      return { onButton, max: box.scrollHeight - box.clientHeight, fieldAboveRowBy: covered, fieldAt: at, thenButton: box.scrollTop }
    })
    step()
    console.log(name, "|", what, "|", JSON.stringify(r))
  }
  await b.close()
}
