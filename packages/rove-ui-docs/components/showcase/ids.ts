export const EXAMPLES = [{ id: "chat" }, { id: "kanban" }, { id: "settings" }, { id: "form" }, { id: "dashboard" }] as const

export type ExampleId = (typeof EXAMPLES)[number]["id"]
