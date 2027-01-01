import { launch, until } from "./app.ts"
import type { Report } from "./report.ts"

const WATCH = `(() => {
  globalThis.__seen = []
  const note = () => __seen.push([document.visibilityState, document.hidden, document.hasFocus()].join())
  for (const type of ["visibilitychange", "focus", "blur"]) addEventListener(type, note)
})()`

export async function checkVisibility(report: Report) {
  const app = await launch()
  try {
    await app.ev(WATCH)
    for (const [what, expected] of [
      ["hide", "hidden,true,true"],
      ["show", "visible,false,true"],
      ["blur", "visible,false,false"],
      ["focus", "visible,false,true"],
    ]) {
      await app.ev(`__host("visibility-check", "${what}")`)
      const seen = await until(`the page to hear of ${what}`, () => app.ev("__seen.shift()"), 8000).catch(String)
      report.add(`visibility ${what}`, seen === expected, seen === expected ? "" : String(seen))
    }
  } finally {
    await app.close()
  }
}
