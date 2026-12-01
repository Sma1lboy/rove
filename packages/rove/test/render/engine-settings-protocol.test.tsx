/** @jsxImportSource @opentui/react */

import { afterEach, describe, expect, it } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { useEffect, useRef } from "react"
import { EngineProtocolPickerDialog } from "../../src/tui-react/component/engine-protocol-picker-dialog"
import { RenameTaskDialog } from "../../src/tui-react/component/rename-task-dialog"
import { useEngineSettings } from "../../src/tui-react/component/settings-dialog/use-engine-settings"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { renderComponent, settle } from "./harness"

const NOOP = (): void => {}

function scriptDialog(answers: readonly (string | undefined)[]) {
  const asked: string[] = []
  let i = 0
  const originalRename = RenameTaskDialog.show
  const originalPicker = EngineProtocolPickerDialog.show
  const answer = (label: string): string | undefined => {
    asked.push(label)
    if (i >= answers.length) throw new Error(`unscripted step for "${label}"`)
    return answers[i++]
  }
  RenameTaskDialog.show = (async (_dialog: unknown, _current: string, opts?: { fieldLabel?: string }) =>
    answer(opts?.fieldLabel ?? "?")) as typeof RenameTaskDialog.show
  EngineProtocolPickerDialog.show = (async () => answer("PROTOCOL")) as typeof EngineProtocolPickerDialog.show
  const restore = (): void => {
    RenameTaskDialog.show = originalRename
    EngineProtocolPickerDialog.show = originalPicker
  }
  return { asked, restore }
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
})
