/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import { useEffect } from "react"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { NotificationsProvider, useNotifications } from "../../src/tui-react/context/notifications"
import { renderComponent } from "./harness"

function Push() {
  const n = useNotifications()
  useEffect(() => {
    n.notify({ kind: "done", taskId: "", tabId: "", title: "Creating task…", key: "create" })
    n.notify({
      kind: "error",
      taskId: "",
      tabId: "",
      title: "Task created; engine did not start",
      key: "create",
      hint: "ENGINE_LIMIT: the cap is 1. Press ⏎ on the task to retry.",
    })
  }, [n.notify])
  return null
}

test("a banner above the pane row no longer pushes the last card under the footer, and the failure replaces its ✓", async () => {
  const h = await renderComponent(
    <NotificationsProvider>
      <box flexDirection="column" width={100} height={30}>
        <box height={3}>
          <text>BANNER</text>
        </box>
        <box flexGrow={1}>
          <Push />
          <ToastOverlay />
        </box>
        <box height={1}>
          <text>FOOTER</text>
        </box>
      </box>
    </NotificationsProvider>,
    { width: 100, height: 30 },
  )
  const rows = (await h.frame()).split("\n")
  const hint = rows.findIndex((row) => row.includes("retry."))
  expect(hint).toBe(27)
  expect(rows.join(" ").replace(/\s+/g, " ")).toContain("ENGINE_LIMIT: the cap is 1. Press ⏎ on the task to retry.")
  expect(rows.some((row) => row.includes("Creating task"))).toBe(false)
  h.destroy()
})
