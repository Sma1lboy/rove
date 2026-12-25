import { FileDrop } from "@sma1lboy/rove-ui/forms/file-drop.tsx"
import { useState } from "react"

const SHOT =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#f3efe8"/><rect width="64" height="12" fill="#b5522d"/><rect x="8" y="20" width="30" height="5" rx="2.5" fill="#2a2622"/><rect x="8" y="30" width="48" height="4" rx="2" fill="#b9b2a6"/><rect x="8" y="38" width="40" height="4" rx="2" fill="#b9b2a6"/><rect x="8" y="48" width="20" height="8" rx="4" fill="#b5522d"/></svg>'

const START = [
  new File([SHOT, " ".repeat(482_000)], "checkout-crash.svg", { type: "image/svg+xml" }),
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
