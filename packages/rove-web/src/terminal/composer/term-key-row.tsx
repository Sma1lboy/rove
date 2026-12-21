import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { useEffect, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { HideKeyboardKey } from "../../ui/phone/phone.tsx"
import { TERM_KEY_ROW, termKey } from "../../ui/shell/shell.ts"
import type { TermHandle } from "../term-contract.ts"
import { type TermKey, keyPages } from "../term-keys.ts"

const KEY_NAMES: Readonly<Record<string, string>> = {
  up: "layout.termKeyUp",
  down: "layout.termKeyDown",
  left: "layout.termKeyLeft",
  right: "layout.termKeyRight",
  interrupt: "layout.termKeyInterrupt",
  enter: "layout.termKeyEnter",
}

export function TermKeyRow({ to, atMenu }: { to: TermHandle | ((data: string) => void); atMenu: boolean }) {
  useLocale()
  const handle = typeof to === "function" ? null : to
  const [ctrl, setCtrl] = useState(false)
  const [more, setMore] = useState(false)
  useEffect(() => {
    handle?.armCtrl(ctrl ? () => setCtrl(false) : null)
  }, [handle, ctrl])
  useEffect(() => () => handle?.armCtrl(null), [handle])
  const send = (k: TermKey) =>
    typeof to === "function"
      ? to(k.bytes(false))
      : to.term.input(k.bytes(to.term.modes.applicationCursorKeysMode), true)
  const key = (k: TermKey) => (
    <button
      key={k.id}
      type="button"
      className={termKey("off")}
      aria-label={KEY_NAMES[k.id] ? t(KEY_NAMES[k.id]) : undefined}
      onClick={() => {
        setCtrl(false)
        send(k)
      }}
    >
      {k.cap}
    </button>
  )
  const pages = keyPages(atMenu)
  return (
    <div
      className={`mono ${TERM_KEY_ROW}`}
      role="toolbar"
      aria-label={t("layout.termKeys")}
      onPointerDown={(e) => e.preventDefault()}
    >
      {more && handle && (
        <button
          type="button"
          className={termKey(ctrl ? "on" : "off")}
          aria-pressed={ctrl}
          onClick={() => setCtrl(!ctrl)}
        >
          ctrl
        </button>
      )}
      {(more ? pages.rest : pages.first).map(key)}
      <button
        type="button"
        className={termKey(ctrl && !more ? "hint" : "off")}
        aria-expanded={more}
        aria-label={t("layout.termKeyMore")}
        onClick={() => setMore(!more)}
      >
        <Mark is="more" />
      </button>
      <HideKeyboardKey label={t("layout.termKeyHideKeyboard")} />
    </div>
  )
}
