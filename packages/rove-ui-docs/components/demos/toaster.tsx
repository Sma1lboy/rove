import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Toaster, showToast } from "@sma1lboy/rove-ui/toaster.tsx"

export default function ToasterDemo() {
  return (
    <>
      <Button onClick={() => showToast({ id: Date.now(), tone: "success", text: "Pull request merged" })}>
        Show a toast
      </Button>
      <Toaster />
    </>
  )
}
