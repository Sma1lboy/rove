import { launch } from "./app.ts"
import type { Report } from "./report.ts"

// __timer_cancel answers whether the system still held the timer.
const HELD = `(() => {
  const cleared = setTimeout(() => {}, 1e6), every = setInterval(() => {}, 1e6), left = setTimeout(() => {}, 1e6)
  clearTimeout(cleared)
  clearInterval(every)
  return [cleared, every, left].map((id) => __timer_cancel(id))
})()`
const FIRED = `new Promise((ok) => {
  const seen = [], turns = []
  const never = setTimeout(() => seen.push("cleared"), 30)
  const soon = setTimeout(() => seen.push("cleared at once"), 0)
  let n = 0
  const every = setInterval(() => {
    turns.push(++n)
    if (n === 3) clearInterval(every)
  }, 10)
  clearTimeout(never)
  clearTimeout(soon)
  setTimeout((word) => seen.push(word), 60, "late")
  setTimeout(() => ok([turns, seen]), 1000)
})`

export async function checkTimers(report: Report) {
  const app = await launch()
  try {
    const held = JSON.stringify(await app.ev(HELD))
    report.add("timers: a cleared one is not kept by the system", held === "[false,false,true]", held)
    const fired = JSON.stringify(await app.ev(FIRED))
    report.add("timers: the others fire, a cleared one does not", fired === '[[1,2,3],["late"]]', fired)
  } finally {
    await app.close()
  }
}
