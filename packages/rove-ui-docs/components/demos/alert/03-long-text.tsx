import { Alert } from "@sma1lboy/rove-ui/display/alert.tsx"

export default function AlertLongDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Alert tone="danger" title="无法连接到 github.com：请检查网络或代理设置后重试">
        <code className="font-mono text-meta break-all">
          fatal: unable to access 'https://github.com/sma1lboy/rove.git/': Failed to connect to github.com port 443
          after 75002 ms
        </code>
      </Alert>
    </div>
  )
}
