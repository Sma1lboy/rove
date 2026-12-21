import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import { type MachineRow, useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"

export interface LoginState {
  readonly state: "pending" | "syncing" | "failed"
  readonly code?: string
  readonly url?: string
  readonly error?: string
}

export interface GithubStatus {
  readonly git: string | null
  readonly gh: string | null
  readonly account: string | null
  readonly authDetail?: string
  readonly protocol: "https" | "ssh" | null
  readonly gitUsesGh: boolean
  readonly ssh: { readonly ok: boolean; readonly user?: string; readonly detail?: string }
  readonly login: LoginState | null
}

export type FailReason = "offline" | "outdated" | "denied" | "failed"

export interface Probe {
  readonly status: GithubStatus | null
  readonly reason?: FailReason
  readonly message?: string
}

type Outcome = { ok: true; result: unknown } | { ok: false; reason: FailReason; message: string }

export type Mark =
  | "loading"
  | "same"
  | "different"
  | "signedOut"
  | "noGh"
  | "outdated"
  | "offline"
  | "denied"
  | "failed"

export const LOCAL = ""

export function markOf(probe: Probe | undefined, machine: MachineRow["state"] | null, rove: string | null): Mark {
  if (machine === "offline") return "offline"
  if (machine === "unsupported" || machine === "mismatch") return "outdated"
  if (!probe) return "loading"
  const status = probe.status
  if (!status) return probe.reason === "failed" || !probe.reason ? "failed" : probe.reason
  if (!status.gh) return "noGh"
  if (!status.account) return "signedOut"
  return status.account === rove ? "same" : "different"
}

const argsOf = (key: string): Record<string, unknown> => (key === LOCAL ? {} : { machine: key })

const POLL_MS = 2000
export const loginBusy = (status: GithubStatus | null | undefined): boolean =>
  status?.login?.state === "pending" || status?.login?.state === "syncing"

export function useGithubConnector(model: AppModel, everywhere = true) {
  const { client } = model
  const machines = useMachines(model)
  const [fresh, setProbes] = useState<Readonly<Record<string, Probe>>>({})
  const [refreshing, setRefreshing] = useState(false)
  const probes = useMemo(() => {
    const seen: Record<string, Probe> = {}
    for (const key of [LOCAL, ...machines.map((m) => m.alias)]) {
      const last = fresh[key] ?? lastReply<Probe>(client, "github.status", argsOf(key))
      if (last) seen[key] = last
    }
    return seen
  }, [fresh, machines, client])
  const onlineKey = everywhere ? machines.flatMap((m) => (m.state === "online" ? [m.alias] : [])).join("\n") : ""
  const online = useMemo(() => (onlineKey ? onlineKey.split("\n") : []), [onlineKey])
  const busyBefore = useRef(new Set<string>())

  const probe = useCallback(
    async (key: string): Promise<void> => {
      const next = await requestRemembered<Probe>(client, "github.status", argsOf(key)).catch(
        (e): Probe =>
          lastReply<Probe>(client, "github.status", argsOf(key)) ?? {
            status: null,
            reason: "failed",
            message: errorText(e),
          },
      )
      setProbes((p) => ({ ...p, [key]: next }))
    },
    [client],
  )

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await Promise.all([LOCAL, ...online].map(probe))
    } finally {
      setRefreshing(false)
    }
  }, [probe, online])

  useEffect(() => client.onOpen(() => void refresh()), [client, refresh])

  useEffect(() => {
    const busy = new Set(Object.entries(probes).flatMap(([key, p]) => (loginBusy(p.status) ? [key] : [])))
    const finished = [...busyBefore.current].some((key) => !busy.has(key))
    busyBefore.current = busy
    if (finished) void refresh()
    if (busy.size === 0) return
    const timer = window.setTimeout(() => {
      for (const key of busy) void probe(key)
    }, POLL_MS)
    return () => window.clearTimeout(timer)
  }, [probes, probe, refresh])

  const act = useCallback(
    async (op: string, args: Record<string, unknown>): Promise<Outcome | null> => {
      try {
        const out = await client.request<Outcome>(op, args)
        if (!out.ok) toast(out.message, "error")
        return out
      } catch (e) {
        toast(errorText(e), "error")
        return null
      }
    },
    [client],
  )

  const unconfirmed = (key: string): boolean => probes[key] !== undefined && fresh[key] === undefined
  return { machines, probes, unconfirmed, refreshing, refresh, probe, act }
}
