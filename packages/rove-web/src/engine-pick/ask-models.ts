import { createContext, useContext, useEffect, useState } from "react"
import type { AppModel } from "../model.ts"
import type { PickerEngine } from "./engine-set.ts"

export const ModelsFrom = createContext<AppModel | null>(null)

export function useListedModels<E extends PickerEngine>(engine: E): { readonly engine: E; readonly asking: boolean } {
  const model = useContext(ModelsFrom)
  const bare = !engine.models?.length && model !== null
  const [found, setFound] = useState<PickerEngine["models"]>()
  useEffect(() => {
    if (!bare) return
    let live = true
    model.client.request<{ models: PickerEngine["models"] }>("engine.models", { engine: engine.id }).then(
      (res) => live && setFound(res.models),
      () => live && setFound(null),
    )
    return () => {
      live = false
    }
  }, [bare, model, engine.id])
  return { engine: bare && found ? { ...engine, models: found } : engine, asking: bare && found === undefined }
}
