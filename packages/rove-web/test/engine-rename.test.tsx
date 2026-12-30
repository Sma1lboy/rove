import { expect, test } from "bun:test"
import type { ChangeEvent, FocusEvent, FormEvent, ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { EngineRename } from "../src/settings/settings-engine-detail.tsx"

type Form = ReactElement<{
  onSubmit: (ev: FormEvent) => void
  children: ReactElement<{ onChange: (ev: ChangeEvent) => void; onBlur: (ev: FocusEvent) => void }>
}>

function rename(typed: string | null, busy = false) {
  const saved: string[] = []
  let cancelled = 0
  let form: Form | undefined
  let typedIn = false
  function Field() {
    form = EngineRename({ name: "Claude", busy, onSave: (n) => saved.push(n), onCancel: () => cancelled++ }) as Form
    if (typed !== null && !typedIn) {
      typedIn = true
      form.props.children.props.onChange({ target: { value: typed } } as ChangeEvent<HTMLInputElement>)
    }
    return form
  }
  const html = renderToStaticMarkup(<Field />)
  const field = (form as Form).props
  return {
    html,
    saved,
    cancelled: () => cancelled,
    blur: () => field.children.props.onBlur({ target: {} } as FocusEvent),
    enter: () => field.onSubmit({ preventDefault() {} } as FormEvent),
  }
}

test("leaving a changed field saves it once; the field has no buttons", () => {
  const field = rename("Claude Max")
  expect(field.html).not.toContain("<button")
  field.blur()
  expect(field.saved).toEqual(["Claude Max"])
  expect(field.cancelled()).toBe(0)
})

test("leaving an unchanged field closes it and sends nothing", () => {
  const field = rename(null)
  field.blur()
  expect(field.cancelled()).toBe(1)
  expect(field.saved).toEqual([])
})

test("while a save runs the field is read-only and Enter does nothing", () => {
  const field = rename("Claude Max", true)
  expect(field.html).toContain("readOnly")
  field.enter()
  expect(field.saved).toEqual([])
  expect(field.cancelled()).toBe(0)
})
