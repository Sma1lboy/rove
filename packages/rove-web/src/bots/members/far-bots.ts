import { useEffect, useMemo } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../../model.ts"
import { prefsStore } from "../../settings/prefs.ts"
import { createStore, useStore } from "../../store.ts"
import { chatsAsBot, isBot } from "../bots.ts"

export const hasFarBots = createStore(false)

export const withoutFarBots = (rows: readonly TaskRow[]): readonly TaskRow[] =>
  rows.filter((row) => !row.machine || !chatsAsBot(row))

export function useListedRemote(model: Pick<AppModel, "remote">): readonly TaskRow[] {
  const remote = useStore(model.remote)
  const show = useStore(prefsStore).prefs.railFarBots
  useEffect(() => hasFarBots.set(remote.some(isBot)), [remote])
  return useMemo(() => (show ? remote : withoutFarBots(remote)), [remote, show])
}
