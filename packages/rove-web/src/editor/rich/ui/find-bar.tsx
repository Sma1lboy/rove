import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { Editor } from "@tiptap/core"
import { useEffect, useState } from "react"
import { t } from "../../../i18n/index.ts"
import { FIND_HIT } from "../../../ui/controls/editor.ts"
import { RICH_COUNT, RICH_FIND } from "../../../ui/controls/rich-text.ts"
import { ToolbarSearch } from "../../../ui/controls/toolbar-search.tsx"
import { endFind, find, findStep, foundIn } from "../plugins/find.ts"
import { useTextEscape } from "./text-escape.ts"

export function FindBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const [found, setFound] = useState(() => foundIn(editor))
  useEffect(() => {
    const read = () => setFound(foundIn(editor))
    editor.on("transaction", read)
    return () => void editor.off("transaction", read)
  }, [editor])
  const close = () => {
    endFind(editor)
    onClose()
  }
  useTextEscape(editor, "find", () => {
    endFind(editor, false)
    onClose()
  })
  const { hits, at } = found
  return (
    <search
      className={RICH_FIND}
      data-align-controls=""
      data-rich-find=""
      onMouseDown={(e) => {
        if (e.target instanceof Element && e.target.closest("button")) e.preventDefault()
      }}
      onKeyDownCapture={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing || e.keyCode === 229) return
        close()
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <ToolbarSearch
        className="min-w-0 flex-1"
        label={t("rich.find")}
        placeholder={t("rich.findHint")}
        value={query}
        autoFocus
        onChange={(next) => {
          setQuery(next)
          find(editor, next)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key !== "Enter") return
          findStep(editor, e.shiftKey ? -1 : 1)
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      <output className={RICH_COUNT}>
        {query && (hits.length ? t("rich.count", { at: at + 1, all: hits.length }) : t("rich.none"))}
      </output>
      <Button
        variant="icon"
        className={FIND_HIT}
        aria-label={t("rich.previous")}
        title={t("rich.previous")}
        disabled={hits.length === 0}
        onClick={() => findStep(editor, -1)}
      >
        <Icon name="chevron-up" />
      </Button>
      <Button
        variant="icon"
        className={FIND_HIT}
        aria-label={t("rich.next")}
        title={t("rich.next")}
        disabled={hits.length === 0}
        onClick={() => findStep(editor, 1)}
      >
        <Icon name="chevron-down" />
      </Button>
      <Button
        variant="icon"
        className={FIND_HIT}
        aria-label={t("dialog.close")}
        title={t("dialog.close")}
        onClick={close}
      >
        <Icon name="close" />
      </Button>
    </search>
  )
}
