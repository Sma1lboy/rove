import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Toaster, dismissToast, showToast } from "@sma1lboy/rove-ui/toaster.tsx"

export default function ToasterDismiss() {
  return (
    <>
      <Button
        onClick={() => showToast({ id: "indexing", tone: "info", text: "Indexing the repository" }, { duration: 60000 })}
      >
        Start indexing
      </Button>
      <Button onClick={() => dismissToast("indexing")}>Take it down</Button>
      <Toaster />
    </>
  )
}
