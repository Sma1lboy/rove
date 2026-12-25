import { Stepper } from "@sma1lboy/rove-ui/display/stepper.tsx"

export default function StepperDownDemo() {
  return (
    <div className="w-full max-w-xs">
      <Stepper
        label="Release"
        layout="down"
        current={2}
        steps={[
          { label: "Run the checks", note: "240 tests passed" },
          { label: "Build", note: "1m 12s" },
          { label: "Publish to npm", note: "Waiting for a one-time code" },
          { label: "Tag the release" },
        ]}
      />
    </div>
  )
}
