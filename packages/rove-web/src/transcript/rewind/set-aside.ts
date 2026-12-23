import type { AppModel } from "../../model.ts"
import { draftKey, getDraft, setDraft } from "../../terminal/composer/term-drafts.ts"
import { type Said, attachBack, splitRefs } from "../attachments.tsx"

const KEPT = "rove.web.placedAside"

export interface SetAside {
  readonly id: string
  readonly text: string
}

function load(): Map<string, string> {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEPT) ?? "{}")
    if (raw && typeof raw === "object")
      return new Map(Object.entries(raw).filter((row): row is [string, string] => typeof row[1] === "string"))
  } catch {}
  return new Map()
}

const placed = load()

export const isPlaced = (taskId: string, item: SetAside & { readonly waits?: string }): boolean =>
  item.waits === "aside" && placed.get(`${taskId}/${item.id}`) === item.text

export function clearAside(model: AppModel, taskId: string, id: string): void {
  model.client.request("queue.cancel", { id, taskId }).catch(() => {
    const off = model.client.onOpen(() => {
      off()
      clearAside(model, taskId, id)
    })
  })
}

export function backInComposer(
  model: AppModel,
  taskId: string,
  tabId: string,
  held: readonly SetAside[],
  first?: Said,
): void {
  const fresh = held.filter((item) => !isPlaced(taskId, { ...item, waits: "aside" }))
  const key = draftKey(taskId, tabId)
  const back = [...(first ? [first] : []), ...fresh].map(splitRefs)
  const texts = [...back.map((said) => said.text), getDraft(key)].filter((text) => text.trim() !== "")
  if (back.length > 0) setDraft(key, texts.join("\n\n"))
  attachBack(
    model,
    taskId,
    tabId,
    back.flatMap((said) => said.files),
  )
  for (const { id, text } of fresh) placed.set(`${taskId}/${id}`, text)
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(placed)))
  } catch {}
  for (const { id } of held) clearAside(model, taskId, id)
}
