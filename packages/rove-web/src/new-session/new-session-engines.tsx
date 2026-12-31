import { CLIP } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { type ReactNode, useState } from "react"
import type { EngineChipCompare } from "../engine-pick/engine-menu.tsx"
import type { PickerEngine } from "../engine-pick/engine-set.ts"
import type { StartFailure } from "../terminal/failure/engine-failure.tsx"
import { TIGHT_MARK, TIGHT_WORD } from "../ui/chat/composer.ts"
import { toggleEngine } from "./new-session.ts"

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
