export function spacePageForms(): void {
  type Button = HTMLButtonElement | HTMLInputElement
  const sender = (one: Element | null): Button | null =>
    (one instanceof HTMLButtonElement || one instanceof HTMLInputElement) && /^(submit|image)$/.test(one.type)
      ? one
      : null
  const oneLine = (one: Element | null): HTMLInputElement | null =>
    one instanceof HTMLInputElement &&
    /^(text|search|tel|url|email|password|number|date|month|week|time|datetime-local)$/.test(one.type)
      ? one
      : null
  const sending = new WeakSet<HTMLFormElement>()

  const submit = (form: HTMLFormElement, submitter: Button | null) => {
    if (sending.has(form) || !form.isConnected) return
    sending.add(form)
    try {
      if (!form.noValidate && !submitter?.formNoValidate && !form.reportValidity()) return
      const go = form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter }))
      if (go && (submitter?.getAttribute("formmethod") ?? form.method) === "dialog")
        form.closest("dialog")?.close(submitter?.value)
    } finally {
      sending.delete(form)
    }
  }
  HTMLFormElement.prototype.requestSubmit = function (submitter) {
    submit(this, (submitter as Button | null | undefined) ?? null)
  }

  const once = (name: "click" | "keydown", act: (event: Event) => (() => void) | null) => {
    const seen = new WeakSet<Event>()
    const take = (event: Event) => {
      if (seen.has(event) || event.defaultPrevented) return
      seen.add(event)
      const go = act(event)
      if (!go) return
      event.preventDefault()
      go()
    }
    window.addEventListener(name, (event) => void setTimeout(() => take(event)), true)
    window.addEventListener(name, take)
  }
  once("click", ({ target }) => {
    const pressed = target instanceof Element ? sender(target.closest("button, input")) : null
    const form = pressed?.form
    return form ? () => submit(form, pressed) : null
  })
  once("keydown", (event) => {
    const { key, isComposing, target } = event as KeyboardEvent
    const form = key === "Enter" && !isComposing && target instanceof Element ? oneLine(target)?.form : null
    if (!form) return null
    const parts = [...form.elements]
    return parts.some(sender) || parts.filter(oneLine).length > 1 ? null : () => submit(form, null)
  })
}
