import { claimSend, noteSend } from "@sma1lboy/rove-daemon/daemon/infra/sent-once.ts"
import { BridgeError } from "../../transport/protocol.ts"
import type { Args } from "../types.ts"

const going = new Map<string, Promise<unknown>>()

export function answerOnce<T>({ token }: Args, run: () => Promise<T>): Promise<T> {
  if (typeof token !== "string" || token === "") return run()
  const now = going.get(token)
  if (now) return now as Promise<T>
  const before = claimSend("bridge", token)
  if (before?.result !== undefined) return Promise.resolve(before.result as T)
  if (before)
    return Promise.reject(
      new BridgeError("UNCONFIRMED", "Rove restarted while that message was being taken back", { spent: true }),
    )
  const answer = run().then(
    (result) => {
      noteSend("bridge", token, { result })
      return result
    },
    (err) => {
      noteSend("bridge", token, null)
      throw err
    },
  )
  going.set(token, answer)
  const done = () => void going.delete(token)
  answer.then(done, done)
  return answer
}
