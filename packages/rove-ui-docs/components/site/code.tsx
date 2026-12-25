"use client"
import { CopyButton } from "@/components/site/copy-button"
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock"
import { useLang } from "@/lib/use-lang"
import { type ComponentProps, useRef } from "react"

export function Code({ children, className = "", ...props }: ComponentProps<typeof CodeBlock>) {
  const box = useRef<HTMLElement>(null)
  const { t } = useLang()
  return (
    <CodeBlock
      {...props}
      ref={box}
      className={`rounded-panel! border-none bg-panel shadow-none ${className}`}
      viewportProps={props.title ? undefined : { className: "fade-end mr-11 touch:mr-12" }}
      Actions={() => (
        <CopyButton
          label={t.copy}
          bare
          tone="neutral"
          size="md"
          text={() => box.current?.querySelector("pre")?.textContent ?? ""}
          className={`size-7 min-h-0! p-0! touch:size-9 ${props.title ? "-me-2.5" : "absolute! top-2.5 right-2.5 z-2 touch:top-1.5 touch:right-1.5"}`}
        />
      )}
    >
      <Pre>{children}</Pre>
    </CodeBlock>
  )
}
