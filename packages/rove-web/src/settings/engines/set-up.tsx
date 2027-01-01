import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { FACT_TERM, factClass } from "@sma1lboy/rove-ui/facts.tsx"
import { SETTINGS_FLASH } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { useState } from "react"
import { toast } from "../../ui.ts"
import { ENG_ALL, ENG_FACT_PATH, ENG_QUIET } from "../../ui/pages/settings.ts"
import { ts } from "../settings-copy.ts"
import type { EngineSetting, Run } from "../settings-engine-detail.tsx"

export const canTakeOut = (e: EngineSetting): boolean => e.binaryFound !== false && e.setUp?.state === "in"

export function SetUpFact({ engine: e, run }: { engine: EngineSetting; run: Run }) {
  const [busy, setBusy] = useState(false)
  const { setUp } = e
  if (e.binaryFound === false || !setUp || setUp.state === "none" || setUp.state === "in") return null
  const press = () => {
    if (busy) return
    setBusy(true)
    /* act-ok: 3 the button is busy until the engines are read again */
    void run("engine.setUp", { id: e.id })
      .catch(() => {})
      .finally(() => setBusy(false))
  }
  const failed = setUp.state === "failed"
  return (
    <>
      <dt className={FACT_TERM}>{ts("engines.setUp.label")}</dt>
      <dd className={factClass(failed, !failed)} data-engine-set-up={setUp.state}>
        <div>
          {ts(
            failed ? `engines.setUp.${setUp.unreadable ? "unreadable" : "unwritable"}` : `engines.setUp.${setUp.state}`,
            {
              name: e.name,
            },
          )}
        </div>
        {failed && (
          <div className={`${ENG_FACT_PATH} text-muted-foreground`}>
            {setUp.unreadable ? setUp.file : `${setUp.file}: ${setUp.reason}`}
          </div>
        )}
        <Button className="mt-1" busy={busy} onClick={press}>
          {ts(failed ? "engines.setUp.retry" : "engines.setUp.put")}
        </Button>
      </dd>
    </>
  )
}

export function EveryAgent({ engines, run }: { engines: readonly EngineSetting[]; run: Run }) {
  const [busy, setBusy] = useState(false)
  const there = engines.some((e) => e.setUp?.state === "in" || e.setUp?.state === "failed")
  const empty = engines.some(
    (e) => e.enabled && e.binaryFound !== false && (e.setUp?.state === "out" || e.setUp?.state === "waiting"),
  )
  if (!there && !empty) return null
  const press = () => {
    if (busy) return
    setBusy(true)
    /* act-ok: 3 the button is busy until the engines are read again */
    void run(there ? "engine.takeOut" : "engine.setUp", { all: true })
      .then((reply) => {
        const left = (reply as { left?: readonly string[] } | undefined)?.left ?? []
        if (left.length > 0) toast(ts("engines.setUp.stillThere", { files: left.join(", ") }), "error")
      })
      .catch(() => {})
      .finally(() => setBusy(false))
  }
  return (
    <div className={`${ENG_ALL} ${SETTINGS_FLASH}`} data-setting-id="engines.setUp">
      <Button variant="link" className={`${ENG_QUIET} touch:-my-3 touch:min-h-11`} busy={busy} onClick={press}>
        {ts(there ? "engines.setUp.takeAllOut" : "engines.setUp.putAll")}
      </Button>
    </div>
  )
}
