import { afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { BridgeClient } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { type PrefsState, prefsStore } from "../src/settings/prefs.ts"
import { GeneralSection, commitWorktreeCustom, pickWorktreeBase } from "../src/settings/settings-general.tsx"

const before = prefsStore.get()

afterEach(() => {
  prefsStore.set(before)
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function recordingClient() {
  const sent: [string, Record<string, unknown>][] = []
  const request = (op: string, args: Record<string, unknown>) => {
    sent.push([op, args])
    return Promise.withResolvers<never>().promise
  }
  return { client: { request } as unknown as BridgeClient, sent }
}

const withWorktree = (worktreeBase: PrefsState["prefs"]["worktreeBase"], worktreeCustom: string) =>
  prefsStore.set({
    ...before,
    prefs: { ...before.prefs, worktreeBase, worktreeCustom },
    info: { ...before.info, worktreeCustomPath: "" },
  })

test("picking Custom with no remembered path opens the folder row without sending anything", async () => {
  withWorktree("default", "")
  const { client, sent } = recordingClient()
  const html = renderToStaticMarkup(<GeneralSection model={{ client } as unknown as AppModel} />)
  expect(html).toContain('data-setting-id="general.worktree"')
  expect(html).not.toContain('data-setting-id="general.worktreeCustom"')

  const opened: boolean[] = []
  pickWorktreeBase(client, "custom", { worktreeCustom: "" }, (open) => {
    opened.push(open)
  })
  await flush()
  expect(opened).toEqual([true])
  expect(sent).toEqual([])
})

test("committing a custom folder sends only worktreeCustom, and clearing it closes the row", async () => {
  const { client, sent } = recordingClient()
  let closed = false
  commitWorktreeCustom(client, "~/wt", () => {
    closed = true
  })
  await flush()
  expect(closed).toBe(false)
  expect(sent).toEqual([["prefs.set", { key: "worktreeCustom", value: "~/wt" }]])

  sent.length = 0
  commitWorktreeCustom(client, "", () => {
    closed = true
  })
  await flush()
  expect(closed).toBe(true)
  expect(sent).toEqual([["prefs.set", { key: "worktreeCustom", value: "" }]])
})

test("with a remembered custom path the pick sends worktreeBase custom, and the folder row is shown", async () => {
  withWorktree("custom", "~/old")
  const { client, sent } = recordingClient()
  const html = renderToStaticMarkup(<GeneralSection model={{ client } as unknown as AppModel} />)
  expect(html).toContain('data-setting-id="general.worktreeCustom"')

  const opened: boolean[] = []
  pickWorktreeBase(client, "custom", { worktreeCustom: "~/old" }, (open) => {
    opened.push(open)
  })
  await flush()
  expect(opened).toEqual([false])
  expect(sent).toEqual([["prefs.set", { key: "worktreeBase", value: "custom" }]])
})
