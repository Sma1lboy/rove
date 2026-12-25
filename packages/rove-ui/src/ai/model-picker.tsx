import { type ReactNode, useState } from "react"
import { CHAT_CHIP } from "../chat-composer"
import { Chevron } from "../chevron"
import { OptionList, SearchList } from "../option-list"
import { Popover } from "../popover"

export interface Model {
  readonly id: string
  readonly name: string
  readonly provider?: string
  readonly note?: string
  readonly context?: string
  readonly badge?: string
  readonly disabled?: boolean
  readonly mark?: ReactNode
}

const SEARCH_FROM = 8
const join = (...parts: (string | undefined)[]): string | undefined => parts.filter(Boolean).join(" · ") || undefined

export function ModelPicker({
  models,
  value,
  onPick,
  label = "Model",
  align,
  disabled,
  searchLabel = "Find a model",
  emptyLabel = "No model matches.",
  pickLabel = "Pick a model",
}: {
  models: readonly Model[]
  value: string
  onPick: (id: string) => void
  label?: string
  align?: "start" | "end"
  disabled?: boolean
  searchLabel?: string
  emptyLabel?: string
  pickLabel?: string
}) {
  const [query, setQuery] = useState("")
  const current = models.find((model) => model.id === value)
  const words = query.trim().toLowerCase()
  const found = models.filter((model) => `${model.name} ${model.provider ?? ""}`.toLowerCase().includes(words))
  return (
    <Popover
      title={label}
      align={align}
      sans
      disabled={disabled}
      className={`${CHAT_CHIP} group/model`}
      onClose={() => setQuery("")}
      label={
        <>
          {current?.mark}
          <span className="min-w-0 truncate" data-tip={current?.name ?? pickLabel} data-tip-cut="">
            {current?.name ?? pickLabel}
          </span>
          <Chevron className="text-subtle-foreground group-aria-expanded/model:rotate-180" />
        </>
      }
    >
      {(close) =>
        models.length > SEARCH_FROM ? (
          <SearchList
            placeholder={searchLabel}
            empty={emptyLabel}
            query={query}
            onQuery={setQuery}
            rows={found
              .filter((model) => !model.disabled)
              .map((model) => ({
                key: model.id,
                text: model.name,
                detail: join(model.provider, model.note),
                dim: join(model.badge, model.context),
                checked: model.id === value,
              }))}
            onPick={(id) => {
              onPick(id)
              close()
            }}
          />
        ) : (
          <OptionList
            heading={label}
            value={value}
            options={models.map((model) => ({
              id: model.id,
              label: model.name,
              mark: model.mark,
              detail: join(model.note, model.context),
              note: model.badge,
              disabled: model.disabled,
            }))}
            onPick={(id) => {
              onPick(id)
              close()
            }}
          />
        )
      }
    </Popover>
  )
}
