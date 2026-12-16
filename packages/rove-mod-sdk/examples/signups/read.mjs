import { readFileSync } from "node:fs"
import { join } from "node:path"

const file = join(process.env.ROVE_MOD_STATE_DIR, "signups.csv")
let text
try {
  text = readFileSync(file, "utf8")
} catch {
  console.error(`Put your signups in ${file}, one per line, starting with the time.`)
  process.exit(1)
}

const now = new Date()
const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
const weekAgo = (date) => new Date(new Date(date).setDate(date.getDate() - 7))
const times = text.split("\n").map((line) => Date.parse(line.split(",")[0]))
const between = (from, to) => times.filter((at) => at >= from && at <= to).length
const week = between(monday, now)
const lastWeek = between(weekAgo(monday), weekAgo(now))
const lastTotal = times.filter((at) => at >= weekAgo(monday) && at < monday).length
const change = lastWeek ? Math.round((week / lastWeek - 1) * 100) : 0
const compare =
  change === 0 ? "Level with last week" : `${Math.abs(change)}% ${change > 0 ? "ahead of" : "behind"} last week`
console.log(JSON.stringify({ week, last_week: lastWeek, last_total: lastTotal, compare }))
