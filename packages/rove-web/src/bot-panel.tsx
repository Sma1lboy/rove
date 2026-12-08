import {
  IconBrandGithub,
  IconBrandWechat,
  IconClock,
  IconCpu,
  IconFeather,
  IconPencil,
  IconSparkles,
  type Icon as TablerIcon,
} from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import type { RowStatus, TabRow, TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { useBotRuntime } from "./bot-model.ts"
import { botAction, botActiveWorkers, botFaces, botTab, loadBotFace, openAsks } from "./bots.ts"
import { ConfirmDialog } from "./dialogs.tsx"
import { GateAsks } from "./gate-asks.tsx"
import { doing } from "./headless-live.ts"
import { t, useLocale } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import { openConnectors } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { deliver } from "./outbox.tsx"
import type { RoutinesReply } from "./routines-data.ts"
import { isRoveApiCommand, liveToolBrief } from "./rove-api-brief.ts"
import { createStore, useStore } from "./store.ts"
import { dialog, toast } from "./ui.ts"
import {
  BOT_AVATAR_HERO,
  BOT_CONNS,
  BOT_CONN_ICON,
  BOT_CONN_MOVE,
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
  BOT_HEAD,
  BOT_HERO,
  BOT_LINE,
  BOT_LINE_META,
  BOT_LINE_TEXT,
  BOT_NAME,
  BOT_PANEL,
  BOT_RUNTIME,
  BOT_SECTION,
  BOT_STATE,
  BOT_WHEN,
  botConn,
} from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Swap } from "./ui/motion.tsx"
import { StatusGlyph } from "./ui/status-orb.tsx"
import { Switch } from "./ui/switch.tsx"

const EMPTY_TABS = createStore<Readonly<Record<string, readonly TabRow[]>>>({})
const RUNNING_STATUS: RowStatus = { kind: "running", since: 0 }

interface Conn {
  readonly id: "lark" | "weixin" | "github"
  readonly on: boolean
  readonly account?: string
  readonly agent?: string
}
const CONN_ICON: Record<Conn["id"], TablerIcon> = {
  lark: IconFeather,
  weixin: IconBrandWechat,
  github: IconBrandGithub,
}
const FILES = ["SOUL.md", "MEMORY.md"] as const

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

function useRead<T>(model: AppModel, op: string, args: Record<string, unknown>): T | null {
  const key = `${op} ${JSON.stringify(args)}`
  const [value, setValue] = useState<T | null>(() => (seen.get(key) as T | undefined) ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for op and args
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
  }, [model, key])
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
  const workers = botActiveWorkers(task, payload?.tasks ?? [])
  const gates = openAsks(task, payload?.tasks ?? [], payload?.gates)
  const routines = useRead<RoutinesReply>(model, "routine.list", {})
  const chat = useRead<{
    connectors: { id: string; connected: boolean; account?: string; agentTaskId?: string }[]
  }>(model, "connectors.chat", {})
  const [moved, setMoved] = useState<Record<string, string | null>>({})
  const hub = useRead<{ status: { account: string | null } | null }>(model, "github.status", {})
  const github = hub?.status
  const files = useRead<{ files: Record<string, string> }>(model, "bots.files", { taskId: task.id })
  useEffect(() => void loadBotFace(model, task.id), [model, task.id])
  const face = useStore(botFaces)[task.id]
  const off = face?.off ?? []
  const [flipped, setFlipped] = useState<Record<string, boolean>>({})
  const next = (routines?.automations ?? []).filter(
    (routine) => routine.sessionTaskId === task.id || routine.target?.taskId === task.id,
  )
  const setRoutine = (id: string, enabled: boolean): void => {
    setFlipped((old) => ({ ...old, [id]: enabled }))
    model.client.request("routine.setEnabled" as never, { id, enabled }).catch((err) => {
      setFlipped((old) => ({ ...old, [id]: !enabled }))
      toast(err instanceof Error ? err.message : String(err))
    })
  }
  const conns: Conn[] = [
    ...(["lark", "weixin"] as const).map((id) => {
      const row = chat?.connectors.find((c) => c.id === id)
      const agent = id in moved ? moved[id] : row?.agentTaskId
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
  const runtime = useBotRuntime(model, task, tabId)
  const live = runtime.live
  const state = botAction(
    live?.compacting && task.rowStatus?.kind !== "needs-input" ? "running" : task.rowStatus?.kind,
    gates.length,
  )
  const working = live ? (live.working || live.compacting === true) && !live.ask : task.rowStatus?.kind === "running"
  const now = useStore(doing)[task.id]
  const taskTitle = (id: string): string | undefined => payload?.tasks.find((row) => row.id === id)?.label
  const step = live?.compacting
    ? t("transcript.compacting")
    : live?.tool
      ? (liveToolBrief(live.tool, taskTitle) ?? (isRoveApiCommand(live.tool) ? now : undefined) ?? live.tool)
      : live?.text
        ? t("bots.writing")
        : (now ?? t("bots.reading"))
  const titleOf = (id: string): string => taskTitle(id) ?? t("bots.weixinProject")
  const route = (conn: Conn, here: boolean): void => {
    const go = async (): Promise<void> => {
      await model.client.request("connectors.chatUpdate" as never, {
        id: conn.id,
        agentTaskId: here ? task.id : null,
        agentTab: Object.keys(task.tabStatus ?? {})[0] ?? "tab-1",
      })
      const fresh = await model.client.request<NonNullable<typeof chat>>("connectors.chat", {})
      const now = fresh.connectors.find((row) => row.id === conn.id)?.agentTaskId ?? null
      setMoved((old) => ({ ...old, [conn.id]: now }))
    }
    if (here && conn.agent)
      dialog.set(
        <ConfirmDialog
          title={t("bots.connMoveTitle", { name: t(`bots.${conn.id}`), bot: task.label })}
          body={t("bots.connMoveBody", { who: titleOf(conn.agent) })}
          confirmLabel={t("bots.connMove")}
          onConfirm={go}
        />,
      )
    else go().catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
  }
  const allow = (conn: Conn, on: boolean): void => {
    const old = face ?? { images: {} }
    const put = (list: readonly string[]) => botFaces.set({ ...botFaces.get(), [task.id]: { ...old, off: list } })
    const next = on ? off.filter((id) => id !== conn.id) : [...off, conn.id]
    put(next)
    if (!on && conn.agent === task.id) route(conn, false)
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
  const connSub = (conn: Conn): string =>
    !conn.on
      ? t("bots.connect")
      : off.includes(conn.id)
        ? t("bots.connOff")
        : conn.id !== "weixin"
          ? (conn.account ?? "")
          : conn.agent === task.id
            ? t("bots.connHere")
            : t("bots.connElsewhere", { who: conn.agent ? titleOf(conn.agent) : t("bots.weixinProject") })
  return (
    <div className={BOT_PANEL} data-bot-panel="">
      <header className={BOT_HERO}>
        <BotAvatar task={task} action={state} className={BOT_AVATAR_HERO} followEyes />
        <div className="min-w-0">
          <h2 className={BOT_NAME}>{task.label}</h2>
          <div className={BOT_STATE}>
            <StatusGlyph status={task.rowStatus} />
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
      {gates.length > 0 && (
        <section className={BOT_SECTION}>
          <h3 className={BOT_HEAD}>
            {t("bots.needsYou")} <span className={BOT_COUNT}>{gates.length}</span>
          </h3>
          <GateAsks model={model} gates={gates} />
        </section>
      )}
      <section className={BOT_SECTION}>
        <h3 className={BOT_HEAD}>{t("bots.doing")}</h3>
        {working && (
          <div className={BOT_LINE}>
            <StatusGlyph status={task.rowStatus?.kind === "running" ? task.rowStatus : RUNNING_STATUS} />
            <Swap on={step} className={BOT_LINE_TEXT}>
              <span title={step}>{step}</span>
            </Swap>
          </div>
        )}
        {workers.length === 0 && !working && <p className={BOT_EMPTY}>{t("bots.doingEmpty")}</p>}
        {workers.map((row) => (
          <Button key={row.id} variant="row" className={BOT_LINE} onClick={() => model.select(row.id)}>
            <StatusGlyph status={row.rowStatus} />
            <span className={BOT_LINE_TEXT} title={row.label}>
              {row.label}
            </span>
            {row.pr && <span className={BOT_LINE_META}>#{row.pr.number}</span>}
          </Button>
        ))}
      </section>
      <section className={BOT_SECTION}>
        <h3 className={BOT_HEAD} aria-label={t("bots.next")} title={t("bots.next")}>
          <IconClock className={BOT_CONN_ICON} aria-hidden="true" />
        </h3>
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
            <span className={BOT_LINE_TEXT}>{routine.name}</span>
            <Switch
              on={flipped[routine.id] ?? routine.enabled}
              aria-label={routine.name}
              onClick={() => setRoutine(routine.id, !(flipped[routine.id] ?? routine.enabled))}
            />
          </div>
        ))}
      </section>
      <section className={chat && hub ? BOT_SECTION : "hidden"}>
        <h3 className={BOT_HEAD}>{t("bots.connectors")}</h3>
        <div className={BOT_CONNS}>
          {conns.map((conn) => {
            const ConnIcon = CONN_ICON[conn.id]
            return (
              <div key={conn.id} className={botConn(conn.on)}>
                <ConnIcon className={BOT_CONN_ICON} aria-hidden="true" />
                <span className={BOT_CONN_TEXT}>
                  {t(`bots.${conn.id}`)}
                  {conn.on && conn.id === "weixin" && !off.includes(conn.id) ? (
                    <Button
                      variant="link"
                      className={BOT_CONN_MOVE}
                      title={t(conn.agent === task.id ? "bots.connGiveBack" : "bots.connTake", { who: connSub(conn) })}
                      onClick={() => route(conn, conn.agent !== task.id)}
                    >
                      {connSub(conn)}
                    </Button>
                  ) : conn.on ? (
                    <span className={BOT_CONN_SUB} title={connSub(conn)}>
                      {connSub(conn)}
                    </span>
                  ) : (
                    <Button variant="link" className="self-start" onClick={() => openConnectors(conn.id)}>
                      {connSub(conn)}
                    </Button>
                  )}
                </span>
                {conn.on && (
                  <Switch
                    on={!off.includes(conn.id)}
                    aria-label={t("bots.connSwitch", { name: t(`bots.${conn.id}`) })}
                    onClick={() => allow(conn, off.includes(conn.id))}
                  />
                )}
              </div>
            )
          })}
        </div>
      </section>
      {files?.files && (
        <section className={BOT_SECTION}>
          <h3 className={BOT_HEAD}>{t("bots.files")}</h3>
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
        </section>
      )}
    </div>
  )
}
