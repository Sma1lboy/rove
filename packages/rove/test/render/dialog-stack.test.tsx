/** @jsxImportSource @opentui/react */
import { describe, expect, it } from "bun:test"
import type { Renderable } from "@opentui/core"
import { useEffect, useState } from "react"
import { useBindings } from "../../src/tui-react/lib/keymap"
import { DialogProvider, useDialog } from "../../src/tui-react/ui/dialog"
import { act, renderComponent, settle } from "./harness"

function Driver(props: { onMount: (dialog: ReturnType<typeof useDialog>) => void }) {
  const dialog = useDialog()
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once setup.
  useEffect(() => props.onMount(dialog), [])
  return <text>base content</text>
}

describe("DialogProvider", () => {
  it("resets upper placement when a different dialog replaces it", async () => {
    const height = 24
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    const { frame } = await renderComponent(
      <DialogProvider>
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
            dialog.replace(() => <text>UPPER FIRST</text>)
            dialog.setPlacement("upper-fifth")
          }}
        />
      </DialogProvider>,
      { width: 80, height },
    )
    expect((await frame()).split("\n").findIndex((line) => line.includes("UPPER FIRST"))).toBe(Math.floor(height / 5))

    act(() => dialogRef.current?.replace(() => <text>CENTER NEXT</text>))
    const centeredRow = (await frame()).split("\n").findIndex((line) => line.includes("CENTER NEXT"))
    expect(centeredRow).toBeGreaterThan(Math.floor(height / 5))
  })

  it("keeps wide glyphs in background text while a dialog is open", async () => {
    const background = "设置 split horizon 和 vertical 深度限制"
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    const { frame, spans } = await renderComponent(
      <DialogProvider>
        <text fg="#FFFFFF">{background}</text>
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
          }}
        />
      </DialogProvider>,
      { width: 100, height: 24 },
    )

    const before = await spans()
    const beforeText = before.lines.flatMap((line) => line.spans).find((span) => span.text.includes("split horizon"))
    expect(beforeText).toBeDefined()

    act(() => dialogRef.current?.push(() => <text>dialog A</text>))
    const text = await frame()
    expect(text).toContain(background)
    expect(text).toContain("dialog A")

    const after = await spans()
    const dimmedText = after.lines.flatMap((line) => line.spans).find((span) => span.text.includes("split horizon"))
    expect(dimmedText).toBeDefined()
    expect(dimmedText?.fg.equals(beforeText?.fg)).toBe(false)
  })

  it("esc pops the top dialog and fires its onClose", async () => {
    let closed = false
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    const { frame, mockInput } = await renderComponent(
      <DialogProvider>
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
            dialog.push(
              () => <text>dialog A</text>,
              () => {
                closed = true
              },
            )
          }}
        />
      </DialogProvider>,
    )
    expect(await frame()).toContain("dialog A")
    mockInput.pressEscape()
    await settle()
    await frame()
    expect(closed).toBe(true)
    expect(dialogRef.current?.stack.length).toBe(0)
  })

  it("esc clears a stale selection first, then closes on the next press", async () => {
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    const { frame, mockInput, renderer } = await renderComponent(
      <DialogProvider>
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
            dialog.push(() => <text>dialog A</text>)
          }}
        />
      </DialogProvider>,
    )
    expect(await frame()).toContain("dialog A")

    const patched = renderer as unknown as {
      getSelection: () => { getSelectedText: () => string } | null
      clearSelection: () => void
    }
    patched.getSelection = () => ({ getSelectedText: () => "stale copy highlight" })
    patched.clearSelection = () => {
      patched.getSelection = () => null
    }

    mockInput.pressEscape()
    await settle()
    expect(await frame()).toContain("dialog A")
    expect(patched.getSelection()).toBeNull()

    mockInput.pressEscape()
    await settle()
    expect(await frame()).not.toContain("dialog A")
    expect(dialogRef.current?.stack.length).toBe(0)
  })

  it("blocks background bindings while a dialog is open, restores them after", async () => {
    let background = 0
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    function Background() {
      useBindings(() => ({
        bindings: [
          {
            key: "j",
            cmd: () => {
              background++
            },
          },
        ],
      }))
      return <text>bg</text>
    }
    const { frame, mockInput } = await renderComponent(
      <DialogProvider>
        <Background />
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
          }}
        />
      </DialogProvider>,
    )
    await frame()
    act(() => mockInput.pressKey("j"))
    await settle()
    expect(background).toBe(1)

    act(() => dialogRef.current?.push(() => <text>dialog A</text>))
    expect(await frame()).toContain("dialog A")
    act(() => mockInput.pressKey("j"))
    await settle()
    expect(background).toBe(1)

    act(() => mockInput.pressEscape())
    await settle()
    expect(await frame()).not.toContain("dialog A")
    act(() => mockInput.pressKey("j"))
    await settle()
    expect(background).toBe(2)
  })

  it("rerenders dialog consumers after escape so pane gates recover without a click", async () => {
    let background = 0
    let rerenderWhileOpen: (() => void) | undefined
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    function GatedBackground() {
      const dialog = useDialog()
      const [, setTick] = useState(0)
      const dialogOpen = dialog.stack.length > 0
      rerenderWhileOpen = () => setTick((tick) => tick + 1)
      useBindings(() => ({
        enabled: !dialogOpen,
        bindings: [{ key: "j", cmd: () => background++ }],
      }))
      return <text>{dialogOpen ? "pane gated" : "pane ready"}</text>
    }
    const { frame, mockInput } = await renderComponent(
      <DialogProvider>
        <GatedBackground />
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
          }}
        />
      </DialogProvider>,
    )
    expect(await frame()).toContain("pane ready")

    act(() => dialogRef.current?.push(() => <text>dialog A</text>))
    expect(await frame()).toContain("dialog A")
    act(() => rerenderWhileOpen?.())
    expect(await frame()).toContain("pane gated")

    act(() => mockInput.pressEscape())
    await settle()
    expect(await frame()).toContain("pane ready")
    act(() => mockInput.pressKey("j"))
    await settle()
    expect(background).toBe(1)
  })

  it("dialog body bindings fire while the barrier blocks the background", async () => {
    let body = 0
    let background = 0
    function Background() {
      useBindings(() => ({ bindings: [{ key: "j", cmd: () => background++ }] }))
      return <text>bg</text>
    }
    function Body() {
      useBindings(() => ({ bindings: [{ key: "j", cmd: () => body++ }] }))
      return <text>dialog A</text>
    }
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    const { frame, mockInput } = await renderComponent(
      <DialogProvider>
        <Background />
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
          }}
        />
      </DialogProvider>,
    )
    await frame()
    act(() => dialogRef.current?.push(() => <Body />))
    expect(await frame()).toContain("dialog A")
    act(() => mockInput.pressKey("j"))
    await settle()
    expect(body).toBe(1)
    expect(background).toBe(0)
  })

  it("a chained dialog keeps focus when the previous one's refocus is still pending", async () => {
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    let paneInput: Renderable | null = null
    let nextInput: Renderable | null = null
    const { frame, renderer } = await renderComponent(
      <DialogProvider>
        <input
          ref={(value) => {
            paneInput = value
          }}
          focused={true}
          value="pane input"
        />
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
            dialog.replace(() => <text>prompt one</text>)
          }}
        />
      </DialogProvider>,
    )
    expect(await frame()).toContain("prompt one")
    expect(paneInput).not.toBeNull()

    act(() => {
      dialogRef.current?.clear()
      dialogRef.current?.replace(() => (
        <input
          ref={(value) => {
            nextInput = value
          }}
          focused={true}
          value="prompt two"
        />
      ))
    })
    await settle()
    expect(await frame()).toContain("prompt two")
    expect(renderer.currentFocusedRenderable).toBe(nextInput)
    expect(renderer.currentFocusedRenderable).not.toBe(paneInput)
  })

  it("clear can suppress restoring focus to the pane behind the dialog", async () => {
    const dialogRef: { current?: ReturnType<typeof useDialog> } = {}
    let input: Renderable | null = null
    const { frame, renderer } = await renderComponent(
      <DialogProvider>
        <input
          ref={(value) => {
            input = value
          }}
          focused={true}
          value="pane input"
        />
        <Driver
          onMount={(dialog) => {
            dialogRef.current = dialog
            dialog.push(() => <text>dialog A</text>)
          }}
        />
      </DialogProvider>,
    )
    expect(await frame()).toContain("dialog A")
    expect(input).not.toBeNull()

    act(() => dialogRef.current?.clear({ refocus: false }))
    await settle()
    expect(await frame()).not.toContain("dialog A")
    expect(renderer.currentFocusedRenderable).not.toBe(input)
  })
})
