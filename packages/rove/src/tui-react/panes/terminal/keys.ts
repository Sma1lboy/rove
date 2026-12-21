import { type KeyEvent, decodePasteBytes } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { asAttachmentPaths } from "@sma1lboy/rove-core/lib/node/attachments.ts"
import { useEffect, useMemo } from "react"
import {
  COPY_CHORDS,
  DEFAULT_PAGE_SIZE,
  NORMAL_TERMINAL_INPUT_MODES,
  PASSTHROUGH_CHORDS,
  keyEventToShellBytes,
} from "../../../tui/panes/terminal/keys-pure"
import type { TerminalInputModes } from "../../../tui/panes/terminal/keys-pure"
import { bindByIds } from "../../context/keybindings"
import { type Binding, modalActive, useBindings } from "../../lib/keymap"
import { useLatest } from "../../lib/use-latest"

export type TerminalBindingsOpts = {
  focused: boolean
  unfocusedAttachmentTarget: boolean
  write: (data: string) => void
  inputModes?: () => TerminalInputModes
  paste: (text: string) => void
  scroll: (lines: number) => void
  pageSize?: number
  reset: () => void
  copySelection: () => boolean
}

export function useTerminalBindings(opts: TerminalBindingsOpts): void {
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE
  const optsRef = useLatest(opts)
  const pageSizeRef = useLatest(pageSize)

  const bindings = useMemo(() => {
    const table: Binding[] = []
    table.push(
      ...bindByIds({
        "terminal.scroll-up": () => optsRef.current.scroll(-pageSizeRef.current),
        "terminal.scroll-down": () => optsRef.current.scroll(pageSizeRef.current),
        "terminal.reset": () => optsRef.current.reset(),
      }),
    )
    for (const chord of COPY_CHORDS) {
      table.push({
        key: chord,
        cmd: () => {
          optsRef.current.copySelection()
        },
      })
    }
    const forward = (evt: KeyEvent): void => {
      const bytes = keyEventToShellBytes(evt, optsRef.current.inputModes?.() ?? NORMAL_TERMINAL_INPUT_MODES)
      if (bytes != null) optsRef.current.write(bytes)
    }
    for (const chord of PASSTHROUGH_CHORDS) table.push({ key: chord, cmd: forward, passthrough: true })
    return table
  }, [])

  useBindings(() => ({
    enabled: optsRef.current.focused,
    bindings,
  }))

  const renderer = useRenderer()
  useEffect(() => {
    if (!renderer) return
    const forwardUnhandled = (evt: KeyEvent) => {
      if (!optsRef.current.focused) return
      if (evt.defaultPrevented || modalActive()) return
      const bytes = keyEventToShellBytes(evt, optsRef.current.inputModes?.() ?? NORMAL_TERMINAL_INPUT_MODES)
      if (bytes == null) return
      optsRef.current.write(bytes)
      evt.preventDefault()
    }
    const forwardPaste = (evt: { bytes: Uint8Array; defaultPrevented: boolean; preventDefault(): void }) => {
      if (evt.defaultPrevented || modalActive()) return
      const text = decodePasteBytes(evt.bytes)
      if (text.length === 0) return
      if (!optsRef.current.focused && (!optsRef.current.unfocusedAttachmentTarget || !asAttachmentPaths(text))) return
      optsRef.current.paste(text)
      evt.preventDefault()
    }
    renderer.keyInput.on("keypress", forwardUnhandled)
    renderer.keyInput.on("paste", forwardPaste)
    return () => {
      renderer.keyInput.off("keypress", forwardUnhandled)
      renderer.keyInput.off("paste", forwardPaste)
    }
  }, [renderer])
}
