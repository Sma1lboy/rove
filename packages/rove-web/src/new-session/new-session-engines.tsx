import { CLIP } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { EngineSetChip } from "../engine-pick/engine-chip.tsx"
import { startInstall } from "../engine-pick/engine-install.tsx"
import type { EngineAbsent, EngineChipCompare } from "../engine-pick/engine-menu.tsx"
import { panelRows } from "../engine-pick/engine-rows.ts"
import type { EngineSets, PickerEngine } from "../engine-pick/engine-set.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useEnginesVersion } from "../sessions/engine-icons.ts"
import { watchInstall } from "../settings/engines/install-page.tsx"
import { openSettings } from "../shell/open-actions.ts"
import type { StartFailure } from "../terminal/failure/engine-failure.tsx"
import { TIGHT_MARK, TIGHT_WORD } from "../ui/chat/composer.ts"
import { toggleEngine } from "./new-session.ts"

function useAbsentEngines(
  model: AppModel,
  on: boolean,
  chosen: string,
  onInstalled: (id: string) => void,
): EngineAbsent | undefined {
  const now = useRef(chosen)
  now.current = chosen
  const [rows, setRows] = useState<readonly PickerEngine[]>([])
  const version = useEnginesVersion()
  const offer = on
  // biome-ignore lint/correctness/useExhaustiveDependencies: version signals a refetch
  useEffect(() => {
    if (!offer) return
    let live = true
    void requestRemembered<{ engines: PickerEngine[] }>(model, "engines.list", { all: true })
      .then((res) => live && setRows(res.engines.filter((e) => e.installable && e.installed === false)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [model, version, offer])
  if (!offer || rows.length === 0) return undefined
  return {
    engines: rows,
    onPick(id) {
      const was = now.current
      startInstall(model, id)
      watchInstall(model, id, rows.find((e) => e.id === id)?.name ?? id, () => now.current === was && onInstalled(id))
      openSettings(model, "engines")
    },
  }
}

export function BarEngineChip(props: {
  model: AppModel
  engines: readonly PickerEngine[]
  missing?: ReadonlySet<string>
  sets: EngineSets
  onEngine: (id: string) => void
  compare: EngineChipCompare
}) {
  const absent = useAbsentEngines(props.model, props.missing === undefined, props.sets.set.engine, props.onEngine)
  return (
    <EngineSetChip
      look="bar"
      engines={panelRows(props.engines, props.missing)}
      sets={props.sets}
      onEngine={props.onEngine}
      compare={props.compare}
      absent={absent}
    />
  )
}

export function TightLabel(props: { mark: ReactNode; word: string }) {
  return (
    <>
      <span className={TIGHT_MARK}>{props.mark}</span>
      <span className={`${CLIP} ${TIGHT_WORD}`}>{props.word}</span>
    </>
  )
}

export function missingEngine(engines: readonly PickerEngine[], id: string): StartFailure | undefined {
  const picked = engines.find((e) => e.id === id)
  return picked?.installed === false ? { cause: "notInstalled", engine: picked.name, vendor: picked.id } : undefined
}

export function useEngineCompare(
  choice: { readonly engine: string; readonly setEngine: (id: string) => void },
  offered: boolean,
): EngineChipCompare {
  const [list, setList] = useState<readonly string[] | null>(null)
  const on = offered && list !== null
  const ids = on ? list : choice.engine ? [choice.engine] : []
  return {
    offered,
    ids,
    on,
    set: (next) => setList(next ? ids : null),
    toggle(id) {
      const next = toggleEngine(ids, id)
      setList(next)
      if (next[0] && next[0] !== choice.engine) choice.setEngine(next[0])
    },
  }
}
