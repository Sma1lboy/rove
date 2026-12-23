import { useEffect, useRef, useState } from "react"
import type { AppModel } from "../model.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"

export interface AdoptableRow {
  readonly path: string
  readonly branch: string
  readonly dirty: boolean | null
  readonly roveManaged: boolean
}

export interface ProbeResult {
  readonly ok: boolean
  readonly repo: string
  readonly reason?: string
  readonly git?: false
  readonly denied?: true
  readonly branches?: readonly string[]
  readonly current?: string | null
  readonly worktrees?: readonly AdoptableRow[]
}

export function useRepoProbes(model: AppModel, repos: readonly string[]): Readonly<Record<string, ProbeResult>> {
  const [probes, setProbes] = useState<Readonly<Record<string, ProbeResult>>>(() =>
    Object.fromEntries(
      repos.flatMap((path) => {
        const last = lastReply<ProbeResult>(model, "repo.probe", { path })
        return last ? [[path, last]] : []
      }),
    ),
  )
  const probed = useRef(new Set<string>())
  useEffect(() => {
    return model.client.onOpen(() => {
      for (const path of repos) {
        if (probed.current.has(path)) continue
        probed.current.add(path)
        void requestRemembered<ProbeResult>(model, "repo.probe", { path })
          .then((res) => setProbes((now) => ({ ...now, [path]: res })))
          .catch(() => {
            probed.current.delete(path)
          })
      }
    })
  }, [model, repos])
  return probes
}
