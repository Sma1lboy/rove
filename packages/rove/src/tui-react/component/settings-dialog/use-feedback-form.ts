import { submitFeedback } from "@sma1lboy/rove-core/lib/node/feedback.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { useRef, useState } from "react"
import { failureHint } from "../../../lib/failure-hint"
import { useT } from "../../i18n"
import { useFormDraft } from "../../lib/use-form-draft"

export function useFeedbackForm(onSent: () => void) {
  const t = useT()
  const form = useFormDraft("feedback", { title: "", body: "" })
  const { title, body } = form.now
  const [status, setStatus] = useState({ text: "", warn: false })
  const sending = useRef(false)
  const show = (text: string, warn = false) => setStatus({ text, warn })

  function send(): void {
    if (sending.current) return
    sending.current = true
    show(t("settings.feedback.submitting"))
    void file()
  }

  async function file(): Promise<void> {
    try {
      const result = await submitFeedback({ title, body })
      if (!result.filed) {
        show(t("settings.feedback.notFiled", { hint: result.hint, url: result.url }), true)
        return
      }
      show(t("settings.feedback.sent", { number: result.number, url: result.url }))
      form.clear()
      onSent()
    } catch (err) {
      show(t("settings.feedback.error", { message: errorMessage(err), hint: failureHint(err) }), true)
    } finally {
      sending.current = false
    }
  }

  const setTitle = (v: string) => {
    form.patch({ title: v })
    show("")
  }
  const setBody = (v: string) => {
    form.patch({ body: v })
    show("")
  }
  return { title, body, status: status.text, statusWarn: status.warn, setTitle, setBody, send }
}
