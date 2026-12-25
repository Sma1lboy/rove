"use client"
import { type Row, type Step, replyTo, settled } from "@/components/home/sessions"
import { useLang } from "@/lib/use-lang"
import { type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { ChatBar, ChatChip, ContextRing, SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { ChatFoldRow, ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { reducedMotion } from "@sma1lboy/rove-ui/motion.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

const LOOP_REST_MS = 7000
const calm = (rows: readonly Row[]): Row[] =>
  rows.map((row) =>
    row.kind === "say" ? { ...row, live: false } : row.kind === "tool" && row.state === "running" ? { ...row, state: "ok" } : row,
  )

export function useScript(script: readonly Step[], ends: AgentState, playing: boolean) {
  const lead = script.length > 3 ? script.length - 2 : 1
  const [rows, setRows] = useState<readonly Row[]>(() => settled(script.slice(0, lead)))
  const first = useRef(true)
  const [state, setState] = useState<AgentState>(script.length ? "thinking" : "waiting")
  const [run, setRun] = useState(0)
  const [stopped, setStopped] = useState(false)
  const reply = useRef<readonly Step[] | null>(null)
  const { lang } = useLang()

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new run replays the script; the script itself is fixed per session
  useEffect(() => {
    if (!playing || stopped) return
    const steps = reply.current ?? script
    const fresh = !reply.current
    reply.current = null
    if (!steps.length) return
    if (reducedMotion()) {
      setRows((old) => [...(fresh ? [] : old), ...settled(steps)])
      setState(fresh ? ends : "done")
      return
    }
    let live = true
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const sleep = (ms: number) => new Promise<void>((done) => timers.add(setTimeout(done, ms)))
    const push = (row: Row) => setRows((old) => [...old, row])
    const patch = (next: (row: Row) => Row) => setRows((old) => old.map((row, i) => (i === old.length - 1 ? next(row) : row)))
    const skip = fresh && first.current ? lead : 0
    first.current = false
    const play = async () => {
      if (fresh && !skip) setRows([])
      for (const step of steps.slice(skip)) {
        if ("you" in step) {
          push({ kind: "you", text: step.you })
          await sleep(600)
        } else if ("rest" in step) {
          setState(step.rest)
          await sleep(step.ms)
        } else if ("tool" in step) {
          setState(step.doing)
          push({ kind: "tool", text: step.tool, state: "running", doing: step.doing, diff: step.diff })
          await sleep(step.ms)
          if (!live) return
          patch((row) => (row.kind === "tool" ? { ...row, state: step.fails ? "failed" : "ok" } : row))
          await sleep(260)
        } else {
          setState("streaming")
          push({ kind: "say", text: "", live: true })
          for (const part of step.say.match(/.{1,3}/gsu) ?? []) {
            await sleep(34)
            if (!live) return
            patch((row) => (row.kind === "say" ? { ...row, text: row.text + part } : row))
          }
          patch((row) => (row.kind === "say" ? { ...row, live: false } : row))
          await sleep(420)
        }
        if (!live) return
      }
      setState(fresh ? ends : "done")
      await sleep(LOOP_REST_MS)
      if (live) setRun((n) => n + 1)
    }
    void play()
    return () => {
      live = false
      for (const timer of timers) clearTimeout(timer)
    }
  }, [run, playing, stopped])

  const working = playing && !stopped && state !== "done" && state !== "error" && state !== "waiting"
  return {
    rows,
    state,
    working,
    send(text: string) {
      reply.current = replyTo(text, lang)
      setRows(calm)
      setStopped(false)
      setRun((n) => n + 1)
    },
    stop() {
      setRows(calm)
      setState("waiting")
      setStopped(true)
    },
    finish(next: AgentState) {
      setRows(calm)
      setState(next)
      setStopped(true)
    },
  }
}

export type Script = ReturnType<typeof useScript>

function Diff({ lines }: { lines: readonly string[] }) {
  return (
    <pre className="mt-1 mb-1.5 overflow-x-auto rounded-item bg-control py-1.5 font-mono text-meta leading-relaxed scrollbar-none">
      {lines.map((line) => (
        <span
          key={line}
          className={`block px-2.5 ${line.startsWith("+") ? "bg-success/12 text-success" : "bg-destructive/10 text-destructive"}`}
        >
          {line}
        </span>
      ))}
    </pre>
  )
}

export function Transcript({ chat, empty }: { chat: Script; empty: string }) {
  const box = useRef<HTMLDivElement>(null)
  const { t: { site: c } } = useLang()
  // biome-ignore lint/correctness/useExhaustiveDependencies: new rows and new text both move the bottom
  useLayoutEffect(() => {
    const el = box.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.rows])
  return (
    <div
      ref={box}
      role="log"
      aria-label={c.conversation}
      aria-live="off"
      className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain px-1 scrollbar-none"
    >
      {chat.rows.length === 0 && <p className="m-auto text-muted-foreground">{empty}</p>}
      {chat.rows.map((row, i) =>
        row.kind === "you" ? (
          <p
            key={`${i}-you`}
            className="max-w-[85%] self-end rounded-overlay bg-control px-3.5 py-2 leading-normal wrap-anywhere motion-safe:animate-rise-in"
          >
            {row.text}
          </p>
        ) : row.kind === "say" ? (
          <p key={`${i}-say`} className="max-w-[92%] py-1 leading-normal wrap-anywhere">
            {row.text}
            {row.live && (
              <span aria-hidden="true" className="ml-0.5 inline-block h-3.5 w-0.5 translate-y-0.5 rounded-full bg-primary" />
            )}
          </p>
        ) : row.diff && row.state !== "running" ? (
          <ChatFoldRow key={`${i}-tool`} lead="ok" open fit summary={row.text} className="motion-safe:animate-rise-in">
            <Diff lines={row.diff} />
          </ChatFoldRow>
        ) : (
          <ChatRow key={`${i}-tool`} lead={row.state} doing={row.doing} className="motion-safe:animate-rise-in">
            <span className="truncate">{row.text}</span>
          </ChatRow>
        ),
      )}
      <AgentStatus state={chat.state} className="pt-1 pb-0.5" />
    </div>
  )
}

export function Composer({ chat, branch, context = 42 }: { chat: Script; branch?: string; context?: number }) {
  const [draft, setDraft] = useState("")
  const { t: { site: c } } = useLang()
  const said = c.contextUsed(context)
  return (
    <form
      className="flex flex-none flex-col rounded-overlay border-hairline border-transparent bg-control p-1.5 transition-colors duration-120 focus-within:border-ring focus-within:bg-panel motion-reduce:transition-none"
      onSubmit={(e) => {
        e.preventDefault()
        if (!draft.trim()) return
        chat.send(draft.trim())
        setDraft("")
      }}
    >
      <input
        aria-label={c.message}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={c.replyHint}
        className="bg-transparent px-2.5 py-2 text-body outline-none placeholder:text-subtle-foreground touch:text-base"
      />
      <ChatBar
        start={
          <>
            <ChatChip
              icon={<Icon name="add" size="md" />}
              label={c.addFile}
              title={c.addFile}
              part="add"
              onClick={() => showToast({ id: "file", tone: "info", text: c.filesOff })}
            />
            {branch && (
              <Chip tone="muted" className="min-w-0 flex-initial! truncate">
                {branch}
              </Chip>
            )}
          </>
        }
        end={
          <>
            <ContextRing percent={context} label={said} onClick={() => showToast({ id: "context", tone: "info", text: said })} />
            <SendOrStop
              stops={chat.working && !draft}
              ready={draft.trim().length > 0}
              busy={false}
              sendLabel={c.send}
              stopLabel={c.stop}
              onStop={chat.stop}
            />
          </>
        }
      />
    </form>
  )
}

export function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new IntersectionObserver(([entry]) => setSeen(Boolean(entry?.isIntersecting)), { threshold: 0.2 })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, seen] as const
}
