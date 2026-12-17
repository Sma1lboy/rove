import type { AppModel } from "../../model.ts"
import { createStore } from "../../store.ts"
import type { BotFace, BotLook } from "../bots.ts"

const LOOKS_KEY = "rove.botLooks"
const disk = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage)

export function keptLooks(raw: string | null): Readonly<Record<string, BotFace>> {
  try {
    const looks: unknown = JSON.parse(raw ?? "{}")
    if (!looks || typeof looks !== "object" || Array.isArray(looks)) return {}
    return Object.fromEntries(
      Object.entries(looks as Record<string, BotLook | null>).flatMap(([id, look]): [string, BotFace][] =>
        look === null
          ? [[id, { images: {}, plain: true }]]
          : look && typeof look === "object"
            ? [[id, { images: {}, look }]]
            : [],
      ),
    )
  } catch {
    return {}
  }
}

export const botFaces = createStore<Readonly<Record<string, BotFace>>>(keptLooks(disk()?.getItem(LOOKS_KEY) ?? null))

botFaces.subscribe(() => {
  const looks = Object.entries(botFaces.get()).flatMap(([id, face]): [string, BotLook | null][] =>
    face.look ? [[id, face.look]] : face.plain && Object.keys(face.images).length === 0 ? [[id, null]] : [],
  )
  disk()?.setItem(LOOKS_KEY, JSON.stringify(Object.fromEntries(looks)))
})

export function loadBotFace(model: AppModel, taskId: string): Promise<void> {
  return model.client.request<BotFace>("bots.avatar" as never, { taskId }).then(
    (face) =>
      botFaces.set({
        ...botFaces.get(),
        [taskId]: !face.look && Object.keys(face.images ?? {}).length === 0 ? { ...face, plain: true } : face,
      }),
    () => botFaces.set({ [taskId]: { images: {} }, ...botFaces.get() }),
  )
}
