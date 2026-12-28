import { useId } from "react"

export interface RoleChoice<T extends string = string> {
  readonly id: T
  readonly label: string
  readonly note: string
}

const ROW =
  "group/role flex cursor-pointer items-start gap-2.5 rounded-item border-hairline border-border px-3 py-2 font-sans transition-colors duration-120 ease-out hover:bg-accent has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:outline-1 has-focus-visible:outline-ring motion-reduce:transition-none touch:py-3"
const DOT =
  "mt-0.75 grid size-3.5 flex-none place-items-center rounded-full border-hairline border-border-strong after:size-1.5 after:rounded-full after:content-[''] group-has-checked/role:border-primary group-has-checked/role:after:bg-primary"

export function RolePick<T extends string>(props: {
  label: string
  choices: readonly RoleChoice<T>[]
  value: T
  onChange: (id: T) => void
}) {
  const group = useId()
  return (
    <fieldset aria-label={props.label} className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      {props.choices.map((c) => (
        <label key={c.id} className={ROW} data-role={c.id}>
          <input
            type="radio"
            name={group}
            className="sr-only"
            checked={c.id === props.value}
            onChange={() => props.onChange(c.id)}
          />
          <span className={DOT} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-body font-medium text-foreground">{c.label}</span>
            <span className="block text-meta text-muted-foreground">{c.note}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
