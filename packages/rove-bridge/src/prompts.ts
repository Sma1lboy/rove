export const STALE_PROMPT_MS = 600_000

export interface Prompt {
  readonly promptId: string
  readonly title: string
  readonly placeholder?: string
  readonly initial?: string
  readonly at: number
}

export class PromptFeed {
  private readonly listeners = new Set<(prompt: Prompt) => void>()
  private readonly seen = new Set<string>()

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
    for (const listener of this.listeners) listener(clean)
  }

  subscribe(listener: (prompt: Prompt) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
