export interface CardQuestion {
  readonly header: string
  readonly title: string
  readonly options: readonly string[]
  readonly several?: true
}

const paint = (color: number, text: string): string => `\x1b[38;5;${color}m${text}\x1b[0m`
const bold = (text: string): string => `\x1b[1m${text}\x1b[0m`
const RULE = "─".repeat(50)
const KEYS = new RegExp("\x1b\\[200~([\\s\\S]*?)\x1b\\[201~|(\x1b\\[[ABCD]|[\\s\\S])", "g")

export const inputBox = ["⏺ Thanks.", "", RULE, "❯ ", RULE, "  ? for shortcuts"]

export const drawn = (lines: readonly string[]): string => `\x1b[H\x1b[2J${lines.join("\r\n")}`

export const painted = (rows: readonly (readonly (readonly string[])[])[]): string[] =>
  rows.map((row) =>
    row
      .map(([text = "", fg, , style]) => {
        const rgb = fg
          ?.match(/^#(..)(..)(..)$/)
          ?.slice(1)
          .map((part) => Number.parseInt(part, 16))
        const color = rgb ? `\x1b[38;2;${rgb.join(";")}m` : fg ? `\x1b[38;5;${fg.slice(1)}m` : ""
        return `${color}${style === "b" ? "\x1b[1m" : ""}${text}\x1b[0m`
      })
      .join(""),
  )

export class QuestionScreen {
  at = 0
  cursor = 0
  over = false
  readonly answers: string[] = []
  private readonly ticks = new Set<string>()
  private words = ""

  constructor(readonly questions: readonly CardQuestion[]) {}

  private get question(): CardQuestion | undefined {
    return this.questions[this.at]
  }

  feed(data: string): void {
    for (const [, paste, key] of data.matchAll(KEYS)) {
      if (this.over) return
      const rows = this.question ? this.question.options.length + (this.question.several ? 2 : 1) : 2
      if (paste !== undefined) {
        if (this.cursor === this.question?.options.length) this.words = paste
      } else if (key === "\x1b[B") this.cursor = Math.min(this.cursor + 1, rows - 1)
      else if (key === "\x1b[A") this.cursor = Math.max(this.cursor - 1, 0)
      else if (key === "\r") this.enter()
    }
  }

  private enter(): void {
    const { question } = this
    if (!question) {
      this.over = true
      if (this.cursor === 1) this.answers.length = 0
      return
    }
    const option = question.options[this.cursor]
    const own = this.cursor === question.options.length
    if (own && !this.words) return
    if (!question.several) this.next(option ?? this.words)
    else if (option && !this.ticks.delete(option)) this.ticks.add(option)
    else if (option) return
    else if (own) this.cursor++
    else this.next([...this.ticks, this.words].filter(Boolean).join(" + "))
  }

  private next(answer: string): void {
    this.answers.push(answer)
    this.at++
    this.cursor = 0
    this.words = ""
    this.ticks.clear()
    this.over = this.questions.length === 1 && !this.questions[0]?.several
  }

  lines(): string[] {
    if (this.over) return inputBox
    const tabs = [...this.questions.map((one) => one.header), "Submit"]
      .map((label, i) => (i === this.at ? bold(` ${label} `) : ` ${label} `))
      .join(" ")
    const { question } = this
    const row = (i: number, text: string) =>
      i === this.cursor ? `  ${paint(153, "❯")} ${text.replace(/(\S+)$/, paint(153, "$1"))}` : `    ${text}`
    const body = question
      ? [
          `  ${question.title}`,
          "",
          ...question.options.map((label, i) =>
            row(
              i,
              `${paint(248, `${i + 1}.`)} ${question.several ? `[${this.ticks.has(label) ? "✔" : " "}] ` : ""}${label}`,
            ),
          ),
          row(
            question.options.length,
            `${paint(248, `${question.options.length + 1}.`)} ${question.several ? `[${this.words ? "✔" : " "}] ` : ""}${this.words.split("\n")[0] || paint(248, "Type something else")}`,
          ),
          ...(question.several
            ? [
                this.cursor === question.options.length + 1
                  ? `  ${paint(153, "❯")}    ${paint(153, "Next")}`
                  : `       ${bold("Next")}`,
              ]
            : []),
        ]
      : [
          ...this.questions.map((one, i) => `  ${bold(`${one.header}:`)}  ${this.answers[i]?.split("\n")[0]}`),
          "",
          row(0, `${paint(248, "1.")} Submit answers`),
          row(1, `${paint(248, "2.")} Cancel`),
        ]
    return [RULE, `  ${bold("Ask")} ${tabs}`, "", ...body, "", `  ${paint(248, "enter to select · esc to cancel")}`]
  }
}
