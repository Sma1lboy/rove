import { AgentBlock, BoardBlock, PhoneBlock } from "@/components/showcase/blocks"
import { ChatPage } from "@/components/showcase/chat"
import { DashboardPage } from "@/components/showcase/dashboard"
import { FormPage } from "@/components/showcase/form"
import type { ExampleId } from "@/components/showcase/ids"
import { KanbanPage } from "@/components/showcase/kanban"
import { SettingsPage } from "@/components/showcase/settings"
import type { ReactNode } from "react"

export const PAGES: Record<ExampleId, () => ReactNode> = {
  chat: ChatPage,
  kanban: KanbanPage,
  settings: SettingsPage,
  form: FormPage,
  dashboard: DashboardPage,
  agent: AgentBlock,
  board: BoardBlock,
  phone: PhoneBlock,
}
