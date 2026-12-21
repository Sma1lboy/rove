/** @jsxImportSource @opentui/react */

import { tildify } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { useEffect } from "react"
import { t } from "../i18n"
import { useOptionalKV } from "./kv"
import { useOptionalNotifications } from "./notifications"

export function KvWriteErrorToasts() {
  const kv = useOptionalKV()
  const notifications = useOptionalNotifications()
  useEffect(() => {
    if (!kv || !notifications) return
    return kv.onWriteError((failure) => {
      notifications.notify({
        taskId: "",
        tabId: "",
        kind: "error",
        title: t("settings.stateWrite.failedTitle"),
        body: t("settings.stateWrite.failedBody", {
          file: tildify(failure.file),
          keys: failure.keys.join(", "),
        }),
      })
    })
  }, [kv, notifications])
  return null
}
