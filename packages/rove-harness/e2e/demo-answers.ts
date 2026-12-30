export function answerFromStart(answers: Readonly<Record<string, unknown>>): void {
  let demo: { put: (op: string, value: unknown) => void } | undefined
  Object.defineProperty(window, "__roveDemo", {
    configurable: true,
    get: () => demo,
    set: (next) => {
      demo = next
      for (const [op, value] of Object.entries(answers)) next.put(op, value)
    },
  })
}
