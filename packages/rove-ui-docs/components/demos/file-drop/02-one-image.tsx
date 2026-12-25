import { FileDrop } from "@sma1lboy/rove-ui/forms/file-drop.tsx"
import { useState } from "react"

export default function FileDropOneImage() {
  const [files, setFiles] = useState<File[]>([])
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <FileDrop
        single
        label="Workspace icon"
        files={files}
        onChange={setFiles}
        accept="image/*"
        maxSize={512 * 1024}
        title="Drop an image, or"
        browseLabel="choose one"
        hint="A square PNG under 512 KB. A new image replaces the old one."
      />
      <FileDrop label="Locked" files={[]} onChange={() => {}} hint="Uploads are off for this workspace." disabled />
    </div>
  )
}
