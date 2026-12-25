import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Toaster, showToast } from "@sma1lboy/rove-ui/toaster.tsx"

export default function ToasterDuration() {
  return (
    <>
      <Button
        onClick={() =>
          showToast(
            { id: Date.now(), tone: "info", text: "Indexing the repository. This stays for a minute, or until you dismiss it." },
            { duration: 60000 },
          )
        }
      >
        Long-lived toast
      </Button>
      <Toaster />
    </>
  )
}
