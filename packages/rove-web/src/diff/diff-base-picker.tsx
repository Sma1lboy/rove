import { matchBranch } from "@sma1lboy/rove-core/lib/pure/branch-match.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { requestRemembered } from "../lib/remembered.ts"
import { dayClock, clock as timeOf, needsYear } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import type { DiffScope } from "../panels/panel-model.ts"
import { SuggestField, type Suggestion } from "../transcript/suggest-field.tsx"
import { menu } from "../ui.ts"

interface Refs {
  readonly branches: readonly string[]
  readonly remotes: readonly string[]
  readonly tags: readonly string[]
  readonly commits: readonly { readonly sha: string; readonly subject: string }[]
  readonly turns?: readonly { readonly n: number; readonly at: string }[]
}

const NO_REFS: Refs = { branches: [], remotes: [], tags: [], commits: [] }

type Choice = { readonly ref: string | null; readonly suggestion: Suggestion }

function choices(refs: Refs | null, base: string, typed: string): Choice[] {
  const all: Choice[] = [
    { ref: null, suggestion: { key: "default", text: base, dim: t("review.baseDefault"), accent: true } },
  ]
  const add = (list: readonly string[], kind: string) => {
    for (const ref of list)
      if (ref !== base) all.push({ ref, suggestion: { key: `${kind}:${ref}`, text: ref, dim: kind } })
  }
  add(refs?.branches ?? [], t("review.baseBranch"))
  add(refs?.remotes ?? [], t("review.baseRemote"))
  add(refs?.tags ?? [], t("review.baseTag"))
  for (const c of refs?.commits ?? []) {
    all.push({ ref: c.sha, suggestion: { key: `commit:${c.sha}`, text: c.sha, dim: c.subject } })
  }
  const q = typed.trim().toLowerCase()
  if (q === "") return all.slice(0, 40)
  const rank = (c: Choice) => {
    if (c.suggestion.text.toLowerCase() === q) return 0
    const match = matchBranch(c.suggestion.text, q)
    if (match === "substring" || (c.suggestion.dim ?? "").toLowerCase().includes(q)) return 1
    return match === "segments" ? 2 : null
  }
  const hits = all.flatMap((c) => {
    const r = rank(c)
    return r === null ? [] : [{ c, r }]
  })
  return hits
    .sort((a, b) => a.r - b.r)
    .map((h) => h.c)
    .slice(0, 40)
}

const clock = (at: string) => {
  const when = new Date(at)
  if (Number.isNaN(when.getTime())) return ""
  return when.toDateString() === new Date().toDateString() ? timeOf(when) : dayClock(when, needsYear(when))
}

type TurnChoice = { readonly n: number | null; readonly suggestion: Suggestion }

function turnChoices(refs: Refs | null, typed: string): TurnChoice[] {
  const all: TurnChoice[] = [
    { n: null, suggestion: { key: "latest", text: t("review.turnLatest"), accent: true } },
    ...[...(refs?.turns ?? [])]
      .reverse()
      .map((c) => ({ n: c.n, suggestion: { key: `turn:${c.n}`, text: `#${c.n}`, dim: clock(c.at) } })),
  ]
  const q = typed.trim().replace(/^#/, "")
  return (q === "" ? all : all.filter((c) => c.n !== null && String(c.n).startsWith(q))).slice(0, 40)
}

export function DiffScopeMenu(props: {
  taskId: string
  model: AppModel
  scope: DiffScope
  onScope: (scope: DiffScope) => void
  base: string | null
  custom: string | null
  onPick: (ref: string | null) => void
  turn: string
  onTurn: (n: number | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState("")
  const [refs, setRefs] = useState<Refs | null>(null)
  const client = props.model.client
  useEffect(() => {
    if (!open) return
    let live = true
    requestRemembered<Refs>(client, "diff.refs", { taskId: props.taskId }).then(
      (r) => live && setRefs(r),
      () => live && setRefs((had) => had ?? NO_REFS),
    )
    return () => {
      live = false
    }
  }, [open, client, props.taskId])
  const turnScope = props.scope === "turn"
  const turns = turnScope ? turnChoices(refs, typed) : []
  const items = turnScope || props.base === null ? [] : choices(refs, props.base, typed)
  const close = () => {
    setOpen(false)
    setTyped("")
  }
  const pick = (ref: string | null) => {
    props.onPick(ref)
    close()
  }
  const pickTurn = (n: number | null) => {
    props.onTurn(n)
    close()
  }
  const against = turnScope ? props.turn : (props.custom ?? props.base)
  const all: { id: DiffScope; label: string }[] = [
    { id: "task", label: t("review.scopeTask") },
    { id: "working", label: t("review.scopeWorking") },
    { id: "branch", label: t("review.scopeBranch") },
    { id: "turn", label: t("review.scopeTurn") },
  ]
  const scopes = all.filter((s) => props.base !== null || s.id === "working" || s.id === "turn")
  const shown = scopes.find((s) => s.id === props.scope)?.label ?? ""
  return (
    <span
      className="relative"
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Escape" && open) {
          setOpen(false)
        }
      }}
    >
      <Button
        size="lg"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          menu.set({
            x: box.left,
            y: box.bottom + 2,
            target: e.currentTarget,
            items: [
              ...scopes.map((s) => ({
                label: s.label,
                section: "scope",
                checked: s.id === props.scope,
                run: () => props.onScope(s.id),
              })),
              ...(against === null
                ? []
                : [
                    {
                      label: turnScope ? t("review.pickTurn") : t("review.compareAgainst", { base: against }),
                      section: "base",
                      run: () => setOpen(true),
                    },
                  ]),
            ],
          })
        }}
      >
        {against === null
          ? shown
          : turnScope
            ? `${shown} · ${against}`
            : t("review.scopeMenu", { base: against, scope: shown })}{" "}
        <Mark is="down" />
      </Button>
      {open && (
        <div className="absolute top-full left-0 z-3 mt-1 w-64 max-w-full rounded-overlay border-hairline border-line bg-popover p-2 shadow-popover">
          <SuggestField
            field="diff-base"
            autoFocus
            value={typed}
            onChange={setTyped}
            items={(turnScope ? turns : items).map((c) => c.suggestion)}
            open
            waiting={refs === null}
            placeholder={t(turnScope ? "review.turnPlaceholder" : "review.basePlaceholder")}
            onPick={(i) => (turnScope ? pickTurn(turns[i]?.n ?? null) : pick(items[i]?.ref ?? null))}
            onEnter={() => {
              if (!turnScope) pick(typed.trim() || null)
            }}
          />
        </div>
      )}
    </span>
  )
}
