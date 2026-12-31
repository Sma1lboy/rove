import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { answerOnScreen, readQuestion } from "@sma1lboy/rove-core/engine/screen/answer-question.ts"
import captured from "rove-web/test/fixtures/claude-screens.json"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { QuestionScreen, drawn, inputBox, painted } from "./question-screen.ts"

const COLOUR = { header: "Colour", title: "Which colour?", options: ["Red", "Green", "Blue"] }
const PETS = { header: "Pets", title: "Which pets?", options: ["Cat", "Dog"], several: true as const }
const KEY = "t1::tab-1"

class Terminal {
  readonly typed: string[] = []
  offset = 1
  inputAt: number | undefined = 0
  looks = 0
  onLook: (look: number) => void = () => {}

  constructor(public shown: QuestionScreen | readonly string[]) {}

  show(screen: QuestionScreen | readonly string[]): void {
    this.shown = screen
    this.offset++
  }

  press(data: string): void {
    this.inputAt = Math.max(Date.now(), (this.inputAt ?? 0) + 1)
    if (this.shown instanceof QuestionScreen) this.shown.feed(data)
    this.offset++
  }

  readonly request = async <T>(name: string, payload?: unknown): Promise<T> => {
    if (name === "pty.peek") {
      const lines = this.shown instanceof QuestionScreen ? this.shown.lines() : this.shown
      const data = Buffer.from(drawn(lines)).toString("base64")
      const seen = { alive: true, offset: this.offset, inputAt: this.inputAt, cols: 120, rows: 60, data }
      this.onLook(++this.looks)
      return seen as T
    }
    const { data, offset, inputAt } = payload as { data: string; offset: number; inputAt: number }
    if (name !== "pty.writeIf") throw new Error(name)
    if (offset !== this.offset || inputAt !== this.inputAt) return { written: false } as T
    this.typed.push(data)
    this.press(data)
    return { written: true, inputAt: this.inputAt } as T
  }
}

const read = (terminal: Terminal) => readQuestion(terminal, KEY, "claude")
const answer = async (terminal: Terminal, options: string[], text?: string, id?: string) =>
  answerOnScreen(terminal, KEY, "claude", {
    id: id ?? (await read(terminal)).id,
    options,
    ...(text === undefined ? {} : { text }),
  })
const refuses = (call: Promise<unknown>, code: string) => expect(call).rejects.toMatchObject({ code })
const screen = (name: keyof typeof captured) => painted(captured[name] as never)

beforeEach(() => void vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(`${tmpdir()}/rove-question-`)))
afterEach(() => void vi.unstubAllEnvs())

describe("answering the question card of a session", () => {
  test("the options of a real card are read, without the row for own words", async () => {
    expect(await read(new Terminal(screen("question")))).toMatchObject({
      question: "Which colour?",
      options: [
        { key: "1", label: "Red", detail: "Warm, bold colour" },
        { key: "2", label: "Green" },
        { key: "3", label: "Blue" },
      ],
    })
    expect(await read(new Terminal(screen("question multi")))).toMatchObject({
      several: true,
      options: [{ label: "Cat" }, { label: "Dog" }],
    })
  })

  test("several questions are answered one after another, and the last step sends them", async () => {
    const card = new QuestionScreen([COLOUR, PETS])
    const terminal = new Terminal(card)
    const pets = await answer(terminal, ["2"])
    expect(pets.next).toMatchObject({ question: "Which pets?", several: true })
    const send = await answer(terminal, ["1", "2"], undefined, pets.next?.id)
    expect(send.next).toMatchObject({ options: [{ key: "1", label: "Submit answers" }] })
    expect(send.next?.options).toHaveLength(1)
    expect(await answer(terminal, ["1"], undefined, send.next?.id)).toEqual({})
    expect(card.answers).toEqual(["Green", "Cat + Dog"])
  })

  test("own words arrive as they are, with line breaks and whatever looks like a key or an option", async () => {
    const words = "Teal.\n2\n/clear\nq [B"
    const card = new QuestionScreen([COLOUR])
    const terminal = new Terminal(card)
    await answer(terminal, [], `${words.replaceAll("\n", "\r\n")}\n`)
    expect(card.answers).toEqual([words])
    expect(terminal.typed).toHaveLength(1)
    const pets = new QuestionScreen([PETS])
    await answer(new Terminal(pets), ["2"], "a parrot\nand a hen")
    expect(pets.answers).toEqual(["Dog + a parrot\nand a hen"])
  })

  test("what the card does not take is refused before anything is typed", async () => {
    const terminal = new Terminal(new QuestionScreen([COLOUR]))
    for (const [options, text] of [
      [["4"]],
      [["1", "2"]],
      [["1"], "and this"],
      [[], " \n"],
      [[], "a\x1b[B\r"],
      [[], "x\x1b[201~\r"],
      [[], "a\tb"],
      [[], "x".repeat(1701)],
    ] as const)
      await refuses(answer(terminal, [...options], text), "BAD_OPTION")
    const review = new Terminal(screen("question review"))
    await refuses(answer(review, ["2"]), "BAD_OPTION")
    await refuses(answer(review, ["1"]), "BAD_OPTION")
    expect([...terminal.typed, ...review.typed]).toEqual([])
  })

  test.each([
    "permission bash",
    "permission edit",
    "trust",
    "login",
    "plan",
    "model",
    "theme",
    "resume",
    "usage limit",
    "mcp server",
  ] as const)("%s is out of reach, whatever is given", async (name) => {
    const terminal = new Terminal(screen(name))
    await refuses(read(terminal), "NOT_A_QUESTION")
    for (const given of [{ options: ["1"] }, { options: [], text: "yes" }])
      await refuses(answerOnScreen(terminal, KEY, "claude", { id: "q-1", ...given }), "NOT_A_QUESTION")
    expect(terminal.typed).toEqual([])
  })

  test("a card that only looks like a question is out of reach", async () => {
    const lines = new QuestionScreen([COLOUR]).lines()
    const without = lines.filter((line) => !line.includes("Type something else"))
    const coloured = lines.map((line) => (line.startsWith("─") ? `\x1b[38;5;153m${line}\x1b[0m` : line))
    const command = lines.flatMap((line) =>
      line.includes("Which colour?") ? [line, "╌".repeat(50), "  rm -r x"] : [line],
    )
    for (const shown of [without, coloured, command])
      await refuses(read(new Terminal(shown)), "NOT_A_QUESTION")
    await refuses(readQuestion(new Terminal(lines), KEY, "bob" as never), "NO_QUESTION")
  })

  test.each([1, 2])("a permission prompt that takes the card's place after look %i gets no key", async (after) => {
    const terminal = new Terminal(new QuestionScreen([COLOUR]))
    const { id } = await read(terminal)
    terminal.onLook = (look) => {
      if (look === after + 1) terminal.show(screen("permission bash"))
    }
    await refuses(answerOnScreen(terminal, KEY, "claude", { id, options: ["1"] }), "NOT_A_QUESTION")
    expect(terminal.typed).toEqual([])
  })

  test("a question that changed or was answered meanwhile takes nothing", async () => {
    const terminal = new Terminal(new QuestionScreen([COLOUR]))
    const { id } = await read(terminal)
    terminal.show(new QuestionScreen([PETS]))
    await refuses(answer(terminal, ["1"], undefined, id), "QUESTION_CHANGED")
    terminal.show(inputBox)
    await refuses(answer(terminal, ["1"], undefined, id), "NO_QUESTION")
    expect(terminal.typed).toEqual([])
  })

  test("a person answering at the same moment wins, even while the screen still shows the old card", async () => {
    const card = new QuestionScreen([COLOUR, PETS])
    const terminal = new Terminal(card)
    const { id } = await read(terminal)
    terminal.inputAt = Date.now()
    terminal.onLook = (look) => {
      if (look === 5) terminal.press("\r")
    }
    await refuses(answer(terminal, ["2"], undefined, id), "QUESTION_CHANGED")
    expect(card.answers).toEqual(["Red"])
    expect(terminal.typed).toEqual([])
  })

  test("of two answers given at once, one arrives", async () => {
    const card = new QuestionScreen([COLOUR, PETS])
    const terminal = new Terminal(card)
    const { id } = await read(terminal)
    const both = await Promise.allSettled([
      answer(terminal, ["2"], undefined, id),
      answer(terminal, ["3"], undefined, id),
    ])
    expect(both.map((one) => one.status).sort()).toEqual(["fulfilled", "rejected"])
    expect(card.answers).toHaveLength(1)
  })

  test("a terminal host too old to guard the write is not typed into", async () => {
    const terminal = new Terminal(new QuestionScreen([COLOUR]))
    terminal.inputAt = undefined
    await refuses(answer(terminal, ["1"]), "UNSUPPORTED")
    expect(terminal.typed).toEqual([])
  })
})
