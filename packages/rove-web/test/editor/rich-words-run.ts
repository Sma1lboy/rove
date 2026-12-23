import { runWords } from "./rich-words.ts"

const [first = "1", seeds = "1", rounds = "1000"] = process.argv.slice(2)
const total: Record<string, number> = {}
let bad = 0
for (let seed = Number(first); seed < Number(first) + Number(seeds); seed++)
  try {
    const { did } = await runWords(seed, Number(rounds))
    for (const [name, times] of Object.entries(did)) total[name] = (total[name] ?? 0) + times
  } catch (err) {
    bad++
    const text = String(err)
    const { cause } = err as { cause?: Error }
    if (cause) console.log(cause.stack?.split("\n").slice(0, 9).join("\n"))
    console.log(bad > 2 ? text.split("\n").slice(0, 3).join("\n") : text)
  }
console.log(`${seeds} seeds of ${rounds} rounds, ${bad} failed`, total)
process.exit(bad ? 1 : 0)
