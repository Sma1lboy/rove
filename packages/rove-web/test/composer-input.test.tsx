import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { composerTakesFocus, focusAfterText, typingGoesToComposer } from "../src/keys/esc-interrupt.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { composing } from "../src/terminal/composer/ime.ts"
import { TermComposer } from "../src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, leftAfterSend, restoreDrafts, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { pastesFiles } from "../src/transcript/attachments.tsx"
import { usePromptField } from "../src/transcript/prompt-field.ts"

const before = globalThis.sessionStorage
const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
  })
  restoreDrafts()
})
afterAll(() => void Object.assign(globalThis, { sessionStorage: before }))

const press = (key: string, more: Partial<Parameters<typeof typingGoesToComposer>[0]> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  defaultPrevented: false,
  ...more,
})

describe("Enter while an input method is composing", () => {
  test("Safari's confirming Enter (keyCode 229, isComposing already false) does not send", () => {
    let sent = 0
    const field = usePromptField({ onChange: () => {}, onEnter: () => sent++ })
    const enter = (keyCode: number, isComposing: boolean) =>
      field.onKeyDown({
        key: "Enter",
        keyCode,
        shiftKey: false,
        nativeEvent: { isComposing },
        currentTarget: { value: "", selectionStart: 0, selectionEnd: 0 },
        preventDefault: () => {},
      } as never)
    enter(229, false)
    enter(13, true)
    expect(sent).toBe(0)
    enter(13, false)
    expect(sent).toBe(1)
    expect(composing({ keyCode: 229, nativeEvent: { isComposing: false } })).toBe(true)
  })
})

describe("Enter in a Markdown list or code block", () => {
  const box = (text: string) => {
    const at = text.indexOf("|")
    const value = text.replace("|", "")
    const el = {
      value,
      selectionStart: at,
      selectionEnd: at,
      setRangeText(insert: string, from: number, to: number) {
        el.value = el.value.slice(0, from) + insert + el.value.slice(to)
        el.selectionStart = el.selectionEnd = from + insert.length
      },
    }
    return el
  }
  const type = (text: string, shiftKey: boolean) => {
    let sent = 0
    let seen: string | null = null
    const el = box(text)
    const field = usePromptField({
      onChange: (next) => {
        seen = next
      },
      onEnter: () => sent++,
    })
    let kept = true
    field.onKeyDown({
      key: "Enter",
      keyCode: 13,
      shiftKey,
      ctrlKey: false,
      metaKey: false,
      nativeEvent: { isComposing: false },
      currentTarget: el,
      preventDefault: () => {
        kept = false
      },
    } as never)
    const shown = seen === null ? null : `${el.value.slice(0, el.selectionStart)}|${el.value.slice(el.selectionStart)}`
    return { sent, shown, browserNewline: kept && sent === 0 && seen === null }
  }

  test("a new line in a list starts the next item, numbered and unticked", () => {
    expect(type("- first|", true).shown).toBe("- first\n- |")
    expect(type("  * nested|", true).shown).toBe("  * nested\n  * |")
    expect(type("1. one\n2. two|", true).shown).toBe("1. one\n2. two\n3. |")
    expect(type("- [x] done|", true).shown).toBe("- [x] done\n- [ ] |")
    expect(type("- split| here", true).shown).toBe("- split\n- | here")
  })
  test("a new line on an empty item ends the list instead", () => {
    expect(type("- first\n- |", true).shown).toBe("- first\n|")
    expect(type("1. one\n2. |", true).shown).toBe("1. one\n|")
  })
  test("plain text keeps the browser's own new line, and Enter still sends", () => {
    expect(type("hello|", true).browserNewline).toBe(true)
    expect(type("- first|", false).sent).toBe(1)
  })
  test("Enter inside an open code block adds a line instead of sending, and sends again once it closes", () => {
    expect(type("look:\n```ts\nconst a = 1|", false).browserNewline).toBe(true)
    expect(type("```\n- not a list|", true).browserNewline).toBe(true)
    expect(type("```ts|", false).browserNewline).toBe(true)
    expect(type("```ts\nx\n```|", false).sent).toBe(1)
  })
})

describe("where typing goes on a chat page", () => {
  test("a chat that opens takes the caret from the session list, but not from a field, a terminal, a dialog or a touch screen", () => {
    const scene = { overlay: false, touch: false }
    expect(composerTakesFocus("pane", scene)).toBe(true)
    expect(composerTakesFocus("none", scene)).toBe(true)
    expect(composerTakesFocus("field", scene)).toBe(false)
    expect(composerTakesFocus("terminal", scene)).toBe(false)
    expect(composerTakesFocus("pane", { overlay: true, touch: false })).toBe(false)
    expect(composerTakesFocus("pane", { overlay: false, touch: true })).toBe(false)
  })
  test("a box that takes the caret with a draft in it puts the caret after the draft, and leaves a caret you placed", () => {
    const box = (at: number) => {
      const field = {
        value: "half a draft",
        selectionStart: at,
        selectionEnd: at,
        focused: false,
        focus() {
          field.focused = true
        },
        setSelectionRange(from: number, to: number) {
          Object.assign(field, { selectionStart: from, selectionEnd: to })
        },
      }
      focusAfterText(field)
      return field
    }
    expect(box(0)).toMatchObject({ focused: true, selectionStart: 12, selectionEnd: 12 })
    expect(box(4)).toMatchObject({ focused: true, selectionStart: 4, selectionEnd: 4 })
  })
  test("a letter typed with nothing focused goes to the message box; shortcuts and the session list keep theirs", () => {
    expect(typingGoesToComposer(press("h"), "none", false)).toBe(true)
    expect(typingGoesToComposer(press("你"), "none", false)).toBe(true)
    expect(typingGoesToComposer(press("j"), "pane", false)).toBe(false)
    expect(typingGoesToComposer(press("c", { metaKey: true }), "none", false)).toBe(false)
    expect(typingGoesToComposer(press("Escape"), "none", false)).toBe(false)
    expect(typingGoesToComposer(press(" "), "none", false)).toBe(false)
    expect(typingGoesToComposer(press("h"), "none", true)).toBe(false)
  })
})

describe("the chat message box while a message is on its way", () => {
  test("words typed after the sent ones stay in the box", () => {
    expect(leftAfterSend("hello and more", "hello")).toBe(" and more")
    expect(leftAfterSend("hello", "hello")).toBe("")
    expect(leftAfterSend("rewritten", "hello")).toBe("rewritten")
  })
})

describe("a draft survives leaving", () => {
  test("typed text is back after a page reload, per session, and a sent one is not", () => {
    const a = draftKey("T1", "tab-1")
    const b = draftKey("T2", "tab-1")
    setDraft(a, "half a thought")
    setDraft(b, "other session")
    setDraft(b, "")
    restoreDrafts()
    expect(getDraft(a)).toBe("half a thought")
    expect(getDraft(b)).toBe("")
  })
  test("pictures attached in a chat are back when you return to it, and only there", () => {
    const shot = { id: "1", name: "shot.png", size: 640, mime: "image/png", path: "/tmp/shot.png", kind: "image" }
    kept.set(`rove.web.attach.${draftKey("T-PICTURE", "tab-1")}`, JSON.stringify([shot]))
    const model = {
      tasks: createStore({ tasks: [{ id: "T-PICTURE" }], gates: [] }),
      remote: createStore([{ id: "T2", machine: { id: "mac", label: "mac" } }]),
      tabs: createStore({}),
      client: { on: () => () => {}, request: async () => ({}) },
    } as unknown as AppModel
    const chat = (taskId: string) =>
      renderToStaticMarkup(<TermComposer model={model} taskId={taskId} tabId="tab-1" inPackage={{}} chat />)
    expect(chat("T-PICTURE")).toContain("shot.png")
    expect(chat("T2")).toContain("textarea")
    expect(chat("T2")).not.toContain("shot.png")
  })
})

describe("pasting into the message box", () => {
  const image = [{ type: "image/png" }]
  test("a copy from a spreadsheet or document pastes its text, not the picture of it", () => {
    expect(pastesFiles(["text/plain", "text/html", "Files"], "A1\tB1", image)).toBe(false)
    expect(pastesFiles(["text/plain", "text/rtf", "Files"], "a paragraph", image)).toBe(false)
  })
  test("a screenshot, a copied image and a copied file still attach", () => {
    expect(pastesFiles(["Files"], "", image)).toBe(true)
    expect(pastesFiles(["text/html", "Files"], "", image)).toBe(true)
    expect(pastesFiles(["text/plain", "Files"], "shot.png", image)).toBe(true)
    expect(pastesFiles(["text/plain", "text/html", "Files"], "report", [{ type: "application/pdf" }])).toBe(true)
    expect(pastesFiles(["text/plain"], "just text", [])).toBe(false)
  })
})
