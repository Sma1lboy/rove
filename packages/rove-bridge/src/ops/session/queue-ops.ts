import { randomUUID } from "node:crypto"
import { followUpsPath, takeFollowUp } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
import { followUpAck } from "@sma1lboy/rove-core/engine/headless/hand-over.ts"
import { headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { BridgeError, str } from "../../transport/protocol.ts"
import { sessionHome } from "../api.ts"
import { flag, tabId, taskId, text } from "../args.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"
import { answerOnce } from "./answer-once.ts"

async function heldHome(a: Args, api: BridgeApi): Promise<string | undefined> {
  if (a.taskId === undefined && api.anyMachine?.() === false) return undefined
  return await sessionHome(api, taskId(a))
}

async function cancelHeld(a: Args, api: BridgeApi): Promise<unknown> {
  if (a.followUp === true) {
    const [task, tab] = [taskId(a), tabId(a)]
    const live = readHeadlessLive(headlessLivePath(task, tab))
    const id = text(a, "id", 200)
    if (live?.followUpsWaiting !== undefined) {
      const ack = await followUpAck(task, tab, { op: "cancel-follow-up", id, token: randomUUID() })
      if (!ack) throw new BridgeError("UNCONFIRMED", "the session did not say whether it took that message back")
      return ack.ok ? { cancelled: true } : { cancelled: false, reason: ack.reason ?? "not-found" }
    }
    return { cancelled: !live && takeFollowUp(followUpsPath(task, tab), id) }
  }
  const id = str(a, "id")
  if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
  const token = typeof a.token === "string" && a.token !== "" ? [a.token] : []
  return await api.verb("queue-cancel", [flag("id", id)], await heldHome(a, api), ...token)
}

export const QUEUE_OPS: OpTable = {
  "queue.list": {
    kind: "read",
    destructive: false,
    wraps: "rove api queue-list --task-id (prompts held for a busy tab, oldest first)",
    run: (a, { api }) => api.verb("queue-list", [flag("task-id", taskId(a))]),
  },
  "queue.edit": {
    kind: "write",
    destructive: false,
    wraps: "rove api queue-edit --id --prompt (rewrite a held prompt in place)",
    async run(a, { api }) {
      const id = str(a, "id")
      if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
      return await api.verb(
        "queue-edit",
        [flag("id", id), flag("prompt", str(a, "text"))],
        await sessionHome(api, taskId(a)),
      )
    },
  },
  "queue.cancel": {
    kind: "write",
    destructive: false,
    wraps:
      "rove api queue-cancel --id (take back a held prompt before it is pasted). With `followUp`, `id` is a bot follow-up's once key and it is taken out of its stopped host's file. The same `token` asked again within 15 minutes gets the first answer",
    run: (a, { api }) => answerOnce(a, () => cancelHeld(a, api)),
  },
  "queue.send": {
    kind: "write",
    destructive: false,
    wraps: "rove api queue-send --id (send a held prompt whose session has gone quiet without ending its turn)",
    async run(a, { api }) {
      const id = str(a, "id")
      if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
      return await api.verb("queue-send", [flag("id", id)], await heldHome(a, api))
    },
  },
}
