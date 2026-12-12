import type { BridgeClient } from "./bridge.ts"

type Client = Pick<BridgeClient, "request">
type Observer = { taskId: string; update: (text: string) => void }
const observers = new WeakMap<Client, Set<Observer>>()

export function watchMemory(client: Client, taskId: string, update: Observer["update"]) {
  const listeners = observers.get(client) ?? new Set<Observer>()
  observers.set(client, listeners)
  const observer = { taskId, update }
  listeners.add(observer)
  return () => {
    listeners.delete(observer)
  }
}

const file = "MEMORY.md"
export const oneLine = (text: string) =>
  text
    .trim()
    .replace(/^[-*+]\s+/, "")
    .replace(/\s+/g, " ")
    .trim()

export async function appendMemory(client: Client, taskId: string, fact: string) {
  const { files } = await client.request<{ files: Record<string, string> }>("bots.files", { taskId })
  const expected = files[file] ?? ""
  if (expected.split("\n").some((line) => oneLine(line) === fact)) return "duplicate"
  const separator = expected && !expected.endsWith("\n") ? "\n" : ""
  const text = `${expected}${separator}- ${fact}\n`
  const result = await client.request<{ conflict?: string }>("bots.fileSave", { taskId, file, text, expected })
  if (result.conflict !== undefined) return "conflict"
  for (const observer of observers.get(client) ?? []) {
    if (observer.taskId === taskId) observer.update(text)
  }
  return "saved"
}
