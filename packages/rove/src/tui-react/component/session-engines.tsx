/** @jsxImportSource @opentui/react */

import { availableEngineIds } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type ReactNode, useEffect, useState } from "react"
import { useT } from "../i18n"

export function SessionEngines(props: {
  children: (engines: readonly VendorId[]) => ReactNode
}) {
  const t = useT()
  const [engines, setEngines] = useState<readonly VendorId[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let current = true
    void availableEngineIds().then(
      (ids) => {
        if (current) setEngines(ids)
      },
      (err) => {
        if (current) setError(userFacingErrorMessage(err))
      },
    )
    return () => {
      current = false
    }
  }, [])
  return engines ? props.children(engines) : <text>{error ?? t("quickTask.loading")}</text>
}
