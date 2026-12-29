import type { ConnectorHealth } from "@sma1lboy/rove-core/connectors/health.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useEffect, useState } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { BotAvatar, BotPat } from "../bot-avatar.tsx"
import { chatHealth } from "../connectors/chat-health.ts"
import { handConnector } from "../connectors/connector-handoff.tsx"
import { CONN_ICON } from "../connectors/connector-icon.ts"
import { t, useLocale } from "../i18n/index.ts"
import { GateAsks } from "../inbox/gate-asks.tsx"
import { useLastReply, useRemembered } from "../lib/remembered.ts"
import { isFarRun } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { errorMessage, fill, useCopy, useReload } from "../mods/pages-kit.ts"
import { isRoveApiCommand, liveToolBrief } from "../mods/rove-api-brief.ts"
import { RoutineComposer, routineCreateArgs } from "../routines/routine-composer.tsx"
import { failureText } from "../routines/routine-run-text.ts"
import { type RoutinesReply, routineNeedsYou } from "../routines/routines-data.ts"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import { openConnectors, openPage } from "../shell/layout.ts"
import { createStore, useStore } from "../store.ts"
import { engineTabId } from "../terminal/term-contract.ts"
import { useContextMeter } from "../transcript/context/context-percent.ts"
import { ContextPending, ContextReading } from "../transcript/context/context-view.tsx"
import { doing, headlessLive } from "../transcript/headless-live.ts"
import { dialog, routineFocus, toast } from "../ui.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import {
  BOT_AVATAR_HERO,
  BOT_CONNS,
  BOT_CONN_NOTE,
  BOT_CONN_SUB,
  BOT_CONN_TEXT,
  BOT_COUNT,
  BOT_EMPTY,
  BOT_HERO,
  BOT_LINE,
  BOT_LINE_ROW,
  BOT_LINE_TEXT,
  BOT_NAME,
  BOT_PANEL,
  BOT_PENDING_ROW,
  BOT_ROW_TEXT,
  BOT_RUNTIME,
  BOT_STATE,
  BOT_STATE_LEAD,
  BOT_WHEN,
  BOT_WHEN_WIDE,
  botConn,
} from "../ui/chat/bot.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { connectorBotName } from "./bot-directory.ts"
import { BotFile } from "./bot-file.tsx"
import { useBotRuntime } from "./bot-model.ts"
import { BotWorkerRow, BotWorkingSection, WhenTime } from "./bot-working.tsx"
import { BOT_ROUTINE_TAG, botAction, botPanelWorkers, botStateLabel, botTab, openAsks, poseOf } from "./bots.ts"
import { botFaces, loadBotFace } from "./face/face-cache.ts"

const NO_SELECTION = createStore({ taskId: null, tabId: null })
const EMPTY_TABS = createStore<Readonly<Record<string, readonly TabRow[]>>>({})

interface Conn {
  readonly id: "lark" | "weixin" | "github"
  readonly on: boolean
  readonly account?: string
  readonly agent?: string
}
const FILES = ["SOUL.md", "MEMORY.md"] as const
const ROUTINES_POLL_MS = 15_000

export function BotPanel({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const { auto } = useCopy()
  const payload = useStore(model.tasks)
  const tabs = useStore(model.tabs ?? EMPTY_TABS)[task.id] ?? []
  const liveAll = useStore(headlessLive)
  const { family, active, needs, stopped, finished } = botPanelWorkers(
    task,
    payload?.tasks ?? [],
    payload?.gates,
    liveAll,
  )
  const gates = openAsks(task, payload?.tasks ?? [], payload?.gates)
  const needsCount = gates.length + needs.length
  const [tick, reload] = useReload(ROUTINES_POLL_MS)
  const routinesRead = useRemembered<RoutinesReply>(model, "bots.routines", { taskId: task.id }, { cue: tick })
  const routines = routinesRead.value
  type Chats = {
    connectors: {
      id: string
      connected: boolean
      health?: ConnectorHealth
      account?: string
      botTaskId?: string
      botName?: string
    }[]
  }
  const chatRead = useRemembered<Chats>(model, "connectors.chat", undefined)
  const chat = useLastReply<Chats>(model, "connectors.chat") ?? chatRead.value
  const [moved, setMoved] = useState<Record<string, string | null>>({})
  const hubRead = useRemembered<{ status: { account: string | null } | null }>(model, "github.status", {})
  const hub = hubRead.value
  const github = hub?.status
  const filesRead = useRemembered<{ files: Record<string, string> }>(model, "bots.files", { taskId: task.id })
  const files = filesRead.value
  useEffect(() => void loadBotFace(model, task.id), [model, task.id])
  const face = useStore(botFaces)[task.id]
  const off = face?.off ?? []
  const [flipped, setFlipped] = useState<Record<string, boolean>>({})
  const next = routines?.automations ?? []
  const when = next.some((r) => (flipped[r.id] ?? r.enabled) && r.nextRunAt && isFarRun(r.nextRunAt))
    ? BOT_WHEN_WIDE
    : BOT_WHEN
  useEffect(() => {
    setFlipped((old) => {
      const left = Object.entries(old).filter(([id, on]) => next.find((r) => r.id === id)?.enabled !== on)
      return left.length === Object.keys(old).length ? old : Object.fromEntries(left)
    })
  }, [next])
  const routineName = (routine: { tag?: string; name: string }): string =>
    routine.tag === BOT_ROUTINE_TAG ? t("bots.checkins") : routine.name
  const lastIssue = (id: string) => {
    const status = routines?.lastRunStatus?.[id]
    if (status === "script_failed") return t("bots.scriptFailed")
    if (status === "dispatch_failed") return t("bots.dispatchFailed")
    const failure = routines?.lastFailure?.[id]
    return failure && status !== "skipped_unavailable" ? failureText(failure) : t("bots.unavailable")
  }
  const openRoutine = (id: string): void => {
    routineFocus.set(id)
    openPage("routines")
  }
  const newRoutine = (): void =>
    dialog.set(
      <RoutineComposer
        model={model}
        repos={[task.repo]}
        tasks={[{ id: task.id, title: task.label, repo: task.repo }]}
        defaultRepo={task.repo}
        defaultTarget={{ kind: "existing-tab", taskId: task.id, tabId }}
        bot={task.label}
        onSubmit={async (draft) => {
          try {
            await model.client.request("routine.create", routineCreateArgs(draft))
            reload()
          } catch (err) {
            throw new Error(fill(auto.createFailed, { error: errorMessage(err) }))
          }
        }}
      />,
    )
  const setRoutine = (id: string, enabled: boolean): void => {
    setFlipped((old) => ({ ...old, [id]: enabled }))
    model.client.request("routine.setEnabled" as never, { id, enabled }).then(reload, (err) => {
      setFlipped(({ [id]: _, ...old }) => old)
      reload()
      toast(err instanceof Error ? err.message : String(err), "error")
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
  const selected = useStore(model.selection ?? NO_SELECTION)
  const engine = engineTabId(tabs, selected.taskId === task.id ? selected.tabId : null)
  const tabId = engine ?? botTab([])
  const tab = tabs.find((row) => row.id === tabId)
  const turn = task.tabStatus?.[tabId]?.kind ?? tab?.status?.kind
  const context = useContextMeter(model, task.id, tabId, turn)
  const runtimeTask = tabId === botTab(tabs) ? task : { ...task, engine: null, model: undefined }
  const runtime = useBotRuntime(model, runtimeTask, tabId, tab?.engineName ?? undefined)
  const engineIcon = useEngineIcons(model).get(runtimeTask.engine?.id ?? "")
  const live = runtime.live
  const action = botAction(
    live?.compacting && task.rowStatus?.kind !== "needs-input" ? "running" : task.rowStatus?.kind,
    needsCount,
  )
  const state =
    action === "done" || (action === "working" && task.botSaid?.quiet && !live?.compacting) ? "idle" : action
  const stateLabel = state === "working" || state === "waiting" ? t(`bots.${state}`) : botStateLabel(task, needsCount)
  const working = live
    ? (live.working || live.compacting === true) && !live.ask
    : (turn ?? task.rowStatus?.kind) === "running"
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
  const titleOf = (id: string): string => {
    const binding = chat?.connectors.find((row) => row.botTaskId === id)
    return connectorBotName(payload, id, binding?.botName)
  }
  const owned = (conn: Conn): boolean => conn.id !== "github"
  const isOn = (conn: Conn): boolean => (owned(conn) ? conn.agent === task.id : !off.includes(conn.id))
  const route = (conn: Conn, here: boolean): void =>
    handConnector(model, {
      id: conn.id,
      name: t(`bots.${conn.id}`),
      from: conn.agent ? { id: conn.agent, name: titleOf(conn.agent) } : null,
      to: here ? { id: task.id, name: task.label } : null,
      nameOf: (id, fallback) => connectorBotName(payload, id, fallback),
      done: (fresh) =>
        setMoved((old) => ({
          ...old,
          [conn.id]: fresh.connectors.find((row) => row.id === conn.id)?.botTaskId ?? null,
        })),
    })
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
  const connHealth = (conn: Conn) =>
    owned(conn) && isOn(conn) ? chatHealth(chat?.connectors.find((row) => row.id === conn.id)) : null
  const connSub = (conn: Conn): string =>
    !conn.on
      ? t("bots.connect")
      : !owned(conn)
        ? off.includes(conn.id)
          ? t("bots.connOff")
          : (conn.account ?? "")
        : isOn(conn)
          ? connHealth(conn)?.down
            ? (connHealth(conn)?.state ?? "")
            : t("bots.connHere")
          : conn.agent
            ? t("bots.connElsewhere", { who: titleOf(conn.agent) })
            : t("bots.connNone")
  return (
    <div className={BOT_PANEL} data-bot-panel="">
      <header className={BOT_HERO}>
        <BotPat>
          <BotAvatar task={task} action={poseOf(task, state)} className={BOT_AVATAR_HERO} followEyes />
        </BotPat>
        <div className="min-w-0">
          <h2 className={BOT_NAME}>{task.label}</h2>
          {stateLabel && (
            <div className={BOT_STATE}>
              {(state === "working" || state === "waiting") && (
                <span className={BOT_STATE_LEAD}>
                  <StatusGlyph status={task.rowStatus} />
                </span>
              )}
              {stateLabel}
            </div>
          )}
          {runtime.summary && (
            <div className={BOT_RUNTIME} title={runtime.title || undefined} data-bot-runtime="">
              {engineIcon ? (
                <span className={`${BOT_STATE_LEAD} [&>*]:size-3.5 [&>*]:translate-y-0`}>
                  <EngineIcon icon={engineIcon} />
                </span>
              ) : (
                <Icon name="cpu" />
              )}
              <Swap on={runtime.summary} className="min-w-0 truncate">
                <span className="truncate">{runtime.summary}</span>
              </Swap>
            </div>
          )}
        </div>
      </header>
      {needsCount > 0 && (
        <Section title={t("bots.needsYou")} trailing={<span className={BOT_COUNT}>{needsCount}</span>}>
          <GateAsks model={model} gates={gates} />
          {needs.map((row) => (
            <BotWorkerRow key={row.id} row={row} live={liveAll} onSelect={() => model.select(row.id)} />
          ))}
        </Section>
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
        finished={finished}
        live={liveAll}
      />
      <Section title={t("bots.next")}>
        {!routines && (
          <SectionPending
            failed={routinesRead.failed}
            error={routinesRead.error}
            rows={2}
            row={BOT_PENDING_ROW}
            onRetry={routinesRead.reload}
          />
        )}
        <Stale key={String(!routines)} stale={routinesRead.stale} className="flex flex-col gap-1 empty:hidden">
          {routines && next.length === 0 && <p className={BOT_EMPTY}>{t("bots.nextEmpty")}</p>}
          {next.map((routine) => {
            const line = (
              <>
                <span className={when}>
                  {!(flipped[routine.id] ?? routine.enabled) ? (
                    t("bots.off")
                  ) : routine.nextRunAt ? (
                    <WhenTime iso={routine.nextRunAt} next />
                  ) : (
                    t("bots.onEvent")
                  )}
                </span>
                <span className={BOT_ROW_TEXT}>
                  <span className={BOT_LINE_TEXT} title={routineName(routine)}>
                    {routineName(routine)}
                  </span>
                  {routineNeedsYou(routines ?? null, {
                    ...routine,
                    enabled: flipped[routine.id] ?? routine.enabled,
                  }) && (
                    <Swap on={routines?.lastRunStatus?.[routine.id] ?? ""} className="text-meta text-warning">
                      {lastIssue(routine.id)}
                    </Swap>
                  )}
                </span>
              </>
            )
            return (
              <div key={routine.id} className={BOT_LINE}>
                {routine.tag === BOT_ROUTINE_TAG ? (
                  line
                ) : (
                  <Button
                    variant="row"
                    className={`${BOT_LINE_ROW} flex-1 active:scale-97 motion-reduce:active:scale-none`}
                    onClick={() => openRoutine(routine.id)}
                  >
                    {line}
                  </Button>
                )}
                <Switch
                  on={flipped[routine.id] ?? routine.enabled}
                  aria-label={routineName(routine)}
                  onClick={() => setRoutine(routine.id, !(flipped[routine.id] ?? routine.enabled))}
                />
              </div>
            )
          })}
        </Stale>
        <Button variant="link" className="inline-flex items-center gap-1 self-start" onClick={newRoutine}>
          <Mark is="plus" />
          {t("pages.newRoutine")}
        </Button>
      </Section>
      {(context.meter || !context.settled) && (
        <Section title={t("panel.quota")}>
          {context.meter ? (
            <ContextReading
              key={task.id}
              meter={context.meter}
              engine={task.engine?.name}
              compact
              stale={!context.settled}
            />
          ) : (
            <ContextPending />
          )}
        </Section>
      )}
      <Section title={t("bots.connectors")}>
        {!(chat && hub) && (
          <SectionPending
            failed={chatRead.failed || hubRead.failed}
            error={chatRead.error ?? hubRead.error}
            rows={2}
            row={BOT_PENDING_ROW}
            onRetry={() => {
              chatRead.reload()
              hubRead.reload()
            }}
          />
        )}
        <Stale
          key={String(!(chat && hub))}
          stale={chatRead.stale || hubRead.stale}
          className={chat && hub ? BOT_CONNS : "hidden"}
        >
          {conns.map((conn) => {
            return (
              <div key={conn.id} className={botConn(conn.on)}>
                <Icon name={CONN_ICON[conn.id]} size="md" />
                <span className={BOT_CONN_TEXT}>
                  {t(`bots.${conn.id}`)}
                  {conn.on ? (
                    <Swap on={connSub(conn)} className={BOT_CONN_SUB}>
                      <span title={connHealth(conn)?.fix ?? connSub(conn)}>{connSub(conn)}</span>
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
        </Stale>
        {chat && hub && <p className={BOT_CONN_NOTE}>{t("bots.connNote")}</p>}
      </Section>
      <Section title={t("bots.files")} hidden={files !== undefined && !files.files}>
        {!files && (
          <SectionPending
            failed={filesRead.failed}
            error={filesRead.error}
            rows={2}
            row={BOT_PENDING_ROW}
            onRetry={filesRead.reload}
          />
        )}
        <Stale key={String(!files)} stale={filesRead.stale} className="flex flex-col gap-1 empty:hidden">
          {files?.files &&
            FILES.map((name) => (
              <BotFile
                key={`${task.id}:${name}`}
                model={model}
                taskId={task.id}
                name={name}
                tabId={engine}
                text={files.files[name] ?? ""}
                busy={working}
              />
            ))}
        </Stale>
      </Section>
    </div>
  )
}
