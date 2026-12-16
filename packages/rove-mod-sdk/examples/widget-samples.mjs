// Fills the widget examples with made-up data, dated from today: node widget-samples.mjs [~/.rove/mods]
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const mods = process.argv[2] ?? join(homedir(), ".rove", "mods")
const now = new Date()
const write = (mod, file, text) => {
  const dir = join(mods, `examples.${mod}`, "state")
  mkdirSync(dir, { recursive: true })
  const path = join(dir, file)
  // Never over a file that is there: it may be yours.
  if (existsSync(path)) console.log(`kept ${path}`)
  else writeFileSync(path, text)
}
const inMinutes = (n) => new Date(now.getTime() + n * 60_000)
const inDays = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
const ics = (date) => date.toISOString().replace(/[-:]|\.\d+/g, "")
const day = (date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-")

write(
  "todo",
  "todo.md",
  "- [x] Post the letter\n- [x] Take out the bins\n- [ ] Call the dentist\n- [ ] Return library books\n- [ ] Buy oat milk\n",
)
write(
  "next-meeting",
  "calendar.ics",
  [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    `DTSTART:${ics(inMinutes(25))}`,
    `DTEND:${ics(inMinutes(85))}`,
    "SUMMARY:Budget review",
    "DESCRIPTION:Bring the Q1 numbers\\nDecide on the team offsite",
    "LOCATION:Cedar + video",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n"),
)
write("scoreboard", "games.txt", "W 11-7\nW 11-9\nL 8-11\nW 12-10\nL 6-11\nW 11-4\n")

const monday = inDays(-((now.getDay() + 6) % 7)).getTime()
const lastMonday = inDays(-((now.getDay() + 6) % 7) - 7).getTime()
const spread = (from, count) =>
  Array.from({ length: count }, (_, i) => new Date(from + ((now.getTime() - monday) * i) / count).toISOString())
const rest = monday - now.getTime() + 7 * 86_400_000
const later = Array.from({ length: 3800 }, (_, i) =>
  new Date(lastMonday + now.getTime() - monday + rest * (0.05 + (0.9 * i) / 3800)).toISOString(),
)
write("signups", "signups.csv", [...spread(lastMonday, 3754), ...later, ...spread(monday, 4092)].join("\n"))

write(
  "unread-mail",
  "unread.json",
  JSON.stringify([
    { from: "Lee M.", subject: "Q1 numbers for this afternoon" },
    { from: "Denise C.", subject: "Notes before the budget review" },
    { from: "City Library", subject: "Two books are due on Friday" },
    { from: "Sam P.", subject: "Lunch on Thursday?" },
  ]),
)
write(
  "team-messages",
  "waiting.json",
  JSON.stringify([
    { from: "Omar B.", where: "#v2-launch", text: "Hold the help docs or publish the draft?" },
    { from: "Kevin S.", where: "DM", text: "Push the design review 30 min today?" },
    { from: "Heather L.", where: "#growth", text: "Split the drop-off by country too?" },
    { from: "Denise C.", where: "#pm-leads", text: "Can we sync on Q1 planning?" },
  ]),
)
write(
  "launch",
  "launch.md",
  `From ${day(inDays(-7))} to ${day(inDays(31))}\n\n- [ ] QA\n- [ ] Pricing page\n- [ ] Press kit\n`,
)
