import { useEffect, useState } from "react"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { createStore, useStore } from "./store.ts"
import type { EngineIconData } from "./ui/engine-icon.tsx"

type Reply = { engines: readonly { readonly id: string; readonly icon?: EngineIconData }[] }

const OVERRIDES_KEY = "rove.web.engineIcons"

function loadOverrides(): Readonly<Record<string, string>> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(OVERRIDES_KEY) ?? "{}")
    return saved && typeof saved === "object" ? (saved as Record<string, string>) : {}
  } catch {
    return {}
  }
}

const overrides = createStore(loadOverrides())

export function setEngineIconOverride(id: string, image: string | null): void {
  const { [id]: _, ...rest } = overrides.get()
  const next = image ? { ...rest, [id]: image } : rest
  localStorage.setItem(OVERRIDES_KEY, JSON.stringify(next))
  overrides.set(next)
}

export function useEngineIconOverrides(): Readonly<Record<string, string>> {
  return useStore(overrides)
}

export function withIconOverride(
  map: Readonly<Record<string, string>>,
  id: string,
  icon: EngineIconData | undefined,
): EngineIconData | undefined {
  const image = map[id]
  return image ? { viewBox: icon?.viewBox ?? "0 0 14 14", paths: [], image } : icon
}

const byId = (reply: Reply | undefined): ReadonlyMap<string, EngineIconData> =>
  new Map((reply?.engines ?? []).flatMap((e) => (e.icon ? [[e.id, e.icon] as const] : [])))

export function useEngineIcons(model: AppModel): ReadonlyMap<string, EngineIconData> {
  const [icons, setIcons] = useState(() => byId(lastReply<Reply>(model, "engines.list")))
  const custom = useEngineIconOverrides()
  const connected = useStore(model.tasks) !== null
  useEffect(() => {
    if (!connected) return
    requestRemembered<Reply>(model, "engines.list")
      .then((reply) => setIcons(byId(reply)))
      .catch(() => {})
  }, [model, connected])
  if (Object.keys(custom).length === 0) return icons
  const merged = new Map(icons)
  for (const id of Object.keys(custom)) merged.set(id, withIconOverride(custom, id, icons.get(id)) as EngineIconData)
  return merged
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
