import type { ChildUse, EngineUse, SessionUse, Use } from "@sma1lboy/rove-core/usage-stats/by-session.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useMemo, useState } from "react"
import { t } from "../i18n/index.ts"
import { UNKNOWN_OP } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { fill } from "../mods/pages-kit.ts"
import { useStore } from "../store.ts"
import { page } from "../ui.ts"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
import { UsageLine } from "../ui/pages/usage-parts.tsx"
import {
  USG_CHILDREN,
  USG_DIM,
  USG_ENGINES,
  USG_FAINT,
  USG_FOLD,
  USG_FOLDED,
  USG_HEAD_SPLIT,
  USG_ITEM,
  USG_ITEM_OPEN,
  USG_LEGEND,
  USG_MORE,
  USG_NOTE,
  USG_SUB,
  USG_USD,
} from "../ui/pages/usage.ts"
import { compactTokens, sumUsd } from "./usage-data.ts"
import { percent } from "./usage-stats.tsx"
import { useScan } from "./use-scan.ts"

const SHOWN = 5

type Period = "today" | "week"

const scanning = (reply: SessionsReply) => !reply.failed && (reply.sessions === null || reply.scanning !== null)

export interface SessionsReply {
  readonly sessions: Readonly<Record<Period, readonly EngineUse[]>> | null
  readonly readers: readonly string[]
  readonly scanning: { readonly done: number; readonly total: number } | null
  readonly failed: boolean
}

function UseLine({
  name,
  title,
  use,
  of,
  open,
}: {
  name: ReactNode
  title: string
  use: Use
  of: Use
  open?: (() => void) | null
}) {
  const lines = (
    <>
      <UsageLine
        name={name}
        title={title}
        value={
          <>
            {percent(of.weighted > 0 ? use.weighted / of.weighted : 0)}
            <span className={USG_USD}>{sumUsd({ usd: use.cost, unpriced: use.unpricedTokens })}</span>
          </>
        }
      />
      <span className={`block truncate ${USG_SUB}`}>
        {fill(t("usage.bySession.tokens"), { tokens: compactTokens(use.tokens), output: compactTokens(use.output) })}
      </span>
    </>
  )
  return open ? (
    <Button variant="row" className={USG_ITEM_OPEN} onClick={open}>
      {lines}
    </Button>
  ) : (
    <div className={USG_ITEM}>{lines}</div>
  )
}

function Family({ session, of, line }: { session: SessionUse; of: Use; line: (use: ChildUse, of: Use) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const count = session.children.length
  return (
    <div data-usage-session={session.taskId}>
      {line({ taskId: session.taskId, own: session.total }, of)}
      {count > 0 && (
        <>
          <Button variant="row" className={USG_MORE} aria-expanded={open} onClick={() => setOpen(!open)}>
            <Chevron right={!open} />
            {fill(t(count === 1 ? "usage.bySession.childrenOne" : "usage.bySession.children"), { count })}
          </Button>
          <Fold open={open} className={USG_FOLD}>
            <div className={USG_CHILDREN}>
              {session.own.tokens > 0 && (
                <UseLine
                  name={<span className={USG_FAINT}>{t("usage.bySession.itself")}</span>}
                  title={t("usage.bySession.itself")}
                  use={session.own}
                  of={of}
                />
              )}
              {session.children.map((child) => (
                <div key={child.taskId}>{line(child, of)}</div>
              ))}
            </div>
          </Fold>
        </>
      )}
    </div>
  )
}

function Engine({
  engine,
  name,
  line,
}: {
  engine: EngineUse
  name: string
  line: (use: ChildUse, of: Use) => ReactNode
}) {
  const [all, setAll] = useState(false)
  const rest = engine.sessions.length - SHOWN
  const family = (session: SessionUse) => (
    <Family key={session.taskId} session={session} of={engine.total} line={line} />
  )
  return (
    <div data-usage-engine={engine.engine}>
      <UsageLine
        name={<b>{name}</b>}
        value={
          <>
            {compactTokens(engine.total.tokens)}
            <span className={USG_USD}>{sumUsd({ usd: engine.total.cost, unpriced: engine.total.unpricedTokens })}</span>
          </>
        }
      />
      {engine.sessions.slice(0, SHOWN).map(family)}
      {rest > 0 && (
        <>
          <Fold open={all} className={USG_FOLD}>
            <div className={USG_FOLDED}>{engine.sessions.slice(SHOWN).map(family)}</div>
          </Fold>
          <Button variant="row" className={USG_MORE} aria-expanded={all} onClick={() => setAll(!all)}>
            <Chevron right={!all} />
            {all ? t("usage.bySession.fewer") : fill(t("usage.bySession.more"), { count: rest })}
          </Button>
        </>
      )}
      {engine.untied && (
        <UseLine
          name={<span className={USG_FAINT}>{t("usage.bySession.untied")}</span>}
          title={t("usage.bySession.untiedHint")}
          use={engine.untied}
          of={engine.total}
        />
      )}
    </div>
  )
}

export function UsageSessions({ model, nameOf }: { model: AppModel; nameOf: (id: string) => string }) {
  const [period, setPeriod] = useState<Period>("today")
  const read = useScan<SessionsReply>(model, "usage.sessions", scanning, { stopIfUnknown: true })
  const payload = useStore(model.tasks)
  const labels = useMemo(
    () => new Map([...(payload?.archived ?? []), ...(payload?.tasks ?? [])].map((task) => [task.id, task.label])),
    [payload?.tasks, payload?.archived],
  )
  const now = read.value
  const failed = read.failed || now?.failed === true
  const readers = now?.readers
  const { unread, machines } = useMemo(() => {
    const known = new Set(readers ?? [])
    const tasks = payload?.tasks ?? []
    return {
      machines: [...new Set(tasks.flatMap((task) => (task.machine ? [task.machine.label] : [])))],
      unread: [
        ...new Set(
          tasks.flatMap(({ engine, machine }) => {
            const id = engine?.protocol ?? engine?.id
            return id && !machine && !known.has(id) ? [id] : []
          }),
        ),
      ],
    }
  }, [payload?.tasks, readers])
  const engines = now?.sessions?.[period]
  const line = ({ taskId, own }: ChildUse, of: Use) => {
    const label = labels.get(taskId)
    const title = label ?? t("usage.removedTask")
    return (
      <UseLine
        name={label === undefined ? <span className={USG_FAINT}>{title}</span> : title}
        title={title}
        use={own}
        of={of}
        open={
          label === undefined
            ? null
            : () => {
                page.set(null)
                model.select(taskId)
              }
        }
      />
    )
  }
  if (read.code === UNKNOWN_OP) return <p className={`m-0 ${USG_DIM}`}>{t("usage.bySession.oldRove")}</p>
  return (
    <section>
      <h2 className={USG_HEAD_SPLIT}>
        {t("usage.bySession.title")}
        <span className={`${USG_LEGEND} ml-auto`}>
          <span>
            {t("usage.bySession.shareHead")}
            <span className={USG_USD}>{t("usage.usdHead")}</span>
          </span>
        </span>
      </h2>
      <Segmented
        label={t("usage.bySession.period")}
        value={period}
        onPick={setPeriod}
        picks={[
          { value: "today", label: t("usage.bySession.today") },
          { value: "week", label: t("usage.bySession.week") },
        ]}
      />
      {failed && (
        <SectionPending failed error={read.failed ? read.error : t("usage.bySession.failed")} onRetry={read.reload} />
      )}
      {!now?.sessions && !failed && (
        <>
          {now?.scanning && <div className={USG_NOTE}>{fill(t("usage.stats.scanning"), now.scanning)}</div>}
          <Pending rows={8} row="h-6" />
        </>
      )}
      {engines && (
        <Stale stale={read.stale}>
          <Swap on={period} className={USG_ENGINES}>
            {engines.length === 0 && <p className={USG_NOTE}>{t("usage.bySession.empty")}</p>}
            {engines.map((engine) => (
              <Engine key={engine.engine} engine={engine} name={nameOf(engine.engine)} line={line} />
            ))}
          </Swap>
          {engines.some((engine) => engine.untied) && <div className={USG_NOTE}>{t("usage.bySession.untiedHint")}</div>}
          <div className={USG_NOTE}>{t("usage.bySession.scope")}</div>
          {unread.length > 0 && (
            <div className={USG_NOTE}>
              {fill(t("usage.bySession.unread"), { engines: unread.map(nameOf).join(", ") })}
            </div>
          )}
          {machines.length > 0 && (
            <div className={USG_NOTE}>{fill(t("usage.bySession.machines"), { machines: machines.join(", ") })}</div>
          )}
        </Stale>
      )}
    </section>
  )
}
