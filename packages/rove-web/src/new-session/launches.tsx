import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStatusMarkStyle } from "../shell/status-mark.ts"
import { createStore, useStore } from "../store.ts"
import { launchFocus, newSession, page, toast } from "../ui.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { LAUNCH_HEAD, LAUNCH_HEAD_TEXT, LaunchRailRow } from "../ui/chat/launch-row.tsx"
import { ROW_TITLE_RUNNING } from "../ui/rail/row.ts"
import { PANE, PLACEHOLDER_BOX } from "../ui/shell/shell.ts"
import { BusyDots } from "../ui/status/status-dots.tsx"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { launchReason } from "./launch-reason.ts"

export interface Launch {
  readonly id: string
  readonly title: string
  readonly repo: string
  readonly prompt: string
  readonly launch?: true
  readonly running: boolean
  readonly progress?: string
  readonly error?: string
}

interface LaunchList {
  readonly starts: readonly Launch[]
  readonly started: Readonly<Record<string, string>>
}

const POLL_MS = 1500
const list = createStore<LaunchList>({ starts: [], started: {} })
let users = 0
let timer: ReturnType<typeof setTimeout> | undefined

export function refreshLaunches(client: BridgeClient): Promise<void> {
  clearTimeout(timer)
  return client
    .request<LaunchList>("pendingStart.list")
    .then((next) => list.set({ starts: next.starts.filter((s) => s.launch), started: next.started ?? {} }))
    .catch(() => undefined)
    .finally(() => {
      if (users > 0 && list.get().starts.some((s) => s.running))
        timer = setTimeout(() => void refreshLaunches(client), POLL_MS)
    })
}

export function useLaunches(model: AppModel): readonly Launch[] {
  useEffect(() => {
    users++
    void refreshLaunches(model.client)
    const off = model.client.onOpen(() => void refreshLaunches(model.client))
    return () => {
      users--
      off()
    }
  }, [model])
  const now = useStore(list)
  const focus = useStore(launchFocus)
  useEffect(() => {
    const taskId = focus ? now.started[focus] : undefined
    if (!taskId || now.starts.some((s) => s.id === focus)) return
    launchFocus.set(null)
    model.selectWhenListed(taskId)
  }, [model, focus, now])
  return now.starts
}

export function openLaunch(id: string): void {
  page.set(null)
  newSession.set(null)
  launchFocus.set(id)
}

export function showLaunch(client: BridgeClient, id: string): void {
  openLaunch(id)
  void refreshLaunches(client)
}

async function act(model: AppModel, op: "pendingStart.retry" | "pendingStart.cancel", id: string): Promise<void> {
  const before = list.get()
  if (op === "pendingStart.cancel") list.set({ ...before, starts: before.starts.filter((s) => s.id !== id) })
  try {
    await model.client.request(op, { id })
    if (op === "pendingStart.cancel" && launchFocus.get() === id) launchFocus.set(null)
  } catch (err) {
    if (op === "pendingStart.cancel") list.set(before)
    toast(err instanceof Error ? err.message : String(err), "error")
  }
  await refreshLaunches(model.client)
}

export function LaunchRows({ launches, narrow }: { launches: readonly Launch[]; narrow: boolean }) {
  const focus = useStore(launchFocus)
  const icons = useStatusMarkStyle() !== "dots"
  if (launches.length === 0) return null
  const glyph = (launch: Launch) => (
    <StatusGlyph
      status={{ kind: launch.error ? "attention" : "running", since: 0, ...(launch.error ? { reason: "error" } : {}) }}
    />
  )
  const state = (launch: Launch) => (
    <span className={launch.error ? "text-error" : "text-subtle"}>
      {t(launch.error ? "launch.failed" : "launch.starting")}
    </span>
  )
  return (
    <section data-field="launches">
      <h2 className={LAUNCH_HEAD}>
        <span className={LAUNCH_HEAD_TEXT}>{t("launch.heading")}</span>
      </h2>
      {launches.map((launch) =>
        narrow ? (
          <PhoneStatusRow
            key={launch.id}
            data-launch={launch.id}
            mark={<EngineIcon icon={undefined} blank />}
            title={launch.title}
            line2={state(launch)}
            status={glyph(launch)}
            onClick={() => openLaunch(launch.id)}
          />
        ) : (
          <LaunchRailRow
            key={launch.id}
            id={launch.id}
            title={launch.title}
            selected={launch.id === focus}
            running={launch.running}
            icon={icons}
            state={state(launch)}
            status={glyph(launch)}
            onClick={() => openLaunch(launch.id)}
          />
        ),
      )}
    </section>
  )
}

export function LaunchView({ model, id }: { model: AppModel; id: string }) {
  const launch = useLaunches(model).find((s) => s.id === id)
  const [retrying, setRetrying] = useState<string | null>(null)
  if (!launch) return null
  const reason = launch.error ? launchReason(launch.error) : undefined
  return (
    <div className={PANE} data-field="launch-view">
      <div className={`${PLACEHOLDER_BOX} max-w-xl px-4`}>
        <p className="text-ink">{launch.title}</p>
        <p className="max-w-full truncate">{launch.repo}</p>
        {reason ? (
          <>
            <ErrorLine>{t("launch.didNotStart", { error: reason.short })}</ErrorLine>
            {reason.raw && (
              <pre className="m-0 max-h-24 w-full overflow-y-auto whitespace-pre-wrap break-words text-left font-mono text-meta text-subtle">
                {reason.raw}
              </pre>
            )}
          </>
        ) : (
          <p className="flex items-center gap-2">
            <BusyDots />
            <span className={ROW_TITLE_RUNNING}>{launch.progress ?? t("launch.waiting")}</span>
          </p>
        )}
        <p className="max-h-40 w-full overflow-y-auto whitespace-pre-wrap rounded-item border-hairline border-line px-3 py-2 text-left text-muted-foreground">
          {launch.prompt}
        </p>
        <p className="flex gap-2">
          {launch.error && (
            <Button
              tone="primary"
              busy={retrying === id}
              onClick={() => {
                setRetrying(id)
                // act-ok: 3 重试的等待画在按钮的 busy 上，失败沿用 error toast
                void act(model, "pendingStart.retry", id).finally(() => setRetrying((cur) => (cur === id ? null : cur)))
              }}
            >
              {t("launch.retry")}
            </Button>
          )}
          {/* act-ok: 1 移除时先从启动列表里拿掉，回话失败再放回 */}
          <Button tone="dangerQuiet" onClick={() => void act(model, "pendingStart.cancel", id)}>
            {t("launch.remove")}
          </Button>
        </p>
      </div>
    </div>
  )
}
