const STALE_PROMPT_MS = 600_000
const DEFAULT_TIMEOUT_MS = 120_000

export interface Prompt {
  readonly promptId: string
  readonly title: string
  readonly placeholder?: string
  readonly initial?: string
  readonly at: number
  readonly timeoutMs?: number
}

export class PromptFeed {
  private readonly listeners = new Set<(prompt: Prompt) => void>()
  private readonly seen = new Set<string>()
  private readonly open = new Map<string, { readonly prompt: Prompt; readonly until: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  push(prompt: Prompt | null | undefined): void {
    if (!prompt || typeof prompt.promptId !== "string" || typeof prompt.title !== "string") return
    if (typeof prompt.at !== "number" || this.now() - prompt.at > STALE_PROMPT_MS) return
    if (this.seen.has(prompt.promptId)) return
    this.seen.add(prompt.promptId)
    const { promptId, title, placeholder, initial, at } = prompt
    const clean: Prompt = {
      promptId,
      title,
      at,
      ...(typeof placeholder === "string" ? { placeholder } : {}),
      ...(typeof initial === "string" ? { initial } : {}),
    }
    this.open.set(promptId, { prompt: clean, until: at + (prompt.timeoutMs ?? DEFAULT_TIMEOUT_MS) })
    for (const listener of this.listeners) listener(clean)
  }

  settle(promptId: string): void {
    this.open.delete(promptId)
  }

  subscribe(listener: (prompt: Prompt) => void): () => void {
    for (const [id, { prompt, until }] of this.open) {
      if (this.now() < until) listener(prompt)
      else this.open.delete(id)
    }
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
