import { useMemo } from "react"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import type { EngineIconData } from "../ui/engine-icon.tsx"

type Reply = { engines: readonly { readonly id: string; readonly icon?: EngineIconData }[] }

const changed = createStore(0)
const ALL = { all: true }

export const engineIconsChanged = (): void => changed.set(changed.get() + 1)
export const useEnginesVersion = (): number => useStore(changed)

const byId = (reply: Reply | undefined): ReadonlyMap<string, EngineIconData> =>
  new Map((reply?.engines ?? []).flatMap((e) => (e.icon ? [[e.id, e.icon] as const] : [])))

export function useEngineIcons(model: AppModel): ReadonlyMap<string, EngineIconData> {
  const reply = useRemembered<Reply>(model, "engines.list", ALL, { cue: useStore(changed) }).value
  return useMemo(() => byId(reply), [reply])
}

export function readIconFile(file: File): Promise<string> {
  return createImageBitmap(file).then((bitmap) => {
    const side = 64
    const canvas = document.createElement("canvas")
    canvas.width = side
    canvas.height = side
    const scale = side / Math.max(bitmap.width, bitmap.height)
    const w = bitmap.width * scale
    const h = bitmap.height * scale
    canvas.getContext("2d")?.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h)
    return canvas.toDataURL("image/png")
  })
}
