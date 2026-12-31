import { askLabel } from "../ui/chat/ask-label.ts"

export function shellCommandsInCodexExecScript(code: string): string | null {
  if (!/\btools\.\w+\(/.test(code)) return null
  const quoted = [
    ...code.matchAll(
      /\btools\.\w+\(\{[^"'`{}]*?\bcmd\s*:\s*("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`)/g,
    ),
  ].map(([, cmd = '""']) => {
    try {
      return String(JSON.parse(cmd))
    } catch {
      return cmd.slice(1, -1).replace(/\\([\s\S])/g, (_, char: string) => (char === "n" ? "\n" : char))
    }
  })
  return quoted.length > 0
    ? quoted.join("\n")
    : [...new Set([...code.matchAll(/\btools\.(\w+)\(/g)].map(([, name = ""]) => name))].join(", ")
}

export function askedAnswers(output: string | undefined): string[] {
  return output
    ? [...output.matchAll(/"(?:[^"\\]|\\.)*"="((?:[^"\\]|\\.)*)"/g)].map(([, answer = ""]) => askLabel(answer).text)
    : []
}

export type AskLeft = "said" | "held" | "skipped" | "approvalHeld"

const ASK_LEFT: readonly (readonly [AskLeft, RegExp])[] = [
  ["said", /replied in their own words instead of picking an option/],
  ["held", /has not answered yet and sent a message instead/],
  ["approvalHeld", /has not decided yet and sent a message instead/],
  ["skipped", /The user dismissed the question/],
]

export function askLeft(output: string | undefined): { kind: AskLeft; picked: ReadonlyMap<string, string> } | null {
  const kind = output ? ASK_LEFT.find(([, said]) => said.test(output))?.[0] : undefined
  if (!kind || !output) return null
  const given = output.split("\nAlready answered:\n")[1] ?? ""
  const picked = new Map(
    given.split("\n").flatMap((line): [string, string][] => {
      const at = line.lastIndexOf(" → ")
      return line.startsWith("- ") && at > 2 ? [[line.slice(2, at), askLabel(line.slice(at + 3)).text]] : []
    }),
  )
  return { kind, picked }
}

export const isAsk = (input: unknown, output: string | undefined, failed: boolean): boolean =>
  Array.isArray((input as { questions?: unknown } | null)?.questions) || (!failed && askedAnswers(output).length > 0)
