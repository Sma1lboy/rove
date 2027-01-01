import { useEffect, useState } from "react"
import type { AppModel } from "../model.ts"

export interface FolderListing {
  readonly base: string
  readonly names: readonly string[]
  readonly git: readonly string[]
  readonly dir: string | null
  readonly home?: string
}

const TYPED_FOLDER_CAP = 6

export function typedFolders(list: FolderListing | null, cap: number = TYPED_FOLDER_CAP): readonly string[] {
  if (!list) return []
  const under = list.names.map((name) => list.base + name)
  return [...new Set([...(list.dir ? [list.dir] : []), ...under])].slice(0, cap)
}

export function useTypedFolders(
  model: AppModel,
  path: string,
): { readonly folders: readonly string[]; readonly settled: boolean } {
  const [got, setGot] = useState<{ readonly path: string; readonly list: FolderListing | null } | null>(null)
  useEffect(() => {
    if (!path) return
    let stale = false
    model.client.request<FolderListing>("fs.subdirs", { path }).then(
      (list) => !stale && setGot({ path, list }),
      () => !stale && setGot({ path, list: null }),
    )
    return () => {
      stale = true
    }
  }, [model, path])
  return { folders: path ? typedFolders(got?.list ?? null) : [], settled: !path || got?.path === path }
}
