import { useEffect, useRef, useState } from "react"
import type { AppModel } from "./model.ts"
import type { ProbeResult } from "./new-task-dialog.tsx"
import { lastReply, requestRemembered } from "./remembered.ts"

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
    for (const path of repos) {
      if (probed.current.has(path)) continue
      probed.current.add(path)
      void requestRemembered<ProbeResult>(model, "repo.probe", { path })
        .then((res) => setProbes((now) => ({ ...now, [path]: res })))
        .catch(() => {})
    }
  }, [model, repos])
  return probes
}
