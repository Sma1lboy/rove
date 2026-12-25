import { Message, MessageAvatar } from "@sma1lboy/rove-ui/ai/message.tsx"

export default function MessageLongText() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <Message from="user" avatar={<MessageAvatar name="Mei Chen" tone="user" />} time="昨天 23:10">
        退款金额按比例拆到每一行以后，三行各 33.33 加起来只有 99.99，少的那一分钱应该补在最后一行还是金额最大的那一行？
      </Message>
      <Message from="user" avatar={<MessageAvatar name="Mei Chen" tone="user" />}>
        packages/billing/src/refunds/partial/refund-share-with-remainder-on-the-largest-line.test.ts
      </Message>
      <Message
        from="assistant"
        name={
          <span>Rove, working in the billing workspace on the fix/refund-rounding branch since yesterday evening</span>
        }
        nameTip="Rove, working in the billing workspace on the fix/refund-rounding branch since yesterday evening"
      >
        Put the missing cent on the largest line.
      </Message>
    </div>
  )
}
