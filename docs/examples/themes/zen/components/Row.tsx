import type React from "react"
import { type CSSProperties, useEffect, useRef, useState } from "react"
import { Css, Dot, type State, StateTag, look, sessionInk, stateOf, verb, words } from "./shared.tsx"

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
    readonly diffStats?: { readonly files?: number; readonly added: number; readonly removed: number }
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
  const lastTool = [...mine].reverse().find((e) => e.kind.startsWith("tool"))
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
  // A quiet session whose PR is in says so; otherwise the tag is the state, and a running one adds what it is doing.
  const doing = state === "working" ? verb(lastTool?.detail ?? "") : ""
  const quiet = state === "idle" && data.statusKind !== "attention"
  const color = sessionInk(state, data.statusKind)
  const uncommitted = data.diffStats ? data.diffStats.files || data.diffStats.added + data.diffStats.removed : 0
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
          <Dot status={status} color={color} />
        </span>
        <span className="zen-title">{data.title}</span>
        <span className="zen-stag">
          {quiet ? (
            data.pr?.state === "merged" && w.merged
          ) : (
            <StateTag w={w} state={state} statusKind={data.statusKind} />
          )}
          {doing && ` · ${doing}`}
        </span>
      </span>
      <span className="zen-sline" data-on={data.selected} />
      {data.selected && (
        <span className="zen-ssub">
          <span className="zen-br">{data.branch ?? data.worktree ?? "—"}</span>
          {data.age && (
            <>
              <span>·</span>
              <span>{data.age}</span>
            </>
          )}
          {uncommitted > 0 && (
            <>
              <span>·</span>
              <span>
                {uncommitted} {uncommitted === 1 ? w.uncommittedFile : w.uncommittedFiles}
              </span>
            </>
          )}
        </span>
      )}
    </button>
  )
}
