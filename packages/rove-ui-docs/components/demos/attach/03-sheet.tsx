import { AttachSheet, AttachThumbs, type Thumb } from "@sma1lboy/rove-ui/attach.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

export default function AttachSheetExample() {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Thumb[]>([])
  return (
    <>
      <Button tone="raised" onClick={() => setOpen(true)}>
        Add files
      </Button>
      <AttachThumbs items={items} onRemove={(id) => setItems(items.filter((item) => item.id !== id))} />
      {open && (
        <AttachSheet
          title="Add to session"
          onFiles={(files) =>
            setItems([
              ...items,
              ...files.map((file) => ({ id: `${file.name}-${file.size}`, name: file.name, size: file.size })),
            ])
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
