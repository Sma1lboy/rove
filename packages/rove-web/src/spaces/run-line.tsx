import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useMemo, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useStore } from "../store.ts"
import { SPACE_RUN, SPACE_RUN_ROW, SPACE_RUN_WHAT } from "../ui/pages/spaces.ts"
import { type Asking, RunAsks } from "./run-asks.ts"
import type { LiveSpace } from "./space-live.ts"

const STRAY_CLICK_MS = 600

const inTheOpen = (text: string): string => text.replace(/\p{Cf}/gu, (c) => `\\u{${c.codePointAt(0)?.toString(16)}}`)

export function useRuns(client: BridgeClient, live: LiveSpace) {
  const asks = useMemo(() => new RunAsks(client, live.space), [client, live])
  useEffect(() => () => asks.stop(), [asks])
  return {
    run: (job: string, params: Readonly<Record<string, unknown>>) => asks.run(job, params),
    asking: useStore(asks.asking),
  }
}

export function RunLine({ live, asking }: { live: LiveSpace; asking: Asking }) {
  const [settled, setSettled] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), STRAY_CLICK_MS)
    return () => window.clearTimeout(timer)
  }, [])
  const { job } = asking.said
  const confirm = (always: boolean): void => {
    setSending(true)
    setError(null)
    asking.confirm(always).catch((err: Error) => {
      setError(err.message)
      setSending(false)
    })
  }
  const shown = (name: string, value: string | number): string => {
    const session = job.params[name]?.type === "session" && live.sessions.get().find(({ id }) => id === value)
    return inTheOpen(session ? session.title : String(value))
  }
  const held = !settled || sending
  const ask = t("spaces.runAsk", { job: job.label })
  return (
    <Arrive fresh plain leave={() => true}>
      <section className={SPACE_RUN} aria-label={ask} data-space-run>
        <div className={SPACE_RUN_ROW}>
          <span className="min-w-0 flex-1 wrap-anywhere">{ask}</span>
          <Button disabled={sending} onClick={asking.cancel}>
            {t("dialog.cancel")}
          </Button>
          <Button tone="primary" disabled={held} onClick={() => confirm(false)}>
            {t("spaces.run")}
          </Button>
        </div>
        <div className={SPACE_RUN_WHAT}>
          {Object.entries(asking.said.params).map(([name, value]) => (
            <div key={name}>
              {job.params[name]?.label ?? name}: <bdi>{shown(name, value)}</bdi>
            </div>
          ))}
          <div className="text-muted-foreground">{inTheOpen(asking.said.prompt)}</div>
        </div>
        <span className="text-muted-foreground">{t("spaces.runWhy")}</span>
        {asking.said.mayAllow && (
          <div className={SPACE_RUN_ROW}>
            <Button disabled={held} onClick={() => confirm(true)}>
              {t("spaces.runAlways")}
            </Button>
            <span className="min-w-0 flex-1 basis-60 text-muted-foreground">{t("spaces.runAlwaysMeans")}</span>
          </div>
        )}
        {error && <ErrorLine>{error}</ErrorLine>}
      </section>
    </Arrive>
  )
}
