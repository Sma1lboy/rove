/** @jsxImportSource @opentui/react */

import { afterEach, describe, expect, it } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { useEffect, useRef } from "react"
import { EngineProfilesDialog } from "../../src/tui-react/component/engine-profiles-dialog"
import { EngineProtocolPickerDialog } from "../../src/tui-react/component/engine-protocol-picker-dialog"
import { RenameTaskDialog } from "../../src/tui-react/component/rename-task-dialog"
import { useEngineSettings } from "../../src/tui-react/component/settings-dialog/use-engine-settings"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { renderComponent, settle } from "./harness"

const NOOP = (): void => {}

function scriptDialog(answers: readonly (string | undefined)[]) {
  const asked: string[] = []
  const fields: { current: string; error?: string }[] = []
  let i = 0
  const originalRename = RenameTaskDialog.show
  const originalPicker = EngineProtocolPickerDialog.show
  const answer = (label: string): string | undefined => {
    asked.push(label)
    if (i >= answers.length) throw new Error(`unscripted step for "${label}"`)
    return answers[i++]
  }
  RenameTaskDialog.show = (async (
    _dialog: unknown,
    current: string,
    opts?: { fieldLabel?: string; error?: string },
  ) => {
    fields.push({ current, ...(opts?.error ? { error: opts.error } : {}) })
    return answer(opts?.fieldLabel ?? "?")
  }) as typeof RenameTaskDialog.show
  EngineProtocolPickerDialog.show = (async () => answer("PROTOCOL")) as typeof EngineProtocolPickerDialog.show
  const restore = (): void => {
    RenameTaskDialog.show = originalRename
    EngineProtocolPickerDialog.show = originalPicker
  }
  return { asked, fields, restore }
}

function Driver(props: { onReady: (api: ReturnType<typeof useEngineSettings>, kv: KVContext) => void }) {
  const kv = useKV()
  const dialog = useDialog()
  const api = useEngineSettings(kv, dialog, NOOP)
  const fired = useRef(false)
  useEffect(() => {
    if (fired.current) return
    fired.current = true
    props.onReady(api, kv)
  })
  return <text>engines</text>
}

async function withEngineSettings(
  run: (api: ReturnType<typeof useEngineSettings>) => void | Promise<void>,
): Promise<(key: string) => unknown> {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-engine-settings-"))
  let resolveReady: (pair: readonly [ReturnType<typeof useEngineSettings>, KVContext]) => void = () => {}
  const ready = new Promise<readonly [ReturnType<typeof useEngineSettings>, KVContext]>((resolve) => {
    resolveReady = resolve
  })
  const handle = await renderComponent(<Driver onReady={(api, kv) => resolveReady([api, kv])} />, {
    width: 60,
    height: 10,
    providers: { kv: true, dialog: true },
  })
  await handle.rerender()
  const [api, kv] = await ready
  await run(api)
  await settle()
  kv.flush()
  handle.destroy()
  return (key: string) => kv.get(key, undefined)
}

const originalHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
})

describe("Settings → Engines protocol declaration", () => {
  it("records a declared protocol alongside the command and name", async () => {
    const script = scriptDialog(["mypi", "pi-cli --interactive", "claude", "My Pi"])
    let read: (key: string) => unknown = () => undefined
    try {
      read = await withEngineSettings((api) => api.addEngineFlow())
    } finally {
      script.restore()
    }
    expect(script.asked).toEqual(["ID", "COMMAND", "PROTOCOL", "NAME"])
    expect(read("customEngineIds")).toEqual(["mypi"])
    expect(read("engineCommand.mypi")).toBe("pi-cli --interactive")
    expect(read("engineProtocol.mypi")).toBe("claude")
    expect(read("engineName.mypi")).toBe("My Pi")
  })

  it("writes no protocol key at all when the generic row is chosen", async () => {
    const script = scriptDialog(["aider", "aider --model sonnet", "", ""])
    let read: (key: string) => unknown = () => undefined
    try {
      read = await withEngineSettings((api) => api.addEngineFlow())
    } finally {
      script.restore()
    }
    expect(read("engineProtocol.aider")).toBeUndefined()
    expect(read("customEngineIds")).toEqual(["aider"])
  })

  it("registers nothing when the protocol picker is cancelled", async () => {
    const script = scriptDialog(["aider", "aider --model sonnet", undefined])
    let read: (key: string) => unknown = () => undefined
    try {
      read = await withEngineSettings((api) => api.addEngineFlow())
    } finally {
      script.restore()
    }
    expect(read("customEngineIds")).toBeUndefined()
    expect(read("engineCommand.aider")).toBeUndefined()
    expect(script.asked).toEqual(["ID", "COMMAND", "PROTOCOL"])
  })

  it("clears the protocol when the preset is removed, so a re-add starts clean", async () => {
    const script = scriptDialog(["mypi", "pi-cli", "claude", "My Pi"])
    let read: (key: string) => unknown = () => undefined
    try {
      read = await withEngineSettings(async (api) => {
        await api.addEngineFlow()
        api.resetEngine("mypi")
      })
    } finally {
      script.restore()
    }
    expect(read("customEngineIds")).toEqual([])
    expect(read("engineProtocol.mypi")).toBe("")
    expect(read("engineCommand.mypi")).toBe("")
  })

  it("gives a taken engine id back with the reason instead of closing", async () => {
    const script = scriptDialog(["Claude", "mypi", undefined])
    try {
      await withEngineSettings((api) => api.addEngineFlow())
    } finally {
      script.restore()
    }
    expect(script.asked).toEqual(["ID", "ID", "COMMAND"])
    expect(script.fields.slice(0, 2)).toEqual([
      { current: "" },
      { current: "Claude", error: "claude is already an engine id — pick another." },
    ])
  })

  it("gives a profile name back with the reason, and Escape goes back to the profile list", async () => {
    const script = scriptDialog(["no spaces", "work", "work", undefined])
    const originalProfiles = EngineProfilesDialog.show
    const lists: string[][] = []
    EngineProfilesDialog.show = (async (_dialog: unknown, opts: { profiles: readonly { name: string }[] }) => {
      lists.push(opts.profiles.map((profile) => profile.name))
      return lists.length < 3 ? { add: true } : undefined
    }) as typeof EngineProfilesDialog.show
    try {
      await withEngineSettings((api) => api.manageProfiles("claude"))
    } finally {
      EngineProfilesDialog.show = originalProfiles
      script.restore()
    }
    expect(script.fields[1]?.current).toBe("no spaces")
    expect(script.fields[1]?.error).toContain("starting with a letter or digit")
    expect(script.fields[2]).toEqual({ current: "" })
    expect(script.fields[3]).toEqual({ current: "work", error: "work is already a profile name — pick another." })
    expect(lists).toEqual([[], ["work"], ["work"]])
  })
})
