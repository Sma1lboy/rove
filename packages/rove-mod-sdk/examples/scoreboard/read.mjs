import { readFileSync } from "node:fs"
import { join } from "node:path"

const file = join(process.env.ROVE_MOD_STATE_DIR, "games.txt")
let text
try {
  text = readFileSync(file, "utf8")
} catch {
  console.error(`Write your games in ${file}, one per line: W 11-7 or L 8-11.`)
  process.exit(1)
}

const results = [...text.matchAll(/^\s*([WL])\b/gim)].map(([, result]) => result.toUpperCase())
const wins = results.filter((result) => result === "W").length
const games = results.length
console.log(JSON.stringify({ wins, losses: games - wins, games, rate: games ? Math.round((wins / games) * 100) : 0 }))
