import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { FACT_TERM, factClass } from "@sma1lboy/rove-ui/facts.tsx"
import { useState } from "react"
import { ENG_FACT_PATH } from "../../ui/pages/settings.ts"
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
