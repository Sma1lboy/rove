import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { FIELD_FRAME, FORM_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { t } from "../../i18n/index.ts"
import { Select } from "../../ui/controls/select.tsx"
import { FILTER_OPS, type TableFilter, opTakesValue } from "./table-order.ts"

export function TableFilters(props: {
  filters: readonly TableFilter[]
  names: readonly string[]
  onChange: (next: readonly TableFilter[]) => void
}) {
  const { filters, names, onChange } = props
  const put = (at: number, over: Partial<TableFilter>) =>
    onChange(filters.map((filter, i) => (i === at ? { ...filter, ...over } : filter)))
  return filters.map((filter, at) => (
    <div
      // biome-ignore lint/suspicious/noArrayIndexKey: a filter has no identity but its place
      key={at}
      className="flex min-w-0 items-center gap-2 px-3 pb-1.5 motion-safe:animate-options-in"
      data-align-controls
    >
      <span className="max-w-2/5 truncate font-mono text-meta text-foreground" title={names[filter.column]}>
        {names[filter.column]}
      </span>
      <Select
        label={t("dataView.condition")}
        value={filter.op}
        picks={FILTER_OPS.map((op) => ({ value: op, label: t(`dataView.op.${op}`) }))}
        onPick={(op) => put(at, { op })}
      />
      {opTakesValue(filter.op) ? (
        <input
          // biome-ignore lint/a11y/noAutofocus: the person has just asked for this filter
          autoFocus={filter.value === ""}
          className={`${FIELD_FRAME} ${FORM_HEIGHT} min-w-0 flex-1 px-2.5 font-sans text-meta narrow:text-body`}
          value={filter.value}
          spellCheck={false}
          autoCapitalize="off"
          aria-label={t("dataView.filterValue", { column: names[filter.column] ?? "" })}
          placeholder={t("dataView.value")}
          onChange={(e) => put(at, { value: e.target.value })}
        />
      ) : (
        <span className="flex-1" />
      )}
      <Button
        variant="icon"
        className={FORM_HEIGHT}
        aria-label={t("dataView.removeFilter")}
        title={t("dataView.removeFilter")}
        onClick={() => onChange(filters.filter((_, i) => i !== at))}
      >
        <Icon name="close" />
      </Button>
    </div>
  ))
}
