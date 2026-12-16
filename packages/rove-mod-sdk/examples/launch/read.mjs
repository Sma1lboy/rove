import { readFileSync } from "node:fs"
import { join } from "node:path"

const file = join(process.env.ROVE_MOD_STATE_DIR, "launch.md")
let text
try {
  text = readFileSync(file, "utf8")
} catch {
  console.error(`Write ${file}: "From 2026-12-07 to 2027-01-14", then a checklist.`)
  process.exit(1)
}

const [, from, launch] = text.match(/From (\d{4}-\d\d-\d\d) to (\d{4}-\d\d-\d\d)/) ?? []
if (!launch) {
  console.error(`${file} needs a line such as "From 2026-12-07 to 2027-01-14".`)
  process.exit(1)
}
const day = (date) => Date.parse(`${date}T00:00:00Z`) / 86_400_000
const now = new Date()
const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000
const left = Math.max(0, day(launch) - today)
// Day 0 was a Thursday.
const weekday = (n) => (n + 3) % 7 < 5
const open = [...text.matchAll(/^\s*[-*] \[ \] (.+)$/gm)].map(([, task]) => task)
console.log(
  JSON.stringify({
    launch,
    left,
    total: Math.max(1, day(launch) - day(from)),
    weekdays: Array.from({ length: left }, (_, i) => today + i).filter(weekday).length,
    open: open.length,
    tasks: open.slice(0, 4).map((task) => ({ text: task, note: "To do" })),
  }),
)
