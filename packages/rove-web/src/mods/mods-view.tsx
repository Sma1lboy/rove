import { en as modsEn, zh as modsZh } from "@sma1lboy/rove-core/i18n/messages/mods.ts"
import {
  type ModControlRef,
  type ModNode,
  type ModPaneView,
  modControls,
  moveModCursor,
  resolveModCursor,
  sameModControl,
} from "@sma1lboy/rove-core/lib/pure/mods-core.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { MENU } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { type ReactNode, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ChipPopover, ChoiceMenu } from "../new-session/new-session-menus.tsx"
import { modPane } from "../rail/phone-rows.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { modFocus, page, toast } from "../ui.ts"
import {
  MODS_PAGE,
  MOD_BUTTON_CURSOR,
  MOD_FIELD,
  MOD_FIELD_INPUT,
  MOD_PANE,
  MOD_PANE_TITLE,
  modPageBoxClass,
  modPageTextClass,
} from "../ui/pages/mods.ts"

import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"

import { ModsManager } from "./mods-manager.tsx"
import { usePageFocus, usePageKeys } from "./pages-kit.ts"

const SPACE_PX = [0, 10, 14, 20] as const

function controlId(ref: ModControlRef): string {
  return `mod-${ref.kind}:${ref.mod}/${ref.pane}/${ref.key}`
}

interface TreeProps {
  readonly node: ModNode
  readonly pane: ModPaneView
  readonly cursor: ModControlRef | null
  readonly moved: boolean
  readonly onPress: (ref: ModControlRef) => void
  readonly onSubmit: (ref: ModControlRef, value: string) => Promise<boolean>
  readonly onFocus: (ref: ModControlRef) => void
}

function ModField(props: {
  readonly id: string
  readonly autoFocus?: boolean
  readonly placeholder?: string
  readonly value?: string
  readonly onFocus: () => void
  readonly onSubmit: (value: string) => Promise<boolean>
  readonly onSaved?: () => void
}) {
  const [draft, setDraft] = useState(props.value ?? "")
  const latest = useRef(draft)
  const update = (next: string): void => {
    latest.current = next
    setDraft(next)
  }
  return (
    <form
      className={MOD_FIELD}
      onSubmit={(e) => {
        e.preventDefault()
        const sent = latest.current
        void props.onSubmit(sent).then((ok) => {
          if (!ok || latest.current !== sent) return
          update(props.value ?? "")
          props.onSaved?.()
        })
      }}
    >
      <input
        id={props.id}
        ref={props.autoFocus ? (el) => el?.focus() : undefined}
        className={`${INPUT} ${MOD_FIELD_INPUT}`}
        spellCheck={false}
        value={draft}
        placeholder={props.placeholder}
        onFocus={props.onFocus}
        onChange={(e) => update(e.target.value)}
      />
    </form>
  )
}

function ModPicker({ node, ...props }: TreeProps & { node: Extract<ModNode, { type: "menu" }> }) {
  const [editing, setEditing] = useState(false)
  const ref = { kind: "menu" as const, mod: props.pane.plugin, pane: props.pane.id, key: node.key }
  const other = node.other
  const checked = node.items.filter((item) => item.checked).map((item) => item.key)
  const options = node.items.map((item) => ({
    id: item.key,
    label: item.label,
    disabled: item.disabled,
    dim: item.disabled,
  }))
  return (
    <ChipPopover
      action={{
        id: controlId(ref),
        onFocus: () => props.onFocus(ref),
        className: props.moved && sameModControl(ref, props.cursor) ? MOD_BUTTON_CURSOR : undefined,
      }}
      field={controlId(ref)}
      title={node.label}
      label={
        <>
          <span className="truncate">{node.label}</span>
          <Mark is="down" />
        </>
      }
      sans
      onOpen={() => setEditing(false)}
    >
      {(close) =>
        editing && other ? (
          <div className={MENU}>
            <ModField
              autoFocus
              id={controlId({ ...ref, kind: "input", key: other.key })}
              placeholder={other.placeholder ?? other.label}
              onFocus={() => props.onFocus(ref)}
              onSubmit={(value) => props.onSubmit({ ...ref, kind: "input", key: other.key }, value)}
              onSaved={() => flushSync(close)}
            />
          </div>
        ) : (
          <ChoiceMenu
            heading={node.label}
            options={other ? [...options, { id: other.key, label: other.label, pinned: true }] : options}
            value={checked[0] ?? ""}
            values={checked}
            onPick={(key) => {
              if (key === other?.key) return setEditing(true)
              close()
              props.onPress({ ...ref, kind: "button", key })
            }}
          />
        )
      }
    </ChipPopover>
  )
}

function ModTree(props: TreeProps): ReactNode {
  const { node } = props
  if (node.type === "text") {
    return (
      <span
        className={modPageTextClass({
          tone: node.tone,
          bold: node.bold === true,
          small: node.small === true,
          chip: node.chip === true,
        })}
      >
        {node.text}
      </span>
    )
  }
  if (node.type === "menu") return <ModPicker key={node.key} {...props} node={node} />
  if (node.type === "input") {
    const ref = { kind: "input" as const, mod: props.pane.plugin, pane: props.pane.id, key: node.key }
    return (
      <ModField
        key={node.value ?? ""}
        id={controlId(ref)}
        placeholder={node.placeholder}
        value={node.value}
        onFocus={() => props.onFocus(ref)}
        onSubmit={(value) => props.onSubmit(ref, value)}
      />
    )
  }
  if (node.type === "button") {
    const ref = { kind: "button" as const, mod: props.pane.plugin, pane: props.pane.id, key: node.key }
    return (
      <Button
        tone={node.tone === "error" ? "dangerQuiet" : "neutral"}
        id={controlId(ref)}
        className={props.moved && sameModControl(ref, props.cursor) ? MOD_BUTTON_CURSOR : undefined}
        onFocus={() => props.onFocus(ref)}
        onClick={() => props.onPress(ref)}
      >
        {node.label}
      </Button>
    )
  }
  return (
    <div
      className={modPageBoxClass({
        row: node.direction === "row",
        framed: node.border === true,
        grow: node.grow === true,
        tint: node.tint === true,
      })}
      style={{
        flexDirection: node.direction ?? "column",
        gap: SPACE_PX[node.gap ?? 0],
        padding: SPACE_PX[node.padding ?? 0],
      }}
    >
      {node.children.map((child, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <ModTree key={i} {...props} node={child} />
      ))}
    </div>
  )
}

export function ModsView({ model }: { model: AppModel }) {
  const phone = useNarrow()
  const focus = useStore(modFocus)
  const all = useStore(model.mods)
  const open = phone ? all : all.filter((pane) => pane.plugin === focus)
  const only = useStore(modPane)
  if (open.length === 0 || (phone && only === null)) return <ModsManager model={model} />
  return <ModPanes model={model} open={open} phone={phone} />
}

function ModPanes({ model, open, phone }: { model: AppModel; open: readonly ModPaneView[]; phone: boolean }) {
  const copy = useLocale() === "zh" ? modsZh : modsEn
  const only = useStore(modPane)
  const picked = phone ? open.filter((pane) => `${pane.plugin}/${pane.id}` === only) : []
  const panes = picked.length > 0 ? picked : open
  const controls = modControls(panes)
  const [rawCursor, setCursor] = useState<ModControlRef | null>(null)
  const cursor = resolveModCursor(controls, rawCursor)
  const root = usePageFocus()
  const pressing = useRef(false)

  const send = (
    ref: ModControlRef,
    op: "mod.press" | "mod.submit",
    extra: Record<string, unknown> = {},
  ): Promise<boolean> => {
    if (controls.some((control) => sameModControl(control, ref))) setCursor(ref)
    if (pressing.current) return Promise.resolve(false)
    pressing.current = true
    return model.client
      .request(op, { plugin: ref.mod, pane: ref.pane, key: ref.key, ...extra })
      .then(() => true)
      .catch((err: unknown) => {
        toast(err instanceof Error ? err.message : String(err), "error")
        return false
      })
      .finally(() => {
        pressing.current = false
      })
  }
  const press = (ref: ModControlRef): void => {
    /* act-ok: 3 control press is guarded and reports pressing */
    void send(ref, "mod.press")
  }
  /* act-ok: 3 control submit is guarded and reports pressing */
  const submit = (ref: ModControlRef, value: string): Promise<boolean> => send(ref, "mod.submit", { value })

  const move = (delta: -1 | 1): void => {
    const next = moveModCursor(controls, cursor, delta)
    setCursor(next)
    if (next) document.getElementById(controlId(next))?.focus()
  }

  usePageKeys((e) => {
    if (e.target instanceof HTMLElement && e.target.closest('[role="menu"], [role="listbox"]')) return false
    if (e.ctrlKey) {
      if (e.key !== "c") return false
      page.set(null)
      return true
    }
    switch (e.key) {
      case "Escape":
      case "q":
        page.set(null)
        return true
      case "ArrowDown":
        move(1)
        return true
      case "ArrowUp":
        move(-1)
        return true
      case "Enter":
        if (e.target instanceof HTMLButtonElement) return false
        if (cursor?.kind === "menu") document.getElementById(controlId(cursor))?.click()
        if (cursor?.kind === "button") press(cursor)
        return true
      default:
        return false
    }
  })

  const body =
    panes.length === 0 ? (
      <PageEmpty>{copy.empty}</PageEmpty>
    ) : (
      panes.map((pane) => (
        <section className={MOD_PANE} key={`${pane.plugin}/${pane.id}`}>
          {picked.length === 0 && panes.length > 1 && <header className={MOD_PANE_TITLE}>{pane.title}</header>}
          <ModTree
            node={pane.tree}
            pane={pane}
            cursor={cursor}
            moved={rawCursor !== null}
            onPress={press}
            onSubmit={submit}
            onFocus={setCursor}
          />
        </section>
      ))
    )
  return (
    <Page
      title={phone ? (picked[0]?.title ?? copy.title) : (open[0]?.name ?? copy.title)}
      note={phone ? picked[0]?.plugin : undefined}
      rootRef={root}
    >
      {phone ? body : <div className={MODS_PAGE}>{body}</div>}
    </Page>
  )
}
