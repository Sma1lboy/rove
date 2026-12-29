import type { GroupAround, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { scrollToEnd, staysPinned, threadScrollHandlers } from "../transcript/transcript-follow.ts"
import { toast } from "../ui.ts"

const NEAR_END = 50

export interface Peek {
  readonly ref: string
  readonly turns: readonly GroupTurn[]
  readonly older: boolean
  readonly newer: boolean
}

export type Opened = "shown" | "missing" | "failed" | "left" | { readonly thread: string }

export function usePeek(model: AppModel, id: string) {
  const [view, setView] = useState<Peek | null>(null)
  const run = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: another group, or leaving, drops what was opened
  useEffect(() => {
    setView(null)
    return () => {
      run.current++
    }
  }, [id])
  const ask = (args: Record<string, unknown>) => model.client.request<GroupAround>("bots.groupAround", { id, ...args })
  const open = async (ref: string): Promise<Opened> => {
    const mine = ++run.current
    try {
      const got = await ask({ ref })
      if (run.current !== mine) return "left"
      if (got.thread) return { thread: got.thread }
      setView({ ref, turns: got.turns, older: got.older, newer: got.newer })
      return "shown"
    } catch (err) {
      if (run.current !== mine) return "left"
      return err instanceof BridgeRequestError && /NOT_FOUND|BAD_ARGS/.test(err.code) ? "missing" : "failed"
    }
  }
  const more = async (older: boolean): Promise<boolean> => {
    const edge = older ? view?.turns[0]?.seq : view?.turns.at(-1)?.seq
    if (!edge) return false
    const mine = run.current
    const got = await ask(older ? { before: edge } : { after: edge }).catch(() => null)
    if (!got || run.current !== mine) return false
    setView(
      (now) =>
        now && {
          ...now,
          turns: older ? [...got.turns, ...now.turns] : [...now.turns, ...got.turns],
          ...(older ? { older: got.older } : { newer: got.newer }),
        },
    )
    return true
  }
  const close = () => {
    run.current++
    setView(null)
  }
  return { view, open, more, close }
}

export function useGroupScroll(args: {
  model: AppModel
  id: string
  turn: GroupTurn | null
  main: readonly GroupTurn[]
  first: number | undefined
  historyMore: boolean
  loadOlder: () => Promise<boolean>
  onOpenThread: (thread: string, ref: string) => void
  sending?: number
}) {
  const { model, id, turn, main, first, historyMore, loadOlder, onOpenThread } = args
  const scroll = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const top = useRef(0)
  const touchY = useRef(0)
  const [away, setAway] = useState(false)
  const keepAtEnd = () => {
    const box = scroll.current
    if (!box || !follow.current) return
    follow.current = staysPinned(box, true, top.current, NEAR_END)
    if (follow.current) scrollToEnd(box, top)
  }
  const followAgain = () => {
    follow.current = true
    top.current = 0
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: keepAtEnd reads only refs
  useLayoutEffect(() => {
    const body = list.current
    if (!body) return
    const observer = new ResizeObserver(keepAtEnd)
    observer.observe(body)
    if (scroll.current) observer.observe(scroll.current)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(keepAtEnd)
  // biome-ignore lint/correctness/useExhaustiveDependencies: placeholder rows change the scroll height
  useLayoutEffect(keepAtEnd, [args.sending])

  const toLatest = () => {
    followAgain()
    setAway(false)
    keepAtEnd()
  }

  const peek = usePeek(model, id)
  const older = async () => {
    const box = scroll.current
    const height = box?.scrollHeight ?? 0
    const ok = await (peek.view ? peek.more(true) : loadOlder())
    requestAnimationFrame(() => {
      if (box && !follow.current) box.scrollTop += box.scrollHeight - height
    })
    return ok
  }

  const flash = (el: Element, behavior: ScrollBehavior = "smooth") => {
    follow.current = false
    el.scrollIntoView({ block: "center", behavior })
    el.setAttribute("data-flash", "")
    window.setTimeout(() => el.removeAttribute("data-flash"), 1600)
  }
  const find = (ref: string) => list.current?.querySelector(`[data-msg="${CSS.escape(ref)}"]`)
  const filled = useRef(0)
  const thin = !!turn && main.length < 3 && historyMore && filled.current < 10
  useEffect(() => {
    if (!thin) return
    filled.current++
    void loadOlder()
  }, [thin, loadOlder])

  const was = useRef<number | null>(null)
  const peeked = peek.view?.ref
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per opened message
  useLayoutEffect(() => {
    const el = peeked && find(peeked)
    if (el) flash(el, "auto")
  }, [peek.view?.ref, peek.view === null])

  const seen = !peek.view
    ? main
    : peek.view.newer || !first
      ? peek.view.turns
      : [...peek.view.turns.filter((x) => x.seq < first), ...main]

  const unpeek = () => {
    const back = was.current
    peek.close()
    if (back === null) followAgain()
    else follow.current = false
    requestAnimationFrame(() => {
      const box = scroll.current
      if (box) box.scrollTop = back ?? box.scrollHeight
      setAway(back !== null)
    })
  }

  const reveal = async (ref: string) => {
    const el = find(ref)
    if (el) return flash(el)
    const at = follow.current ? null : (scroll.current?.scrollTop ?? null)
    const got = await peek.open(ref)
    if (got === "missing" || got === "failed")
      return toast(t(got === "missing" ? "bots.quoteMissing" : "bots.jumpFailed"))
    if (got === "shown" && !peek.view) was.current = at
    if (typeof got !== "object") return
    onOpenThread(got.thread, ref)
  }

  const scrolls = threadScrollHandlers({
    pinned: follow,
    lastTop: top,
    touchY,
    edge: NEAR_END,
    away: NEAR_END,
    setAway,
    note: () => {
      if (peek.view) follow.current = false
      setAway(!follow.current)
    },
    canOlder: false,
    older: () => {},
  })

  const resetForReload = () => {
    was.current = null
    if (peek.view) unpeek()
    followAgain()
  }

  return { scroll, list, away, peek, seen, toLatest, older, unpeek, reveal, scrolls, resetForReload }
}
