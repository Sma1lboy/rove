import { useEffect, useState } from "react"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { createStore, useStore } from "./store.ts"
import type { EngineIconData } from "./ui/engine-icon.tsx"

type Reply = { engines: readonly { readonly id: string; readonly icon?: EngineIconData }[] }

const changed = createStore(0)

export const engineIconsChanged = (): void => changed.set(changed.get() + 1)
export const useEnginesVersion = (): number => useStore(changed)

const byId = (reply: Reply | undefined): ReadonlyMap<string, EngineIconData> =>
  new Map((reply?.engines ?? []).flatMap((e) => (e.icon ? [[e.id, e.icon] as const] : [])))

export function useEngineIcons(model: AppModel): ReadonlyMap<string, EngineIconData> {
  const [icons, setIcons] = useState(() => byId(lastReply<Reply>(model, "engines.list", { all: true })))
  const connected = useStore(model.client.conn).state === "open"
  const version = useStore(changed)
  // biome-ignore lint/correctness/useExhaustiveDependencies: version only signals a refetch
  useEffect(() => {
    if (!connected) return
    requestRemembered<Reply>(model, "engines.list", { all: true })
      .then((reply) => setIcons(byId(reply)))
      .catch(() => {})
  }, [model, connected, version])
  return icons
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
