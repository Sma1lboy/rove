import { IconCpu, IconPencil, IconSparkles } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { BotAvatar, BotPat } from "./bot-avatar.tsx"
import { useBotRuntime } from "./bot-model.ts"
import { BotWorkerRow, BotWorkingSection } from "./bot-working.tsx"
import { BOT_ROUTINE_TAG, botAction, botFaces, botPanelWorkers, botTab, loadBotFace, openAsks } from "./bots.ts"
import { CONN_ICON } from "./connector-icon.ts"
import { useContextMeter } from "./context-percent.ts"
import { ContextReading } from "./context-view.tsx"
import { GateAsks } from "./gate-asks.tsx"
import { doing, headlessLive } from "./headless-live.ts"
import { t, useLocale } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import { openConnectors } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { deliver } from "./outbox.tsx"
import { useReload } from "./pages-kit.ts"
import type { RoutinesReply } from "./routines-data.ts"
import { isRoveApiCommand, liveToolBrief } from "./rove-api-brief.ts"
import { createStore, useStore } from "./store.ts"
import { toast } from "./ui.ts"
import { BotSection } from "./ui/bot-section.tsx"
import {
  BOT_AVATAR_HERO,
  BOT_CONNS,
  BOT_CONN_ICON,
  BOT_CONN_SUB,
  BOT_CONN_TEXT,
  BOT_COUNT,
  BOT_EMPTY,
  BOT_FILE,
  BOT_FILE_ACTIONS,
  BOT_FILE_ASK,
  BOT_FILE_BODY,
  BOT_FILE_EDIT,
  BOT_FILE_NAME,
  BOT_FILE_TOP,
  BOT_HERO,
  BOT_LINE,
  BOT_LINE_TEXT,
  BOT_NAME,
  BOT_PANEL,
  BOT_RUNTIME,
  BOT_STATE,
  BOT_STATE_LEAD,
  BOT_WHEN,
  botConn,
} from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Swap } from "./ui/motion.tsx"
import { StatusGlyph } from "./ui/status-orb.tsx"
import { Switch } from "./ui/switch.tsx"

const EMPTY_TABS = createStore<Readonly<Record<string, readonly TabRow[]>>>({})

interface Conn {
  readonly id: "lark" | "weixin" | "github"
  readonly on: boolean
  readonly account?: string
  readonly agent?: string
}
const FILES = ["SOUL.md", "MEMORY.md"] as const
const ROUTINES_POLL_MS = 15_000

const KEPT = "rove.web.botPanel."
const seen = {
  get(key: string): unknown {
    try {
      return JSON.parse(sessionStorage.getItem(KEPT + key) ?? "null") ?? undefined
    } catch {
      return undefined
    }
  },
  set(key: string, value: unknown): void {
    try {
      sessionStorage.setItem(KEPT + key, JSON.stringify(value))
    } catch {}
  },
}

function useRead<T>(model: AppModel, op: string, args: Record<string, unknown>, tick = 0): T | null {
  const key = `${op} ${JSON.stringify(args)}`
  const [value, setValue] = useState<T | null>(() => (seen.get(key) as T | undefined) ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for op and args, `tick` asks again
  useEffect(() => {
    let live = true
    setValue((seen.get(key) as T | undefined) ?? null)
    model.client.request<T>(op as never, args).then(
      (reply) => {
        seen.set(key, reply)
        if (live) setValue(reply)
      },
      () => live && setValue((seen.get(key) as T | undefined) ?? null),
    )
    return () => {
      live = false
    }
  }, [model, key, tick])
  return value
}

function BotFile(props: { model: AppModel; taskId: string; name: string; text: string; busy: boolean }) {
  const { model, taskId, name } = props
  const [saved, setSaved] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [ask, setAsk] = useState<string | null>(null)
  useEffect(() => {
    if (props.busy) return
    model.client.request<{ files: Record<string, string> }>("bots.files", { taskId }).then(
      (fresh) => setSaved(fresh.files[name] ?? ""),
      () => {},
    )
  }, [props.busy, model, taskId, name])
  const send = (): void => {
    const what = ask?.trim()
    if (!what) return
    setAsk(null)
    void deliver(model, taskId, botTab([]), t("bots.fileAskPrompt", { name, what }), props.busy).catch(() => {})
  }
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const editing = draft !== null
  useEffect(() => {
    const el = field.current
    if (!editing || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing])
  const text = saved ?? props.text
  const during = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    } finally {
      setBusy(false)
    }
  }
  const edit = () =>
    during(async () => {
      const fresh = await model.client.request<{ files: Record<string, string> }>("bots.files", { taskId })
      setSaved(fresh.files[name] ?? "")
      setDraft(fresh.files[name] ?? "")
    })
  const save = () =>
    during(async () => {
      if (draft === null) return
      await model.client.request("bots.fileSave", { taskId, file: name, text: draft })
      setSaved(draft)
      setDraft(null)
    })
  return (
    <div className={BOT_FILE} data-tp-part="bot-file">
      <div className={BOT_FILE_TOP}>
        <span className={BOT_FILE_NAME}>{name}</span>
        {draft === null && ask === null && (
          <span className="flex items-center gap-1">
            <Button
              variant="icon"
              aria-label={t("bots.fileAsk", { name })}
              title={t("bots.fileAsk", { name })}
              onClick={() => setAsk("")}
            >
              <IconSparkles aria-hidden="true" />
            </Button>
            <Button
              variant="icon"
              aria-label={t("bots.fileEdit", { name })}
              title={t("bots.fileEdit", { name })}
              disabled={busy}
              onClick={() => void edit()}
            >
              <IconPencil aria-hidden="true" />
            </Button>
          </span>
        )}
      </div>
      {ask !== null ? (
        <>
          <textarea
            className={BOT_FILE_ASK}
            aria-label={t("bots.fileAsk", { name })}
            placeholder={t(name === "SOUL.md" ? "bots.fileAskSoul" : "bots.fileAskMemory")}
            value={ask}
            // biome-ignore lint/a11y/noAutofocus: opened by the press that asked for this field
            autoFocus
            onChange={(e) => setAsk(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setAsk(null)
              if (e.key === "Enter" && !e.shiftKey && !composing(e)) {
                e.preventDefault()
                send()
              }
            }}
          />
          <div className={BOT_FILE_ACTIONS}>
            <Button onClick={() => setAsk(null)}>{t("dialog.cancel")}</Button>
            <Button variant="filled" disabled={ask.trim() === ""} onClick={send}>
              {t("bots.fileAskSend")}
            </Button>
          </div>
        </>
      ) : draft === null ? (
        <p className={BOT_FILE_BODY}>{text.trim() || t("bots.fileEmpty")}</p>
      ) : (
        <>
          <textarea
            className={BOT_FILE_EDIT}
            aria-label={name}
            value={draft}
            disabled={busy}
            ref={field}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setDraft(null)
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save()
            }}
          />
          <div className={BOT_FILE_ACTIONS}>
            <Button disabled={busy} onClick={() => setDraft(null)}>
              {t("dialog.cancel")}
            </Button>
            <Button variant="filled" disabled={busy || draft === text} onClick={() => void save()}>
              {t("dialog.save")}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

export function BotPanel({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const payload = useStore(model.tasks)
  const tabs = useStore(model.tabs ?? EMPTY_TABS)[task.id] ?? []
  const liveAll = useStore(headlessLive)
  const { family, active, needs, stopped } = botPanelWorkers(task, payload?.tasks ?? [], payload?.gates, liveAll)
  const gates = openAsks(task, payload?.tasks ?? [], payload?.gates)
  const needsCount = gates.length + needs.length
  const [tick, reload] = useReload(ROUTINES_POLL_MS)
  const routines = useRead<RoutinesReply>(model, "bots.routines", { taskId: task.id }, tick)
  const chat = useRead<{
    connectors: { id: string; connected: boolean; account?: string; botTaskId?: string }[]
  }>(model, "connectors.chat", {})
  const [moved, setMoved] = useState<Record<string, string | null>>({})
  const hub = useRead<{ status: { account: string | null } | null }>(model, "github.status", {})
  const github = hub?.status
  const files = useRead<{ files: Record<string, string> }>(model, "bots.files", { taskId: task.id })
  useEffect(() => void loadBotFace(model, task.id), [model, task.id])
  const face = useStore(botFaces)[task.id]
  const off = face?.off ?? []
  const [flipped, setFlipped] = useState<Record<string, boolean>>({})
  const next = routines?.automations ?? []
  useEffect(() => {
    setFlipped((old) => {
      const left = Object.entries(old).filter(([id, on]) => next.find((r) => r.id === id)?.enabled !== on)
      return left.length === Object.keys(old).length ? old : Object.fromEntries(left)
    })
  }, [next])
  const routineName = (routine: { tag?: string; name: string }): string =>
    routine.tag === BOT_ROUTINE_TAG ? t("bots.checkins") : routine.name
  const setRoutine = (id: string, enabled: boolean): void => {
    setFlipped((old) => ({ ...old, [id]: enabled }))
    model.client.request("routine.setEnabled" as never, { id, enabled }).then(reload, (err) => {
      setFlipped(({ [id]: _, ...old }) => old)
      reload()
      toast(err instanceof Error ? err.message : String(err))
    })
  }
  const conns: Conn[] = [
    ...(["lark", "weixin"] as const).map((id) => {
      const row = chat?.connectors.find((c) => c.id === id)
      const agent = id in moved ? moved[id] : row?.botTaskId
      return {
        id,
        on: row?.connected === true,
        ...(row?.account ? { account: row.account } : {}),
        ...(agent ? { agent } : {}),
      }
    }),
    { id: "github", on: !!github?.account, ...(github?.account ? { account: github.account } : {}) },
  ]
  const tabId = botTab(tabs)
  const meter = useContextMeter(model, task.id, tabId, task.tabStatus?.[tabId]?.kind)
  const runtime = useBotRuntime(model, task, tabId)
  const live = runtime.live
  const state = botAction(
    live?.compacting && task.rowStatus?.kind !== "needs-input" ? "running" : task.rowStatus?.kind,
    needsCount,
  )
  const working = live ? (live.working || live.compacting === true) && !live.ask : task.rowStatus?.kind === "running"
  const now = useStore(doing)[task.id]
  useEffect(() => {
    if (!working) reload()
  }, [working, reload])
  const taskTitle = (id: string): string | undefined => payload?.tasks.find((row) => row.id === id)?.label
  const step = live?.compacting
    ? t("transcript.compacting")
    : live?.tool
      ? (liveToolBrief(live.tool, taskTitle) ?? (isRoveApiCommand(live.tool) ? now : undefined) ?? live.tool)
      : live?.text
        ? t("bots.writing")
        : (now ?? t("bots.reading"))
  const titleOf = (id: string): string => taskTitle(id) ?? ""
  const owned = (conn: Conn): boolean => conn.id !== "github"
  const isOn = (conn: Conn): boolean => (owned(conn) ? conn.agent === task.id : !off.includes(conn.id))
  const route = (conn: Conn, here: boolean): void => {
    setMoved((old) => ({ ...old, [conn.id]: here ? task.id : null }))
    model.client
      .request("connectors.chatUpdate" as never, { id: conn.id, botTaskId: here ? task.id : null })
      .then(() => model.client.request<NonNullable<typeof chat>>("connectors.chat", {}))
      .then(
        (fresh) => {
          seen.set("connectors.chat {}", fresh)
          setMoved((old) => ({
            ...old,
            [conn.id]: fresh.connectors.find((row) => row.id === conn.id)?.botTaskId ?? null,
          }))
        },
        (err) => {
          setMoved((old) => ({ ...old, [conn.id]: conn.agent ?? null }))
          toast(err instanceof Error ? err.message : String(err), "error")
        },
      )
  }
  const allow = (conn: Conn, on: boolean): void => {
    const old = face ?? { images: {} }
    const put = (list: readonly string[]) => botFaces.set({ ...botFaces.get(), [task.id]: { ...old, off: list } })
    const next = on ? off.filter((id) => id !== conn.id) : [...off, conn.id]
    put(next)
    model.client
      .request<{ off: string[] }>("bots.connectorSet" as never, { taskId: task.id, tabId: botTab([]), id: conn.id, on })
      .then(
        (reply) => put(reply.off ?? next),
        (err) => {
          put(off)
          toast(err instanceof Error ? err.message : String(err), "error")
        },
      )
  }
  const flip = (conn: Conn): void => {
    if (owned(conn)) route(conn, !isOn(conn))
    else allow(conn, !isOn(conn))
  }
  const connSub = (conn: Conn): string =>
    !conn.on
      ? t("bots.connect")
      : !owned(conn)
        ? off.includes(conn.id)
          ? t("bots.connOff")
          : (conn.account ?? "")
        : isOn(conn)
          ? t("bots.connHere")
          : conn.agent
            ? t("bots.connElsewhere", { who: titleOf(conn.agent) })
            : t("bots.connNone")
  return (
    <div className={BOT_PANEL} data-bot-panel="">
      <header className={BOT_HERO}>
        <BotPat>
          <BotAvatar task={task} action={state} className={BOT_AVATAR_HERO} followEyes />
        </BotPat>
        <div className="min-w-0">
          <h2 className={BOT_NAME}>{task.label}</h2>
          <div className={BOT_STATE}>
            <span className={BOT_STATE_LEAD}>
              <StatusGlyph status={task.rowStatus} />
            </span>
            {t(`bots.${state}`)}
          </div>
          {runtime.summary && (
            <div className={BOT_RUNTIME} title={runtime.title || undefined} data-bot-runtime="">
              <IconCpu className="size-3.5 flex-none" stroke={1.75} aria-hidden="true" />
              <Swap on={runtime.summary} className="min-w-0 truncate">
                <span className="truncate">{runtime.summary}</span>
              </Swap>
            </div>
          )}
        </div>
      </header>
      {needsCount > 0 && (
        <BotSection title={t("bots.needsYou")} trailing={<span className={BOT_COUNT}>{needsCount}</span>}>
          <GateAsks model={model} gates={gates} />
          {needs.map((row) => (
            <BotWorkerRow key={row.id} row={row} live={liveAll} onSelect={() => model.select(row.id)} />
          ))}
        </BotSection>
      )}
      <BotWorkingSection
        key={task.id}
        model={model}
        task={task}
        working={working}
        step={step}
        family={family}
        active={active}
        stopped={stopped}
        live={liveAll}
      />
      <BotSection title={t("bots.next")}>
        {next.length === 0 && <p className={BOT_EMPTY}>{t("bots.nextEmpty")}</p>}
        {next.map((routine) => (
          <div key={routine.id} className={BOT_LINE}>
            <span className={BOT_WHEN}>
              {!(flipped[routine.id] ?? routine.enabled)
                ? t("bots.off")
                : routine.nextRunAt
                  ? new Date(routine.nextRunAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                  : t("bots.onEvent")}
            </span>
            <span className={BOT_LINE_TEXT}>{routineName(routine)}</span>
            <Switch
              on={flipped[routine.id] ?? routine.enabled}
              aria-label={routineName(routine)}
              onClick={() => setRoutine(routine.id, !(flipped[routine.id] ?? routine.enabled))}
            />
          </div>
        ))}
      </BotSection>
      {meter && (
        <BotSection title={t("panel.quota")}>
          <ContextReading key={task.id} meter={meter} compact />
        </BotSection>
      )}
      <BotSection title={t("bots.connectors")} hidden={!(chat && hub)}>
        <div className={BOT_CONNS}>
          {conns.map((conn) => {
            const ConnIcon = CONN_ICON[conn.id]
            return (
              <div key={conn.id} className={botConn(conn.on)}>
                <ConnIcon className={BOT_CONN_ICON} aria-hidden="true" />
                <span className={BOT_CONN_TEXT}>
                  {t(`bots.${conn.id}`)}
                  {conn.on ? (
                    <Swap on={connSub(conn)} className={BOT_CONN_SUB}>
                      <span title={connSub(conn)}>{connSub(conn)}</span>
                    </Swap>
                  ) : (
                    <Button variant="link" className="self-start" onClick={() => openConnectors(conn.id)}>
                      {connSub(conn)}
                    </Button>
                  )}
                </span>
                {conn.on && (
                  <Switch
                    on={isOn(conn)}
                    aria-label={t(owned(conn) ? "bots.connAnswers" : "bots.connSwitch", { name: t(`bots.${conn.id}`) })}
                    title={owned(conn) ? t(isOn(conn) ? "bots.connGiveBack" : "bots.connTake") : undefined}
                    onClick={() => flip(conn)}
                  />
                )}
              </div>
            )
          })}
        </div>
      </BotSection>
      {files?.files && (
        <BotSection title={t("bots.files")}>
          {FILES.map((name) => (
            <BotFile
              key={name}
              model={model}
              taskId={task.id}
              name={name}
              text={files.files[name] ?? ""}
              busy={working}
            />
          ))}
        </BotSection>
      )}
    </div>
  )
}
