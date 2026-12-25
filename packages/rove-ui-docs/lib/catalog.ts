import registry from "@sma1lboy/rove-ui/registry.json"

const LEADS = {
  controls: "button",
  fields: "text-field",
  overlays: "menu",
  "lists-and-rows": "settings-rows",
  display: "card",
  navigation: "sidebar",
  "chat-and-agents": "agent-status",
  feedback: "toaster",
  phone: "phone",
  foundations: "icons",
  blocks: "chat-page",
} as const
type GroupId = keyof typeof LEADS
const ORDER = Object.keys(LEADS) as GroupId[]

export type RegistryItem = (typeof registry.items)[number]
export interface CatalogItem {
  readonly name: string
  readonly title: string
  readonly description: string
}
export interface CatalogGroup {
  readonly id: string
  readonly title: string
  readonly items: readonly CatalogItem[]
}

export const COMPONENTS: readonly RegistryItem[] = registry.items.filter(
  (item) => item.type === "registry:ui" || item.type === "registry:block",
)
const groupOf = (item: RegistryItem) => ORDER.find((id) => item.categories?.[0] === id)

const lost = COMPONENTS.filter((item) => !groupOf(item)).map((item) => item.name)
if (lost.length)
  throw new Error(`registry.json: give ${lost.join(", ")} a "categories" entry, one of ${ORDER.join(", ")}`)

export const CATALOG: readonly CatalogGroup[] = ORDER.map((id) => ({
  id,
  title: id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()),
  items: COMPONENTS.filter((item) => groupOf(item) === id)
    .map(({ name, title, description }) => ({ name, title, description }))
    .sort((a, b) => Number(b.name === LEADS[id]) - Number(a.name === LEADS[id])),
}))
