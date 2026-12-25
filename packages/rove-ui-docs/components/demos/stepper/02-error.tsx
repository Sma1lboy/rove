import { Stepper } from "@sma1lboy/rove-ui/display/stepper.tsx"

export default function StepperErrorDemo() {
  return (
    <div className="w-full max-w-md">
      <Stepper
        label="Release"
        layout="across"
        current={1}
        steps={[
          { label: "Checks" },
          { label: "Build", error: true, note: "Type error in src/main.tsx" },
          { label: "Publish" },
        ]}
      />
    </div>
  )
}
