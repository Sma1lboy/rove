import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { appendMemory, createMemory, deleteMemory, editMemory, readMemory } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { type MemoryType, editLine } from "@sma1lboy/rove-core/bots/home/memory-lines.ts"
import { linksIn, raise } from "@sma1lboy/rove-core/bots/home/raised.ts"
import { editOpen, noteOpen, parseAt } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { listBots } from "@sma1lboy/rove-core/bots/store.ts"

const [root = "", name = "", ...argv] = process.argv.slice(2)
appendFileSync(join(root, "calls.jsonl"), `${JSON.stringify([name, ...argv].join(" "))}\n`)

function memory(verb: string, rest: string[]): unknown {
  const text = { type: "string" } as const
  const flag = { type: "boolean" } as const
  const { values } = parseArgs({
    args: rest,
    options: {
      topic: text,
      type: text,
      description: text,
      text,
      "text-file": text,
      old: text,
      new: text,
      at: text,
      asked: flag,
      link: text,
      worse: flag,
      blocks: flag,
      answered: flag,
      pretty: flag,
    },
  })
  const id = listBots(root)[0]?.id ?? ""
  const { topic } = values
  const given = values["text-file"]
    ? readFileSync(values["text-file"] === "-" ? 0 : values["text-file"], "utf8")
    : values.text
  const open = topic === "open"
  if (verb === "bot-raise") {
    const { worse, blocks, answered } = values
    return raise(id, { topic: topic ?? "", links: linksIn(values.link ?? ""), worse, blocks, answered }, Date.now(), root)
  }
  if (verb === "memory") return readMemory(id, topic, root)
  if (verb === "memory-delete") return deleteMemory(id, topic ?? "", root)
  if (verb === "memory-edit")
    return editMemory(
      id,
      topic,
      (now) => (open ? editOpen : editLine)(now, values.old ?? "", values.new ?? "").text,
      root,
    )
  if (verb !== "memory-add") throw new Error(`${verb} is not available`)
  const at = values.at ? (parseAt(values.at) ?? undefined) : undefined
  if (open && values.asked) {
    const verdict = raise(id, { topic: given ?? "", links: linksIn(given ?? "") }, Date.now(), root)
    if (!verdict.say) return verdict
  }
  if (open)
    return editMemory(id, topic, (now) => noteOpen(now, given ?? "", Date.now(), { at, asked: values.asked }), root)
  if (values.type && topic)
    return createMemory(
      id,
      topic,
      { type: values.type as MemoryType, description: values.description ?? "", text: given ?? "" },
      root,
    )
  return appendMemory(id, topic, given ?? "", root)
}

const asked = [name, ...argv]
const verb = argv[1] ?? ""
try {
  if (name === "rove" && argv[0] === "api" && (verb.startsWith("memory") || verb === "bot-raise"))
    console.log(JSON.stringify(memory(verb, argv.slice(2))))
  else {
    const answers = JSON.parse(readFileSync(join(root, "answers.json"), "utf8")) as Record<string, string>
    const key = Object.keys(answers)
      .filter((one) => one.split(" ").every((word) => word.startsWith("-") || asked.includes(word)))
      .sort((a, b) => b.length - a.length)[0]
    if (key === undefined) throw new Error(`${name}: nothing there`)
    console.log(answers[key])
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
}
