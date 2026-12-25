export const EXAMPLES = [{ id: "chat" }, { id: "kanban" }, { id: "settings" }, { id: "form" }, { id: "dashboard" }, { id: "agent" }, { id: "board" }, { id: "phone" }] as const

export type ExampleId = (typeof EXAMPLES)[number]["id"]
