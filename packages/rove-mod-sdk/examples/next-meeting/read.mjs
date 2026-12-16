import { readFileSync } from "node:fs"
import { join } from "node:path"

const file = join(process.env.ROVE_MOD_STATE_DIR, "calendar.ics")
let text
try {
  text = readFileSync(file, "utf8")
} catch {
  console.error(`Export your calendar to ${file}.`)
  process.exit(1)
}

// A long line goes on in the next one, after a space. Times with a Z are UTC; the others are read as local.
const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)
const plain = (value) => value.replace(/\\n/gi, "\n").replace(/\\(.)/g, "$1")
const time = (value) =>
  value.replace(
    /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/,
    (_, y, mo, d, h = "00", mi = "00", s = "00", z = "") => `${y}-${mo}-${d}T${h}:${mi}:${s}${z}`,
  )
const events = []
for (const line of lines) {
  const [, key, value] = line.match(/^([A-Z-]+)[^:]*:(.*)$/) ?? []
  if (key === "BEGIN" && value === "VEVENT") events.push({})
  else if (events.length > 0) events.at(-1)[key] ??= value
}
const next = events
  .filter((event) => event.DTSTART && Date.parse(time(event.DTEND ?? event.DTSTART)) > Date.now())
  .sort((a, b) => Date.parse(time(a.DTSTART)) - Date.parse(time(b.DTSTART)))
const [first] = next
console.log(
  JSON.stringify({
    ahead: next.length,
    starts: first ? time(first.DTSTART) : new Date().toISOString(),
    title: plain(first?.SUMMARY ?? ""),
    notes: plain(first?.DESCRIPTION ?? "").split("\n"),
    place: plain(first?.LOCATION ?? ""),
  }),
)
