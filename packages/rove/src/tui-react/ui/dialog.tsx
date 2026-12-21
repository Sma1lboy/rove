/** @jsxImportSource @opentui/react */

import type { Renderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { isNarrowWidth } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { SurfaceThemeProvider, useTheme } from "../context/theme"
import { ModalScopeContext, useBindings } from "../lib/keymap"
import { useLatest } from "../lib/use-latest"
import { useTerminalSize } from "../lib/use-terminal-size"

export function useDialogPaddingX(): number {
  return 1
}

export type DialogSize = "small" | "medium" | "large" | "xlarge"
export type DialogPlacement = "center" | "upper-fifth"

const DIALOG_CONTENT_OPACITY = 0.5
const TRANSPARENT_DIALOG_CONTENT_OPACITY = 0.75

function Dialog(props: {
  children?: ReactNode
  size?: DialogSize
  placement?: DialogPlacement
  onClose: () => void
}) {
  const dimensions = useTerminalSize()
  const { theme } = useTheme()
  const renderer = useRenderer()

  const dismissRef = useRef(false)
  const width = props.size === "xlarge" ? 140 : props.size === "large" ? 110 : props.size === "small" ? 50 : 80

  const VERTICAL_MARGIN = 2
  const upperFifth = props.placement === "upper-fifth" && !isNarrowWidth(dimensions.width)
  const headerTop = Math.max(VERTICAL_MARGIN, Math.floor(dimensions.height / 5))
  const cardTop = upperFifth ? Math.max(VERTICAL_MARGIN, headerTop - 1) : 0
  const maxCardHeight = Math.max(
    8,
    upperFifth ? dimensions.height - cardTop - VERTICAL_MARGIN : dimensions.height - VERTICAL_MARGIN * 2,
  )

  return (
    <box
      onMouseDown={() => {
        dismissRef.current = !!renderer?.getSelection()
      }}
      onMouseUp={() => {
        if (dismissRef.current) {
          dismissRef.current = false
          return
        }
        props.onClose?.()
      }}
      width={dimensions.width}
      height={dimensions.height}
      alignItems="center"
      justifyContent={upperFifth ? "flex-start" : "center"}
      paddingTop={cardTop}
      position="absolute"
      zIndex={3000}
      left={0}
      top={0}
      shouldFill={false}
    >
      <box
        onMouseUp={(e: { stopPropagation(): void }) => {
          dismissRef.current = false
          e.stopPropagation()
        }}
        width={width}
        maxWidth={dimensions.width - 2}
        maxHeight={maxCardHeight}
        flexShrink={1}
        flexGrow={0}
        backgroundColor={theme.backgroundDialog}
        paddingTop={1}
      >
        <SurfaceThemeProvider>{props.children}</SurfaceThemeProvider>
      </box>
    </box>
  )
}

type StackEntry = { key: number; element: () => ReactNode; onClose?: () => void; onCancel?: () => void }

let entrySeq = 0

export type DialogContext = {
  clear(options?: { refocus?: boolean }): void
  replace(thunk: () => ReactNode, onClose?: () => void, onCancel?: () => void): void
  push(thunk: () => ReactNode, onClose?: () => void): void
  pop(): void
  readonly stack: readonly StackEntry[]
  readonly size: DialogSize
  setSize(size: DialogSize): void
  readonly placement: DialogPlacement
  setPlacement(placement: DialogPlacement): void
}

const ctx = createContext<DialogContext | null>(null)

export function DialogProvider(props: { children?: ReactNode }) {
  const [stack, setStack] = useState<readonly StackEntry[]>([])
  const [size, setSize] = useState<DialogSize>("medium")
  const [placement, setPlacement] = useState<DialogPlacement>("center")
  const renderer = useRenderer()
  const { transparentBackground } = useTheme()

  const focusRef = useRef<Renderable | null>(null)
  const refocusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (refocusTimer.current) clearTimeout(refocusTimer.current)
    },
    [],
  )

  const refocus = useCallback(() => {
    if (refocusTimer.current) clearTimeout(refocusTimer.current)
    refocusTimer.current = setTimeout(() => {
      const focus = focusRef.current
      if (!focus || focus.isDestroyed) return
      function find(item: Renderable): boolean {
        for (const child of item.getChildren()) {
          if (child === focus) return true
          if (find(child)) return true
        }
        return false
      }
      const root = renderer?.root
      if (!root) return
      if (!find(root)) return
      focus.focus()
    }, 1)
  }, [renderer])

  const stackRef = useLatest(stack)

  const captureFocusIfFirst = useCallback(() => {
    if (refocusTimer.current) clearTimeout(refocusTimer.current)
    if (stackRef.current.length === 0) {
      focusRef.current = renderer?.currentFocusedRenderable ?? null
      focusRef.current?.blur()
    }
  }, [renderer])

  const dismissTop = useCallback(() => {
    const selection = renderer?.getSelection()
    if (selection) {
      renderer?.clearSelection()
      if (selection.getSelectedText()) return
    }
    const current = stackRef.current.at(-1)
    if (current?.onCancel) current.onCancel()
    else current?.onClose?.()
    setStack((s) => s.slice(0, -1))
    refocus()
  }, [renderer, refocus])

  const value = useMemo<DialogContext>(
    () => ({
      clear(options) {
        for (const item of stackRef.current) item.onClose?.()
        setSize("medium")
        setPlacement("center")
        setStack([])
        if (options?.refocus === false) focusRef.current = null
        else refocus()
      },
      replace(thunk, onClose, onCancel) {
        captureFocusIfFirst()
        for (const item of stackRef.current) item.onClose?.()
        setSize("medium")
        setPlacement("center")
        setStack([{ key: ++entrySeq, element: thunk, onClose, onCancel }])
      },
      push(thunk, onClose) {
        captureFocusIfFirst()
        setStack((s) => [...s, { key: ++entrySeq, element: thunk, onClose }])
      },
      pop() {
        const current = stackRef.current.at(-1)
        current?.onClose?.()
        setStack((s) => s.slice(0, -1))
        if (stackRef.current.length <= 1) refocus()
      },
      get stack() {
        void stack
        return stackRef.current
      },
      get size() {
        return size
      },
      setSize,
      get placement() {
        return placement
      },
      setPlacement,
    }),
    [stack, size, placement, refocus, captureFocusIfFirst],
  )

  const top = stack.at(-1)
  const contentOpacity = top ? (transparentBackground ? TRANSPARENT_DIALOG_CONTENT_OPACITY : DIALOG_CONTENT_OPACITY) : 1
  return (
    <ctx.Provider value={value}>
      <box flexGrow={1} backgroundColor={top && !transparentBackground ? "black" : "transparent"}>
        <box flexGrow={1} opacity={contentOpacity}>
          {props.children}
        </box>
      </box>
      <box position="absolute" zIndex={3000}>
        {top ? (
          <ModalScopeContext value={MODAL_SCOPE}>
            <ModalBarrier dismissTop={dismissTop} />
            <Dialog key={top.key} onClose={() => value.clear()} size={size} placement={placement}>
              {top.element()}
            </Dialog>
          </ModalScopeContext>
        ) : null}
      </box>
    </ctx.Provider>
  )
}

const MODAL_SCOPE = Symbol("rove.dialog.modal")

function ModalBarrier(props: { dismissTop: () => void }) {
  useBindings(
    () => ({
      modal: true,
      bindings: [
        { key: "escape", cmd: props.dismissTop },
        { key: "ctrl+c", cmd: props.dismissTop },
      ],
    }),
    { modalOwner: MODAL_SCOPE },
  )
  return null
}

export function useDialog(): DialogContext {
  const value = useContext(ctx)
  if (!value) throw new Error("useDialog must be used within a DialogProvider")
  return value
}

export function useOptionalDialog(): DialogContext | null {
  return useContext(ctx)
}

export function showDialog<T>(
  dialog: DialogContext,
  body: (resolve: (value: T | undefined) => void) => ReactNode,
  opts?: { size?: DialogSize; signal?: AbortSignal; onLeave?: () => void },
): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => {
    const signal = opts?.signal
    if (signal?.aborted) return resolve(undefined)
    let settled = false
    const abort = () => {
      if (!settled) opts?.onLeave?.()
      finish(undefined)
    }
    const settle = (value: T | undefined) => {
      if (settled) return false
      settled = true
      signal?.removeEventListener("abort", abort)
      resolve(value)
      return true
    }
    const finish = (value: T | undefined) => {
      if (settle(value)) dialog.clear()
    }
    signal?.addEventListener("abort", abort)
    dialog.replace(
      () => body(finish),
      () => {
        if (!settled) opts?.onLeave?.()
        settle(undefined)
      },
      () => {
        settle(undefined)
      },
    )
    if (opts?.size) dialog.setSize(opts.size)
  })
}
