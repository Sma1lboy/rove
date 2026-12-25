/** @jsxImportSource @opentui/react */

import { describe, expect, it } from "bun:test"
import { useEffect, useRef } from "react"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { useNotifications } from "../../src/tui-react/context/notifications"
import { useT } from "../../src/tui-react/i18n"
import { changeEngineAction } from "../../src/tui-react/workspace/actions/change-engine-action"
import { useHostNotifiers } from "../../src/tui-react/workspace/hooks/use-host-notifiers"
import { act, renderComponent, waitForFrameText } from "./harness"

const LONG_TITLE = "Fix the sidebar unread lamp across every repository group"
const LONG_BODY = "fixture-repo › second opinion: root-cause the stale badge before the sweep"

function Harness({ error = false }: { error?: boolean }) {
  const notif = useNotifications()
  const pushed = useRef(false)
  useEffect(() => {
    if (pushed.current) return
    pushed.current = true
    notif.notify({ kind: error ? "error" : "done", taskId: "t1", tabId: "tab-1", title: LONG_TITLE, body: LONG_BODY })
  }, [notif, error])
  return <ToastOverlay />
}

const mount = (width: number) => renderComponent(<Harness />, { width, height: 12, providers: { notifications: true } })

describe("ToastOverlay truncation", () => {
  it("ends an over-long title in an ellipsis instead of a hard cut", async () => {
    const { frame } = await mount(60)
    await act(async () => {})
    const out = await frame()
    expect(out).toContain("…")
    expect(out).not.toContain(LONG_TITLE)
    expect(out).toContain("Fix the sidebar")
  })
})

it("keeps an error's next step visible even when its title is truncated", async () => {
  const { frame } = await renderComponent(<Harness error />, {
    width: 24,
    height: 12,
    providers: { notifications: true },
  })
  await act(async () => {})
  const out = await frame()
  expect(out.replace(/\s+/g, "")).toContain("Next:runrovedoctor")
})

function EngineChanged() {
  const t = useT()
  const { notifyInfo, notifyError } = useHostNotifiers({ notif: useNotifications(), t })
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    void changeEngineAction({
      call: async () => "now",
      askWhen: async () => undefined,
      pick: "OpenCode · openrouter/openai/gpt-6-astra-pro · high",
      notifyInfo,
      notifyError,
      t,
    })
  }, [notifyInfo, notifyError, t])
  return <ToastOverlay />
}

it("says the conversation stays after an engine change, however long the model's name is", async () => {
  const { frame } = await renderComponent(<EngineChanged />, {
    width: 80,
    height: 12,
    providers: { notifications: true },
  })
  await act(async () => {})
  expect(await waitForFrameText(frame, "OpenCode")).toContain("The conversation stays.")
})
