export const EXAMPLES = [
  { id: "chat" },
  { id: "kanban" },
  { id: "settings" },
  { id: "form" },
  { id: "dashboard" },
  { id: "agent", block: "chat-page" },
  { id: "board", block: "sessions-board" },
  { id: "phone", block: "phone-chat" },
] as const satisfies readonly { id: string; block?: string }[]

export type ExampleId = (typeof EXAMPLES)[number]["id"]

export function blockOf(id: ExampleId): string | undefined {
  const example = EXAMPLES.find((one) => one.id === id)
  return example && "block" in example ? example.block : undefined
}
