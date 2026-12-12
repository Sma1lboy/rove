/**
 * Sugar for a `[process]` process: build trees with `Box`/`Text`/`Button`/`Menu`/`Input`,
 * show them with `mod.pane()`, and get each control's callback called when
 * someone uses it — in the TUI or the web, the host does not say which.
 * `mod.on()` subscribes to mod events. Callbacks stay in this process; only
 * the JSON tree crosses the wire (see `rove-daemon/mods/mod-host.ts` for
 * the line protocol).
 */

import type { Readable, Writable } from "node:stream"
import type { ModEventEnvelope, ModEventName } from "./contract.ts"
import type {
  ModBox,
  ModButton,
  ModInput,
  ModMenu,
  ModMenuItem,
  ModMenuOther,
  ModNode,
  ModSpace,
  ModText,
  ModTone,
} from "./mod-tree.ts"

/** A tree as the mod builds it: controls still carry their callbacks. */
export type ModElement = ModBoxElement | ModText | ModButtonElement | ModInputElement | ModMenuElement

export interface ModMenuElement extends ModMenu {
  readonly items: readonly (ModMenuItem & Pick<ModButtonElement, "onPress">)[]
  readonly other?: ModMenuOther & Pick<ModInputElement, "onSubmit">
}

export function Menu(props: Omit<ModMenuElement, "type">): ModMenuElement {
  return { type: "menu", ...props }
}

export interface ModBoxElement extends Omit<ModBox, "children"> {
  readonly children: readonly ModElement[]
}

export interface ModButtonElement extends ModButton {
  readonly onPress?: () => void | Promise<void>
}

export interface ModInputElement extends ModInput {
  /** Enter in the field, from any client. */
  readonly onSubmit?: (value: string) => void | Promise<void>
}

export interface BoxProps {
  readonly direction?: "row" | "column"
  readonly gap?: ModSpace
  readonly padding?: ModSpace
  readonly border?: boolean
  readonly grow?: boolean
  readonly tint?: boolean
  readonly children?: readonly ModElement[]
}

export function Box(props: BoxProps): ModBoxElement {
  const { children = [], ...rest } = props
  return { type: "box", ...rest, children }
}

export function Text(props: Omit<ModText, "type"> | string): ModText {
  return typeof props === "string" ? { type: "text", text: props } : { type: "text", ...props }
}

export function Button(props: Omit<ModButtonElement, "type">): ModButtonElement {
  return { type: "button", ...props }
}

export function Input(props: Omit<ModInputElement, "type">): ModInputElement {
  return { type: "input", ...props }
}

export interface Mod {
  /** Open or redraw one pane. Call it again whenever your state changes. */
  pane(id: string, title: string, tree: ModElement): void
  close(id: string): void
  /** Run `handler` on each mod event of this name (same envelopes as `[[events]]` hooks). */
  on(event: ModEventName, handler: (envelope: ModEventEnvelope) => void | Promise<void>): void
}

export interface RunModOptions {
  readonly input?: Readable
  readonly output?: Writable
  /** Where a throwing callback is reported; the default is stderr (your mod log). */
  readonly onError?: (err: unknown) => void
}

type Handler = (value: string) => void | Promise<void>

/** Split callbacks out of a tree, leaving the JSON a host validates. */
function strip(el: ModElement, handlers: Map<string, Handler>): ModNode {
  if (el.type === "menu") {
    const { items, other, ...menu } = el
    const rows = items.map(({ onPress, ...item }) => {
      if (onPress && !item.disabled) handlers.set(item.key, () => onPress())
      return item
    })
    if (!other) return { ...menu, items: rows }
    const { onSubmit, ...field } = other
    if (onSubmit) handlers.set(field.key, onSubmit)
    return { ...menu, items: rows, other: field }
  }
  if (el.type === "button") {
    const { onPress, ...node } = el
    if (onPress) handlers.set(el.key, () => onPress())
    return node
  }
  if (el.type === "input") {
    const { onSubmit, ...node } = el
    if (onSubmit) handlers.set(el.key, onSubmit)
    return node
  }
  if (el.type === "box") return { ...el, children: el.children.map((child) => strip(child, handlers)) }
  return el
}

export function runMod(opts: RunModOptions = {}): Mod {
  const input = opts.input ?? process.stdin
  const output = opts.output ?? process.stdout
  const onError = opts.onError ?? ((err: unknown) => console.error(err))
  const controls = new Map<string, Map<string, Handler>>()
  const listeners = new Map<string, ((envelope: ModEventEnvelope) => void | Promise<void>)[]>()
  const send = (msg: Record<string, unknown>): void => {
    output.write(`${JSON.stringify(msg)}\n`)
  }
  const run = (fn: () => void | Promise<void>): void => {
    try {
      Promise.resolve(fn()).catch(onError)
    } catch (err) {
      onError(err)
    }
  }

  let buf = ""
  input.on("data", (chunk: Buffer | string) => {
    buf += chunk.toString()
    let nl = buf.indexOf("\n")
    while (nl >= 0) {
      const line = buf.slice(0, nl)
      buf = buf.slice(nl + 1)
      nl = buf.indexOf("\n")
      let msg: { type?: unknown; pane?: unknown; key?: unknown; value?: unknown; event?: unknown }
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (msg.type === "event") {
        const envelope = msg.event as ModEventEnvelope | undefined
        for (const listener of listeners.get(envelope?.event ?? "") ?? [])
          run(() => listener(envelope as ModEventEnvelope))
        continue
      }
      if (typeof msg.pane !== "string" || typeof msg.key !== "string") continue
      const handler = controls.get(msg.pane)?.get(msg.key)
      if (!handler) continue
      if (msg.type === "press") run(() => handler(""))
      else if (msg.type === "submit" && typeof msg.value === "string") run(() => handler(msg.value as string))
    }
  })

  return {
    pane(id, title, tree) {
      const map = new Map<string, Handler>()
      const node = strip(tree, map)
      controls.set(id, map)
      send({ type: "pane", id, title, tree: node })
    },
    close(id) {
      controls.delete(id)
      send({ type: "close", id })
    },
    on(event, handler) {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
      send({ type: "subscribe", events: [...listeners.keys()] })
    },
  }
}
