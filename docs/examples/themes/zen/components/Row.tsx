import type React from "react"
import { type CSSProperties, useEffect, useRef, useState } from "react"
import { Css, Dot, type State, look, stateOf, verb, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: {
    readonly id: string
    readonly title: string
    readonly branch?: string
    readonly worktree?: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly state?: State
    readonly selected: boolean
    readonly depth: number
    readonly pr?: { readonly number: number; readonly state: string }
    readonly age?: string
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly activity?: readonly { sessionId: string; kind: string; at: number; detail: string }[]
    readonly onSelect: () => void
    readonly onMenu?: (event: unknown) => void
  }
}

/** A session as one line of type. The tag names its state, the one the top bar counts it in; selected, a sub-line. */
export default function Row({ data, locale, slot }: Props & { readonly slot?: string }) {
  const w = words(locale)
  const state = stateOf(data.state, data.statusKind)
  const status = look(state, data.statusKind)
  const mine = (data.activity ?? []).filter((e) => e.sessionId === data.id && e.kind !== "thinking")
  const lastTool = [...mine].reverse().find((e) => e.kind === "tool" || e.kind === "tool-failed")
  const lastAt = mine.length ? mine[mine.length - 1].at : 0

  // A real new event from this session makes its dot's halo burst once.
  const seen = useRef(lastAt)
  const [burst, setBurst] = useState(false)
  useEffect(() => {
    if (lastAt <= seen.current) return
    seen.current = lastAt
    setBurst(true)
    const t = setTimeout(() => setBurst(false), 900)
    return () => clearTimeout(t)
  }, [lastAt])

  // A running session says what it is doing; a quiet one whose PR is in says that, and otherwise nothing.
  const tag =
    data.statusKind === "attention"
      ? w.error
      : state === "working"
        ? verb(lastTool?.detail ?? "") || w.working
        : state === "idle"
          ? data.pr?.state === "merged"
            ? w.merged
            : ""
          : w[state]
  const color = status === "error" ? "var(--z-err)" : (data.engineColor ?? "var(--z-ink3)")
  return (
    <button
      type="button"
      className={slot === "phone.row" ? "zen-root zen-row zen-prow" : "zen-root zen-row"}
      data-status={status}
      aria-current={data.selected || undefined}
      style={{ paddingLeft: (slot === "phone.row" ? 20 : 28) + data.depth * 14, "--zc": color } as CSSProperties}
      onClick={data.onSelect}
      onContextMenu={data.onMenu as React.MouseEventHandler}
    >
      <Css />
      <span className="zen-row-main">
        <span className={burst ? "zen-burst-wrap" : undefined} style={{ display: "contents" }}>
          <Dot status={status} color={data.engineColor} />
        </span>
        <span className="zen-title">{data.title}</span>
        <span className="zen-stag">
          {tag}
          {data.selected && tag && data.age ? ` · ${data.age}` : ""}
        </span>
      </span>
      <span className="zen-sline" data-on={data.selected} />
      {data.selected && (
        <span className="zen-ssub">
          <span className="zen-br">{data.branch ?? data.worktree ?? "—"}</span>
          {data.diffStats && (data.diffStats.added > 0 || data.diffStats.removed > 0) && (
            <>
              <span>·</span>
              <span className="zen-add">+{data.diffStats.added}</span>
              <span className="zen-rem">−{data.diffStats.removed}</span>
            </>
          )}
        </span>
      )}
    </button>
  )
}
