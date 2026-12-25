import { FileDrop } from "@sma1lboy/rove-ui/forms/file-drop.tsx"
import { useState } from "react"

export default function FileDropDemo() {
  const [files, setFiles] = useState<File[]>([])
  return (
    <div className="w-full max-w-sm">
      <FileDrop
        label="Attach files"
        files={files}
        onChange={setFiles}
        accept={["image/*", ".pdf", ".log"]}
        maxSize={10 * 1024 * 1024}
        hint="Screenshots, PDFs or logs, up to 10 MB each."
      />
    </div>
  )
}
