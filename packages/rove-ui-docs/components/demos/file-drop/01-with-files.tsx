import { FileDrop } from "@sma1lboy/rove-ui/forms/file-drop.tsx"
import { useState } from "react"

const START = [
  new File([new Uint8Array(482_000)], "checkout-crash.png", { type: "image/png" }),
  new File([new Uint8Array(1_930_000)], "daemon-2026-12-18-a-very-long-file-name-from-the-server.log", {
    type: "text/plain",
  }),
  new File([new Uint8Array(96_000)], "发票-十二月.pdf", { type: "application/pdf" }),
]

export default function FileDropWithFiles() {
  const [files, setFiles] = useState<File[]>(START)
  return (
    <div className="w-full max-w-sm">
      <FileDrop
        label="Attach files"
        files={files}
        onChange={setFiles}
        maxFiles={4}
        hint="Up to 4 files."
        stateOf={(file) =>
          file.name.endsWith(".log")
            ? { progress: 0.62 }
            : file.name.endsWith(".pdf")
              ? { error: "Upload failed. Remove it and try again." }
              : undefined
        }
      />
    </div>
  )
}
