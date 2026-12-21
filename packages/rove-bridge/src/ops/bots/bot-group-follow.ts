import { readBoard, recordHandoff, sentAlready } from "@sma1lboy/rove-core/bots/group-board.ts"
import { declineOffer, takeOffer } from "@sma1lboy/rove-core/bots/group-offer.ts"
import { readMessage, readThread } from "@sma1lboy/rove-core/bots/group-store.ts"
import type { GroupHandoff } from "@sma1lboy/rove-core/bots/group.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { absPath, flag, oneOf, optText, taskId, text } from "../args.ts"
import type { Args, OpTable } from "../types.ts"
import { ref } from "./bot-groups.ts"

const TITLE = 120
const BODY = 12_000
const sending = new Set<string>()

function offer<T>(run: () => T): T {
  try {
    return run()
  } catch (err) {
    throw new BridgeError("BAD_ARGS", err instanceof Error ? err.message : String(err))
  }
}

type Key = Pick<GroupHandoff, "from" | "item">

function source(id: string, args: Args): { key: Key; text: (string | undefined)[]; by?: string } {
  const item = optText(args, "item", 12)
  const from = ref(args, "from")
  if (item) {
    const found = readBoard(id).items.find((x) => x.id === item)
    if (!found) throw new BridgeError("BAD_ARGS", "Board item not found")
    const by = found.by.kind === "bot" ? found.by.member.name : undefined
    return { key: { item, ...(found.from && { from: found.from }) }, text: [found.text, found.url].filter(Boolean), by }
  }
  const message = from ? readMessage(id, from) : null
  if (!from || !message) throw new BridgeError("BAD_ARGS", "Message not found")
  return { key: { from }, text: [message.text.slice(0, BODY)], by: message.quote.member?.name }
}

export const followOps: OpTable = {
  "bots.offerTake": {
    kind: "write",
    destructive: false,
    wraps:
      "takeOffer: the owner adds all or the chosen lines of one bot's proposal to the group's board; returns the ids added, the ids already there, and how many did not fit, which stay on the proposal",
    async run(args) {
      const picks = args.picks
      if (picks !== undefined && !(Array.isArray(picks) && picks.every((n) => Number.isInteger(n))))
        throw new BridgeError("BAD_ARGS", "picks")
      return offer(() => takeOffer(text(args, "id", 36), ref(args, "ref") ?? "", picks))
    },
  },
  "bots.offerDecline": {
    kind: "write",
    destructive: false,
    wraps: "declineOffer: the owner closes one bot's proposal; nothing is written",
    async run(args) {
      offer(() => declineOffer(text(args, "id", 36), ref(args, "ref") ?? ""))
      return { ok: true }
    },
  },
  "bots.handOff": {
    kind: "write",
    destructive: false,
    wraps:
      "rove api issue-create or rove api send: the owner hands one message or one board item, and only its text, to a workspace's Kanban or to a session, once per place; the board file records where it went. With dry, it returns the exact text that would be sent and does nothing; a send carries that text back as seen and is refused when it no longer matches",
    async run(args, { api }) {
      const id = text(args, "id", 36)
      const { group } = readThread(id)
      const picked = source(id, args)
      const kind = oneOf(args, "to", ["issue", "session"] as const)
      const where = kind === "issue" ? absPath(args, "repo") : taskId(args, "task")
      const body = picked.text.join("\n")
      const note = `From the group chat "${group.name}", said by ${picked.by ?? "the owner"}.`
      const sends = kind === "issue" ? `${body}\n\n${note}` : `${note} The owner hands this to you:\n\n${body}`
      if (args.dry === true) return { text: sends }
      if (text(args, "seen", BODY + 400) !== sends)
        throw new BridgeError("CHANGED", "What would be sent changed after it was shown")
      const before = sentAlready(id, picked.key, where)
      if (before) return { handoff: before, same: true }
      const lock = `${id}:${picked.key.item ?? picked.key.from}:${where}`
      if (sending.has(lock)) throw new BridgeError("BUSY", "Already handing this off")
      sending.add(lock)
      try {
        if (kind === "issue") {
          const first = body.split("\n").find((line) => line.trim()) ?? ""
          const title = (optText(args, "title", TITLE)?.trim() || first.replace(/\s+/g, " ").trim()).slice(0, TITLE)
          const made = await api.verb<{ issues: readonly { id: number }[] }>("issue-create", [
            flag("repo", where),
            flag("title", title),
            flag("body", sends),
          ])
          const issue = Math.max(0, ...made.issues.map((i) => i.id))
          return { handoff: recordHandoff(id, { ...picked.key, to: { kind, repo: where, issue, title } }) }
        }
        const { task } = await api.rpc<{ task?: SerializedTask }>("task.get", { taskId: where })
        if (task?.id !== where || task.archived || task.deletion || api.machineOf?.(where))
          throw new BridgeError("NOT_FOUND", "Session unavailable")
        await api.verb("send", [flag("task-id", where), "--plain", flag("prompt", sends)])
        return { handoff: recordHandoff(id, { ...picked.key, to: { kind, task: where, name: task.title } }) }
      } finally {
        sending.delete(lock)
      }
    },
  },
}
