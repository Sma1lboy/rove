import { type VirtualElement, computePosition, flip, offset, shift } from "@floating-ui/dom"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import type { Editor } from "@tiptap/core"
import { type RefObject, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from "react"
import { t } from "../../../i18n/index.ts"
import { RICH_SLASH } from "../../../ui/controls/rich-text.ts"
import { BLOCKS, BLOCK_WORDS, type Block, setBlock } from "../blocks.ts"
import { type Slash, type SlashKeys, closeSlash, slashIn } from "../plugins/slash.ts"

const matching = (query: string): Block[] => {
  const want = query.toLowerCase()
  return BLOCKS.filter((block) => `${t(`rich.blocks.${block}`)} ${BLOCK_WORDS[block]}`.toLowerCase().includes(want))
}

export function SlashMenu({ editor, keys }: { editor: Editor; keys: RefObject<SlashKeys | null> }) {
  const [slash, setSlash] = useState<Slash | null>(null)
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const blocks = slash ? matching(slash.query) : []
  const shown = blocks.length > 0

  useEffect(() => {
    const read = () => setSlash((now) => (editor.view.composing ? now : slashIn(editor)))
    const away = () => closeSlash(editor)
    const { dom } = editor.view
    const settle = () => setTimeout(() => !editor.isDestroyed && read(), 60)
    editor.on("transaction", read)
    editor.on("blur", away)
    dom.addEventListener("compositionend", settle)
    return () => {
      editor.off("transaction", read)
      editor.off("blur", away)
      dom.removeEventListener("compositionend", settle)
    }
  }, [editor])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new query starts from its first match
  useEffect(() => setAt(0), [slash?.query])

  const pick = (block: Block) => {
    const now = slashIn(editor)
    if (!now) return
    editor.chain().focus().deleteRange({ from: now.from, to: now.to }).run()
    setBlock(editor, block)
  }
  useImperativeHandle(keys, () => ({
    shown: () => matching(slashIn(editor)?.query ?? "").length > 0,
    move: (step) => setAt((now) => (blocks.length ? (now + step + blocks.length) % blocks.length : 0)),
    pick: () => {
      const now = slashIn(editor)
      const block = now?.query === slash?.query ? blocks[at] : now && matching(now.query)[0]
      if (block) pick(block)
      return !!block
    },
  }))

  useLayoutEffect(() => {
    const el = box.current
    if (!el || !slash) return
    const caret: VirtualElement = {
      contextElement: editor.view.dom,
      getBoundingClientRect: () => {
        const { left, top, bottom } = editor.view.coordsAtPos(slash.from)
        return new DOMRect(left, top, 0, bottom - top)
      },
    }
    void computePosition(caret, el, {
      strategy: "fixed",
      placement: "bottom-start",
      middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
    }).then(({ x, y }) => {
      el.style.left = `${Math.round(x)}px`
      el.style.top = `${Math.round(y)}px`
    })
  }, [editor, slash])

  useEffect(() => {
    const { dom } = editor.view
    if (!shown) return
    dom.setAttribute("aria-activedescendant", `${id}-${at}`)
    document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: "nearest" })
    return () => dom.removeAttribute("aria-activedescendant")
  }, [editor, id, at, shown])

  if (!shown) return null
  return (
    <div ref={box} className={RICH_SLASH} role="menu" tabIndex={-1} aria-label={t("rich.insert")} data-slash-menu="">
      {blocks.map((block, i) => (
        <Button
          variant="row"
          key={block}
          id={`${id}-${i}`}
          role="menuitemradio"
          aria-checked={i === at}
          tabIndex={-1}
          className={`${rowClass({ cursor: i === at })} flex-none`}
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => setAt(i)}
          onClick={() => pick(block)}
        >
          {t(`rich.blocks.${block}`)}
        </Button>
      ))}
    </div>
  )
}
