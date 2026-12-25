import { Kbd, Keys } from "@sma1lboy/rove-ui/display/kbd.tsx"

export default function KbdPlatformDemo() {
  return (
    <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-5 gap-y-3 text-meta">
      <dt className="text-subtle-foreground">Mac</dt>
      <dd className="m-0">
        <Keys combo="mod+shift+p" apple />
      </dd>
      <dt className="text-subtle-foreground">Windows, Linux</dt>
      <dd className="m-0">
        <Keys combo="mod+shift+p" apple={false} />
      </dd>
      <dt className="text-subtle-foreground">One key</dt>
      <dd className="m-0 text-muted-foreground">
        Press <Kbd>?</Kbd> for help
      </dd>
    </dl>
  )
}
