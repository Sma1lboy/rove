import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Toaster, showToast } from "@sma1lboy/rove-ui/toaster.tsx"

const TEXT = {
  "Long English": "Pushed fix/refund-rounding to origin and opened pull request #3059 against main",
  长中文: "已把退款四舍五入的修复推到远端，并向 main 提了合并请求",
  "中英 mixed": "分支 fix/refund-rounding 落后 main 12 个提交",
}

export default function ToasterLongAndMixedText() {
  return (
    <>
      {Object.entries(TEXT).map(([label, text]) => (
        <Button key={label} onClick={() => showToast({ id: label, tone: "success", text })}>
          {label}
        </Button>
      ))}
      <Toaster />
    </>
  )
}
