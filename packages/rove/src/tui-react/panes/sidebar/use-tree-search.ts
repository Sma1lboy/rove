import type { KeyEvent } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { useCallback, useEffect, useState } from "react"
import { searchQueryKeystroke } from "../../../tui/panes/sidebar/view-core"
import { modalActive } from "../../lib/keymap"
import { useLatest } from "../../lib/use-latest"

export interface TreeSearch {
  readonly active: boolean
  readonly query: string
  readonly enter: () => void
  readonly exit: () => void
}

export function useTreeSearch(opts: {
  readonly focused: boolean
  readonly onActiveChange?: (active: boolean) => void
}): TreeSearch {
  const [active, setActive] = useState(false)
  const [query, setQuery] = useState("")
  const focusedRef = useLatest(opts.focused)
  const onActiveChange = opts.onActiveChange
  const onActiveChangeRef = useLatest(onActiveChange)

  useEffect(
    () => () => {
      onActiveChangeRef.current?.(false)
    },
    [],
  )

  const enter = useCallback((): void => {
    setQuery("")
    setActive(true)
    onActiveChange?.(true)
  }, [onActiveChange])

  const exit = useCallback((): void => {
    setActive(false)
    setQuery("")
    onActiveChange?.(false)
  }, [onActiveChange])

  const renderer = useRenderer()
  useEffect(() => {
    if (!active || !renderer) return
    const listener = (evt: KeyEvent): void => {
      if (!focusedRef.current || modalActive()) return
      setQuery((q) => searchQueryKeystroke(q, evt) ?? q)
    }
    renderer.keyInput.on("keypress", listener)
    return () => {
      renderer.keyInput.off("keypress", listener)
    }
  }, [active, renderer])

  return { active, query, enter, exit }
}
